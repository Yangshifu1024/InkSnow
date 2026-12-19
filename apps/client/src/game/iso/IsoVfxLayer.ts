import { Container, Graphics, Sprite, Text, Texture } from 'pixi.js';
import {
  ISO_HALF_H,
  ISO_HALF_W,
  worldToIsoScreen,
  type CombatEvent,
  type Faction,
} from '@inksnow/shared';
import type { IsoSpriteRegistry, MiscAnimKey } from './IsoSpriteRegistry.js';

export function resolveQinggongPalette(faction: Faction): {
  main: number;
  light: number;
  core: number;
} {
  if (faction === 'righteous') {
    return { main: 0x38bdf8, light: 0x67e8f9, core: 0xe0f2fe };
  }
  if (faction === 'evil') {
    return { main: 0xf97316, light: 0xfb923c, core: 0xfef3c7 };
  }
  return { main: 0x5eead4, light: 0xfef08a, core: 0xf8fafc };
}

export function computeIsoAoeEllipseRadii(radiusMeters: number): {
  rx: number;
  ry: number;
} {
  const safeR = Math.max(0.5, Number.isFinite(radiusMeters) ? radiusMeters : 7.5);
  return {
    rx: safeR * Math.SQRT2 * ISO_HALF_W,
    ry: safeR * Math.SQRT2 * ISO_HALF_H,
  };
}

export interface FactionSkillPalette {
  primary: number;
  highlight: number;
  ink: number;
  rock: number;
}

export function resolveFactionSkillPalette(faction: Faction): FactionSkillPalette {
  if (faction === 'righteous') {
    return {
      primary: 0x7dd3fc,
      highlight: 0xffffff,
      ink: 0x0f2942,
      rock: 0xbae6fd,
    };
  }
  if (faction === 'evil') {
    return {
      primary: 0xff5722,
      highlight: 0xffd54f,
      ink: 0x271717,
      rock: 0xfdba74,
    };
  }
  return {
    primary: 0xf2cf82,
    highlight: 0xfff8ea,
    ink: 0x1e293b,
    rock: 0x94a3b8,
  };
}

interface PixelAnimEffect {
  sprite: Sprite;
  frames: Texture[];
  fps: number;
  life: number;
  maxLife: number;
}

interface SlashArcEffect {
  g: Graphics;
  life: number;
  maxLife: number;
  startScale: number;
  endScale: number;
}

interface FloatingNumberEffect {
  text: Text;
  life: number;
  maxLife: number;
  vy: number;
}

interface SparkParticle {
  g: Graphics;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
}

interface PortalBurstEffect {
  sprite: Sprite;
  life: number;
  maxLife: number;
}

interface FissureBranch {
  midX: number;
  midY: number;
  endX: number;
  endY: number;
}

interface HeavyCleaveEffect {
  g: Graphics;
  life: number;
  maxLife: number;
  startSx: number;
  startSy: number;
  impactX: number;
  impactZ: number;
  impactSx: number;
  impactSy: number;
  palette: FactionSkillPalette;
  impactTriggered: boolean;
  fissures: FissureBranch[];
}

interface DuanxueFissureBranch {
  midX: number;
  midY: number;
  endX: number;
  endY: number;
  forkStartX: number;
  forkStartY: number;
  forkEndX: number;
  forkEndY: number;
}

interface DuanxuePillar {
  ox: number;
  oy: number;
  height: number;
  halfW: number;
  delay: number;
}

interface DuanxueMote {
  ox: number;
  oy: number;
  vx: number;
  vy: number;
  size: number;
}

interface DuanxueLiediEffect {
  groundG: Graphics;
  airG: Graphics;
  life: number;
  maxLife: number;
  startSx: number;
  startSy: number;
  impactX: number;
  impactZ: number;
  impactSx: number;
  impactSy: number;
  rx: number;
  ry: number;
  faction: Faction;
  palette: FactionSkillPalette;
  stage1Triggered: boolean;
  stage2Triggered: boolean;
  fissures: DuanxueFissureBranch[];
  pillars: DuanxuePillar[];
  motes: DuanxueMote[];
}

interface BasicBladeSlashEffect {
  g: Graphics;
  life: number;
  maxLife: number;
  cx: number;
  cy: number;
  x0: number;
  y0: number;
  ctrlX: number;
  ctrlY: number;
  x1: number;
  y1: number;
  palette: FactionSkillPalette;
}

interface JifengSanlianEffect {
  groundG: Graphics;
  airG: Graphics;
  life: number;
  maxLife: number;
  startSx: number;
  startSy: number;
  targetX: number;
  targetZ: number;
  targetSx: number;
  targetSy: number;
  palette: FactionSkillPalette;
  hit1: boolean;
  hit2: boolean;
  hit3: boolean;
}

interface JingxueTuciEffect {
  groundG: Graphics;
  airG: Graphics;
  life: number;
  maxLife: number;
  fromSx: number;
  fromSy: number;
  toSx: number;
  toSy: number;
  impactX: number;
  impactZ: number;
  impactSx: number;
  impactSy: number;
  palette: FactionSkillPalette;
  impacted: boolean;
}

interface ZhenyueZhanhouEffect {
  groundG: Graphics;
  airG: Graphics;
  life: number;
  maxLife: number;
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  palette: FactionSkillPalette;
  roared: boolean;
}

interface MoxueXuanfengEffect {
  groundG: Graphics;
  airG: Graphics;
  life: number;
  maxLife: number;
  worldX: number;
  worldZ: number;
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  palette: FactionSkillPalette;
  tick1: boolean;
  tick2: boolean;
  petals: Array<{ angle: number; speedFrac: number; size: number }>;
}

interface MoyanFeixueBurstEffect {
  groundG: Graphics;
  airG: Graphics;
  life: number;
  maxLife: number;
  cx: number;
  cy: number;
  palette: FactionSkillPalette;
  ignited: boolean;
}

function drawLayeredQuadArc(
  g: Graphics,
  x0: number,
  y0: number,
  cx: number,
  cy: number,
  x1: number,
  y1: number,
  palette: FactionSkillPalette,
  baseWidth: number,
  alpha: number,
): void {
  g.moveTo(x0, y0)
    .quadraticCurveTo(cx, cy, x1, y1)
    .stroke({ color: palette.ink, width: baseWidth * 1.5, alpha: alpha * 0.72 });
  g.moveTo(x0, y0)
    .quadraticCurveTo(cx, cy, x1, y1)
    .stroke({ color: palette.primary, width: baseWidth, alpha });
  g.moveTo(x0, y0)
    .quadraticCurveTo(cx, cy, x1, y1)
    .stroke({ color: palette.highlight, width: Math.max(1.8, baseWidth * 0.34), alpha });
}

function drawFourPointStar(
  g: Graphics,
  cx: number,
  cy: number,
  outerR: number,
  color: number,
  alpha: number,
): void {
  if (outerR <= 0.5 || alpha <= 0.01) return;
  const inner = outerR * 0.25;
  g.poly([
    cx,
    cy - outerR,
    cx + inner,
    cy - inner,
    cx + outerR,
    cy,
    cx + inner,
    cy + inner,
    cx,
    cy + outerR,
    cx - inner,
    cy + inner,
    cx - outerR,
    cy,
    cx - inner,
    cy - inner,
  ]).fill({ color, alpha });
}

export class IsoVfxLayer {
  private slashes: SlashArcEffect[] = [];
  private texts: FloatingNumberEffect[] = [];
  private sparks: SparkParticle[] = [];
  private portals: PortalBurstEffect[] = [];
  private pixelAnims: PixelAnimEffect[] = [];
  private heavyCleaves: HeavyCleaveEffect[] = [];
  private duanxueBursts: DuanxueLiediEffect[] = [];
  private basicSlashes: BasicBladeSlashEffect[] = [];
  private jifengFlurries: JifengSanlianEffect[] = [];
  private jingxueThrusts: JingxueTuciEffect[] = [];
  private zhenyueRoars: ZhenyueZhanhouEffect[] = [];
  private moxueCyclones: MoxueXuanfengEffect[] = [];
  private moyanBursts: MoyanFeixueBurstEffect[] = [];
  private puffs: Array<{
    g: Graphics;
    layer: Container;
    vx: number;
    vy: number;
    life: number;
    maxLife: number;
    startScale: number;
    endScale: number;
    baseAlpha: number;
  }> = [];
  private afterimages: Array<{
    sprite: Sprite;
    life: number;
    maxLife: number;
    startAlpha: number;
  }> = [];
  private basicSlashCombo = 0;
  private shakeStrength = 0;

  constructor(
    private readonly vfxLayer: Container,
    private readonly registry?: IsoSpriteRegistry,
    private readonly groundVfxLayer: Container = vfxLayer,
  ) {}

  spawnReturnPortalBurst(x: number, z: number): void {
    const scr = worldToIsoScreen(x, z);
    const anim = this.registry?.getMiscAnim('gowaypoint');
    if (anim && anim.frames.length > 0) {
      const sprite = new Sprite(anim.frames[0]!);
      sprite.anchor.set(anim.meta.anchorX, anim.meta.anchorY);
      sprite.position.set(scr.sx, scr.sy);
      sprite.scale.set(0.72 * (128 / Math.max(1, anim.meta.frameWidth)));
      this.vfxLayer.addChild(sprite);
      this.portals.push({ sprite, life: 0, maxLife: 0.9 });
    }
    this.spawnHitSparks(x, z, 0x38bdf8, 12);
  }

  spawnMonsterDespawnPuff(x: number, z: number, scale = 1, isBoss = false): void {
    const scr = worldToIsoScreen(x, z);
    const colors = isBoss
      ? [0xf6dfad, 0xf3efe4, 0xd8e2d5, 0xa8b8b0]
      : [0xf3efe4, 0xd8e2d5, 0xa8b8b0];
    const count = isBoss ? 10 : 7;
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.45;
      const dist = (6 + Math.random() * 14) * scale;
      const radius = (isBoss ? 11 : 8) * scale + Math.random() * 6 * scale;
      const color = colors[i % colors.length]!;
      const g = new Graphics();
      g.circle(0, 0, radius).fill({ color });
      g.position.set(
        scr.sx + Math.cos(angle) * dist,
        scr.sy - 14 * scale + Math.sin(angle) * dist * 0.45,
      );
      this.vfxLayer.addChild(g);
      this.puffs.push({
        g,
        layer: this.vfxLayer,
        vx: (Math.random() - 0.5) * 48,
        vy: -(26 + Math.random() * 26),
        life: 0,
        maxLife: 0.55 + Math.random() * 0.2,
        startScale: 0.55,
        endScale: 1.45,
        baseAlpha: isBoss ? 0.68 : 0.58,
      });
    }
  }

  spawnMonsterRespawnEffect(x: number, z: number, scale = 1, isBoss = false): void {
    const scr = worldToIsoScreen(x, z);
    const ring = new Graphics();
    ring.ellipse(0, 0, 24 * scale, 12 * scale).stroke({
      color: isBoss ? 0xfbbf24 : 0xd9f2e6,
      width: isBoss ? 2.8 : 2,
      alpha: 0.75,
    });
    ring.position.set(scr.sx, scr.sy);
    this.groundVfxLayer.addChild(ring);
    this.puffs.push({
      g: ring,
      layer: this.groundVfxLayer,
      vx: 0,
      vy: 0,
      life: 0,
      maxLife: 0.45,
      startScale: 0.45,
      endScale: 1.35,
      baseAlpha: 0.85,
    });

    const colors = isBoss ? [0xfde68a, 0xf4f1e6, 0xccecd8] : [0xf4f1e6, 0xccecd8];
    const count = isBoss ? 8 : 5;
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
      const dist = (8 + Math.random() * 12) * scale;
      const radius = (isBoss ? 9 : 6.5) * scale + Math.random() * 4.5 * scale;
      const g = new Graphics();
      g.circle(0, 0, radius).fill({ color: colors[i % colors.length]! });
      g.position.set(
        scr.sx + Math.cos(angle) * dist,
        scr.sy - 6 * scale + Math.sin(angle) * dist * 0.35,
      );
      this.vfxLayer.addChild(g);
      this.puffs.push({
        g,
        layer: this.vfxLayer,
        vx: Math.cos(angle) * 14,
        vy: -(18 + Math.random() * 22),
        life: 0,
        maxLife: 0.42 + Math.random() * 0.13,
        startScale: 0.5,
        endScale: 1.28,
        baseAlpha: isBoss ? 0.62 : 0.5,
      });
    }
  }

  spawnQinggongBurst(x: number, z: number, faction: Faction = 'none'): void {
    const scr = worldToIsoScreen(x, z);
    const palette = resolveQinggongPalette(faction);

    const innerRing = new Graphics();
    innerRing
      .ellipse(0, 0, 16, 7.5)
      .stroke({ color: palette.core, width: 2.2, alpha: 0.9 });
    innerRing.position.set(scr.sx, scr.sy);
    this.groundVfxLayer.addChild(innerRing);
    this.puffs.push({
      g: innerRing,
      layer: this.groundVfxLayer,
      vx: 0,
      vy: 0,
      life: 0,
      maxLife: 0.42,
      startScale: 0.55,
      endScale: 1.7,
      baseAlpha: 0.9,
    });

    const outerRing = new Graphics();
    outerRing
      .ellipse(0, 0, 24, 11)
      .stroke({ color: palette.light, width: 2.4, alpha: 0.85 });
    outerRing.position.set(scr.sx, scr.sy);
    this.groundVfxLayer.addChild(outerRing);
    this.puffs.push({
      g: outerRing,
      layer: this.groundVfxLayer,
      vx: 0,
      vy: 0,
      life: 0,
      maxLife: 0.55,
      startScale: 0.5,
      endScale: 1.95,
      baseAlpha: 0.82,
    });

    const colors = [palette.core, palette.light, palette.main];
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
      const dist = 10 + Math.random() * 14;
      const g = new Graphics();
      g.poly([0, -4.5, 3, 0, 0, 4.5, -3, 0]).fill({
        color: colors[i % colors.length]!,
      });
      g.position.set(scr.sx + Math.cos(a) * dist, scr.sy - 8 + Math.sin(a) * dist * 0.4);
      this.vfxLayer.addChild(g);
      this.puffs.push({
        g,
        layer: this.vfxLayer,
        vx: Math.cos(a) * 28,
        vy: -(42 + Math.random() * 34),
        life: 0,
        maxLife: 0.45 + Math.random() * 0.2,
        startScale: 0.9,
        endScale: 0.35,
        baseAlpha: 0.88,
      });
    }
  }

  spawnQinggongStepTrail(params: {
    x: number;
    z: number;
    yaw: number;
    faction: Faction;
    terrainLiftPx?: number;
    texture?: Texture | null;
    scaleX?: number;
    scaleY?: number;
    anchorX?: number;
    anchorY?: number;
    liftY?: number;
  }): void {
    const scr = worldToIsoScreen(params.x, params.z);
    const lift = params.terrainLiftPx ?? 0;
    const palette = resolveQinggongPalette(params.faction);

    if (params.texture && params.texture !== Texture.EMPTY) {
      const ghost = new Sprite(params.texture);
      ghost.anchor.set(params.anchorX ?? 0.5, params.anchorY ?? 0.84);
      ghost.scale.set(params.scaleX ?? 1, params.scaleY ?? 1);
      ghost.position.set(scr.sx, scr.sy - lift - (params.liftY ?? 0));
      ghost.tint = palette.light;
      ghost.alpha = 0.38;
      this.groundVfxLayer.addChild(ghost);
      this.afterimages.push({
        sprite: ghost,
        life: 0,
        maxLife: 0.28,
        startAlpha: 0.38,
      });
    }

    const fwd = worldToIsoScreen(Math.sin(params.yaw), Math.cos(params.yaw));
    const fl = Math.hypot(fwd.sx, fwd.sy) || 1;
    const bx = -fwd.sx / fl;
    const by = -fwd.sy / fl;

    const arc = new Graphics();
    arc
      .ellipse(0, 0, 14, 6.5)
      .stroke({ color: palette.light, width: 1.5, alpha: 0.55 });
    arc.position.set(scr.sx + bx * 4, scr.sy - lift + by * 2);
    this.groundVfxLayer.addChild(arc);
    this.puffs.push({
      g: arc,
      layer: this.groundVfxLayer,
      vx: bx * 12,
      vy: by * 8,
      life: 0,
      maxLife: 0.38,
      startScale: 0.75,
      endScale: 1.4,
      baseAlpha: 0.55,
    });

    const colors = [palette.core, palette.light];
    for (let i = 0; i < 3; i++) {
      const g = new Graphics();
      g.poly([0, -3.6, 2.4, 0, 0, 3.6, -2.4, 0]).fill({
        color: colors[i % colors.length]!,
      });
      g.position.set(
        scr.sx + (Math.random() - 0.5) * 18,
        scr.sy - lift - 8 - Math.random() * 22,
      );
      this.vfxLayer.addChild(g);
      this.puffs.push({
        g,
        layer: this.vfxLayer,
        vx: bx * (18 + Math.random() * 14) + (Math.random() - 0.5) * 12,
        vy: by * 10 - (14 + Math.random() * 16),
        life: 0,
        maxLife: 0.38 + Math.random() * 0.14,
        startScale: 0.85,
        endScale: 0.25,
        baseAlpha: 0.78,
      });
    }
  }

  getCameraShakeOffset(): { x: number; y: number } {
    if (this.shakeStrength <= 0.1) return { x: 0, y: 0 };
    return {
      x: (Math.random() - 0.5) * this.shakeStrength,
      y: (Math.random() - 0.5) * this.shakeStrength,
    };
  }

  private spawnPixelSlashAnim(
    animKey: MiscAnimKey,
    sx: number,
    sy: number,
    scaleX: number,
    scaleY: number,
    rotation = 0,
    tint = 0xffffff,
  ): boolean {
    const anim = this.registry?.getMiscAnim(animKey);
    if (!anim || anim.frames.length === 0) return false;
    const sprite = new Sprite(anim.frames[0]!);
    sprite.anchor.set(anim.meta.anchorX, anim.meta.anchorY);
    sprite.position.set(sx, sy);
    const resScale = 80 / Math.max(1, anim.meta.frameWidth);
    sprite.scale.set(scaleX * resScale, scaleY * resScale);
    sprite.rotation = rotation;
    sprite.tint = tint;
    this.vfxLayer.addChild(sprite);
    const fps = Math.max(12, anim.meta.fps);
    this.pixelAnims.push({
      sprite,
      frames: anim.frames,
      fps,
      life: 0,
      maxLife: anim.frames.length / fps,
    });
    return true;
  }

  spawnSlashArc(
    x: number,
    z: number,
    yaw: number,
    faction: Faction = 'none',
    isAoe = false,
  ): void {
    const scr = worldToIsoScreen(x, z);
    const variant = faction === 'righteous' ? 'frost' : 'ember';
    const tint = faction === 'none' ? 0xffe4a0 : 0xffffff;
    const animKey: MiscAnimKey = isAoe
      ? `slash_sweep_${variant}`
      : `slash_arc_${variant}`;
    if (isAoe) {
      if (this.spawnPixelSlashAnim(animKey, scr.sx, scr.sy - 14, 2.2, 2.2, 0, tint)) {
        return;
      }
    } else {
      const fwd = worldToIsoScreen(Math.sin(yaw) * 1.4, Math.cos(yaw) * 1.4);
      const facingLeft = fwd.sx < 0;
      const offsetX = facingLeft ? -18 : 18;
      const offsetY = -28 + (fwd.sy >= 0 ? 4 : -4);
      if (
        this.spawnPixelSlashAnim(
          animKey,
          scr.sx + offsetX,
          scr.sy + offsetY,
          facingLeft ? -1.45 : 1.45,
          1.45,
          0,
          tint,
        )
      ) {
        return;
      }
    }

    const color =
      faction === 'evil' ? 0xf43f5e : faction === 'righteous' ? 0x38bdf8 : 0xfbbf24;
    const g = new Graphics();
    g.position.set(scr.sx, scr.sy - 26);

    if (isAoe) {
      g.ellipse(0, 18, 64, 32).stroke({ color, width: 4.5, alpha: 0.92 });
      g.ellipse(0, 18, 46, 23).fill({ color, alpha: 0.18 });
    } else {
      // Orient crescent in isometric space along yaw
      const fwd = worldToIsoScreen(Math.sin(yaw) * 1.4, Math.cos(yaw) * 1.4);
      const angle = Math.atan2(fwd.sy, fwd.sx);
      g.arc(0, 0, 44, angle - 0.95, angle + 0.95).stroke({
        color,
        width: 7,
        alpha: 0.95,
      });
      g.arc(0, 0, 34, angle - 0.85, angle + 0.85).stroke({
        color: 0xffffff,
        width: 2.5,
        alpha: 0.85,
      });
    }

    this.vfxLayer.addChild(g);
    this.slashes.push({
      g,
      life: 0,
      maxLife: isAoe ? 0.42 : 0.28,
      startScale: 0.78,
      endScale: isAoe ? 1.35 : 1.18,
    });
  }

  spawnHeavyOverheadCleave(
    x: number,
    z: number,
    yaw: number,
    faction: Faction = 'none',
    targetX?: number,
    targetZ?: number,
  ): void {
    const startScr = worldToIsoScreen(x, z);
    const impactX = targetX !== undefined ? targetX : x + Math.sin(yaw) * 2.2;
    const impactZ = targetZ !== undefined ? targetZ : z + Math.cos(yaw) * 2.2;
    const impactScr = worldToIsoScreen(impactX, impactZ);
    const palette = resolveFactionSkillPalette(faction);
    const cleaveKey: MiscAnimKey =
      faction === 'righteous' ? 'slash_cleave_frost' : 'slash_cleave_ember';
    const cleaveTint = faction === 'none' ? 0xffe4a0 : 0xffffff;
    const cleaveFacingLeft = impactScr.sx < startScr.sx;
    this.spawnPixelSlashAnim(
      cleaveKey,
      impactScr.sx,
      impactScr.sy - 10,
      cleaveFacingLeft ? -1.75 : 1.75,
      1.75,
      0,
      cleaveTint,
    );

    const fissures: FissureBranch[] = [];
    for (let i = 0; i < 5; i++) {
      const angle = (i / 5) * Math.PI * 2 + (Math.random() - 0.5) * 0.45;
      const len = 26 + Math.random() * 18;
      const jitter = (Math.random() - 0.5) * 0.4;
      fissures.push({
        midX: Math.cos(angle + jitter) * (len * 0.52),
        midY: Math.sin(angle + jitter) * (len * 0.52) * 0.5,
        endX: Math.cos(angle) * len,
        endY: Math.sin(angle) * len * 0.5,
      });
    }

    const g = new Graphics();
    this.vfxLayer.addChild(g);
    this.heavyCleaves.push({
      g,
      life: 0,
      maxLife: 0.56,
      startSx: startScr.sx,
      startSy: startScr.sy,
      impactX,
      impactZ,
      impactSx: impactScr.sx,
      impactSy: impactScr.sy,
      palette,
      impactTriggered: false,
      fissures,
    });
  }

  spawnDuanxueLiediAoe(
    x: number,
    z: number,
    yaw: number,
    faction: Faction = 'none',
    targetX?: number,
    targetZ?: number,
    radiusMeters = 7.5,
  ): void {
    const startScr = worldToIsoScreen(x, z);
    const impactX = targetX !== undefined ? targetX : x + Math.sin(yaw) * 2.6;
    const impactZ = targetZ !== undefined ? targetZ : z + Math.cos(yaw) * 2.6;
    const impactScr = worldToIsoScreen(impactX, impactZ);
    const { rx, ry } = computeIsoAoeEllipseRadii(radiusMeters);
    const palette = resolveFactionSkillPalette(faction);

    const fissures: DuanxueFissureBranch[] = [];
    const fissureCount = 10;
    for (let i = 0; i < fissureCount; i++) {
      const angle = (i / fissureCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.28;
      const reach = 0.6 + Math.random() * 0.36;
      const midFrac = 0.44 + Math.random() * 0.14;
      const jitter = (Math.random() - 0.5) * 0.32;
      const forkAngle = angle + (i % 2 === 0 ? 0.38 : -0.38) + (Math.random() - 0.5) * 0.18;
      const forkReach = reach * (0.78 + Math.random() * 0.16);
      const forkStartX = Math.cos(angle + jitter) * rx * midFrac;
      const forkStartY = Math.sin(angle + jitter) * ry * midFrac;
      fissures.push({
        midX: forkStartX,
        midY: forkStartY,
        endX: Math.cos(angle) * rx * reach,
        endY: Math.sin(angle) * ry * reach,
        forkStartX,
        forkStartY,
        forkEndX: Math.cos(forkAngle) * rx * forkReach,
        forkEndY: Math.sin(forkAngle) * ry * forkReach,
      });
    }

    const pillars: DuanxuePillar[] = [];
    const pillarCount = 12;
    for (let i = 0; i < pillarCount; i++) {
      const angle = (i / pillarCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.24;
      const radialFrac = 0.26 + ((i % 3) * 0.22 + Math.random() * 0.18);
      pillars.push({
        ox: Math.cos(angle) * rx * radialFrac,
        oy: Math.sin(angle) * ry * radialFrac,
        height: 36 + Math.random() * 32,
        halfW: 6 + Math.random() * 5.5,
        delay: (i % 4) * 0.015,
      });
    }

    const motes: DuanxueMote[] = [];
    for (let i = 0; i < 18; i++) {
      const angle = Math.random() * Math.PI * 2;
      const distFrac = 0.18 + Math.random() * 0.72;
      motes.push({
        ox: Math.cos(angle) * rx * distFrac,
        oy: Math.sin(angle) * ry * distFrac - Math.random() * 14,
        vx: (Math.random() - 0.5) * 28,
        vy: -(28 + Math.random() * 44),
        size: 2.2 + Math.random() * 2.4,
      });
    }

    const groundG = new Graphics();
    const airG = new Graphics();
    this.groundVfxLayer.addChild(groundG);
    this.vfxLayer.addChild(airG);

    this.duanxueBursts.push({
      groundG,
      airG,
      life: 0,
      maxLife: 1.12,
      startSx: startScr.sx,
      startSy: startScr.sy,
      impactX,
      impactZ,
      impactSx: impactScr.sx,
      impactSy: impactScr.sy,
      rx,
      ry,
      faction,
      palette,
      stage1Triggered: false,
      stage2Triggered: false,
      fissures,
      pillars,
      motes,
    });
  }

  spawnBasicBladeSlash(
    x: number,
    z: number,
    yaw: number,
    faction: Faction = 'none',
    targetX?: number,
    targetZ?: number,
  ): void {
    const startScr = worldToIsoScreen(x, z);
    const hitX = targetX !== undefined ? targetX : x + Math.sin(yaw) * 2.0;
    const hitZ = targetZ !== undefined ? targetZ : z + Math.cos(yaw) * 2.0;
    const hitScr = worldToIsoScreen(hitX, hitZ);
    const palette = resolveFactionSkillPalette(faction);

    const cx = (startScr.sx + hitScr.sx) * 0.5;
    const cy = (startScr.sy + hitScr.sy) * 0.5 - 32;
    const dirSign = hitScr.sx >= startScr.sx ? 1 : -1;
    const step = this.basicSlashCombo % 3;
    this.basicSlashCombo = (this.basicSlashCombo + 1) % 3;

    let x0: number;
    let y0: number;
    let ctrlX: number;
    let ctrlY: number;
    let x1: number;
    let y1: number;
    if (step === 0) {
      x0 = cx - 26 * dirSign;
      y0 = cy - 30;
      ctrlX = cx + 22 * dirSign;
      ctrlY = cy - 12;
      x1 = cx + 28 * dirSign;
      y1 = cy + 20;
    } else if (step === 1) {
      x0 = cx - 24 * dirSign;
      y0 = cy + 22;
      ctrlX = cx + 24 * dirSign;
      ctrlY = cy + 6;
      x1 = cx + 26 * dirSign;
      y1 = cy - 28;
    } else {
      x0 = cx - 34 * dirSign;
      y0 = cy - 4;
      ctrlX = cx + 6 * dirSign;
      ctrlY = cy - 24;
      x1 = cx + 36 * dirSign;
      y1 = cy + 8;
    }

    const g = new Graphics();
    this.vfxLayer.addChild(g);
    this.basicSlashes.push({
      g,
      life: 0,
      maxLife: 0.26,
      cx,
      cy,
      x0,
      y0,
      ctrlX,
      ctrlY,
      x1,
      y1,
      palette,
    });
  }

  spawnJifengSanlian(
    x: number,
    z: number,
    yaw: number,
    faction: Faction = 'none',
    targetX?: number,
    targetZ?: number,
  ): void {
    const startScr = worldToIsoScreen(x, z);
    const tx = targetX !== undefined ? targetX : x + Math.sin(yaw) * 2.2;
    const tz = targetZ !== undefined ? targetZ : z + Math.cos(yaw) * 2.2;
    const tScr = worldToIsoScreen(tx, tz);
    const palette = resolveFactionSkillPalette(faction);

    const groundG = new Graphics();
    const airG = new Graphics();
    this.groundVfxLayer.addChild(groundG);
    this.vfxLayer.addChild(airG);

    this.jifengFlurries.push({
      groundG,
      airG,
      life: 0,
      maxLife: 0.56,
      startSx: startScr.sx,
      startSy: startScr.sy,
      targetX: tx,
      targetZ: tz,
      targetSx: tScr.sx,
      targetSy: tScr.sy,
      palette,
      hit1: false,
      hit2: false,
      hit3: false,
    });
  }

  spawnJingxueTuci(
    x: number,
    z: number,
    yaw: number,
    faction: Faction = 'none',
    originX?: number,
    originZ?: number,
    targetX?: number,
    targetZ?: number,
  ): void {
    const fromX = originX !== undefined ? originX : x - Math.sin(yaw) * 4.2;
    const fromZ = originZ !== undefined ? originZ : z - Math.cos(yaw) * 4.2;
    const impactX = targetX !== undefined ? targetX : x + Math.sin(yaw) * 1.8;
    const impactZ = targetZ !== undefined ? targetZ : z + Math.cos(yaw) * 1.8;

    const fromScr = worldToIsoScreen(fromX, fromZ);
    const toScr = worldToIsoScreen(x, z);
    const impactScr = worldToIsoScreen(impactX, impactZ);
    const palette = resolveFactionSkillPalette(faction);

    const groundG = new Graphics();
    const airG = new Graphics();
    this.groundVfxLayer.addChild(groundG);
    this.vfxLayer.addChild(airG);

    this.jingxueThrusts.push({
      groundG,
      airG,
      life: 0,
      maxLife: 0.58,
      fromSx: fromScr.sx,
      fromSy: fromScr.sy,
      toSx: toScr.sx,
      toSy: toScr.sy,
      impactX,
      impactZ,
      impactSx: impactScr.sx,
      impactSy: impactScr.sy,
      palette,
      impacted: false,
    });
  }

  spawnZhenyueZhanhou(
    x: number,
    z: number,
    faction: Faction = 'none',
    radiusMeters = 6.0,
  ): void {
    const scr = worldToIsoScreen(x, z);
    const { rx, ry } = computeIsoAoeEllipseRadii(radiusMeters);
    const palette = resolveFactionSkillPalette(faction);

    const groundG = new Graphics();
    const airG = new Graphics();
    this.groundVfxLayer.addChild(groundG);
    this.vfxLayer.addChild(airG);

    this.zhenyueRoars.push({
      groundG,
      airG,
      life: 0,
      maxLife: 0.84,
      cx: scr.sx,
      cy: scr.sy,
      rx,
      ry,
      palette,
      roared: false,
    });
    this.spawnHitSparks(x, z, palette.primary, 10);
  }

  spawnMoxueXuanfeng(
    x: number,
    z: number,
    faction: Faction = 'none',
    radiusMeters = 5.5,
  ): void {
    const scr = worldToIsoScreen(x, z);
    const { rx, ry } = computeIsoAoeEllipseRadii(radiusMeters);
    const palette = resolveFactionSkillPalette(faction);

    const petals: Array<{ angle: number; speedFrac: number; size: number }> = [];
    for (let i = 0; i < 20; i++) {
      petals.push({
        angle: (i / 20) * Math.PI * 2 + (Math.random() - 0.5) * 0.25,
        speedFrac: 0.55 + Math.random() * 0.5,
        size: 2.2 + Math.random() * 2.2,
      });
    }

    const groundG = new Graphics();
    const airG = new Graphics();
    this.groundVfxLayer.addChild(groundG);
    this.vfxLayer.addChild(airG);

    this.moxueCyclones.push({
      groundG,
      airG,
      life: 0,
      maxLife: 0.74,
      worldX: x,
      worldZ: z,
      cx: scr.sx,
      cy: scr.sy,
      rx,
      ry,
      palette,
      tick1: false,
      tick2: false,
      petals,
    });
  }

  spawnMoyanFeixueBurst(
    x: number,
    z: number,
    faction: Faction = 'none',
  ): void {
    const scr = worldToIsoScreen(x, z);
    const palette = resolveFactionSkillPalette(faction);

    const groundG = new Graphics();
    const airG = new Graphics();
    this.groundVfxLayer.addChild(groundG);
    this.vfxLayer.addChild(airG);

    this.moyanBursts.push({
      groundG,
      airG,
      life: 0,
      maxLife: 0.88,
      cx: scr.sx,
      cy: scr.sy,
      palette,
      ignited: false,
    });
    this.spawnHitSparks(x, z, palette.highlight, 18);
  }

  spawnHitSparks(x: number, z: number, color: number, count = 8): void {
    const scr = worldToIsoScreen(x, z);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.5;
      const spd = 70 + Math.random() * 90;
      const g = new Graphics();
      g.circle(0, 0, 3.2).fill({ color });
      g.position.set(scr.sx, scr.sy - 32);
      this.vfxLayer.addChild(g);
      this.sparks.push({
        g,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd * 0.65 - 35,
        life: 0,
        maxLife: 0.35 + Math.random() * 0.15,
      });
    }
  }

  spawnFloatingText(
    x: number,
    z: number,
    label: string,
    color: number,
    fontSize = 15,
  ): void {
    const scr = worldToIsoScreen(x, z);
    const text = new Text({
      text: label,
      style: {
        fontFamily: '"Microsoft YaHei", sans-serif',
        fontSize,
        fontWeight: 'bold',
        fill: color,
        stroke: { color: 0x0b1014, width: 3.5 },
      },
    });
    text.anchor.set(0.5, 1);
    text.position.set(scr.sx + (Math.random() - 0.5) * 18, scr.sy - 68);
    this.vfxLayer.addChild(text);
    this.texts.push({ text, life: 0, maxLife: 0.95, vy: -46 });
  }

  handleCombatEvent(
    ev: CombatEvent,
    pos: {
      x: number;
      z: number;
      yaw?: number;
      faction?: Faction;
      targetX?: number;
      targetZ?: number;
    },
  ): void {
    if (ev.kind === 'skill') {
      const sid = ev.skillId ?? '';
      if (sid === 'blade_putong_zhanji') {
        this.spawnBasicBladeSlash(
          pos.x,
          pos.z,
          pos.yaw ?? 0,
          pos.faction ?? 'none',
          pos.targetX,
          pos.targetZ,
        );
        return;
      }
      if (sid === 'blade_duanshan_zhongpi') {
        this.spawnHeavyOverheadCleave(
          pos.x,
          pos.z,
          pos.yaw ?? 0,
          pos.faction ?? 'none',
          pos.targetX,
          pos.targetZ,
        );
        return;
      }
      if (sid === 'blade_jifeng_sanlianzhan') {
        this.spawnJifengSanlian(
          pos.x,
          pos.z,
          pos.yaw ?? 0,
          pos.faction ?? 'none',
          pos.targetX,
          pos.targetZ,
        );
        return;
      }
      if (sid === 'blade_jingxue_tucizhan') {
        this.spawnJingxueTuci(
          pos.x,
          pos.z,
          pos.yaw ?? 0,
          pos.faction ?? 'none',
          ev.originX,
          ev.originZ,
          pos.targetX,
          pos.targetZ,
        );
        return;
      }
      if (sid === 'blade_zhenyue_zhanhou') {
        this.spawnZhenyueZhanhou(
          pos.x,
          pos.z,
          pos.faction ?? 'none',
          ev.radius ?? 6.0,
        );
        return;
      }
      if (sid === 'blade_moxue_xuanfengzhan') {
        this.spawnMoxueXuanfeng(
          pos.x,
          pos.z,
          pos.faction ?? 'none',
          ev.radius ?? 5.5,
        );
        return;
      }
      if (sid === 'blade_duanxue_liedizhan') {
        this.spawnDuanxueLiediAoe(
          pos.x,
          pos.z,
          pos.yaw ?? 0,
          pos.faction ?? 'none',
          pos.targetX,
          pos.targetZ,
          ev.radius ?? 7.5,
        );
        return;
      }
      if (sid === 'blade_moyan_feixue') {
        this.spawnMoyanFeixueBurst(pos.x, pos.z, pos.faction ?? 'none');
        return;
      }
      const isAoe = sid.includes('xuanfeng') || sid.includes('kuanglan') || sid.includes('jueying');
      this.spawnSlashArc(pos.x, pos.z, pos.yaw ?? 0, pos.faction ?? 'none', isAoe);
    } else if (ev.kind === 'damage') {
      const dmg = ev.amount ?? 0;
      const crit = Boolean(ev.isCrit);
      this.spawnHitSparks(pos.x, pos.z, crit ? 0xfbbf24 : 0xf87171, crit ? 12 : 6);
      this.spawnFloatingText(
        pos.x,
        pos.z,
        crit ? `暴击 -${dmg}` : `-${dmg}`,
        crit ? 0xfde047 : 0xffffff,
        crit ? 19 : 14,
      );
      if (crit) {
        this.shakeStrength = Math.max(this.shakeStrength, 5);
      }
    } else if (ev.kind === 'heal') {
      const amt = ev.amount ?? 0;
      this.spawnHitSparks(pos.x, pos.z, 0x4ade80, 8);
      this.spawnFloatingText(pos.x, pos.z, `+${amt}`, 0x86efac, 15);
    } else if (ev.kind === 'levelup') {
      this.spawnSlashArc(pos.x, pos.z, 0, 'none', true);
      this.spawnHitSparks(pos.x, pos.z, 0xfde047, 16);
      this.spawnFloatingText(pos.x, pos.z, '境界突破！', 0xfef08a, 20);
    }
  }

  update(dt: number): void {
    this.shakeStrength = Math.max(0, this.shakeStrength - dt * 24);

    for (let i = this.slashes.length - 1; i >= 0; i--) {
      const s = this.slashes[i]!;
      s.life += dt;
      const t = s.life / s.maxLife;
      if (t >= 1) {
        this.vfxLayer.removeChild(s.g);
        s.g.destroy();
        this.slashes.splice(i, 1);
      } else {
        s.g.scale.set(s.startScale + (s.endScale - s.startScale) * t);
        s.g.alpha = 1 - t;
      }
    }

    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const p = this.sparks[i]!;
      p.life += dt;
      const t = p.life / p.maxLife;
      if (t >= 1) {
        this.vfxLayer.removeChild(p.g);
        p.g.destroy();
        this.sparks.splice(i, 1);
      } else {
        p.g.position.x += p.vx * dt;
        p.g.position.y += p.vy * dt;
        p.vy += 180 * dt;
        p.g.alpha = 1 - t;
      }
    }

    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const pf = this.puffs[i]!;
      pf.life += dt;
      const t = pf.life / pf.maxLife;
      if (t >= 1) {
        pf.layer.removeChild(pf.g);
        pf.g.destroy();
        this.puffs.splice(i, 1);
      } else {
        pf.g.position.x += pf.vx * dt;
        pf.g.position.y += pf.vy * dt;
        pf.g.scale.set(pf.startScale + (pf.endScale - pf.startScale) * t);
        pf.g.alpha = pf.baseAlpha * (1 - t);
      }
    }

    for (let i = this.afterimages.length - 1; i >= 0; i--) {
      const ai = this.afterimages[i]!;
      ai.life += dt;
      const t = ai.life / ai.maxLife;
      if (t >= 1) {
        this.groundVfxLayer.removeChild(ai.sprite);
        ai.sprite.destroy({ texture: false });
        this.afterimages.splice(i, 1);
      } else {
        ai.sprite.alpha = ai.startAlpha * (1 - t);
      }
    }

    for (let i = this.texts.length - 1; i >= 0; i--) {
      const f = this.texts[i]!;
      f.life += dt;
      const t = f.life / f.maxLife;
      if (t >= 1) {
        this.vfxLayer.removeChild(f.text);
        f.text.destroy();
        this.texts.splice(i, 1);
      } else {
        f.text.position.y += f.vy * dt;
        f.vy *= 0.96;
        f.text.alpha = t > 0.6 ? (1 - t) / 0.4 : 1;
      }
    }

    const portalAnim = this.registry?.getMiscAnim('gowaypoint');
    for (let i = this.portals.length - 1; i >= 0; i--) {
      const p = this.portals[i]!;
      p.life += dt;
      const t = p.life / p.maxLife;
      if (t >= 1) {
        this.vfxLayer.removeChild(p.sprite);
        p.sprite.destroy();
        this.portals.splice(i, 1);
      } else {
        if (portalAnim && portalAnim.frames.length > 0) {
          const idx = Math.floor(p.life * 10) % portalAnim.frames.length;
          p.sprite.texture = portalAnim.frames[idx]!;
        }
        const portalResScale = 128 / Math.max(1, portalAnim?.meta.frameWidth ?? 128);
        p.sprite.scale.set((0.72 + t * 0.28) * portalResScale);
        p.sprite.alpha = t > 0.45 ? Math.max(0, (1 - t) / 0.55) : 0.95;
      }
    }

    for (let i = this.pixelAnims.length - 1; i >= 0; i--) {
      const pa = this.pixelAnims[i]!;
      pa.life += dt;
      if (pa.life >= pa.maxLife) {
        this.vfxLayer.removeChild(pa.sprite);
        pa.sprite.destroy();
        this.pixelAnims.splice(i, 1);
      } else {
        const idx = Math.min(
          pa.frames.length - 1,
          Math.floor(pa.life * pa.fps),
        );
        pa.sprite.texture = pa.frames[idx]!;
      }
    }

    for (let i = this.heavyCleaves.length - 1; i >= 0; i--) {
      const hc = this.heavyCleaves[i]!;
      hc.life += dt;
      const t = hc.life / hc.maxLife;
      if (t >= 1) {
        this.vfxLayer.removeChild(hc.g);
        hc.g.destroy();
        this.heavyCleaves.splice(i, 1);
        continue;
      }

      const g = hc.g;
      g.clear();
      const { palette } = hc;

      // Phase 1 (0 - 0.10s): Anticipation glint & contracting gather ring
      if (hc.life < 0.11) {
        const p1 = hc.life / 0.11;
        const ringR = 30 - 16 * p1;
        g.ellipse(hc.startSx, hc.startSy, ringR, ringR * 0.48).stroke({
          color: palette.primary,
          width: 2.2,
          alpha: 0.9 * (1 - p1 * 0.35),
        });
        const glintX = hc.startSx;
        const glintY = hc.startSy - 68;
        const starR = 11 * Math.sin(p1 * Math.PI);
        if (starR > 0.5) {
          g.poly([
            glintX,
            glintY - starR,
            glintX + starR * 0.25,
            glintY - starR * 0.25,
            glintX + starR,
            glintY,
            glintX + starR * 0.25,
            glintY + starR * 0.25,
            glintX,
            glintY + starR,
            glintX - starR * 0.25,
            glintY + starR * 0.25,
            glintX - starR,
            glintY,
            glintX - starR * 0.25,
            glintY - starR * 0.25,
          ]).fill({ color: palette.highlight, alpha: 0.95 });
        }
      }

      // Phase 2 (0.09 - 0.26s): Overhead vertical cleave arc + wind slash streak
      if (hc.life >= 0.09 && hc.life <= 0.28) {
        const p2 = (hc.life - 0.09) / 0.19;
        const alpha = p2 < 0.65 ? 0.96 : 0.96 * (1 - (p2 - 0.65) / 0.35);
        const topX = hc.startSx;
        const topY = hc.startSy - 86;
        const ctrlX = (topX + hc.impactSx) * 0.5 + (hc.impactSx >= topX ? 30 : -30);
        const ctrlY = Math.min(topY, hc.impactSy) - 24;

        // Ground-skimming wind streak
        g.moveTo(hc.startSx, hc.startSy - 10)
          .lineTo(hc.impactSx, hc.impactSy - 2)
          .stroke({ color: palette.primary, width: 6 * (1 - p2 * 0.4), alpha: alpha * 0.55 });

        // Ink wash outer trail
        g.moveTo(topX, topY)
          .quadraticCurveTo(ctrlX + 4, ctrlY - 4, hc.impactSx, hc.impactSy)
          .stroke({ color: palette.ink, width: 15 * (1 - p2 * 0.25), alpha: alpha * 0.72 });

        // Primary faction blade arc
        g.moveTo(topX, topY)
          .quadraticCurveTo(ctrlX, ctrlY, hc.impactSx, hc.impactSy)
          .stroke({ color: palette.primary, width: 10 * (1 - p2 * 0.25), alpha });

        // White-gold razor core
        g.moveTo(topX, topY)
          .quadraticCurveTo(ctrlX - 2, ctrlY + 2, hc.impactSx, hc.impactSy)
          .stroke({ color: palette.highlight, width: 3.6, alpha });
      }

      // Phase 3 (0.18 - 0.56s): Ground impact fissure, shockwave & stone chips
      if (hc.life >= 0.18) {
        if (!hc.impactTriggered) {
          hc.impactTriggered = true;
          this.shakeStrength = Math.max(this.shakeStrength, 4.8);
          this.spawnHitSparks(hc.impactX, hc.impactZ, palette.primary, 7);
          this.spawnHitSparks(hc.impactX, hc.impactZ, palette.rock, 5);
        }

        const p3 = (hc.life - 0.18) / (hc.maxLife - 0.18);
        const fissureAlpha = p3 < 0.45 ? 0.95 : 0.95 * (1 - (p3 - 0.45) / 0.55);

        // Isometric ground shockwave ellipse
        if (p3 < 0.6) {
          const sw = p3 / 0.6;
          const rx = 14 + 44 * sw;
          g.ellipse(hc.impactSx, hc.impactSy, rx, rx * 0.48).stroke({
            color: palette.primary,
            width: 3.5 * (1 - sw),
            alpha: 0.85 * (1 - sw),
          });
        }

        // Isometric 2:1 ground fissure web
        g.circle(hc.impactSx, hc.impactSy, 7 * (1 - p3 * 0.35)).fill({
          color: palette.primary,
          alpha: fissureAlpha * 0.45,
        });
        for (const f of hc.fissures) {
          g.moveTo(hc.impactSx, hc.impactSy)
            .lineTo(hc.impactSx + f.midX, hc.impactSy + f.midY)
            .lineTo(hc.impactSx + f.endX, hc.impactSy + f.endY)
            .stroke({ color: palette.ink, width: 3.6, alpha: fissureAlpha });
          g.moveTo(hc.impactSx, hc.impactSy)
            .lineTo(hc.impactSx + f.midX, hc.impactSy + f.midY)
            .lineTo(hc.impactSx + f.endX * 0.82, hc.impactSy + f.endY * 0.82)
            .stroke({ color: palette.primary, width: 1.5, alpha: fissureAlpha * 0.9 });
        }
      }
    }

    for (let i = this.duanxueBursts.length - 1; i >= 0; i--) {
      const dx = this.duanxueBursts[i]!;
      dx.life += dt;
      if (dx.life >= dx.maxLife) {
        this.groundVfxLayer.removeChild(dx.groundG);
        dx.groundG.destroy();
        this.vfxLayer.removeChild(dx.airG);
        dx.airG.destroy();
        this.duanxueBursts.splice(i, 1);
        continue;
      }

      const gg = dx.groundG;
      const ag = dx.airG;
      gg.clear();
      ag.clear();
      const { palette } = dx;

      // Beat 1 (0.00 - 0.14s): Contracting gather ring + AoE boundary telegraph + blade glint
      if (dx.life < 0.14) {
        const p1 = dx.life / 0.14;
        const gatherRx = dx.rx * (0.48 - 0.34 * p1);
        const gatherRy = dx.ry * (0.48 - 0.34 * p1);
        gg.ellipse(dx.impactSx, dx.impactSy, dx.rx * 0.92, dx.ry * 0.92).stroke({
          color: palette.primary,
          width: 1.8,
          alpha: 0.24 * p1,
        });
        gg.ellipse(dx.startSx, dx.startSy, gatherRx, gatherRy).stroke({
          color: palette.primary,
          width: 3.0,
          alpha: 0.9 * (1 - p1 * 0.25),
        });

        const starR = 16 * Math.sin(p1 * Math.PI);
        if (starR > 0.5) {
          const gy = dx.startSy - 76;
          ag.poly([
            dx.startSx,
            gy - starR,
            dx.startSx + starR * 0.26,
            gy - starR * 0.26,
            dx.startSx + starR,
            gy,
            dx.startSx + starR * 0.26,
            gy + starR * 0.26,
            dx.startSx,
            gy + starR,
            dx.startSx - starR * 0.26,
            gy + starR * 0.26,
            dx.startSx - starR,
            gy,
            dx.startSx - starR * 0.26,
            gy - starR * 0.26,
          ]).fill({ color: palette.highlight, alpha: 0.96 });
        }
      }

      // Colossal overhead blade arc spanning Beat 1 tail into Beat 2 (0.10 - 0.36s)
      if (dx.life >= 0.10 && dx.life <= 0.36) {
        const pArc = (dx.life - 0.10) / 0.26;
        const arcAlpha = pArc < 0.6 ? 0.98 : 0.98 * (1 - (pArc - 0.6) / 0.4);
        const topX = dx.startSx;
        const topY = dx.startSy - 102;
        const ctrlX = (topX + dx.impactSx) * 0.5 + (dx.impactSx >= topX ? 46 : -46);
        const ctrlY = Math.min(topY, dx.impactSy) - 34;

        ag.moveTo(topX, topY)
          .quadraticCurveTo(ctrlX + 6, ctrlY - 6, dx.impactSx, dx.impactSy)
          .stroke({ color: palette.ink, width: 22 * (1 - pArc * 0.28), alpha: arcAlpha * 0.72 });
        ag.moveTo(topX, topY)
          .quadraticCurveTo(ctrlX, ctrlY, dx.impactSx, dx.impactSy)
          .stroke({ color: palette.primary, width: 14 * (1 - pArc * 0.28), alpha: arcAlpha });
        ag.moveTo(topX, topY)
          .quadraticCurveTo(ctrlX - 3, ctrlY + 3, dx.impactSx, dx.impactSy)
          .stroke({ color: palette.highlight, width: 5, alpha: arcAlpha });
      }

      // Beat 2..4 Ground Fissure Lifecycle (0.14 - 1.12s)
      if (dx.life >= 0.14) {
        if (!dx.stage1Triggered) {
          dx.stage1Triggered = true;
          this.shakeStrength = Math.max(this.shakeStrength, 5.5);
          this.spawnHitSparks(dx.impactX, dx.impactZ, palette.primary, 10);
          this.spawnHitSparks(dx.impactX, dx.impactZ, palette.rock, 8);
        }

        const pCrackExpand = Math.min(1, (dx.life - 0.14) / 0.16);
        const postFade =
          dx.life <= 0.78 ? 1 : Math.max(0, 1 - (dx.life - 0.78) / (dx.maxLife - 0.78));
        const isStage2Flash = dx.life >= 0.40 && dx.life <= 0.62;
        const flareBoost = isStage2Flash
          ? 0.4 + 0.6 * Math.sin(((dx.life - 0.40) / 0.22) * Math.PI)
          : 0.35;

        // Crater wash & inner shockwave (Beat 2)
        gg.ellipse(dx.impactSx, dx.impactSy, dx.rx * 0.36 * pCrackExpand, dx.ry * 0.36 * pCrackExpand).fill({
          color: palette.ink,
          alpha: 0.32 * postFade,
        });
        gg.ellipse(dx.impactSx, dx.impactSy, dx.rx * 0.22 * pCrackExpand, dx.ry * 0.22 * pCrackExpand).fill({
          color: palette.primary,
          alpha: (0.28 + flareBoost * 0.25) * postFade,
        });

        if (dx.life < 0.44) {
          const sw1 = (dx.life - 0.14) / 0.30;
          const r1x = dx.rx * (0.14 + 0.44 * sw1);
          const r1y = dx.ry * (0.14 + 0.44 * sw1);
          gg.ellipse(dx.impactSx, dx.impactSy, r1x, r1y).stroke({
            color: palette.primary,
            width: 3.8 * (1 - sw1 * 0.7),
            alpha: 0.85 * (1 - sw1),
          });
        }

        // Radial jagged fissures spanning exact isometric AoE footprint
        for (const f of dx.fissures) {
          const mx = dx.impactSx + f.midX * pCrackExpand;
          const my = dx.impactSy + f.midY * pCrackExpand;
          const ex = dx.impactSx + f.endX * pCrackExpand;
          const ey = dx.impactSy + f.endY * pCrackExpand;
          const fx0 = dx.impactSx + f.forkStartX * pCrackExpand;
          const fy0 = dx.impactSy + f.forkStartY * pCrackExpand;
          const fx1 = dx.impactSx + f.forkEndX * pCrackExpand;
          const fy1 = dx.impactSy + f.forkEndY * pCrackExpand;

          gg.moveTo(dx.impactSx, dx.impactSy)
            .lineTo(mx, my)
            .lineTo(ex, ey)
            .stroke({ color: palette.ink, width: 5.5, alpha: 0.92 * postFade });
          gg.moveTo(fx0, fy0)
            .lineTo(fx1, fy1)
            .stroke({ color: palette.ink, width: 3.6, alpha: 0.84 * postFade });

          gg.moveTo(dx.impactSx, dx.impactSy)
            .lineTo(mx, my)
            .lineTo(ex * 0.94 + dx.impactSx * 0.06, ey * 0.94 + dx.impactSy * 0.06)
            .stroke({
              color: isStage2Flash ? palette.highlight : palette.primary,
              width: 2.0 + flareBoost * 1.4,
              alpha: (0.72 + flareBoost * 0.25) * postFade,
            });
          gg.moveTo(fx0, fy0)
            .lineTo(fx1, fy1)
            .stroke({
              color: palette.primary,
              width: 1.5,
              alpha: (0.58 + flareBoost * 0.3) * postFade,
            });
        }
      }

      // Beat 3 (0.42 - 1.12s): Second shockwave ring across full AoE + Low-Poly pillars + motes
      if (dx.life >= 0.42) {
        if (!dx.stage2Triggered) {
          dx.stage2Triggered = true;
          this.shakeStrength = Math.max(this.shakeStrength, 9.5);
          this.spawnHitSparks(dx.impactX, dx.impactZ, palette.highlight, 14);
          this.spawnHitSparks(dx.impactX, dx.impactZ, palette.primary, 12);
        }

        const pBurst = (dx.life - 0.42) / (dx.maxLife - 0.42);
        if (dx.life <= 0.84) {
          const sw2 = (dx.life - 0.42) / 0.42;
          const outerFrac = 0.24 + 0.78 * sw2;
          const innerFrac = Math.max(0.12, outerFrac - 0.14);
          gg.ellipse(dx.impactSx, dx.impactSy, dx.rx * outerFrac, dx.ry * outerFrac).stroke({
            color: palette.primary,
            width: 5.5 * (1 - sw2 * 0.65),
            alpha: 0.92 * (1 - sw2),
          });
          gg.ellipse(dx.impactSx, dx.impactSy, dx.rx * innerFrac, dx.ry * innerFrac).stroke({
            color: palette.highlight,
            width: 2.4 * (1 - sw2 * 0.5),
            alpha: 0.85 * (1 - sw2),
          });
        }

        // Erupting faceted frost / ember pillars along the fissures
        const pillarFade =
          dx.life <= 0.78 ? 1 : Math.max(0, 1 - (dx.life - 0.78) / (dx.maxLife - 0.78));
        for (const pil of dx.pillars) {
          const localAge = dx.life - 0.42 - pil.delay;
          if (localAge <= 0) continue;
          const riseT = Math.min(1, localAge / 0.11);
          const settleScale = dx.life <= 0.78 ? 1 : pillarFade;
          const h = pil.height * Math.sin(riseT * (Math.PI / 2)) * settleScale;
          const hw = pil.halfW * (0.85 + 0.15 * riseT);
          if (h < 1.5) continue;

          const bx = dx.impactSx + pil.ox;
          const by = dx.impactSy + pil.oy;
          // Left lit facet
          ag.poly([bx, by - h, bx - hw, by - 2, bx, by + 3]).fill({
            color: palette.highlight,
            alpha: 0.92 * pillarFade,
          });
          // Right shaded faction facet
          ag.poly([bx, by - h, bx + hw, by - 2, bx, by + 3]).fill({
            color: palette.primary,
            alpha: 0.9 * pillarFade,
          });
          // Crisp ink outline around shard
          ag.poly([bx, by - h, bx + hw, by - 2, bx, by + 3, bx - hw, by - 2]).stroke({
            color: palette.ink,
            width: 1.4,
            alpha: 0.72 * pillarFade,
          });
        }

        // Rising snow crystals / golden embers
        const moteTime = dx.life - 0.42;
        const moteAlpha = pBurst < 0.25 ? pBurst / 0.25 : Math.max(0, 1 - (pBurst - 0.25) / 0.75);
        for (const m of dx.motes) {
          const mx = dx.impactSx + m.ox + m.vx * moteTime;
          const my = dx.impactSy + m.oy + m.vy * moteTime;
          ag.circle(mx, my, m.size).fill({
            color: palette.highlight,
            alpha: 0.85 * moteAlpha,
          });
        }
      }
    }

    for (let i = this.basicSlashes.length - 1; i >= 0; i--) {
      const bs = this.basicSlashes[i]!;
      bs.life += dt;
      const t = bs.life / bs.maxLife;
      if (t >= 1) {
        this.vfxLayer.removeChild(bs.g);
        bs.g.destroy();
        this.basicSlashes.splice(i, 1);
        continue;
      }
      bs.g.clear();
      const alpha = t < 0.35 ? 0.95 : 0.95 * (1 - (t - 0.35) / 0.65);
      const reach = 0.72 + 0.38 * t;
      const sx0 = bs.cx + (bs.x0 - bs.cx) * reach;
      const sy0 = bs.cy + (bs.y0 - bs.cy) * reach;
      const scx = bs.cx + (bs.ctrlX - bs.cx) * reach;
      const scy = bs.cy + (bs.ctrlY - bs.cy) * reach;
      const sx1 = bs.cx + (bs.x1 - bs.cx) * reach;
      const sy1 = bs.cy + (bs.y1 - bs.cy) * reach;
      drawLayeredQuadArc(bs.g, sx0, sy0, scx, scy, sx1, sy1, bs.palette, 7.2 * (1 - t * 0.35), alpha);
    }

    for (let i = this.jifengFlurries.length - 1; i >= 0; i--) {
      const jf = this.jifengFlurries[i]!;
      jf.life += dt;
      if (jf.life >= jf.maxLife) {
        this.groundVfxLayer.removeChild(jf.groundG);
        jf.groundG.destroy();
        this.vfxLayer.removeChild(jf.airG);
        jf.airG.destroy();
        this.jifengFlurries.splice(i, 1);
        continue;
      }
      const gg = jf.groundG;
      const ag = jf.airG;
      gg.clear();
      ag.clear();
      const { palette } = jf;
      const t = jf.life / jf.maxLife;
      const tx = jf.targetSx;
      const ty = jf.targetSy - 30;
      const dirSign = jf.targetSx >= jf.startSx ? 1 : -1;

      gg.moveTo(jf.startSx, jf.startSy - 4)
        .lineTo(jf.targetSx, jf.targetSy - 2)
        .stroke({ color: palette.primary, width: 6 * (1 - t * 0.6), alpha: 0.48 * (1 - t) });

      if (jf.life <= 0.21) {
        if (!jf.hit1) {
          jf.hit1 = true;
          this.shakeStrength = Math.max(this.shakeStrength, 2.6);
          this.spawnHitSparks(jf.targetX, jf.targetZ, palette.primary, 5);
        }
        const p = jf.life / 0.21;
        const a = p < 0.5 ? 0.96 : 0.96 * (1 - (p - 0.5) / 0.5);
        drawLayeredQuadArc(ag, tx - 34 * dirSign, ty - 28, tx + 10 * dirSign, ty - 10, tx + 34 * dirSign, ty + 26, palette, 7, a);
      }

      if (jf.life >= 0.14 && jf.life <= 0.36) {
        if (!jf.hit2) {
          jf.hit2 = true;
          this.shakeStrength = Math.max(this.shakeStrength, 3.2);
          this.spawnHitSparks(jf.targetX, jf.targetZ, palette.highlight, 6);
        }
        const p = (jf.life - 0.14) / 0.22;
        const a = p < 0.5 ? 0.96 : 0.96 * (1 - (p - 0.5) / 0.5);
        drawLayeredQuadArc(ag, tx - 34 * dirSign, ty + 26, tx + 8 * dirSign, ty + 8, tx + 34 * dirSign, ty - 28, palette, 7.5, a);
      }

      if (jf.life >= 0.28) {
        if (!jf.hit3) {
          jf.hit3 = true;
          this.shakeStrength = Math.max(this.shakeStrength, 4.8);
          this.spawnHitSparks(jf.targetX, jf.targetZ, palette.primary, 8);
        }
        const p = (jf.life - 0.28) / (jf.maxLife - 0.28);
        const a = p < 0.4 ? 0.98 : 0.98 * (1 - (p - 0.4) / 0.6);
        const spread = 0.85 + 0.35 * p;
        drawLayeredQuadArc(
          ag,
          tx - 44 * spread * dirSign,
          ty - 4,
          tx + 10 * dirSign,
          ty - 32 * spread,
          tx + 46 * spread * dirSign,
          ty + 10,
          palette,
          9.2 * (1 - p * 0.25),
          a,
        );
        drawFourPointStar(ag, tx, ty, 15 * Math.sin(p * Math.PI), palette.highlight, a);
      }
    }

    for (let i = this.jingxueThrusts.length - 1; i >= 0; i--) {
      const jx = this.jingxueThrusts[i]!;
      jx.life += dt;
      if (jx.life >= jx.maxLife) {
        this.groundVfxLayer.removeChild(jx.groundG);
        jx.groundG.destroy();
        this.vfxLayer.removeChild(jx.airG);
        jx.airG.destroy();
        this.jingxueThrusts.splice(i, 1);
        continue;
      }
      const gg = jx.groundG;
      const ag = jx.airG;
      gg.clear();
      ag.clear();
      const { palette } = jx;
      const t = jx.life / jx.maxLife;
      const fade = t < 0.35 ? 1 : Math.max(0, 1 - (t - 0.35) / 0.65);

      if (!jx.impacted && jx.life >= 0.08) {
        jx.impacted = true;
        this.shakeStrength = Math.max(this.shakeStrength, 6.2);
        this.spawnHitSparks(jx.impactX, jx.impactZ, palette.highlight, 12);
        this.spawnHitSparks(jx.impactX, jx.impactZ, palette.primary, 8);
      }

      // Ground dash corridor + 3 staggered velocity chevrons
      const dx = jx.toSx - jx.fromSx;
      const dy = jx.toSy - jx.fromSy;
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len;
      const uy = dy / len;
      const px = -uy;
      const py = ux;

      gg.moveTo(jx.fromSx, jx.fromSy)
        .lineTo(jx.impactSx, jx.impactSy)
        .stroke({ color: palette.ink, width: 12 * fade, alpha: 0.42 * fade });
      gg.moveTo(jx.fromSx, jx.fromSy)
        .lineTo(jx.impactSx, jx.impactSy)
        .stroke({ color: palette.primary, width: 6 * fade, alpha: 0.85 * fade });

      for (let c = 0; c < 3; c++) {
        const frac = 0.25 + c * 0.26;
        const cx = jx.fromSx + dx * frac;
        const cy = jx.fromSy + dy * frac;
        const back = 14;
        const span = 12;
        gg.moveTo(cx - ux * back + px * span, cy - uy * back + py * span)
          .lineTo(cx, cy)
          .lineTo(cx - ux * back - px * span, cy - uy * back - py * span)
          .stroke({ color: palette.highlight, width: 2.5, alpha: 0.9 * fade });
      }

      gg.ellipse(jx.impactSx, jx.impactSy, 26 * (0.6 + 0.5 * t), 13 * (0.6 + 0.5 * t)).stroke({
        color: palette.primary,
        width: 3 * fade,
        alpha: 0.8 * fade,
      });

      // Piercing air lance beam + crit starburst (+18% crit signature)
      const tipX = jx.impactSx + ux * (28 + 22 * Math.min(1, t * 2));
      const tipY = jx.impactSy - 28 + uy * (28 + 22 * Math.min(1, t * 2));
      const tailX = jx.toSx - ux * 16;
      const tailY = jx.toSy - 32 - uy * 16;

      ag.moveTo(tailX, tailY)
        .lineTo(tipX, tipY)
        .stroke({ color: palette.ink, width: 16 * fade, alpha: 0.65 * fade });
      ag.moveTo(tailX, tailY)
        .lineTo(tipX, tipY)
        .stroke({ color: palette.primary, width: 9.5 * fade, alpha: 0.95 * fade });
      ag.moveTo(tailX, tailY)
        .lineTo(tipX, tipY)
        .stroke({ color: palette.highlight, width: 3.6 * fade, alpha: fade });

      const starR = 24 * Math.sin(Math.min(1, t * 1.4) * Math.PI);
      drawFourPointStar(ag, jx.impactSx, jx.impactSy - 30, starR, palette.highlight, fade);
      drawFourPointStar(ag, jx.impactSx, jx.impactSy - 30, starR * 0.65, palette.primary, fade * 0.9);
    }

    for (let i = this.zhenyueRoars.length - 1; i >= 0; i--) {
      const zr = this.zhenyueRoars[i]!;
      zr.life += dt;
      if (zr.life >= zr.maxLife) {
        this.groundVfxLayer.removeChild(zr.groundG);
        zr.groundG.destroy();
        this.vfxLayer.removeChild(zr.airG);
        zr.airG.destroy();
        this.zhenyueRoars.splice(i, 1);
        continue;
      }
      const gg = zr.groundG;
      const ag = zr.airG;
      gg.clear();
      ag.clear();
      const { palette } = zr;

      if (!zr.roared) {
        zr.roared = true;
        this.shakeStrength = Math.max(this.shakeStrength, 6.0);
      }

      // 3 staggered 2:1 isometric acoustic shockwave rings out to exact 6.0m AoE radius
      for (let wave = 0; wave < 3; wave++) {
        const localT = (zr.life - wave * 0.12) / 0.56;
        if (localT <= 0 || localT >= 1) continue;
        const frac = 0.16 + 0.84 * Math.sin(localT * (Math.PI / 2));
        const a = (1 - localT) * (wave === 0 ? 0.95 : 0.78);
        gg.ellipse(zr.cx, zr.cy, zr.rx * frac, zr.ry * frac).stroke({
          color: wave === 1 ? palette.highlight : palette.primary,
          width: (5.2 - wave * 0.9) * (1 - localT * 0.4),
          alpha: a,
        });
      }

      // Radial acoustic pressure ticks visualizing enemy -15% DEF zone
      const zoneT = Math.min(1, zr.life / 0.45);
      const zoneFade = zr.life <= 0.48 ? 1 : Math.max(0, 1 - (zr.life - 0.48) / (zr.maxLife - 0.48));
      for (let k = 0; k < 16; k++) {
        const ang = (k / 16) * Math.PI * 2;
        const rIn = 0.76 * zoneT;
        const rOut = 0.96 * zoneT;
        gg.moveTo(zr.cx + Math.cos(ang) * zr.rx * rIn, zr.cy + Math.sin(ang) * zr.ry * rIn)
          .lineTo(zr.cx + Math.cos(ang) * zr.rx * rOut, zr.cy + Math.sin(ang) * zr.ry * rOut)
          .stroke({ color: palette.ink, width: 2.8, alpha: 0.72 * zoneFade });
      }

      // Rising guardian qi shield hoops around caster (-20% DMG taken cue)
      const airT = zr.life / zr.maxLife;
      const airFade = airT < 0.2 ? airT / 0.2 : Math.max(0, 1 - (airT - 0.2) / 0.8);
      for (let ring = 0; ring < 2; ring++) {
        const yOff = 18 + ring * 16 + airT * 36;
        const rScale = 24 - ring * 4 + airT * 6;
        ag.ellipse(zr.cx, zr.cy - yOff, rScale, rScale * 0.46).stroke({
          color: ring === 0 ? palette.highlight : palette.primary,
          width: 2.8,
          alpha: 0.88 * airFade,
        });
      }
      for (let s = 0; s < 8; s++) {
        const ang = (s / 8) * Math.PI * 2;
        const ox = Math.cos(ang) * 26;
        const oy = Math.sin(ang) * 12;
        ag.moveTo(zr.cx + ox, zr.cy - 10 + oy)
          .lineTo(zr.cx + ox * 1.15, zr.cy - (42 + 24 * airT) + oy)
          .stroke({ color: palette.highlight, width: 2.0, alpha: 0.7 * airFade });
      }
    }

    for (let i = this.moxueCyclones.length - 1; i >= 0; i--) {
      const mc = this.moxueCyclones[i]!;
      mc.life += dt;
      if (mc.life >= mc.maxLife) {
        this.groundVfxLayer.removeChild(mc.groundG);
        mc.groundG.destroy();
        this.vfxLayer.removeChild(mc.airG);
        mc.airG.destroy();
        this.moxueCyclones.splice(i, 1);
        continue;
      }
      const gg = mc.groundG;
      const ag = mc.airG;
      gg.clear();
      ag.clear();
      const { palette } = mc;
      const t = mc.life / mc.maxLife;
      const alpha = t < 0.15 ? t / 0.15 : t > 0.72 ? Math.max(0, (1 - t) / 0.28) : 1;

      if (!mc.tick1) {
        mc.tick1 = true;
        this.shakeStrength = Math.max(this.shakeStrength, 4.6);
        this.spawnHitSparks(mc.worldX, mc.worldZ, palette.primary, 8);
      }
      if (!mc.tick2 && t >= 0.42) {
        mc.tick2 = true;
        this.shakeStrength = Math.max(this.shakeStrength, 5.2);
        this.spawnHitSparks(mc.worldX, mc.worldZ, palette.highlight, 8);
      }

      // Ground vortex spirals across exact 5.5m/7.0m ellipse
      const spin = t * Math.PI * 5;
      gg.ellipse(mc.cx, mc.cy, mc.rx * 0.96, mc.ry * 0.96).stroke({
        color: palette.primary,
        width: 3.2,
        alpha: 0.45 * alpha,
      });
      for (let arm = 0; arm < 3; arm++) {
        const baseA = spin + (arm * Math.PI * 2) / 3;
        const xStart = mc.cx + Math.cos(baseA) * mc.rx * 0.2;
        const yStart = mc.cy + Math.sin(baseA) * mc.ry * 0.2;
        const xCtrl = mc.cx + Math.cos(baseA + 0.85) * mc.rx * 0.72;
        const yCtrl = mc.cy + Math.sin(baseA + 0.85) * mc.ry * 0.72;
        const xEnd = mc.cx + Math.cos(baseA + 1.55) * mc.rx * 0.95;
        const yEnd = mc.cy + Math.sin(baseA + 1.55) * mc.ry * 0.95;
        gg.moveTo(xStart, yStart)
          .quadraticCurveTo(xCtrl, yCtrl, xEnd, yEnd)
          .stroke({ color: palette.ink, width: 10, alpha: 0.45 * alpha });
        gg.moveTo(xStart, yStart)
          .quadraticCurveTo(xCtrl, yCtrl, xEnd, yEnd)
          .stroke({ color: palette.primary, width: 5, alpha: 0.75 * alpha });
      }

      // Dual counter-phased high-speed 360° spinning crescent blades around waist/chest
      for (let blade = 0; blade < 2; blade++) {
        const bSpin = spin + blade * Math.PI;
        const yLift = mc.cy - (28 + blade * 8);
        const spanA = 1.45;
        const pts: number[] = [];
        for (let s = 0; s <= 10; s++) {
          const a = bSpin + (s / 10) * spanA;
          pts.push(mc.cx + Math.cos(a) * mc.rx * 0.72, yLift + Math.sin(a) * mc.ry * 0.72);
        }
        for (let s = 0; s < pts.length - 2; s += 2) {
          ag.moveTo(pts[s]!, pts[s + 1]!)
            .lineTo(pts[s + 2]!, pts[s + 3]!)
            .stroke({ color: palette.ink, width: 14, alpha: 0.68 * alpha });
          ag.moveTo(pts[s]!, pts[s + 1]!)
            .lineTo(pts[s + 2]!, pts[s + 3]!)
            .stroke({ color: palette.primary, width: 8.5, alpha: 0.94 * alpha });
          ag.moveTo(pts[s]!, pts[s + 1]!)
            .lineTo(pts[s + 2]!, pts[s + 3]!)
            .stroke({ color: palette.highlight, width: 3.2, alpha });
        }
      }

      // Centrifugally flung snow petals / embers
      for (const pt of mc.petals) {
        const a = pt.angle + spin * 0.45;
        const rFrac = Math.min(1.05, 0.22 + t * pt.speedFrac);
        const px = mc.cx + Math.cos(a) * mc.rx * rFrac;
        const py = mc.cy - 24 - t * 18 + Math.sin(a) * mc.ry * rFrac;
        ag.circle(px, py, pt.size).fill({
          color: palette.highlight,
          alpha: 0.85 * alpha,
        });
      }
    }

    for (let i = this.moyanBursts.length - 1; i >= 0; i--) {
      const mb = this.moyanBursts[i]!;
      mb.life += dt;
      if (mb.life >= mb.maxLife) {
        this.groundVfxLayer.removeChild(mb.groundG);
        mb.groundG.destroy();
        this.vfxLayer.removeChild(mb.airG);
        mb.airG.destroy();
        this.moyanBursts.splice(i, 1);
        continue;
      }
      const gg = mb.groundG;
      const ag = mb.airG;
      gg.clear();
      ag.clear();
      const { palette } = mb;
      const t = mb.life / mb.maxLife;
      const fade = t < 0.2 ? t / 0.2 : Math.max(0, 1 - (t - 0.2) / 0.8);

      if (!mb.ignited) {
        mb.ignited = true;
        this.shakeStrength = Math.max(this.shakeStrength, 7.5);
      }

      // Double boiling isometric ground rings + radiating rune spikes
      const r1 = 22 + 88 * Math.sin(Math.min(1, t * 1.4) * (Math.PI / 2));
      const r2 = Math.max(8, r1 * 0.66);
      gg.ellipse(mb.cx, mb.cy, r1, r1 * 0.48).stroke({
        color: palette.primary,
        width: 4.5 * fade,
        alpha: 0.9 * fade,
      });
      gg.ellipse(mb.cx, mb.cy, r2, r2 * 0.48).stroke({
        color: palette.highlight,
        width: 2.6 * fade,
        alpha: 0.88 * fade,
      });
      for (let sp = 0; sp < 8; sp++) {
        const ang = (sp / 8) * Math.PI * 2 + t * 1.5;
        gg.moveTo(mb.cx + Math.cos(ang) * 18, mb.cy + Math.sin(ang) * 9)
          .lineTo(mb.cx + Math.cos(ang) * r1 * 0.92, mb.cy + Math.sin(ang) * r1 * 0.44)
          .stroke({ color: palette.primary, width: 2.2 * fade, alpha: 0.78 * fade });
      }

      // Towering twin helical rising qi ribbons around caster (-110px)
      const maxH = 112 * Math.min(1, t * 1.8);
      for (let helix = 0; helix < 2; helix++) {
        const phase = t * 9 + helix * Math.PI;
        let prevX = mb.cx + Math.cos(phase) * 20;
        let prevY = mb.cy - 8;
        for (let seg = 1; seg <= 10; seg++) {
          const f = seg / 10;
          const a = phase + f * Math.PI * 2.2;
          const rad = 22 * (1 - f * 0.45);
          const nx = mb.cx + Math.cos(a) * rad;
          const ny = mb.cy - 8 - f * maxH;
          ag.moveTo(prevX, prevY)
            .lineTo(nx, ny)
            .stroke({ color: palette.primary, width: 6 * (1 - f * 0.5), alpha: 0.88 * fade });
          ag.moveTo(prevX, prevY)
            .lineTo(nx, ny)
            .stroke({ color: palette.highlight, width: 2.2, alpha: fade });
          prevX = nx;
          prevY = ny;
        }
      }
      ag.ellipse(mb.cx, mb.cy - 36, 18 * (1 + t * 0.35), 42 * (1 + t * 0.25)).fill({
        color: palette.primary,
        alpha: 0.26 * fade,
      });
    }
  }

  dispose(): void {
    for (const pa of this.pixelAnims) {
      this.vfxLayer.removeChild(pa.sprite);
      pa.sprite.destroy();
    }
    this.pixelAnims = [];
    for (const hc of this.heavyCleaves) {
      this.vfxLayer.removeChild(hc.g);
      hc.g.destroy();
    }
    this.heavyCleaves = [];
    for (const dx of this.duanxueBursts) {
      this.groundVfxLayer.removeChild(dx.groundG);
      dx.groundG.destroy();
      this.vfxLayer.removeChild(dx.airG);
      dx.airG.destroy();
    }
    this.duanxueBursts = [];
    for (const bs of this.basicSlashes) {
      this.vfxLayer.removeChild(bs.g);
      bs.g.destroy();
    }
    this.basicSlashes = [];
    for (const jf of this.jifengFlurries) {
      this.groundVfxLayer.removeChild(jf.groundG);
      jf.groundG.destroy();
      this.vfxLayer.removeChild(jf.airG);
      jf.airG.destroy();
    }
    this.jifengFlurries = [];
    for (const jx of this.jingxueThrusts) {
      this.groundVfxLayer.removeChild(jx.groundG);
      jx.groundG.destroy();
      this.vfxLayer.removeChild(jx.airG);
      jx.airG.destroy();
    }
    this.jingxueThrusts = [];
    for (const zr of this.zhenyueRoars) {
      this.groundVfxLayer.removeChild(zr.groundG);
      zr.groundG.destroy();
      this.vfxLayer.removeChild(zr.airG);
      zr.airG.destroy();
    }
    this.zhenyueRoars = [];
    for (const mc of this.moxueCyclones) {
      this.groundVfxLayer.removeChild(mc.groundG);
      mc.groundG.destroy();
      this.vfxLayer.removeChild(mc.airG);
      mc.airG.destroy();
    }
    this.moxueCyclones = [];
    for (const mb of this.moyanBursts) {
      this.groundVfxLayer.removeChild(mb.groundG);
      mb.groundG.destroy();
      this.vfxLayer.removeChild(mb.airG);
      mb.airG.destroy();
    }
    this.moyanBursts = [];
    for (const p of this.portals) {
      this.vfxLayer.removeChild(p.sprite);
      p.sprite.destroy();
    }
    this.portals = [];
    for (const s of this.slashes) {
      this.vfxLayer.removeChild(s.g);
      s.g.destroy();
    }
    this.slashes = [];
    for (const p of this.sparks) {
      this.vfxLayer.removeChild(p.g);
      p.g.destroy();
    }
    this.sparks = [];
    for (const f of this.texts) {
      this.vfxLayer.removeChild(f.text);
      f.text.destroy();
    }
    this.texts = [];
    for (const pf of this.puffs) {
      pf.layer.removeChild(pf.g);
      pf.g.destroy();
    }
    this.puffs = [];
    for (const ai of this.afterimages) {
      this.groundVfxLayer.removeChild(ai.sprite);
      ai.sprite.destroy({ texture: false });
    }
    this.afterimages = [];
  }
}
