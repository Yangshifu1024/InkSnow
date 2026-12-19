import gsap from 'gsap';
import * as THREE from 'three';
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

interface ActiveTweenFx {
  state: { p: number };
  cleanup: () => void;
}

interface ActiveParticleBurst {
  points: THREE.Points;
  geometry: THREE.BufferGeometry;
  material: THREE.PointsMaterial;
  velocities: Float32Array;
  age: number;
  maxLife: number;
}

function createParticleRadialTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 32;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.clearRect(0, 0, 32, 32);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 32, 32);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export class VfxPipeline {
  private readonly scene: THREE.Scene;
  private readonly cameraGetter: () => THREE.Camera | null;
  private readonly canvasGetter: () => HTMLCanvasElement | null;
  private readonly mapIdGetter: () => MapId;
  private readonly overlayContainer: HTMLDivElement;
  private readonly particleTex: THREE.CanvasTexture;
  private readonly floatPool: ActiveFloatingText[] = [];
  private readonly activeTweens = new Set<ActiveTweenFx>();
  private readonly bursts: ActiveParticleBurst[] = [];
  private readonly projScratch = new THREE.Vector3();
  private disposed = false;

  constructor(
    scene: THREE.Scene,
    cameraGetter: () => THREE.Camera | null,
    canvasGetter: () => HTMLCanvasElement | null,
    mapIdGetter: () => MapId,
    hostParent: HTMLElement,
  ) {
    this.scene = scene;
    this.cameraGetter = cameraGetter;
    this.canvasGetter = canvasGetter;
    this.mapIdGetter = mapIdGetter;
    this.particleTex = createParticleRadialTexture();

    this.overlayContainer = document.createElement('div');
    this.overlayContainer.style.cssText =
      'position:fixed;inset:0;pointer-events:none;overflow:hidden;z-index:15;';
    hostParent.appendChild(this.overlayContainer);
  }

  private getFactionColor(faction?: Faction, sect?: SectId): THREE.Color {
    const cfg = SECT_CONFIGS[sect ?? 'blade'] ?? SECT_CONFIGS.blade;
    if (faction === 'righteous') return new THREE.Color(cfg.vfxRighteous[0]);
    if (faction === 'evil') return new THREE.Color(cfg.vfxEvil[0]);
    return new THREE.Color(0xe0ebf9);
  }

  private registerTween(
    durationSec: number,
    onUpdate: (p: number) => void,
    onCleanup: () => void,
  ): void {
    const state = { p: 0 };
    const handle: ActiveTweenFx = {
      state,
      cleanup: onCleanup,
    };
    this.activeTweens.add(handle);
    gsap.to(state, {
      p: 1,
      duration: durationSec,
      ease: 'none',
      onUpdate: () => {
        if (!this.disposed) {
          onUpdate(state.p);
        }
      },
      onComplete: () => {
        this.activeTweens.delete(handle);
        onCleanup();
      },
    });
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
      this.spawnPillarFx(ev.x, terrainY, ev.z, new THREE.Color(1.0, 0.85, 0.28), 0.95);
    }
  }

  spawnMoveIndicator(x: number, z: number): void {
    if (this.disposed) return;
    const terrainY = getTerrainHeight(this.mapIdGetter(), x, z);
    const geo = new THREE.TorusGeometry(0.675, 0.05, 8, 24);
    geo.rotateX(Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.38, 0.86, 1.0).multiplyScalar(1.35),
      transparent: true,
      opacity: 0.9,
      toneMapped: false,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(geo, mat);
    ring.position.set(x, terrainY + 0.08, z);
    ring.name = 'fx_move_ring';
    this.scene.add(ring);

    this.registerTween(
      0.42,
      (p) => {
        const s = Math.max(0.2, 1.0 - p * 0.72);
        ring.scale.set(s, 1, s);
        mat.opacity = Math.max(0, 0.9 * (1 - p));
      },
      () => {
        this.scene.remove(ring);
        geo.dispose();
        mat.dispose();
      },
    );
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
        ? new THREE.Color(spec.primaryHex)
        : this.getFactionColor(faction, sect);
    const outerRadius = sect === 'spear' ? 2.45 : sect === 'blade' ? 2.2 : 1.9;
    const innerRadius = sect === 'spear' ? 1.45 : 1.05;
    const steps = 14;
    const span = slashKey === 'slash_03' ? Math.PI * 0.88 : Math.PI * 0.78;

    const vertices: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const angle = (t - 0.5) * span;
      const taper = Math.sin(t * Math.PI);
      const rOut = innerRadius + (outerRadius - innerRadius) * taper;
      const sinA = Math.sin(angle);
      const cosA = Math.cos(angle);
      vertices.push(sinA * innerRadius, 0, cosA * innerRadius);
      vertices.push(sinA * rOut, 0, cosA * rOut);
      if (i < steps) {
        const a = i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        indices.push(a, b, c, b, d, c);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const pose =
      slashKey === 'slash_01'
        ? { yOff: 1.12, yawOff: -0.52, sweepRad: 1.12, roll: 0.22, scaleBoost: 1.0, durationSec: 0.24 }
        : slashKey === 'slash_02'
          ? { yOff: 1.18, yawOff: 0.52, sweepRad: -1.12, roll: -0.34, scaleBoost: 1.02, durationSec: 0.24 }
          : slashKey === 'slash_03'
            ? { yOff: 1.25, yawOff: -0.12, sweepRad: 0.36, roll: Math.PI * 0.44, scaleBoost: 1.18, durationSec: 0.27 }
            : { yOff: 1.15, yawOff: -0.35, sweepRad: 0.95, roll: (Math.random() - 0.5) * 0.48, scaleBoost: 1.0, durationSec: 0.24 };

    const peakAlpha = enhanceLevel >= 6 ? 0.85 : 0.65;
    const mat = new THREE.MeshBasicMaterial({
      color: col.clone().multiplyScalar(enhanceLevel >= 6 ? 1.55 : 1.15),
      transparent: true,
      opacity: peakAlpha,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });

    const arc = new THREE.Mesh(geo, mat);
    arc.rotation.order = 'YXZ';
    arc.position.set(x, y + pose.yOff, z);
    const baseYaw = yaw + pose.yawOff;
    arc.rotation.y = baseYaw;
    arc.rotation.z = pose.roll;
    this.scene.add(arc);

    this.registerTween(
      pose.durationSec,
      (p) => {
        arc.rotation.y = baseYaw + p * pose.sweepRad;
        const sc = (0.9 + p * 0.22) * pose.scaleBoost;
        arc.scale.setScalar(sc);
        mat.opacity = Math.max(0, peakAlpha * (1 - p));
      },
      () => {
        this.scene.remove(arc);
        geo.dispose();
        mat.dispose();
      },
    );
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
      this.spawnPillarFx(ev.x, terrainY, ev.z, c, 0.75);
      this.spawnBurstParticles(ev.x, terrainY + 1.2, ev.z, c, 40);
    } else if (ev.skillId === 'blade_zhenyue_zhanhou' || ev.skillId === 'medic_lingdun') {
      this.spawnExpandingRing(
        ev.x,
        terrainY + 0.6,
        ev.z,
        sk?.aoeRadius || 6.0,
        new THREE.Color(1.0, 0.7, 0.2),
        0.42,
      );
      this.spawnBurstParticles(ev.x, terrainY + 1.0, ev.z, c, 24);
    } else if (sk && sk.aoeRadius > 0) {
      this.spawnExpandingRing(ev.x, terrainY + 0.8, ev.z, sk.aoeRadius + 0.5, c, 0.48);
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
    color: THREE.Color,
    durationSec: number,
  ): void {
    const geo = new THREE.TorusGeometry(1.0, 0.11, 8, 32);
    geo.rotateX(Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: color.clone().multiplyScalar(1.35),
      transparent: true,
      opacity: 0.85,
      toneMapped: false,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(geo, mat);
    ring.position.set(x, y, z);
    this.scene.add(ring);

    this.registerTween(
      durationSec,
      (p) => {
        const scale = 0.4 + p * maxRadius;
        ring.scale.set(scale, 1, scale);
        mat.opacity = Math.max(0, 0.85 * (1 - p));
      },
      () => {
        this.scene.remove(ring);
        geo.dispose();
        mat.dispose();
      },
    );
  }

  private spawnPillarFx(
    x: number,
    y: number,
    z: number,
    color: THREE.Color,
    durationSec: number,
  ): void {
    const geo = new THREE.CylinderGeometry(1.1, 1.1, 10, 16, 1, true);
    const mat = new THREE.MeshBasicMaterial({
      color: color.clone().multiplyScalar(1.45),
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    const cyl = new THREE.Mesh(geo, mat);
    cyl.position.set(x, y + 5, z);
    this.scene.add(cyl);

    this.registerTween(
      durationSec,
      (p) => {
        const s = 1 + p * 0.6;
        cyl.scale.set(s, 1 + p * 0.4, s);
        mat.opacity = Math.max(0, 0.65 * (1 - p));
      },
      () => {
        this.scene.remove(cyl);
        geo.dispose();
        mat.dispose();
      },
    );
  }

  private spawnBurstParticles(
    x: number,
    y: number,
    z: number,
    color: THREE.Color,
    count: number,
  ): void {
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const velocities = new Float32Array(count * 3);
    const warmGold = new THREE.Color(1, 0.96, 0.85);

    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      positions[i3] = x + (Math.random() - 0.5) * 0.8;
      positions[i3 + 1] = y - 0.2 + Math.random() * 0.7;
      positions[i3 + 2] = z + (Math.random() - 0.5) * 0.8;

      const vx = (Math.random() - 0.5) * 2;
      const vy = 0.4 + Math.random() * 1.0;
      const vz = (Math.random() - 0.5) * 2;
      const len = Math.max(0.01, Math.hypot(vx, vy, vz));
      const power = 2.5 + Math.random() * 4.0;
      velocities[i3] = (vx / len) * power;
      velocities[i3 + 1] = (vy / len) * power;
      velocities[i3 + 2] = (vz / len) * power;

      const mix = Math.random();
      const c = color.clone().lerp(warmGold, mix * 0.45);
      colors[i3] = c.r;
      colors[i3 + 1] = c.g;
      colors[i3 + 2] = c.b;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const material = new THREE.PointsMaterial({
      size: 0.36,
      map: this.particleTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      sizeAttenuation: true,
    });

    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    this.scene.add(points);

    this.bursts.push({
      points,
      geometry,
      material,
      velocities,
      age: 0,
      maxLife: 0.44,
    });
  }

  updateFrame(dt: number): void {
    if (this.disposed) return;

    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      b.age += dt;
      if (b.age >= b.maxLife) {
        this.scene.remove(b.points);
        b.geometry.dispose();
        b.material.dispose();
        this.bursts.splice(i, 1);
        continue;
      }

      const posAttr = b.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      for (let j = 0; j < arr.length; j += 3) {
        b.velocities[j + 1] -= 6.0 * dt;
        arr[j] += b.velocities[j] * dt;
        arr[j + 1] += b.velocities[j + 1] * dt;
        arr[j + 2] += b.velocities[j + 2] * dt;
      }
      posAttr.needsUpdate = true;
      b.material.opacity = Math.max(0, 0.95 * (1 - b.age / b.maxLife));
    }

    const camera = this.cameraGetter();
    const canvas = this.canvasGetter();
    if (!camera || !canvas) return;
    const width = canvas.clientWidth || window.innerWidth;
    const height = canvas.clientHeight || window.innerHeight;
    const now = performance.now();

    for (let i = this.floatPool.length - 1; i >= 0; i--) {
      const item = this.floatPool[i];
      const p = Math.min(1, (now - item.createdAt) / item.durationMs);
      if (p >= 1) {
        item.el.remove();
        this.floatPool.splice(i, 1);
        continue;
      }

      this.projScratch.set(item.x, item.y + p * 1.45, item.z);
      this.projScratch.project(camera);
      if (this.projScratch.z < -1 || this.projScratch.z > 1) {
        item.el.style.opacity = '0';
      } else {
        const sx = (this.projScratch.x * 0.5 + 0.5) * width;
        const sy = (-this.projScratch.y * 0.5 + 0.5) * height;
        const scale = item.isEmphasis && p < 0.2 ? 1.35 - (p / 0.2) * 0.35 : 1;
        item.el.style.transform = `translate3d(${sx.toFixed(0)}px, ${sy.toFixed(0)}px, 0) translate(-50%, -50%) scale(${scale.toFixed(2)})`;
        item.el.style.opacity = String(p < 0.7 ? 1 : Math.max(0, (1 - p) / 0.3));
      }
    }
  }

  dispose(): void {
    this.disposed = true;
    for (const handle of this.activeTweens) {
      gsap.killTweensOf(handle.state);
      handle.cleanup();
    }
    this.activeTweens.clear();

    for (const b of this.bursts) {
      this.scene.remove(b.points);
      b.geometry.dispose();
      b.material.dispose();
    }
    this.bursts.length = 0;

    for (const item of this.floatPool) {
      item.el.remove();
    }
    this.floatPool.length = 0;

    this.overlayContainer.remove();
    this.particleTex.dispose();
  }
}
