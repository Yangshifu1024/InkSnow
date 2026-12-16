import { Container, Graphics, Text } from 'pixi.js';
import { worldToIsoScreen, type CombatEvent, type Faction } from '@inksnow/shared';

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

export class IsoVfxLayer {
  private slashes: SlashArcEffect[] = [];
  private texts: FloatingNumberEffect[] = [];
  private sparks: SparkParticle[] = [];
  private shakeStrength = 0;

  constructor(private readonly vfxLayer: Container) {}

  getCameraShakeOffset(): { x: number; y: number } {
    if (this.shakeStrength <= 0.1) return { x: 0, y: 0 };
    return {
      x: (Math.random() - 0.5) * this.shakeStrength,
      y: (Math.random() - 0.5) * this.shakeStrength,
    };
  }

  spawnSlashArc(
    x: number,
    z: number,
    yaw: number,
    faction: Faction = 'none',
    isAoe = false,
  ): void {
    const scr = worldToIsoScreen(x, z);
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
    pos: { x: number; z: number; yaw?: number; faction?: Faction },
  ): void {
    if (ev.kind === 'skill') {
      const sid = ev.skillId ?? '';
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
  }

  dispose(): void {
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
  }
}
