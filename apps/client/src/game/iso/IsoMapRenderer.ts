import { Container, Graphics, Sprite, Text } from 'pixi.js';
import {
  ISO_HALF_W,
  WORLD_MAPS,
  buildIsoMapData,
  worldToIsoScreen,
  type IsoMapData,
  type IsoPropSpec,
  type MapId,
} from '@inksnow/shared';
import type { IsoSpriteRegistry } from './IsoSpriteRegistry.js';

const PX_PER_WORLD_METER = ISO_HALF_W * Math.SQRT2; // 28 * sqrt(2) ≈ 39.598

interface CullableProp {
  node: Container;
  sx: number;
  sy: number;
  pad: number;
}

interface RippleEffect {
  g: Graphics;
  life: number;
  maxLife: number;
}

export class IsoMapRenderer {
  readonly worldContainer = new Container();
  readonly groundLayer = new Container();
  readonly decalLayer = new Container();
  readonly worldSortableLayer = new Container();
  readonly vfxLayer = new Container();
  readonly ambientLayer = new Container();

  private mapData: IsoMapData;
  private propNodes: Container[] = [];
  private cullables: CullableProp[] = [];
  private swayingTrees: Array<{ node: Container; phase: number }> = [];
  private creekShimmer: Graphics | null = null;
  private ripples: RippleEffect[] = [];
  private targetRing: Graphics;
  private ambientOverlay: Graphics;
  private buildToken = 0;

  constructor(
    private readonly registry: IsoSpriteRegistry,
    initialMapId: MapId,
  ) {
    this.worldSortableLayer.sortableChildren = true;
    this.worldContainer.addChild(
      this.groundLayer,
      this.decalLayer,
      this.worldSortableLayer,
      this.vfxLayer,
      this.ambientLayer,
    );

    this.targetRing = new Graphics();
    this.targetRing.visible = false;
    this.decalLayer.addChild(this.targetRing);

    this.ambientOverlay = new Graphics();
    this.ambientLayer.addChild(this.ambientOverlay);

    this.mapData = buildIsoMapData(initialMapId);
  }

  get currentMapData(): IsoMapData {
    return this.mapData;
  }

  async loadAndRender(mapId: MapId): Promise<IsoMapData> {
    const token = ++this.buildToken;
    let data: IsoMapData | null = null;
    try {
      const res = await fetch(`./assets/iso/maps/${mapId}.json`);
      if (res.ok) {
        data = (await res.json()) as IsoMapData;
      }
    } catch {
      // Fall back to deterministic generator
    }
    if (!data) {
      data = buildIsoMapData(mapId);
    }
    if (token !== this.buildToken) {
      return this.mapData;
    }

    this.mapData = data;
    this.rebuildVisuals(data);
    return data;
  }

  private clearLayer(layer: Container, keep?: Container): void {
    for (let i = layer.children.length - 1; i >= 0; i--) {
      const child = layer.children[i]!;
      if (child === keep) continue;
      layer.removeChild(child);
      child.destroy({ children: true });
    }
  }

  private rebuildVisuals(data: IsoMapData): void {
    this.clearLayer(this.groundLayer);
    this.clearLayer(this.decalLayer, this.targetRing);
    for (const n of this.propNodes) {
      this.worldSortableLayer.removeChild(n);
      n.destroy({ children: true });
    }
    this.propNodes = [];
    this.cullables = [];
    this.swayingTrees = [];
    this.creekShimmer = null;
    this.ripples = [];

    const cfg = WORLD_MAPS[data.mapId];
    const ext = data.halfExtent;

    // 1. Base isometric diamond ground plane
    const groundPoly = [
      worldToIsoScreen(-ext, -ext),
      worldToIsoScreen(ext, -ext),
      worldToIsoScreen(ext, ext),
      worldToIsoScreen(-ext, ext),
    ];
    const groundG = new Graphics();
    groundG
      .poly(groundPoly.map((p) => ({ x: p.sx, y: p.sy })))
      .fill({ color: data.theme.groundHex })
      .stroke({ color: 0x3b4d36, width: 6, alpha: 0.45 });

    // Subtle sunlit isometric grass grid & stone tiles
    const tileStep = ext >= 300 ? 16 : 12;
    for (let x = -ext; x <= ext; x += tileStep) {
      const a = worldToIsoScreen(x, -ext);
      const b = worldToIsoScreen(x, ext);
      groundG.moveTo(a.sx, a.sy).lineTo(b.sx, b.sy);
    }
    for (let z = -ext; z <= ext; z += tileStep) {
      const a = worldToIsoScreen(-ext, z);
      const b = worldToIsoScreen(ext, z);
      groundG.moveTo(a.sx, a.sy).lineTo(b.sx, b.sy);
    }
    groundG.stroke({ color: 0xffffff, width: 1, alpha: 0.08 });

    // Subtle deterministic sunlit grass tufts & wildflower speckles across outdoor terrain
    for (let i = 0; i < 420; i++) {
      const rx = Math.sin(i * 12.9898 + 1.3) * 43758.5453;
      const rz = Math.sin(i * 78.233 + 2.7) * 24634.6345;
      const wx = ((rx - Math.floor(rx)) * 2 - 1) * (ext - 10);
      const wz = ((rz - Math.floor(rz)) * 2 - 1) * (ext - 10);
      const gp = worldToIsoScreen(wx, wz);
      if (i % 7 === 0) {
        groundG.circle(gp.sx, gp.sy, 3).fill({ color: data.theme.foliageHex, alpha: 0.45 });
      } else {
        groundG.ellipse(gp.sx, gp.sy, 6, 3).fill({
          color: i % 2 === 0 ? 0xffffff : 0x2f4b2c,
          alpha: 0.1,
        });
      }
    }

    // 2. Decals (roads, plazas, wetlands, creek, wooden bridges)
    for (const d of data.decals) {
      if (d.kind === 'creek' && d.points && d.points.length >= 2) {
        const leftPts = d.points.map((p) => worldToIsoScreen(p.x - d.w * 0.5, p.z));
        const rightPts = [...d.points].reverse().map((p) => worldToIsoScreen(p.x + d.w * 0.5, p.z));
        groundG
          .poly([...leftPts, ...rightPts].map((p) => ({ x: p.sx, y: p.sy })))
          .fill({ color: d.colorHex, alpha: d.alpha ?? 0.9 })
          .stroke({ color: 0x8ea885, width: 4, alpha: 0.5 });

        const shimmer = new Graphics();
        for (let i = 0; i < d.points.length; i += 2) {
          const pt = worldToIsoScreen(d.points[i]!.x, d.points[i]!.z);
          shimmer
            .ellipse(pt.sx, pt.sy, 26, 8)
            .fill({ color: 0xdff7ff, alpha: 0.28 });
        }
        this.creekShimmer = shimmer;
        this.groundLayer.addChild(shimmer);
        continue;
      }

      const hw = d.w * 0.5;
      const hd = d.d * 0.5;
      const pts = [
        worldToIsoScreen(d.x - hw, d.z - hd),
        worldToIsoScreen(d.x + hw, d.z - hd),
        worldToIsoScreen(d.x + hw, d.z + hd),
        worldToIsoScreen(d.x - hw, d.z + hd),
      ];
      groundG
        .poly(pts.map((p) => ({ x: p.sx, y: p.sy })))
        .fill({ color: d.colorHex, alpha: d.alpha ?? 0.9 });

      if (d.kind === 'plaza' || d.kind === 'camp_pad') {
        groundG.stroke({ color: 0xd9a74a, width: 3, alpha: 0.45 });
      } else if (d.kind === 'bridge') {
        groundG.stroke({ color: 0x5c3a1e, width: 3, alpha: 0.85 });
      }
    }

    // 3. Safe zone golden aura ring
    const safeRadius = cfg.safeZone.radius;
    const safePts: Array<{ x: number; y: number }> = [];
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      const sp = worldToIsoScreen(
        cfg.safeZone.x + Math.cos(a) * safeRadius,
        cfg.safeZone.z + Math.sin(a) * safeRadius,
      );
      safePts.push({ x: sp.sx, y: sp.sy });
    }
    groundG
      .poly(safePts, true)
      .stroke({ color: 0xf2cf82, width: 2.5, alpha: 0.4 });

    this.groundLayer.addChildAt(groundG, 0);

    // 4. Props (baked buildings, gates, trees, lanterns)
    for (const prop of data.props) {
      this.spawnProp(prop);
    }

    // 5. GameObjects (Waypoints)
    for (const go of data.gameObjects) {
      this.spawnProp({
        id: go.id,
        kind: 'waypoint',
        assetKey: 'waypoint',
        x: go.x,
        z: go.z,
        w: 2.5,
        d: 2.5,
        label: go.name,
        lightHex: '#5eead4',
      });
    }

    // 6. Subtle atmospheric tint (kept sunny & crisp)
    this.ambientOverlay.clear();
    if (data.ambientLight.darknessAlpha > 0) {
      this.ambientOverlay
        .poly(groundPoly.map((p) => ({ x: p.sx, y: p.sy })))
        .fill({ color: data.ambientLight.tintHex, alpha: data.ambientLight.darknessAlpha });
    }
  }

  private spawnProp(prop: IsoPropSpec): void {
    const scr = worldToIsoScreen(prop.x, prop.z);
    const container = new Container();
    container.position.set(scr.sx, scr.sy);
    container.zIndex = Math.round(scr.sy);

    if (prop.kind === 'building' || prop.kind === 'gate') {
      const baked = this.registry.getBuilding(prop.assetKey);
      if (baked) {
        const shadow = new Graphics();
        shadow
          .ellipse(0, 6, prop.w * 15, prop.d * 9)
          .fill({ color: 0x16201a, alpha: 0.25 });
        container.addChild(shadow);

        const sp = new Sprite(baked.texture);
        sp.anchor.set(baked.meta.anchorX, baked.meta.anchorY);
        const targetPxW = baked.meta.worldUnitsWidth * PX_PER_WORLD_METER;
        const scale = targetPxW / Math.max(1, baked.meta.width);
        sp.scale.set(scale);
        container.addChild(sp);

        if (prop.label && prop.kind === 'building') {
          const plaque = new Text({
            text: prop.label,
            style: {
              fontFamily: '"Noto Serif SC", "Microsoft YaHei", serif',
              fontSize: 15,
              fontWeight: 'bold',
              fill: 0xfff3d1,
              stroke: { color: 0x261a0e, width: 4 },
            },
          });
          plaque.anchor.set(0.5, 1);
          plaque.position.set(0, -baked.meta.height * scale * baked.meta.anchorY - 6);
          container.addChild(plaque);
        }
      } else {
        // Fallback crisp isometric pavilion box
        const g = new Graphics();
        g.ellipse(0, 4, prop.w * 12, prop.d * 6).fill({ color: 0x1a221d, alpha: 0.25 });
        g.roundRect(-prop.w * 8, -96, prop.w * 16, 96, 8)
          .fill({ color: 0xeadfcb })
          .stroke({ color: 0x8b2e2e, width: 3 });
        container.addChild(g);
      }
      this.cullables.push({ node: container, sx: scr.sx, sy: scr.sy, pad: 460 });
    } else if (
      prop.kind === 'bridge' ||
      prop.kind === 'furnace' ||
      prop.kind === 'stall' ||
      prop.kind === 'dye_rack'
    ) {
      const landmark = this.registry.getLandmark(prop.assetKey);
      if (landmark) {
        if (prop.kind !== 'bridge') {
          const shadow = new Graphics();
          shadow
            .ellipse(0, 4, prop.w * 12, prop.d * 7)
            .fill({ color: 0x16201a, alpha: 0.24 });
          container.addChild(shadow);
        }
        const sp = new Sprite(landmark.texture);
        sp.anchor.set(landmark.meta.anchorX, landmark.meta.anchorY);
        const targetPxW = landmark.meta.worldUnitsWidth * PX_PER_WORLD_METER;
        const scale = targetPxW / Math.max(1, landmark.meta.width);
        sp.scale.set(scale);
        container.addChild(sp);
      }
      this.cullables.push({ node: container, sx: scr.sx, sy: scr.sy, pad: 360 });
      if (prop.kind === 'bridge') {
        this.decalLayer.addChild(container);
        return;
      }
    } else if (prop.kind === 'waypoint') {
      const tex = this.registry.getPropTexture('waypoint');
      if (tex) {
        const sp = new Sprite(tex);
        sp.anchor.set(0.5, 0.88);
        container.addChild(sp);
      }
      if (prop.label) {
        const lbl = new Text({
          text: `✦ ${prop.label}`,
          style: {
            fontFamily: '"Microsoft YaHei", sans-serif',
            fontSize: 12,
            fontWeight: 'bold',
            fill: 0x99f6e4,
            stroke: { color: 0x0f172a, width: 3 },
          },
        });
        lbl.anchor.set(0.5, 1);
        lbl.position.set(0, -82);
        container.addChild(lbl);
      }
      this.cullables.push({ node: container, sx: scr.sx, sy: scr.sy, pad: 180 });
    } else if (prop.kind === 'lantern') {
      const tex = this.registry.getPropTexture('lantern');
      if (tex) {
        const sp = new Sprite(tex);
        sp.anchor.set(0.5, 0.9);
        container.addChild(sp);
      }
      this.cullables.push({ node: container, sx: scr.sx, sy: scr.sy, pad: 140 });
    } else {
      const tex = this.registry.getPropTexture(prop.kind) ?? this.registry.getPropTexture('oak_tree');
      if (tex) {
        const sp = new Sprite(tex);
        sp.anchor.set(0.5, 0.92);
        sp.scale.set(prop.scale ?? 1.0);
        container.addChild(sp);
      }
      this.swayingTrees.push({ node: container, phase: (prop.x * 0.13 + prop.z * 0.17) });
      this.cullables.push({ node: container, sx: scr.sx, sy: scr.sy, pad: 220 });
    }

    this.propNodes.push(container);
    this.worldSortableLayer.addChild(container);
  }

  spawnClickRipple(x: number, z: number, color = 0x5eead4): void {
    const scr = worldToIsoScreen(x, z);
    const g = new Graphics();
    g.position.set(scr.sx, scr.sy);
    this.decalLayer.addChild(g);
    this.ripples.push({ g, life: 0, maxLife: 0.45 });
    g.ellipse(0, 0, 14, 7).stroke({ color, width: 2.5, alpha: 0.9 });
  }

  updateTargetRing(
    target: { x: number; z: number; radius: number; color: number } | null,
    nowSec: number,
  ): void {
    if (!target) {
      this.targetRing.visible = false;
      return;
    }
    const scr = worldToIsoScreen(target.x, target.z);
    const pulse = 1 + Math.sin(nowSec * 5.2) * 0.07;
    this.targetRing.visible = true;
    this.targetRing.position.set(scr.sx, scr.sy);
    this.targetRing.clear();
    this.targetRing
      .ellipse(0, 0, target.radius * 22 * pulse, target.radius * 11 * pulse)
      .stroke({ color: target.color, width: 2.5, alpha: 0.92 });
    this.targetRing
      .ellipse(0, 0, target.radius * 16 * pulse, target.radius * 8 * pulse)
      .fill({ color: target.color, alpha: 0.14 });
  }

  update(
    dt: number,
    nowSec: number,
    viewMinX: number,
    viewMaxX: number,
    viewMinY: number,
    viewMaxY: number,
  ): void {
    // Animate creek shimmer gently
    if (this.creekShimmer) {
      this.creekShimmer.alpha = 0.68 + Math.sin(nowSec * 2.2) * 0.16;
      this.creekShimmer.position.y = Math.sin(nowSec * 1.4) * 3;
    }

    // Animate click ripples
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i]!;
      r.life += dt;
      const t = r.life / r.maxLife;
      if (t >= 1) {
        this.decalLayer.removeChild(r.g);
        r.g.destroy();
        this.ripples.splice(i, 1);
      } else {
        r.g.scale.set(0.75 + t * 1.15);
        r.g.alpha = 1 - t;
      }
    }

    // Frustum culling & subtle breeze sway on visible trees
    for (const item of this.cullables) {
      item.node.visible =
        item.sx + item.pad >= viewMinX &&
        item.sx - item.pad <= viewMaxX &&
        item.sy + item.pad >= viewMinY &&
        item.sy - item.pad <= viewMaxY;
    }
    for (const tree of this.swayingTrees) {
      if (!tree.node.visible) continue;
      tree.node.skew.x = Math.sin(nowSec * 1.3 + tree.phase) * 0.022;
    }
  }

  dispose(): void {
    this.buildToken++;
    this.clearLayer(this.groundLayer);
    this.clearLayer(this.decalLayer);
    this.clearLayer(this.worldSortableLayer);
    this.clearLayer(this.vfxLayer);
    this.clearLayer(this.ambientLayer);
    this.worldContainer.destroy({ children: true });
  }
}
