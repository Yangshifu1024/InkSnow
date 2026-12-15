import {
  Color3,
  Color4,
  DynamicTexture,
  GlowLayer,
  MeshBuilder,
  ParticleSystem,
  StandardMaterial,
  Vector3,
  Matrix,
  type Material,
  type Scene,
  type Texture,
} from '@babylonjs/core';
import '@babylonjs/core/Shaders/particles.vertex';
import '@babylonjs/core/Shaders/particles.fragment';
import {
  ALL_SKILLS,
  SECT_CONFIGS,
  getEnhanceVfxSpec,
  getTerrainHeight,
  type CombatEvent,
  type Faction,
  type MapId,
  type SectId,
} from '@inksnow/shared';

interface ActiveFloatingText {
  el: HTMLDivElement;
  x: number;
  y: number;
  z: number;
  createdAt: number;
  durationMs: number;
  isEmphasis?: boolean;
}

interface ActiveMeshFx {
  dispose: () => void;
  update: (progress: number) => void;
  createdAt: number;
  durationMs: number;
}

export class VfxPipeline {
  private readonly scene: Scene;
  private readonly mapIdGetter: () => MapId;
  private readonly overlayContainer: HTMLDivElement;
  private readonly glow: GlowLayer;
  private readonly particleTex: DynamicTexture;
  private readonly floatPool: ActiveFloatingText[] = [];
  private readonly meshFxList: ActiveMeshFx[] = [];
  private disposed = false;

  constructor(scene: Scene, mapIdGetter: () => MapId, hostParent: HTMLElement) {
    this.scene = scene;
    this.mapIdGetter = mapIdGetter;

    this.glow = new GlowLayer('inksnowGlow', scene, {
      mainTextureRatio: 0.25,
      blurKernelSize: 16,
    });
    this.glow.intensity = 0.45;
    this.glow.customEmissiveTextureSelector = (mesh, _subMesh, material) => {
      if ((mesh.metadata as { suppressGlow?: boolean } | null)?.suppressGlow) {
        return null as unknown as Texture;
      }
      const mat = material as (Material & { emissiveTexture?: Texture | null }) | null;
      return mat?.emissiveTexture ?? (null as unknown as Texture);
    };
    this.glow.customEmissiveColorSelector = (mesh, _subMesh, material, result) => {
      if ((mesh.metadata as { suppressGlow?: boolean } | null)?.suppressGlow) {
        result.set(0, 0, 0, 1);
        return;
      }
      const mat = material as
        | (Material & {
            emissiveTexture?: Texture | null;
            emissiveColor?: Color3;
            emissiveIntensity?: number;
          })
        | null;
      if (mat?.emissiveColor) {
        const texLevel = mat.emissiveTexture ? mat.emissiveTexture.level : 1.0;
        const level = texLevel * (mat.emissiveIntensity ?? 1);
        result.set(
          mat.emissiveColor.r * level,
          mat.emissiveColor.g * level,
          mat.emissiveColor.b * level,
          mat.alpha,
        );
      } else {
        result.copyFrom(this.glow.neutralColor);
      }
    };

    // 使用同步 Canvas 2D DynamicTexture 作为粒子贴图，避免 data:image/svg+xml 长期挂起 scene._pendingData 导致全场景动画时钟冻结
    const particleTex = new DynamicTexture('vfx_particle_tex', { width: 32, height: 32 }, scene, false);
    particleTex.hasAlpha = true;
    const texCtx = particleTex.getContext() as unknown as CanvasRenderingContext2D;
    const grad = texCtx.createRadialGradient(16, 16, 0, 16, 16, 16);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    texCtx.clearRect(0, 0, 32, 32);
    texCtx.fillStyle = grad;
    texCtx.fillRect(0, 0, 32, 32);
    particleTex.update();
    this.particleTex = particleTex;

    this.overlayContainer = document.createElement('div');
    this.overlayContainer.style.cssText =
      'position:fixed;inset:0;pointer-events:none;overflow:hidden;z-index:15;';
    hostParent.appendChild(this.overlayContainer);
  }

  private getFactionColor(faction?: Faction, sect?: SectId): Color3 {
    const cfg = SECT_CONFIGS[sect ?? 'blade'] ?? SECT_CONFIGS.blade;
    if (faction === 'righteous') return Color3.FromHexString(cfg.vfxRighteous[0]);
    if (faction === 'evil') return Color3.FromHexString(cfg.vfxEvil[0]);
    return new Color3(0.88, 0.92, 0.98);
  }

  playCombatEvent(ev: CombatEvent): void {
    if (this.disposed) return;
    const mapId = this.mapIdGetter();
    const terrainY = getTerrainHeight(mapId, ev.x, ev.z);

    if (ev.kind === 'damage' || ev.kind === 'heal' || ev.kind === 'levelup') {
      this.spawnFloatingText(ev, terrainY);
    }

    if (ev.kind === 'skill') {
      this.spawnSkillVfx(ev, terrainY);
    } else if (ev.kind === 'levelup') {
      this.spawnPillarFx(ev.x, terrainY, ev.z, new Color3(1.0, 0.85, 0.28), 950);
    }
  }

  spawnMoveIndicator(x: number, z: number): void {
    if (this.disposed) return;
    const terrainY = getTerrainHeight(this.mapIdGetter(), x, z);
    const ring = MeshBuilder.CreateTorus(
      `fx_move_${Date.now()}_${Math.random()}`,
      { diameter: 1.35, thickness: 0.1, tessellation: 24 },
      this.scene,
    );
    ring.position.set(x, terrainY + 0.08, z);
    ring.isPickable = false;
    const mat = new StandardMaterial(`fx_move_mat_${ring.uniqueId}`, this.scene);
    const c = new Color3(0.38, 0.86, 1.0);
    mat.emissiveColor = c;
    mat.diffuseColor = c;
    mat.alpha = 0.9;
    ring.material = mat;

    this.meshFxList.push({
      createdAt: performance.now(),
      durationMs: 420,
      update: (p) => {
        const s = Math.max(0.2, 1.0 - p * 0.72);
        ring.scaling.set(s, 1, s);
        mat.alpha = Math.max(0, 0.9 * (1 - p));
      },
      dispose: () => {
        ring.dispose();
        mat.dispose();
      },
    });
  }

  spawnWeaponSlashArc(
    x: number,
    y: number,
    z: number,
    yaw: number,
    enhanceLevel: number,
    faction?: Faction,
    sect?: SectId,
    slashKey?: 'slash_01' | 'slash_02' | 'slash_03' | 'builtin',
  ): void {
    if (this.disposed) return;
    const spec = getEnhanceVfxSpec(enhanceLevel, faction ?? 'none');
    const col =
      enhanceLevel > 0
        ? Color3.FromHexString(spec.primaryHex)
        : this.getFactionColor(faction, sect);
    const outerRadius = sect === 'spear' ? 2.45 : sect === 'blade' ? 2.2 : 1.9;
    const innerRadius = sect === 'spear' ? 1.45 : 1.05;
    const steps = 14;
    const innerPath: Vector3[] = [];
    const outerPath: Vector3[] = [];
    const span = slashKey === 'slash_03' ? Math.PI * 0.88 : Math.PI * 0.78;

    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const angle = (t - 0.5) * span;
      const taper = Math.sin(t * Math.PI);
      const rOut = innerRadius + (outerRadius - innerRadius) * taper;
      const sinA = Math.sin(angle);
      const cosA = Math.cos(angle);
      innerPath.push(new Vector3(sinA * innerRadius, 0, cosA * innerRadius));
      outerPath.push(new Vector3(sinA * rOut, 0, cosA * rOut));
    }

    const arc = MeshBuilder.CreateRibbon(
      `fx_slash_${Date.now()}_${Math.random()}`,
      { pathArray: [innerPath, outerPath] },
      this.scene,
    );
    const pose =
      slashKey === 'slash_01'
        ? { yOff: 1.12, yawOff: -0.52, sweepRad: 1.12, roll: 0.22, scaleBoost: 1.0, durationMs: 240 }
        : slashKey === 'slash_02'
          ? { yOff: 1.18, yawOff: 0.52, sweepRad: -1.12, roll: -0.34, scaleBoost: 1.02, durationMs: 240 }
          : slashKey === 'slash_03'
            ? { yOff: 1.25, yawOff: -0.12, sweepRad: 0.36, roll: Math.PI * 0.44, scaleBoost: 1.18, durationMs: 270 }
            : { yOff: 1.15, yawOff: -0.35, sweepRad: 0.95, roll: (Math.random() - 0.5) * 0.48, scaleBoost: 1.0, durationMs: 240 };

    arc.position.set(x, y + pose.yOff, z);
    const baseYaw = yaw + pose.yawOff;
    arc.rotation.y = baseYaw;
    arc.rotation.z = pose.roll;
    arc.isPickable = false;

    const mat = new StandardMaterial(`fx_slash_mat_${arc.uniqueId}`, this.scene);
    mat.emissiveColor = col.scale(enhanceLevel >= 6 ? 1.25 : 0.95);
    mat.diffuseColor = col;
    mat.alpha = enhanceLevel >= 6 ? 0.85 : 0.65;
    mat.backFaceCulling = false;
    mat.disableLighting = true;
    arc.material = mat;

    this.meshFxList.push({
      createdAt: performance.now(),
      durationMs: pose.durationMs,
      update: (p) => {
        arc.rotation.y = baseYaw + p * pose.sweepRad;
        const sc = (0.9 + p * 0.22) * pose.scaleBoost;
        arc.scaling.setAll(sc);
        mat.alpha = Math.max(0, (enhanceLevel >= 6 ? 0.85 : 0.65) * (1 - p));
      },
      dispose: () => {
        arc.dispose();
        mat.dispose();
      },
    });
  }

  private spawnFloatingText(ev: CombatEvent, terrainY: number): void {
    if (this.floatPool.length >= 28) {
      const oldest = this.floatPool.shift();
      oldest?.el.remove();
    }

    const el = document.createElement('div');
    el.style.cssText =
      'position:absolute;left:0;top:0;font-weight:800;text-shadow:0 2px 4px rgba(0,0,0,0.85);white-space:nowrap;will-change:transform,opacity;user-select:none;';

    if (ev.kind === 'heal') {
      el.textContent = `+${ev.amount ?? 0}`;
      el.style.color = '#4ade80';
      el.style.fontSize = '16px';
    } else if (ev.kind === 'levelup') {
      el.textContent = ev.label ?? '境界突破！';
      el.style.color = '#fde047';
      el.style.fontSize = '24px';
      el.style.textShadow = '0 0 12px rgba(250, 204, 21, 0.85), 0 2px 4px rgba(0,0,0,0.9)';
    } else if (ev.isMiss) {
      el.textContent = '闪避';
      el.style.color = '#cbd5e1';
      el.style.fontSize = '14px';
    } else if (ev.isCrit) {
      el.textContent = `暴击 -${ev.amount ?? 0}${ev.label ? ` (${ev.label})` : ''}`;
      el.style.color = '#fbbf24';
      el.style.fontSize = '22px';
      el.style.textShadow = '0 0 10px rgba(251, 191, 36, 0.8), 0 2px 4px rgba(0,0,0,0.9)';
    } else if (ev.label) {
      el.textContent = `-${ev.amount ?? 0} ${ev.label}`;
      el.style.color = '#fb923c';
      el.style.fontSize = '18px';
    } else {
      el.textContent = `-${ev.amount ?? 0}`;
      el.style.color = '#ffffff';
      el.style.fontSize = '15px';
    }

    this.overlayContainer.appendChild(el);
    this.floatPool.push({
      el,
      x: ev.x + (Math.random() - 0.5) * 0.7,
      y: terrainY + 2.2,
      z: ev.z + (Math.random() - 0.5) * 0.7,
      createdAt: performance.now(),
      durationMs: ev.kind === 'levelup' ? 1450 : ev.isCrit ? 1050 : 850,
      isEmphasis: Boolean(ev.isCrit || ev.kind === 'levelup'),
    });
  }

  private spawnSkillVfx(ev: CombatEvent, terrainY: number): void {
    const c = this.getFactionColor(ev.faction, ev.sect);
    const sk = ev.skillId ? ALL_SKILLS[ev.skillId] : undefined;
    if (sk?.isBurst) {
      this.spawnPillarFx(ev.x, terrainY, ev.z, c, 750);
      this.spawnBurstParticles(ev.x, terrainY + 1.2, ev.z, c, 40);
    } else if (ev.skillId === 'blade_zhenyue_zhanhou' || ev.skillId === 'medic_lingdun') {
      this.spawnExpandingRing(ev.x, terrainY + 0.6, ev.z, sk?.aoeRadius || 6.0, new Color3(1.0, 0.7, 0.2), 420);
      this.spawnBurstParticles(ev.x, terrainY + 1.0, ev.z, c, 24);
    } else if (sk && sk.aoeRadius > 0) {
      this.spawnExpandingRing(ev.x, terrainY + 0.8, ev.z, sk.aoeRadius + 0.5, c, 480);
      this.spawnBurstParticles(ev.x, terrainY + 0.9, ev.z, c, 32);
    } else {
      this.spawnBurstParticles(ev.x, terrainY + 1.1, ev.z, c, 16);
    }
  }

  private spawnExpandingRing(
    x: number,
    y: number,
    z: number,
    maxRadius: number,
    color: Color3,
    durationMs: number,
  ): void {
    const ring = MeshBuilder.CreateTorus(
      `fx_ring_${Date.now()}_${Math.random()}`,
      { diameter: 2, thickness: 0.22, tessellation: 32 },
      this.scene,
    );
    ring.position.set(x, y, z);
    const mat = new StandardMaterial(`fx_ring_mat_${ring.uniqueId}`, this.scene);
    mat.emissiveColor = color;
    mat.diffuseColor = color;
    mat.alpha = 0.85;
    ring.material = mat;

    this.meshFxList.push({
      createdAt: performance.now(),
      durationMs,
      update: (p) => {
        const scale = 0.4 + p * maxRadius;
        ring.scaling.set(scale, 1, scale);
        mat.alpha = Math.max(0, 0.85 * (1 - p));
      },
      dispose: () => {
        ring.dispose();
        mat.dispose();
      },
    });
  }

  private spawnPillarFx(
    x: number,
    y: number,
    z: number,
    color: Color3,
    durationMs: number,
  ): void {
    const cyl = MeshBuilder.CreateCylinder(
      `fx_pillar_${Date.now()}`,
      { diameter: 2.2, height: 10, tessellation: 16 },
      this.scene,
    );
    cyl.position.set(x, y + 5, z);
    const mat = new StandardMaterial(`fx_pillar_mat_${cyl.uniqueId}`, this.scene);
    mat.emissiveColor = color;
    mat.diffuseColor = color;
    mat.alpha = 0.65;
    cyl.material = mat;

    this.meshFxList.push({
      createdAt: performance.now(),
      durationMs,
      update: (p) => {
        const s = 1 + p * 0.6;
        cyl.scaling.set(s, 1 + p * 0.4, s);
        mat.alpha = Math.max(0, 0.65 * (1 - p));
      },
      dispose: () => {
        cyl.dispose();
        mat.dispose();
      },
    });
  }

  private spawnBurstParticles(
    x: number,
    y: number,
    z: number,
    color: Color3,
    count: number,
  ): void {
    const ps = new ParticleSystem(`fx_ps_${Date.now()}`, count, this.scene);
    ps.particleTexture = this.particleTex;
    ps.emitter = new Vector3(x, y, z);
    ps.minEmitBox = new Vector3(-0.4, -0.2, -0.4);
    ps.maxEmitBox = new Vector3(0.4, 0.5, 0.4);
    ps.color1 = new Color4(color.r, color.g, color.b, 1.0);
    ps.color2 = new Color4(1, 0.96, 0.85, 0.9);
    ps.colorDead = new Color4(color.r, color.g, color.b, 0.0);
    ps.minSize = 0.16;
    ps.maxSize = 0.45;
    ps.minLifeTime = 0.18;
    ps.maxLifeTime = 0.42;
    ps.emitRate = count * 12;
    ps.manualEmitCount = count;
    ps.minEmitPower = 2.5;
    ps.maxEmitPower = 6.5;
    ps.direction1 = new Vector3(-1, 0.4, -1);
    ps.direction2 = new Vector3(1, 1.4, 1);
    ps.gravity = new Vector3(0, -6, 0);
    ps.disposeOnStop = true;
    ps.start();
    window.setTimeout(() => {
      if (!this.disposed) ps.stop();
    }, 120);
  }

  updateFrame(): void {
    if (this.disposed) return;
    const now = performance.now();

    for (let i = this.meshFxList.length - 1; i >= 0; i--) {
      const fx = this.meshFxList[i];
      const p = Math.min(1, (now - fx.createdAt) / fx.durationMs);
      fx.update(p);
      if (p >= 1) {
        fx.dispose();
        this.meshFxList.splice(i, 1);
      }
    }

    const camera = this.scene.activeCamera;
    if (!camera) return;
    const engine = this.scene.getEngine();
    const viewport = camera.viewport.toGlobal(
      engine.getRenderWidth(true),
      engine.getRenderHeight(true),
    );
    const dpr = engine.getHardwareScalingLevel();

    for (let i = this.floatPool.length - 1; i >= 0; i--) {
      const item = this.floatPool[i];
      const p = Math.min(1, (now - item.createdAt) / item.durationMs);
      if (p >= 1) {
        item.el.remove();
        this.floatPool.splice(i, 1);
        continue;
      }

      const worldPos = new Vector3(item.x, item.y + p * 1.45, item.z);
      const projected = Vector3.Project(
        worldPos,
        Matrix.IdentityReadOnly,
        this.scene.getTransformMatrix(),
        viewport,
      );
      if (projected.z < 0 || projected.z > 1) {
        item.el.style.opacity = '0';
      } else {
        const sx = projected.x * dpr;
        const sy = projected.y * dpr;
        const scale = item.isEmphasis && p < 0.2 ? 1.35 - (p / 0.2) * 0.35 : 1;
        item.el.style.transform = `translate3d(${sx.toFixed(0)}px, ${sy.toFixed(0)}px, 0) translate(-50%, -50%) scale(${scale.toFixed(2)})`;
        item.el.style.opacity = String(p < 0.7 ? 1 : Math.max(0, (1 - p) / 0.3));
      }
    }
  }

  dispose(): void {
    this.disposed = true;
    for (const fx of this.meshFxList) fx.dispose();
    this.meshFxList.length = 0;
    for (const item of this.floatPool) item.el.remove();
    this.floatPool.length = 0;
    this.overlayContainer.remove();
    this.particleTex.dispose();
    this.glow.dispose();
  }
}
