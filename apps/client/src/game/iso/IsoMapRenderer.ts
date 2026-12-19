import { Container, Graphics, Sprite, Text, TilingSprite } from 'pixi.js';
import {
  ISO_HALF_H,
  ISO_HALF_W,
  WORLD_MAPS,
  buildIsoMapData,
  worldToIsoScreen,
  type IsoMapData,
  type IsoPropSpec,
  type MapId,
} from '@inksnow/shared';
import type { IsoSpriteRegistry, MiscAnimKey } from './IsoSpriteRegistry.js';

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
  readonly groundVfxLayer = new Container();
  readonly worldSortableLayer = new Container();
  readonly vfxLayer = new Container();
  readonly ambientLayer = new Container();

  private mapData: IsoMapData;
  private propNodes: Container[] = [];
  private cullables: CullableProp[] = [];
  private swayingTrees: Array<{ node: Container; phase: number }> = [];
  private animatedProps: Array<{
    container: Container;
    sprite: Sprite;
    animKey: MiscAnimKey;
    phase: number;
  }> = [];
  private creekShimmer: Graphics | null = null;
  private ripples: RippleEffect[] = [];
  private teleportCircles: Array<{ ringOuter: Graphics; ringInner: Graphics; wisps: Graphics }> = [];
  private waterwheelEffects: Array<{ splashG: Graphics }> = [];
  private navPathG: Graphics;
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
      this.groundVfxLayer,
      this.worldSortableLayer,
      this.vfxLayer,
      this.ambientLayer,
    );

    this.navPathG = new Graphics();
    this.navPathG.visible = false;
    this.decalLayer.addChild(this.navPathG);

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

  private clearLayer(layer: Container, keep?: Container | ReadonlyArray<Container>): void {
    const kept = keep ? (Array.isArray(keep) ? keep : [keep]) : [];
    for (let i = layer.children.length - 1; i >= 0; i--) {
      const child = layer.children[i]!;
      if (kept.includes(child)) continue;
      layer.removeChild(child);
      child.destroy({ children: true });
    }
  }

  private rebuildVisuals(data: IsoMapData): void {
    this.clearLayer(this.groundLayer);
    this.clearLayer(this.decalLayer, [this.navPathG, this.targetRing]);
    this.navPathG.clear();
    this.navPathG.visible = false;
    for (const n of this.propNodes) {
      this.worldSortableLayer.removeChild(n);
      n.destroy({ children: true });
    }
    this.propNodes = [];
    this.cullables = [];
    this.swayingTrees = [];
    this.animatedProps = [];
    this.creekShimmer = null;
    this.ripples = [];
    this.teleportCircles = [];
    this.waterwheelEffects = [];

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

    const grassTile = this.registry.getTilePattern('grass');
    if (grassTile) {
      const boxW = ext * ISO_HALF_W * 4;
      const boxH = ext * ISO_HALF_H * 4;
      const grassTiling = new TilingSprite({
        texture: grassTile.texture,
        width: boxW,
        height: boxH,
      });
      grassTiling.position.set(-boxW * 0.5, -boxH * 0.5);
      const tScale = grassTile.meta.tileScale ?? 1.0;
      grassTiling.tileScale.set(tScale, tScale);
      const grassMask = new Graphics()
        .poly(groundPoly.map((p) => ({ x: p.sx, y: p.sy })))
        .fill({ color: 0xffffff });
      grassTiling.mask = grassMask;
      this.groundLayer.addChild(grassMask, grassTiling);
    } else {
      // Subtle sunlit isometric grass grid & stone tiles when tile pattern is absent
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
    }

    // 2. Decals (roads, circular plaza, biomes, wetlands, creek, wooden bridges)
    const stoneTile = this.registry.getTilePattern('stone');
    const earthTile = this.registry.getTilePattern('earth');
    const autumnTile = this.registry.getTilePattern('autumn_leaf');
    const barrenTile = this.registry.getTilePattern('barren_rock');
    const bambooTile = this.registry.getTilePattern('bamboo_moss');
    const buildTiledRect = (
      pts: Array<{ sx: number; sy: number }>,
      tile: NonNullable<typeof stoneTile>,
      alpha: number,
      scaleFallback: number,
      targetList?: Container[],
    ) => {
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const p of pts) {
        if (p.sx < minX) minX = p.sx;
        if (p.sx > maxX) maxX = p.sx;
        if (p.sy < minY) minY = p.sy;
        if (p.sy > maxY) maxY = p.sy;
      }
      const tiling = new TilingSprite({
        texture: tile.texture,
        width: Math.max(1, Math.ceil(maxX - minX)),
        height: Math.max(1, Math.ceil(maxY - minY)),
      });
      tiling.position.set(minX, minY);
      const tScale = tile.meta.tileScale ?? scaleFallback;
      tiling.tileScale.set(tScale, tScale);
      tiling.alpha = alpha;
      const maskG = new Graphics()
        .poly(pts.map((p) => ({ x: p.sx, y: p.sy })))
        .fill({ color: 0xffffff });
      tiling.mask = maskG;
      if (targetList) {
        targetList.push(maskG, tiling);
      } else {
        this.groundLayer.addChild(maskG, tiling);
      }
    };

    const underRoadG = new Graphics();
    const creekG = new Graphics();
    const creekShimmers: Graphics[] = [];
    const curbOverlays: Container[] = [];
    const plazaOverlays: Container[] = [];
    for (const d of data.decals) {
      if (d.kind === 'creek') {
        const creekPts =
          d.points && d.points.length >= 2
            ? d.points
            : (() => {
                const pts: Array<{ x: number; z: number }> = [];
                const zStart = d.z - d.d * 0.5;
                const zEnd = d.z + d.d * 0.5;
                for (let z = zStart; z < zEnd; z += 8) {
                  pts.push({ x: d.x, z });
                }
                pts.push({ x: d.x, z: zEnd });
                return pts;
              })();
        const makeRibbon = (extraHalfW: number) => {
          const left = creekPts.map((p) => worldToIsoScreen(p.x - (d.w * 0.5 + extraHalfW), p.z));
          const right = [...creekPts]
            .reverse()
            .map((p) => worldToIsoScreen(p.x + (d.w * 0.5 + extraHalfW), p.z));
          return [...left, ...right].map((p) => ({ x: p.sx, y: p.sy }));
        };

        // 4-band painterly creek bed: soft grassy wet edge -> warm pebble sandbar -> shallow teal -> mid water -> deep core
        creekG
          .poly(makeRibbon(3.2))
          .fill({ color: 0x769f68, alpha: 0.42 })
          .poly(makeRibbon(1.8))
          .fill({ color: 0xc8ba92, alpha: 0.78 })
          .poly(makeRibbon(0.0))
          .fill({ color: 0x7ed4df, alpha: 0.94 })
          .poly(makeRibbon(-d.w * 0.14))
          .fill({ color: 0x4caeca, alpha: 0.88 })
          .poly(makeRibbon(-d.w * 0.3))
          .fill({ color: 0x358eab, alpha: 0.68 });

        const shimmer = new Graphics();
        for (let i = 0; i < creekPts.length; i += 2) {
          const pt = worldToIsoScreen(creekPts[i]!.x + Math.sin(i * 0.9) * 1.1, creekPts[i]!.z);
          shimmer
            .ellipse(pt.sx, pt.sy, 24, 6.5)
            .fill({ color: 0xe8fbff, alpha: 0.38 });
          if (i % 4 === 0) {
            shimmer
              .ellipse(pt.sx + 10, pt.sy - 4, 14, 3.5)
              .fill({ color: 0xffffff, alpha: 0.48 });
          }
        }
        this.creekShimmer = shimmer;
        creekShimmers.push(shimmer);
        continue;
      }

      if (data.mapId === 'starter_village' && d.kind === 'plaza') {
        const radius = Math.min(d.w, d.d) * 0.5;
        const circlePts: Array<{ sx: number; sy: number }> = [];
        for (let i = 0; i < 48; i++) {
          const a = (i / 48) * Math.PI * 2;
          circlePts.push(
            worldToIsoScreen(d.x + Math.cos(a) * radius, d.z + Math.sin(a) * radius),
          );
        }
        if (stoneTile) {
          buildTiledRect(circlePts, stoneTile, d.alpha ?? 0.95, 0.78, plazaOverlays);
        } else {
          const fillG = new Graphics()
            .poly(circlePts.map((p) => ({ x: p.sx, y: p.sy })))
            .fill({ color: d.colorHex, alpha: d.alpha ?? 0.92 });
          plazaOverlays.push(fillG);
        }

        const decoG = new Graphics();
        const isoRx = (r: number) => r * ISO_HALF_W * Math.SQRT2;
        const isoRy = (r: number) => r * ISO_HALF_H * Math.SQRT2;
        const ctr = worldToIsoScreen(d.x, d.z);
        decoG
          .ellipse(ctr.sx, ctr.sy, isoRx(radius + 0.5), isoRy(radius + 0.5))
          .stroke({ color: 0x7a7060, width: 8, alpha: 0.68 })
          .ellipse(ctr.sx, ctr.sy, isoRx(radius), isoRy(radius))
          .stroke({ color: 0xd5cab6, width: 3.5, alpha: 0.9 });

        const medallion = this.registry.getLandmark('sv_plaza_medallion');
        if (medallion) {
          const medSp = new Sprite(medallion.texture);
          medSp.anchor.set(medallion.meta.anchorX, medallion.meta.anchorY);
          medSp.position.set(ctr.sx, ctr.sy);
          const targetPxW = medallion.meta.worldUnitsWidth * PX_PER_WORLD_METER;
          const scaleX = targetPxW / Math.max(1, medallion.meta.width);
          // 按完整可视轮廓纵横比 514/828 压回严格 2:1 等距圆，使圆盘四周与广场石沿等距同心
          const MEDALLION_SILHOUETTE_ASPECT = 514 / 828;
          const scaleY = scaleX * (ISO_HALF_H / ISO_HALF_W / MEDALLION_SILHOUETTE_ASPECT);
          medSp.scale.set(scaleX, scaleY);
          medSp.alpha = 0.96;
          const medWrap = new Graphics();
          medWrap.addChild(medSp);
          plazaOverlays.push(decoG, medWrap);
        } else {
          decoG
            .ellipse(ctr.sx, ctr.sy, isoRx(22.5), isoRy(22.5))
            .stroke({ color: 0x9c8e78, width: 3.5, alpha: 0.62 })
            .ellipse(ctr.sx, ctr.sy, isoRx(12.2), isoRy(12.2))
            .fill({ color: 0xd9a74a, alpha: 0.22 })
            .stroke({ color: 0xd9a74a, width: 4, alpha: 0.88 })
            .ellipse(ctr.sx, ctr.sy, isoRx(9.4), isoRy(9.4))
            .stroke({ color: 0xf2cf82, width: 2.5, alpha: 0.9 })
            .ellipse(ctr.sx, ctr.sy, isoRx(5.2), isoRy(5.2))
            .fill({ color: 0xe5b85c, alpha: 0.28 })
            .stroke({ color: 0xf6dfad, width: 2.5, alpha: 0.92 });
          plazaOverlays.push(decoG);
        }
        continue;
      }

      if (data.mapId === 'starter_village' && d.kind === 'courtyard') {
        const hw = d.w * 0.5;
        const hd = d.d * 0.5;
        const pts = [
          worldToIsoScreen(d.x - hw, d.z - hd),
          worldToIsoScreen(d.x + hw, d.z - hd),
          worldToIsoScreen(d.x + hw, d.z + hd),
          worldToIsoScreen(d.x - hw, d.z + hd),
        ];
        if (stoneTile) {
          buildTiledRect(pts, stoneTile, d.alpha ?? 0.92, 0.78);
        } else {
          groundG
            .poly(pts.map((p) => ({ x: p.sx, y: p.sy })))
            .fill({ color: d.colorHex, alpha: d.alpha ?? 0.9 });
        }
        const curbG = new Graphics();
        curbG
          .poly(pts.map((p) => ({ x: p.sx, y: p.sy })))
          .stroke({ color: 0x8d826e, width: 5, alpha: 0.72 });
        curbOverlays.push(curbG);
        continue;
      }

      if (data.mapId === 'starter_village' && d.kind === 'road' && stoneTile) {
        const wallR = 96;
        const isVertical = d.d > d.w;
        const innerPts = isVertical
          ? [
              worldToIsoScreen(d.x - d.w * 0.5, -wallR),
              worldToIsoScreen(d.x + d.w * 0.5, -wallR),
              worldToIsoScreen(d.x + d.w * 0.5, wallR),
              worldToIsoScreen(d.x - d.w * 0.5, wallR),
            ]
          : [
              worldToIsoScreen(-wallR, d.z - d.d * 0.5),
              worldToIsoScreen(wallR, d.z - d.d * 0.5),
              worldToIsoScreen(wallR, d.z + d.d * 0.5),
              worldToIsoScreen(-wallR, d.z + d.d * 0.5),
            ];
        buildTiledRect(innerPts, stoneTile, d.alpha ?? 0.94, 0.78);
        const roadCurb = new Graphics();
        if (isVertical) {
          const l0 = worldToIsoScreen(d.x - d.w * 0.5, -wallR);
          const l1 = worldToIsoScreen(d.x - d.w * 0.5, wallR);
          const r0 = worldToIsoScreen(d.x + d.w * 0.5, -wallR);
          const r1 = worldToIsoScreen(d.x + d.w * 0.5, wallR);
          roadCurb
            .moveTo(l0.sx, l0.sy).lineTo(l1.sx, l1.sy)
            .moveTo(r0.sx, r0.sy).lineTo(r1.sx, r1.sy)
            .stroke({ color: 0x8e826e, width: 4.5, alpha: 0.68 });
        } else {
          const t0 = worldToIsoScreen(-wallR, d.z - d.d * 0.5);
          const t1 = worldToIsoScreen(wallR, d.z - d.d * 0.5);
          const b0 = worldToIsoScreen(-wallR, d.z + d.d * 0.5);
          const b1 = worldToIsoScreen(wallR, d.z + d.d * 0.5);
          roadCurb
            .moveTo(t0.sx, t0.sy).lineTo(t1.sx, t1.sy)
            .moveTo(b0.sx, b0.sy).lineTo(b1.sx, b1.sy)
            .stroke({ color: 0x8e826e, width: 4.5, alpha: 0.68 });
        }
        curbOverlays.push(roadCurb);

        const outerHalf = (isVertical ? d.d : d.w) * 0.5;
        const outerSegments = isVertical
          ? [
              [
                worldToIsoScreen(d.x - d.w * 0.45, -outerHalf),
                worldToIsoScreen(d.x + d.w * 0.45, -outerHalf),
                worldToIsoScreen(d.x + d.w * 0.45, -wallR),
                worldToIsoScreen(d.x - d.w * 0.45, -wallR),
              ],
              [
                worldToIsoScreen(d.x - d.w * 0.45, wallR),
                worldToIsoScreen(d.x + d.w * 0.45, wallR),
                worldToIsoScreen(d.x + d.w * 0.45, outerHalf),
                worldToIsoScreen(d.x - d.w * 0.45, outerHalf),
              ],
            ]
          : [
              [
                worldToIsoScreen(-outerHalf, d.z - d.d * 0.45),
                worldToIsoScreen(-wallR, d.z - d.d * 0.45),
                worldToIsoScreen(-wallR, d.z + d.d * 0.45),
                worldToIsoScreen(-outerHalf, d.z + d.d * 0.45),
              ],
              [
                worldToIsoScreen(wallR, d.z - d.d * 0.45),
                worldToIsoScreen(outerHalf, d.z - d.d * 0.45),
                worldToIsoScreen(outerHalf, d.z + d.d * 0.45),
                worldToIsoScreen(wallR, d.z + d.d * 0.45),
              ],
            ];
        const softSegments = isVertical
          ? [
              [
                worldToIsoScreen(d.x - d.w * 0.6, -outerHalf),
                worldToIsoScreen(d.x + d.w * 0.6, -outerHalf),
                worldToIsoScreen(d.x + d.w * 0.6, -wallR),
                worldToIsoScreen(d.x - d.w * 0.6, -wallR),
              ],
              [
                worldToIsoScreen(d.x - d.w * 0.6, wallR),
                worldToIsoScreen(d.x + d.w * 0.6, wallR),
                worldToIsoScreen(d.x + d.w * 0.6, outerHalf),
                worldToIsoScreen(d.x - d.w * 0.6, outerHalf),
              ],
            ]
          : [
              [
                worldToIsoScreen(-outerHalf, d.z - d.d * 0.6),
                worldToIsoScreen(-wallR, d.z - d.d * 0.6),
                worldToIsoScreen(-wallR, d.z + d.d * 0.6),
                worldToIsoScreen(-outerHalf, d.z + d.d * 0.6),
              ],
              [
                worldToIsoScreen(wallR, d.z - d.d * 0.6),
                worldToIsoScreen(outerHalf, d.z - d.d * 0.6),
                worldToIsoScreen(outerHalf, d.z + d.d * 0.6),
                worldToIsoScreen(wallR, d.z + d.d * 0.6),
              ],
            ];

        for (const softPts of softSegments) {
          underRoadG
            .poly(softPts.map((p) => ({ x: p.sx, y: p.sy })))
            .fill({ color: 0xc2ab7d, alpha: 0.34 });
        }
        for (const segPts of outerSegments) {
          if (earthTile) {
            buildTiledRect(segPts, earthTile, 0.9, 0.9);
          } else {
            underRoadG
              .poly(segPts.map((p) => ({ x: p.sx, y: p.sy })))
              .fill({ color: 0xcab082, alpha: 0.86 });
          }
        }
        continue;
      }

      if (d.kind === 'dirt_path' && d.points && d.points.length >= 2) {
        const pathPts = d.points;
        const makePathRibbon = (extraHalfW: number) => {
          const left: Array<{ x: number; y: number }> = [];
          const right: Array<{ x: number; y: number }> = [];
          for (let i = 0; i < pathPts.length; i++) {
            const cur = pathPts[i]!;
            const prev = pathPts[Math.max(0, i - 1)]!;
            const next = pathPts[Math.min(pathPts.length - 1, i + 1)]!;
            let tx = next.x - prev.x;
            let tz = next.z - prev.z;
            const len = Math.hypot(tx, tz) || 1;
            tx /= len;
            tz /= len;
            const nx = -tz;
            const nz = tx;
            const hw = d.w * 0.5 + extraHalfW;
            const pl = worldToIsoScreen(cur.x + nx * hw, cur.z + nz * hw);
            const pr = worldToIsoScreen(cur.x - nx * hw, cur.z - nz * hw);
            left.push({ x: pl.sx, y: pl.sy });
            right.push({ x: pr.sx, y: pr.sy });
          }
          return [...left, ...right.reverse()];
        };
        const softEdge = makePathRibbon(2.2);
        underRoadG.poly(softEdge).fill({ color: 0xc2ab7d, alpha: 0.34 });
        const innerPoly = makePathRibbon(0);
        if (earthTile) {
          buildTiledRect(
            innerPoly.map((p) => ({ sx: p.x, sy: p.y })),
            earthTile,
            d.alpha ?? 0.88,
            0.9,
          );
        } else {
          underRoadG.poly(innerPoly).fill({ color: d.colorHex, alpha: d.alpha ?? 0.85 });
        }
        continue;
      }

      if (d.kind === 'biome_autumn' || d.kind === 'biome_barren' || d.kind === 'bamboo_grove') {
        const hw = d.w * 0.5;
        const hd = d.d * 0.5;
        const seedOffset = Math.round(d.x * 0.13 + d.z * 0.17);
        const makeOrganicPoly = (scale: number) => {
          const pts: Array<{ sx: number; sy: number }> = [];
          for (let i = 0; i < 20; i++) {
            const a = (i / 20) * Math.PI * 2;
            const wob =
              1.0 +
              0.08 * Math.sin(a * 3 + seedOffset) +
              0.06 * Math.cos(a * 5 - seedOffset * 0.5);
            pts.push(
              worldToIsoScreen(
                d.x + Math.cos(a) * hw * scale * wob,
                d.z + Math.sin(a) * hd * scale * wob,
              ),
            );
          }
          return pts;
        };
        const outerPoly = makeOrganicPoly(1.1);
        const midPoly = makeOrganicPoly(1.0);
        const tile =
          d.kind === 'biome_autumn'
            ? autumnTile
            : d.kind === 'biome_barren'
              ? barrenTile
              : bambooTile;
        const skirtColor =
          d.kind === 'biome_autumn'
            ? 0xbe8e52
            : d.kind === 'biome_barren'
              ? 0xbba274
              : 0x4e8549;
        underRoadG
          .poly(outerPoly.map((p) => ({ x: p.sx, y: p.sy })))
          .fill({ color: skirtColor, alpha: 0.28 });
        if (tile) {
          buildTiledRect(midPoly, tile, d.alpha ?? 0.9, 0.9);
        } else {
          underRoadG
            .poly(midPoly.map((p) => ({ x: p.sx, y: p.sy })))
            .fill({ color: d.colorHex, alpha: 0.42 });
        }
        continue;
      }

      if (d.kind === 'wetland') {
        const hw = d.w * 0.5;
        const hd = d.d * 0.5;
        const makeWetPoly = (scale: number) => {
          const pts: Array<{ x: number; y: number }> = [];
          for (let i = 0; i < 20; i++) {
            const a = (i / 20) * Math.PI * 2;
            const wob = 1.0 + 0.1 * Math.sin(a * 2 + 0.8) + 0.06 * Math.cos(a * 4);
            const scr = worldToIsoScreen(
              d.x + Math.cos(a) * hw * scale * wob,
              d.z + Math.sin(a) * hd * scale * wob,
            );
            pts.push({ x: scr.sx, y: scr.sy });
          }
          return pts;
        };
        underRoadG
          .poly(makeWetPoly(1.08))
          .fill({ color: 0x5c8b57, alpha: 0.2 })
          .poly(makeWetPoly(0.9))
          .fill({ color: d.colorHex, alpha: d.alpha ?? 0.32 });
        continue;
      }

      if (d.kind === 'hill_mound') {
        const hw = d.w * 0.5;
        const hd = d.d * 0.5;
        const makeTier = (scale: number, liftY: number) => {
          const pts: Array<{ x: number; y: number }> = [];
          for (let i = 0; i < 10; i++) {
            const a = (i / 10) * Math.PI * 2;
            const wobble = i % 2 === 0 ? 1.03 : 0.96;
            const scr = worldToIsoScreen(
              d.x + Math.cos(a) * hw * scale * wobble,
              d.z + Math.sin(a) * hd * scale * wobble,
            );
            pts.push({ x: scr.sx, y: scr.sy + liftY });
          }
          return pts;
        };
        const tier1 = makeTier(1.0, -4);
        const tier2 = makeTier(0.74, -14);
        const tier3 = makeTier(0.44, -22);
        // Shadow skirt + 3 crisp low-poly sunlit terraced layers
        underRoadG
          .poly(makeTier(1.08, 3))
          .fill({ color: 0x3d5938, alpha: 0.28 })
          .poly(tier1)
          .fill({ color: 0x668c54, alpha: 0.92 })
          .stroke({ color: 0x8eb473, width: 2, alpha: 0.45 })
          .poly(tier2)
          .fill({ color: 0x78a15f, alpha: 0.95 })
          .poly([tier1[4]!, tier1[5]!, tier1[6]!, tier2[6]!, tier2[5]!, tier2[4]!])
          .fill({ color: 0x94bd74, alpha: 0.52 })
          .poly([tier1[0]!, tier1[1]!, tier1[2]!, tier2[2]!, tier2[1]!, tier2[0]!])
          .fill({ color: 0x547846, alpha: 0.42 })
          .poly(tier3)
          .fill({ color: 0x92ba70, alpha: 0.96 })
          .stroke({ color: 0xb0d38c, width: 1.5, alpha: 0.45 });
        continue;
      }

      if (
        d.kind === 'bridge' &&
        (this.registry.getLandmark('sv_wood_bridge') || this.registry.getLandmark('sv_stone_bridge'))
      ) {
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
      if ((d.kind === 'plaza' || d.kind === 'road') && stoneTile) {
        buildTiledRect(pts, stoneTile, d.alpha ?? 0.94, 0.85);
        if (d.kind === 'plaza') {
          underRoadG
            .poly(pts.map((p) => ({ x: p.sx, y: p.sy })))
            .stroke({ color: 0xd9a74a, width: 3, alpha: 0.55 });
        }
        continue;
      }

      underRoadG
        .poly(pts.map((p) => ({ x: p.sx, y: p.sy })))
        .fill({ color: d.colorHex, alpha: d.alpha ?? 0.9 });

      if (d.kind === 'plaza' || d.kind === 'camp_pad') {
        underRoadG.stroke({ color: 0xd9a74a, width: 3, alpha: 0.45 });
      } else if (d.kind === 'bridge') {
        underRoadG.stroke({ color: 0x5c3a1e, width: 3, alpha: 0.85 });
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
    const safeRingG = new Graphics()
      .poly(safePts, true)
      .stroke({ color: 0xf2cf82, width: 2.5, alpha: 0.4 });

    this.groundLayer.addChildAt(groundG, 0);
    const grassInsertIdx = Math.min(3, this.groundLayer.children.length);
    this.groundLayer.addChildAt(underRoadG, grassInsertIdx);
    this.groundLayer.addChild(creekG);
    for (const sh of creekShimmers) {
      this.groundLayer.addChild(sh);
    }
    this.groundLayer.addChild(safeRingG);
    for (const ov of curbOverlays) {
      this.groundLayer.addChild(ov);
    }
    for (const ov of plazaOverlays) {
      this.groundLayer.addChild(ov);
    }

    // 4. Props (baked buildings, gates, circular perimeter wall, trees, lanterns)
    for (const prop of data.props) {
      this.spawnProp(prop);
    }
    if (data.mapId === 'starter_village') {
      this.buildStarterVillageWall();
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
          .ellipse(0, 6, prop.w * 13, prop.d * 7.5)
          .fill({ color: 0x16201a, alpha: 0.16 });
        container.addChild(shadow);

        const sp = new Sprite(baked.texture);
        sp.anchor.set(baked.meta.anchorX, baked.meta.anchorY);
        const targetPxW = baked.meta.worldUnitsWidth * PX_PER_WORLD_METER;
        const scale = targetPxW / Math.max(1, baked.meta.width);
        sp.scale.set(scale);
        container.addChild(sp);

        if (prop.label && prop.kind === 'building') {
          const plaqueMeta = baked.meta.plaque;
          if (plaqueMeta) {
            const isDark = plaqueMeta.surface === 'dark';
            const plaque = new Text({
              text: prop.label,
              resolution: 2,
              style: {
                fontFamily: '"Noto Serif SC", "Microsoft YaHei", serif',
                fontSize: 32,
                fontWeight: 'bold',
                letterSpacing: prop.label.length <= 3 ? 4 : 2,
                fill: isDark ? 0xf8df94 : 0x2b1c0e,
                stroke: {
                  color: isDark ? 0x2a1809 : 0xf3e8ce,
                  width: isDark ? 2.2 : 1.4,
                },
              },
            });
            plaque.anchor.set(0.5, 0.5);
            const px = (plaqueMeta.u - baked.meta.anchorX) * baked.meta.width * scale;
            const py = (plaqueMeta.v - baked.meta.anchorY) * baked.meta.height * scale;
            const availW = plaqueMeta.maxWidth * scale * 0.86;
            const availH = plaqueMeta.maxHeight * scale * 0.78;
            const fitScale = Math.min(
              availW / Math.max(1, plaque.width * Math.cos(plaqueMeta.skewY)),
              availH / Math.max(1, plaque.height),
            );
            plaque.position.set(px, py);
            plaque.scale.set(fitScale, fitScale);
            plaque.skew.set(0, plaqueMeta.skewY);
            container.addChild(plaque);
          } else {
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
      prop.kind === 'dye_rack' ||
      prop.kind === 'banner' ||
      prop.kind === 'waterwheel'
    ) {
      const landmark = this.registry.getLandmark(prop.assetKey);
      if (landmark) {
        if (prop.kind !== 'bridge' && prop.kind !== 'waterwheel') {
          const shadow = new Graphics();
          shadow
            .ellipse(0, 4, prop.w * 10, prop.d * 6)
            .fill({ color: 0x16201a, alpha: 0.16 });
          container.addChild(shadow);
        }
        const sp = new Sprite(landmark.texture);
        sp.anchor.set(landmark.meta.anchorX, landmark.meta.anchorY);
        const targetPxW = landmark.meta.worldUnitsWidth * PX_PER_WORLD_METER;
        const scale = targetPxW / Math.max(1, landmark.meta.width);
        sp.scale.set(scale);
        container.addChild(sp);

        if (prop.kind === 'waterwheel') {
          const splashG = new Graphics();
          splashG
            .ellipse(36, 12, 54, 21)
            .fill({ color: 0xdff8ff, alpha: 0.45 })
            .stroke({ color: 0xffffff, width: 2.5, alpha: 0.85 })
            .ellipse(50, 18, 34, 13)
            .fill({ color: 0xffffff, alpha: 0.6 })
            .ellipse(20, 6, 22, 9)
            .fill({ color: 0xffffff, alpha: 0.52 })
            .circle(64, 8, 5)
            .fill({ color: 0xe6fbff, alpha: 0.72 });
          container.addChild(splashG);
          this.waterwheelEffects.push({ splashG });
        }
      }
      this.cullables.push({ node: container, sx: scr.sx, sy: scr.sy, pad: 360 });
      if (prop.kind === 'bridge') {
        this.decalLayer.addChild(container);
        return;
      }
    } else if (prop.kind === 'terrain_landmark') {
      const landmark = this.registry.getLandmark(prop.assetKey);
      if (landmark) {
        const isGroundOverlay =
          prop.assetKey === 'sv_wetland_pond' || prop.assetKey === 'sv_low_hill';
        if (!isGroundOverlay) {
          const shadow = new Graphics();
          shadow
            .ellipse(0, 8, prop.w * 12, prop.d * 6.5)
            .fill({ color: 0x16201a, alpha: 0.18 });
          container.addChild(shadow);
        }
        const sp = new Sprite(landmark.texture);
        sp.anchor.set(landmark.meta.anchorX, landmark.meta.anchorY);
        const targetPxW = landmark.meta.worldUnitsWidth * PX_PER_WORLD_METER;
        sp.scale.set((targetPxW / Math.max(1, landmark.meta.width)) * (prop.scale ?? 1.0));
        container.addChild(sp);

        if (isGroundOverlay) {
          this.cullables.push({ node: container, sx: scr.sx, sy: scr.sy, pad: 460 });
          this.decalLayer.addChild(container);
          return;
        }
      }
      this.cullables.push({ node: container, sx: scr.sx, sy: scr.sy, pad: 640 });
    } else if (prop.kind === 'waypoint') {
      // Hero carved stone glowing teleport array (fallback vector dais if texture absent)
      const heroTeleport = this.registry.getLandmark('sv_teleport_circle');
      if (heroTeleport) {
        const tpSp = new Sprite(heroTeleport.texture);
        tpSp.anchor.set(heroTeleport.meta.anchorX, heroTeleport.meta.anchorY);
        const targetPxW = heroTeleport.meta.worldUnitsWidth * PX_PER_WORLD_METER;
        tpSp.scale.set(targetPxW / Math.max(1, heroTeleport.meta.width));
        container.addChild(tpSp);
      } else {
        const dais = new Graphics();
        dais
          .ellipse(0, 0, 88, 44)
          .fill({ color: 0x9aa4ac, alpha: 0.88 })
          .stroke({ color: 0xdce4ea, width: 3, alpha: 0.9 })
          .ellipse(0, 0, 74, 37)
          .fill({ color: 0x0ea5e9, alpha: 0.22 })
          .stroke({ color: 0x7dd3fc, width: 2.5, alpha: 0.9 });
        container.addChild(dais);
      }

      const ringOuter = new Graphics();
      ringOuter
        .ellipse(0, 0, 96, 48)
        .stroke({ color: 0xbae6fd, width: 2.5, alpha: 0.55 });
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        ringOuter
          .circle(Math.cos(a) * 86, Math.sin(a) * 43, 3)
          .fill({ color: 0xe0f2fe, alpha: 0.82 });
      }
      container.addChild(ringOuter);

      const ringInner = new Graphics();
      ringInner
        .ellipse(0, 0, 56, 28)
        .fill({ color: 0x7dd3fc, alpha: 0.18 })
        .stroke({ color: 0xe0f2fe, width: 1.8, alpha: 0.72 });
      container.addChild(ringInner);

      const wisps = new Graphics();
      wisps
        .ellipse(0, -18, 48, 16)
        .fill({ color: 0x7dd3fc, alpha: 0.18 })
        .ellipse(-30, -34, 3.8, 7.5)
        .fill({ color: 0xe0f2fe, alpha: 0.82 })
        .ellipse(26, -46, 3.5, 7)
        .fill({ color: 0xbae6fd, alpha: 0.78 })
        .ellipse(0, -60, 4.2, 8.5)
        .fill({ color: 0xffffff, alpha: 0.82 });
      container.addChild(wisps);
      this.teleportCircles.push({ ringOuter, ringInner, wisps });

      if (prop.label) {
        const lbl = new Text({
          text: `✦ ${prop.label}`,
          style: {
            fontFamily: '"Noto Serif SC", "Microsoft YaHei", sans-serif',
            fontSize: 13,
            fontWeight: 'bold',
            fill: 0xbae6fd,
            stroke: { color: 0x0f172a, width: 3.5 },
          },
        });
        lbl.anchor.set(0.5, 1);
        lbl.position.set(0, -82);
        container.addChild(lbl);
      }
      this.cullables.push({ node: container, sx: scr.sx, sy: scr.sy, pad: 320 });
      this.decalLayer.addChild(container);
      return;
    } else if (prop.kind === 'lantern') {
      const propAsset =
        this.registry.getPropAsset('lantern') ?? this.registry.getPropAsset(prop.assetKey);
      if (propAsset) {
        const sp = new Sprite(propAsset.texture);
        sp.anchor.set(propAsset.meta.anchorX, propAsset.meta.anchorY);
        const targetPxW = propAsset.meta.worldUnitsWidth * PX_PER_WORLD_METER;
        sp.scale.set((targetPxW / Math.max(1, propAsset.meta.width)) * (prop.scale ?? 1.0));
        container.addChild(sp);
      } else {
        const tex = this.registry.getPropTexture('lantern');
        if (tex) {
          const sp = new Sprite(tex);
          sp.anchor.set(0.5, 0.9);
          container.addChild(sp);
        }
      }
      this.cullables.push({ node: container, sx: scr.sx, sy: scr.sy, pad: 140 });
    } else if (prop.kind === 'moon_gate') {
      const propAsset =
        this.registry.getPropAsset(prop.kind) ?? this.registry.getPropAsset(prop.assetKey);
      if (propAsset) {
        const targetPxW = propAsset.meta.worldUnitsWidth * PX_PER_WORLD_METER;
        const scale = (targetPxW / Math.max(1, propAsset.meta.width)) * (prop.scale ?? 1.0);
        // 仅在左右石基脚下绘制紧贴 2:1 等距轴线的接地阴影，门洞中央保持透空杜绝悬浮感
        const shadow = new Graphics();
        const addPlinthStrip = (x0: number, x1: number) => {
          const sx0 = x0 * scale;
          const sx1 = x1 * scale;
          const sy0 = sx0 * 0.5;
          const sy1 = sx1 * 0.5;
          const fx = -6 * scale;
          const fy = 3 * scale;
          const bx = 28 * scale;
          const by = -14 * scale;
          shadow
            .poly([
              sx0 + fx,
              sy0 + fy,
              sx1 + fx,
              sy1 + fy,
              sx1 + bx,
              sy1 + by,
              sx0 + bx,
              sy0 + by,
            ])
            .fill({ color: 0x16201a, alpha: 0.22 });
        };
        addPlinthStrip(-130, -32);
        addPlinthStrip(32, 130);
        container.addChild(shadow);

        const sp = new Sprite(propAsset.texture);
        sp.anchor.set(propAsset.meta.anchorX, propAsset.meta.anchorY);
        sp.scale.set(scale);
        // 原图墙基斜率约 98/256 (0.383)，施加 skew.y = 0.117 使墙柱保持竖直且墙基严丝合缝贴合 2:1 砖缝
        sp.skew.y = 0.117;
        container.addChild(sp);
      }
      this.cullables.push({ node: container, sx: scr.sx, sy: scr.sy, pad: 340 });
    } else {
      const propAsset =
        this.registry.getPropAsset(prop.kind) ?? this.registry.getPropAsset(prop.assetKey);
      if (propAsset) {
        if (propAsset.meta.worldUnitsWidth >= 2.2) {
          const shadow = new Graphics();
          shadow
            .ellipse(0, 2, propAsset.meta.worldUnitsWidth * 9, propAsset.meta.worldUnitsWidth * 4.5)
            .fill({ color: 0x16201a, alpha: 0.22 });
          container.addChild(shadow);
        }
        const sp = new Sprite(propAsset.texture);
        sp.anchor.set(propAsset.meta.anchorX, propAsset.meta.anchorY);
        const targetPxW = propAsset.meta.worldUnitsWidth * PX_PER_WORLD_METER;
        sp.scale.set((targetPxW / Math.max(1, propAsset.meta.width)) * (prop.scale ?? 1.0));
        container.addChild(sp);
        if (propAsset.meta.sway) {
          this.swayingTrees.push({ node: container, phase: prop.x * 0.13 + prop.z * 0.17 });
        }
      } else {
        const tex = this.registry.getPropTexture(prop.kind) ?? this.registry.getPropTexture('oak_tree');
        if (tex) {
          const sp = new Sprite(tex);
          sp.anchor.set(0.5, 0.92);
          sp.scale.set(prop.scale ?? 1.0);
          container.addChild(sp);
        }
        this.swayingTrees.push({ node: container, phase: (prop.x * 0.13 + prop.z * 0.17) });
      }
      this.cullables.push({ node: container, sx: scr.sx, sy: scr.sy, pad: 220 });
    }

    this.propNodes.push(container);
    this.worldSortableLayer.addChild(container);
  }

  /**
   * 沿 R=96m 环形安全区绘制真 3D 厚度青瓦白墙主城围墙（紧贴四门双柱留出通道，双坡琉璃瓦顶 + 立体石垛柱）
   */
  private buildStarterVillageWall(): void {
    const rOut = 97.4;
    const rMid = 96.0;
    const rIn = 94.6;
    const gateGapRad = 0.062;
    const segsPerQuadrant = 12;
    const plinthH = 16;
    const wallH = 58;
    const ridgeH = 78;

    const quadrants: Array<[number, number]> = [
      [gateGapRad, Math.PI * 0.5 - gateGapRad],
      [Math.PI * 0.5 + gateGapRad, Math.PI - gateGapRad],
      [Math.PI + gateGapRad, Math.PI * 1.5 - gateGapRad],
      [Math.PI * 1.5 + gateGapRad, Math.PI * 2 - gateGapRad],
    ];

    const drawPillar = (
      g: Graphics,
      px: number,
      py: number,
      w: number,
      h: number,
    ) => {
      g.roundRect(px - w * 0.5, py - h, w, h, 2)
        .fill({ color: 0x9b9588 })
        .stroke({ color: 0x6f695e, width: 1.4, alpha: 0.75 });
      g.poly([
        px - w * 0.65,
        py - h,
        px,
        py - h - 9,
        px + w * 0.65,
        py - h,
      ])
        .fill({ color: 0x3b819e })
        .stroke({ color: 0xd8b26a, width: 1.6, alpha: 0.9 });
    };

    for (const [qStart, qEnd] of quadrants) {
      for (let i = 0; i < segsPerQuadrant; i++) {
        const a0 = qStart + ((qEnd - qStart) * i) / segsPerQuadrant;
        const a1 = qStart + ((qEnd - qStart) * (i + 1)) / segsPerQuadrant;
        const aMid = (a0 + a1) * 0.5;

        const out0 = worldToIsoScreen(Math.cos(a0) * rOut, Math.sin(a0) * rOut);
        const out1 = worldToIsoScreen(Math.cos(a1) * rOut, Math.sin(a1) * rOut);
        const in0 = worldToIsoScreen(Math.cos(a0) * rIn, Math.sin(a0) * rIn);
        const in1 = worldToIsoScreen(Math.cos(a1) * rIn, Math.sin(a1) * rIn);
        const mid0 = worldToIsoScreen(Math.cos(a0) * rMid, Math.sin(a0) * rMid);
        const mid1 = worldToIsoScreen(Math.cos(a1) * rMid, Math.sin(a1) * rMid);
        const pMid = worldToIsoScreen(Math.cos(aMid) * rMid, Math.sin(aMid) * rMid);

        const seg = new Container();
        seg.position.set(pMid.sx, pMid.sy);
        seg.zIndex = Math.round(pMid.sy);

        const ox0 = out0.sx - pMid.sx;
        const oy0 = out0.sy - pMid.sy;
        const ox1 = out1.sx - pMid.sx;
        const oy1 = out1.sy - pMid.sy;
        const ix0 = in0.sx - pMid.sx;
        const iy0 = in0.sy - pMid.sy;
        const ix1 = in1.sx - pMid.sx;
        const iy1 = in1.sy - pMid.sy;
        const mx0 = mid0.sx - pMid.sx;
        const my0 = mid0.sy - pMid.sy;
        const mx1 = mid1.sx - pMid.sx;
        const my1 = mid1.sy - pMid.sy;

        // Determine which vertical face is closer to camera (greater screen Y)
        const outIsFront = oy0 + oy1 >= iy0 + iy1;
        const fx0 = outIsFront ? ox0 : ix0;
        const fy0 = outIsFront ? oy0 : iy0;
        const fx1 = outIsFront ? ox1 : ix1;
        const fy1 = outIsFront ? oy1 : iy1;

        const g = new Graphics();

        // 1. Ground shadow footprint
        g.poly([ox0, oy0 + 4, ox1, oy1 + 4, ix1, iy1 + 4, ix0, iy0 + 4]).fill({
          color: 0x16201a,
          alpha: 0.2,
        });

        // 2. End cap face (visible on left/right side edges of the circle)
        g.poly([
          ox0, oy0, ix0, iy0,
          ix0, iy0 - wallH, ox0, oy0 - wallH,
        ]).fill({ color: 0xd5ccb9 });
        g.poly([
          ox1, oy1, ix1, iy1,
          ix1, iy1 - wallH, ox1, oy1 - wallH,
        ]).fill({ color: 0xd5ccb9 });

        // 3. Stone plinth base & warm white plaster wall body
        g.poly([fx0, fy0, fx1, fy1, fx1, fy1 - plinthH, fx0, fy0 - plinthH])
          .fill({ color: 0x8e897e })
          .stroke({ color: 0x6f695e, width: 1.4, alpha: 0.65 });

        const wallColor = outIsFront ? 0xf3ede0 : 0xe4dccb;
        g.poly([
          fx0, fy0 - plinthH, fx1, fy1 - plinthH,
          fx1, fy1 - wallH, fx0, fy0 - wallH,
        ])
          .fill({ color: wallColor })
          .stroke({ color: 0xc2b8a3, width: 1.2, alpha: 0.7 });

        // Under-eave warm wooden shadow strip
        g.poly([
          fx0, fy0 - wallH + 6, fx1, fy1 - wallH + 6,
          fx1, fy1 - wallH, fx0, fy0 - wallH,
        ]).fill({ color: 0x8e4b3a, alpha: 0.85 });

        // 4. 3D double-pitched blue-grey glazed roof slopes (back slope first, then front slope)
        const backSlope = [
          outIsFront ? ix0 : ox0,
          (outIsFront ? iy0 : oy0) - wallH,
          outIsFront ? ix1 : ox1,
          (outIsFront ? iy1 : oy1) - wallH,
          mx1,
          my1 - ridgeH,
          mx0,
          my0 - ridgeH,
        ];
        const frontSlope = [
          fx0,
          fy0 - wallH + 2,
          fx1,
          fy1 - wallH + 2,
          mx1,
          my1 - ridgeH,
          mx0,
          my0 - ridgeH,
        ];
        g.poly(backSlope).fill({ color: 0x2b6882 });
        g.poly(frontSlope)
          .fill({ color: outIsFront ? 0x458ea9 : 0x397f9a })
          .stroke({ color: 0x24556b, width: 1.4, alpha: 0.85 });

        // Roof tile ribs
        for (let t = 1; t < 4; t++) {
          const u = t / 4;
          const rx = fx0 + (fx1 - fx0) * u;
          const ry = fy0 + (fy1 - fy0) * u - wallH + 2;
          const tx = mx0 + (mx1 - mx0) * u;
          const ty = my0 + (my1 - my0) * u - ridgeH;
          g.moveTo(rx, ry).lineTo(tx, ty).stroke({ color: 0x2b6882, width: 1.3, alpha: 0.65 });
        }

        // Golden roof ridge line
        g.moveTo(mx0, my0 - ridgeH)
          .lineTo(mx1, my1 - ridgeH)
          .stroke({ color: 0xddb668, width: 4, alpha: 0.96 });

        // Stone pillars every 2 segments and flanking each gate opening
        if (i % 2 === 0 || i === 0) {
          drawPillar(g, fx0, fy0, 11, wallH + 2);
        }
        if (i === segsPerQuadrant - 1) {
          drawPillar(g, fx1, fy1, 11, wallH + 2);
        }

        seg.addChild(g);
        this.propNodes.push(seg);
        this.worldSortableLayer.addChild(seg);
        this.cullables.push({ node: seg, sx: pMid.sx, sy: pMid.sy, pad: 460 });
      }
    }
  }

  spawnClickRipple(x: number, z: number, color = 0x5eead4): void {
    const scr = worldToIsoScreen(x, z);
    const g = new Graphics();
    g.position.set(scr.sx, scr.sy);
    this.decalLayer.addChild(g);
    this.ripples.push({ g, life: 0, maxLife: 0.45 });
    g.ellipse(0, 0, 14, 7).stroke({ color, width: 2.5, alpha: 0.9 });
  }

  updateNavPath(
    origin: { x: number; z: number } | null,
    waypoints: ReadonlyArray<{ x: number; z: number }>,
    nowSec: number,
  ): void {
    if (!origin || waypoints.length === 0) {
      if (this.navPathG.visible) {
        this.navPathG.clear();
        this.navPathG.visible = false;
      }
      return;
    }

    const pts = [origin, ...waypoints].map((p) => worldToIsoScreen(p.x, p.z));
    let totalLen = 0;
    const segLens: number[] = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const len = Math.hypot(pts[i + 1]!.sx - pts[i]!.sx, pts[i + 1]!.sy - pts[i]!.sy);
      segLens.push(len);
      totalLen += len;
    }
    if (totalLen < 8) {
      if (this.navPathG.visible) {
        this.navPathG.clear();
        this.navPathG.visible = false;
      }
      return;
    }

    const g = this.navPathG;
    g.visible = true;
    g.clear();

    const dashLen = 14;
    const gapLen = 10;
    const period = dashLen + gapLen;
    // Animate dashes flowing from the player's feet toward the destination
    const phase = ((nowSec * 36) % period + period) % period;

    const drawDashPass = (color: number, width: number, alpha: number) => {
      let localCum = 0;
      for (let i = 0; i < segLens.length; i++) {
        const len = segLens[i]!;
        if (len < 0.5) {
          localCum += len;
          continue;
        }
        const a = pts[i]!;
        const b = pts[i + 1]!;
        const dx = b.sx - a.sx;
        const dy = b.sy - a.sy;
        const segStart = localCum;
        const segEnd = localCum + len;
        let d = Math.floor((segStart + phase - dashLen) / period) * period - phase;
        while (d < segEnd) {
          const s0 = Math.max(segStart, d);
          const s1 = Math.min(segEnd, d + dashLen);
          if (s1 > s0 + 0.5) {
            const t0 = (s0 - segStart) / len;
            const t1 = (s1 - segStart) / len;
            g.moveTo(a.sx + dx * t0, a.sy + dy * t0).lineTo(a.sx + dx * t1, a.sy + dy * t1);
          }
          d += period;
        }
        localCum = segEnd;
      }
      g.stroke({ color, width, alpha, cap: 'round' });
    };

    // Ink underlay + bright jade highlight dashes
    drawDashPass(0x0b1718, 6, 0.42);
    drawDashPass(0x6ee7b7, 2.8, 0.92);

    // Intermediate waypoint corner dots (skip overly dense points)
    let lastDotX = pts[0]!.sx;
    let lastDotY = pts[0]!.sy;
    for (let i = 1; i < pts.length - 1; i++) {
      const p = pts[i]!;
      if (Math.hypot(p.sx - lastDotX, p.sy - lastDotY) < 18) continue;
      lastDotX = p.sx;
      lastDotY = p.sy;
      g.circle(p.sx, p.sy, 3.2)
        .fill({ color: 0xf2cf82, alpha: 0.95 })
        .stroke({ color: 0x0c1416, width: 1.2, alpha: 0.85 });
    }

    // Pulsing isometric destination ellipse & floating diamond beacon
    const end = pts[pts.length - 1]!;
    const pulse = 1 + Math.sin(nowSec * 4.8) * 0.08;
    const floatY = -11 - Math.sin(nowSec * 4.2) * 3;
    g.ellipse(end.sx, end.sy, 16 * pulse, 8 * pulse)
      .fill({ color: 0x6ee7b7, alpha: 0.14 })
      .stroke({ color: 0x6ee7b7, width: 2.2, alpha: 0.92 });
    g.ellipse(end.sx, end.sy, 7 * pulse, 3.5 * pulse)
      .fill({ color: 0xf2cf82, alpha: 0.42 })
      .stroke({ color: 0x0c1416, width: 1, alpha: 0.7 });
    g.poly([
      { x: end.sx, y: end.sy + floatY - 7 },
      { x: end.sx + 5, y: end.sy + floatY },
      { x: end.sx, y: end.sy + floatY + 7 },
      { x: end.sx - 5, y: end.sy + floatY },
    ])
      .fill({ color: 0xf6dfad, alpha: 0.95 })
      .stroke({ color: 0x0c1416, width: 1.3, alpha: 0.9 });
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
    // Animate creek shimmer, glowing teleport rune circles, and waterwheel splash foam
    if (this.creekShimmer) {
      this.creekShimmer.alpha = 0.68 + Math.sin(nowSec * 2.2) * 0.16;
      this.creekShimmer.position.y = Math.sin(nowSec * 1.4) * 3;
    }
    for (const tc of this.teleportCircles) {
      const pulse = 0.97 + Math.sin(nowSec * 3.1) * 0.04;
      tc.ringOuter.scale.set(pulse);
      tc.ringInner.alpha = 0.72 + Math.sin(nowSec * 4.6) * 0.28;
      tc.wisps.position.y = Math.sin(nowSec * 2.4) * 5;
      tc.wisps.alpha = 0.72 + Math.cos(nowSec * 3.4) * 0.25;
    }
    for (const ww of this.waterwheelEffects) {
      ww.splashG.alpha = 0.62 + Math.sin(nowSec * 6.5) * 0.26;
      ww.splashG.scale.set(0.95 + Math.sin(nowSec * 5.2) * 0.06);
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
    for (const item of this.animatedProps) {
      if (!item.container.visible) continue;
      const anim = this.registry.getMiscAnim(item.animKey);
      if (!anim || anim.frames.length === 0) continue;
      const idx = Math.floor((nowSec + item.phase) * anim.meta.fps) % anim.frames.length;
      item.sprite.texture = anim.frames[idx]!;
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
