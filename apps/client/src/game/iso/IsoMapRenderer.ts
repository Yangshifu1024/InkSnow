import { Container, Graphics, Rectangle, Sprite, Text, Texture, TilingSprite } from 'pixi.js';
import {
  ISO_HALF_H,
  ISO_HALF_W,
  STARTER_VILLAGE_BRIDGE_ZS,
  STARTER_VILLAGE_WALL_GATE_HALF,
  STARTER_VILLAGE_WALL_HALF,
  STARTER_VILLAGE_WALL_STRAIGHT_END,
  TAOXI_BRIDGES,
  TAOXI_STRONGHOLDS,
  WORLD_MAPS,
  buildIsoMapData,
  getStarterVillageCreekEdges,
  worldToIsoScreen,
  type IsoMapData,
  type IsoPropSpec,
  type MapId,
} from '@inksnow/shared';
import type { IsoSpriteRegistry, MiscAnimKey } from './IsoSpriteRegistry.js';
import {
  IsoChunkedTerrainLayer,
  computeTerrainWorldPlacement,
} from './IsoChunkedTerrain.js';

const PX_PER_WORLD_METER = ISO_HALF_W * Math.SQRT2; // 28 * sqrt(2) ≈ 39.598

/**
 * Pure screen-space AABB overlap test for frustum culling ground decals, water layers, and props.
 */
export function intersectsIsoViewBounds(
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  viewMinX: number,
  viewMaxX: number,
  viewMinY: number,
  viewMaxY: number,
  pad = 0,
): boolean {
  return (
    maxX + pad >= viewMinX &&
    minX - pad <= viewMaxX &&
    maxY + pad >= viewMinY &&
    minY - pad <= viewMaxY
  );
}

/**
 * Returns true when all 4 corners of the screen-space viewport lie comfortably inside the
 * isometric world diamond [-halfExtent, halfExtent]^2, allowing the base grass stencil mask to be skipped.
 */
export function isViewportInsideIsoDiamond(
  viewMinX: number,
  viewMaxX: number,
  viewMinY: number,
  viewMaxY: number,
  halfExtent: number,
  marginWorld = 4,
): boolean {
  const limit = halfExtent - marginWorld;
  if (limit <= 0) return false;
  const inv2W = 1 / (2 * ISO_HALF_W);
  const inv2H = 1 / (2 * ISO_HALF_H);
  const corners: ReadonlyArray<readonly [number, number]> = [
    [viewMinX, viewMinY],
    [viewMaxX, viewMinY],
    [viewMaxX, viewMaxY],
    [viewMinX, viewMaxY],
  ];
  for (const [sx, sy] of corners) {
    if (Math.abs(sx) * inv2W + Math.abs(sy) * inv2H > limit) {
      return false;
    }
  }
  return true;
}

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
  private groundCullables: Array<{
    node: Container;
    mask?: Graphics;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
  }> = [];
  private baseGrassTiling: TilingSprite | null = null;
  private baseGrassMask: Graphics | null = null;
  private baseGrassHalfExtent = 0;
  private occludables: Array<{
    node: Container;
    sx: number;
    sy: number;
    halfW: number;
    heightPx: number;
  }> = [];
  private swayingTrees: Array<{ node: Container; phase: number }> = [];
  private animatedProps: Array<{
    container: Container;
    sprite: Sprite;
    animKey: MiscAnimKey;
    phase: number;
  }> = [];
  private creekShimmers: Array<{
    node: Graphics;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
  }> = [];
  private creekWaterTilings: Array<{
    tiling: TilingSprite;
    mask: Graphics;
    speedX: number;
    speedY: number;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
  }> = [];
  private cloudShadows: Array<{
    node: Graphics;
    baseX: number;
    baseY: number;
    speed: number;
    span: number;
    rw: number;
    rh: number;
  }> = [];
  private lanternHalos: Array<{ g: Graphics; phase: number; sx: number; sy: number }> = [];
  private ambientParticles: Array<{
    g: Graphics;
    kind: 'petal' | 'leaf' | 'smoke' | 'ember' | 'snow';
    originX: number;
    originY: number;
    life: number;
    maxLife: number;
    vx: number;
    vy: number;
    phase: number;
  }> = [];
  private ripples: RippleEffect[] = [];
  private teleportCircles: Array<{
    ringOuter: Graphics;
    ringInner: Graphics;
    wisps: Graphics;
    sx: number;
    sy: number;
  }> = [];
  private waterwheelEffects: Array<{ splashG: Graphics; sx: number; sy: number }> = [];
  private navPathG: Graphics;
  private targetRing: Graphics;
  private targetRingGeomKey = '';
  private ambientOverlay: Graphics;
  private chunkedTerrain: IsoChunkedTerrainLayer | null = null;
  private conceptOverlayContainer: Container | null = null;
  private conceptOverlaySprite: Sprite | null = null;
  private conceptOverlayGrid: Graphics | null = null;
  private conceptOverlayTex: Texture | null = null;
  private conceptOverlayMode = 0;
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
    const useChunkedTerrainParam =
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('chunkedTerrain') === '1';
    const terrainPromise = useChunkedTerrainParam
      ? IsoChunkedTerrainLayer.tryLoad(
          mapId,
          WORLD_MAPS[mapId].halfExtent,
          this.registry,
          mapId === 'crimson_forge',
        )
      : Promise.resolve(null);
    let data: IsoMapData | null = null;
    try {
      const res = await fetch(`./assets/iso/maps/${mapId}.json`);
      if (res.ok) {
        data = (await res.json()) as IsoMapData;
      }
    } catch {
      // Fall back to deterministic generator
    }
    const nextTerrain = await terrainPromise;
    if (!data) {
      data = buildIsoMapData(mapId);
    }
    if (token !== this.buildToken) {
      nextTerrain?.dispose();
      return this.mapData;
    }

    this.mapData = data;
    this.rebuildVisuals(data, nextTerrain);
    return data;
  }

  cycleConceptOverlayMode(): number {
    this.conceptOverlayMode = (this.conceptOverlayMode + 1) % 3;
    this.applyConceptOverlayMode();
    return this.conceptOverlayMode;
  }

  private applyConceptOverlayMode(): void {
    if (!this.conceptOverlayContainer) return;
    if (this.conceptOverlayMode === 0) {
      this.conceptOverlayContainer.visible = false;
      return;
    }
    this.conceptOverlayContainer.visible = true;
    if (this.conceptOverlaySprite) {
      this.conceptOverlaySprite.alpha = this.conceptOverlayMode === 1 ? 0.48 : 0.82;
    }
    if (this.conceptOverlayGrid) {
      this.conceptOverlayGrid.visible = this.conceptOverlayMode === 1;
    }
  }

  private disposeConceptOverlay(): void {
    if (this.conceptOverlayContainer) {
      this.decalLayer.removeChild(this.conceptOverlayContainer);
      this.conceptOverlayContainer.destroy({ children: true });
      this.conceptOverlayContainer = null;
    }
    this.conceptOverlaySprite = null;
    this.conceptOverlayGrid = null;
    if (this.conceptOverlayTex) {
      this.conceptOverlayTex.destroy(true);
      this.conceptOverlayTex = null;
    }
  }

  private buildConceptOverlay(data: IsoMapData, token: number): void {
    if (
      typeof window === 'undefined' ||
      new URLSearchParams(window.location.search).get('overlay') !== 'concept'
    ) {
      return;
    }
    const container = new Container();
    const grid = new Graphics();
    const cs = data.cellSize;
    const ext = data.halfExtent;
    for (const [gx, gz, flags] of data.blockedCells) {
      const wx = -ext + (gx + 0.5) * cs;
      const wz = -ext + (gz + 0.5) * cs;
      const h = cs * 0.48;
      const poly = [
        worldToIsoScreen(wx - h, wz - h),
        worldToIsoScreen(wx + h, wz - h),
        worldToIsoScreen(wx + h, wz + h),
        worldToIsoScreen(wx - h, wz + h),
      ].map((p) => ({ x: p.sx, y: p.sy }));
      const isWater = (flags & 0x60) === 0x40;
      grid.poly(poly).fill({ color: isWater ? 0x38bdf8 : 0xef4444, alpha: 0.32 });
    }
    container.addChild(grid);
    this.decalLayer.addChildAt(container, 0);
    this.conceptOverlayContainer = container;
    this.conceptOverlayGrid = grid;
    this.applyConceptOverlayMode();

    const tryUrls = [
      `./assets/iso/ui/${data.mapId}_map.webp`,
      `./assets/iso/ui/${data.mapId}_map.png`,
    ];
    const tryLoad = (idx: number) => {
      if (idx >= tryUrls.length || token !== this.buildToken) return;
      const img = new Image();
      img.onload = () => {
        if (token !== this.buildToken || !this.conceptOverlayContainer) return;
        const tex = Texture.from(img);
        tex.source.scaleMode = 'linear';
        const sprite = new Sprite(tex);
        const isWide2To1 = img.naturalWidth > img.naturalHeight * 1.5;
        const uv = this.chunkedTerrain?.manifest.diamondVerticesUv ??
          (isWide2To1
            ? {
                top: [0.5, 0.03125] as [number, number],
                right: [0.96875, 0.5] as [number, number],
                bottom: [0.5, 0.96875] as [number, number],
                left: [0.03125, 0.5] as [number, number],
              }
            : {
                top: [0.5, 0] as [number, number],
                right: [1, 0.5] as [number, number],
                bottom: [0.5, 1] as [number, number],
                left: [0, 0.5] as [number, number],
              });
        const placement = computeTerrainWorldPlacement(ext, {
          fullWidth: img.naturalWidth,
          fullHeight: img.naturalHeight,
          chunkWidth: img.naturalWidth,
          chunkHeight: img.naturalHeight,
          diamondVerticesUv: uv,
        });
        sprite.position.set(placement.originX, placement.originY);
        sprite.width = placement.worldImgW;
        sprite.height = placement.worldImgH;
        this.conceptOverlayTex = tex;
        this.conceptOverlaySprite = sprite;
        this.conceptOverlayContainer.addChildAt(sprite, 0);
        this.applyConceptOverlayMode();
      };
      img.onerror = () => tryLoad(idx + 1);
      img.src = tryUrls[idx]!;
    };
    tryLoad(0);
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

  private rebuildVisuals(
    data: IsoMapData,
    nextTerrain: IsoChunkedTerrainLayer | null = null,
  ): void {
    const currentToken = this.buildToken;
    if (this.chunkedTerrain) {
      this.groundLayer.removeChild(this.chunkedTerrain);
      this.chunkedTerrain.dispose();
      this.chunkedTerrain = null;
    }
    this.disposeConceptOverlay();
    this.clearLayer(this.groundLayer);
    this.clearLayer(this.decalLayer, [this.navPathG, this.targetRing]);
    this.chunkedTerrain = nextTerrain;
    const useChunkedTerrain = Boolean(
      nextTerrain && nextTerrain.manifest.skipProceduralDecals !== false,
    );
    this.navPathG.clear();
    this.navPathG.visible = false;
    this.targetRing.clear();
    this.targetRing.visible = false;
    this.targetRingGeomKey = '';
    for (const n of this.propNodes) {
      this.worldSortableLayer.removeChild(n);
      n.destroy({ children: true });
    }
    this.propNodes = [];
    this.cullables = [];
    this.groundCullables = [];
    this.baseGrassTiling = null;
    this.baseGrassMask = null;
    this.baseGrassHalfExtent = 0;
    this.occludables = [];
    this.swayingTrees = [];
    this.animatedProps = [];
    this.creekShimmers = [];
    this.creekWaterTilings = [];
    this.cloudShadows = [];
    this.lanternHalos = [];
    this.ambientParticles = [];
    this.ripples = [];
    this.clearLayer(this.ambientLayer, [this.ambientOverlay]);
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

    const resolveBaseTileKey = (
      id: MapId,
    ):
      | 'grass'
      | 'pine_forest'
      | 'autumn_leaf'
      | 'waterfall_stone'
      | 'bamboo_moss'
      | 'marsh_flower'
      | 'forge_ochre'
      | 'snow_stone'
      | 'snow_field' => {
      switch (id) {
        case 'cuisong_forest':
          return 'pine_forest';
        case 'redmaple_valley':
          return 'autumn_leaf';
        case 'waterfall_plank':
          return 'waterfall_stone';
        case 'bamboo_mist':
          return 'bamboo_moss';
        case 'herb_marsh':
          return 'marsh_flower';
        case 'crimson_forge':
          return 'forge_ochre';
        case 'snowlisten_pass':
          return 'snow_stone';
        case 'snow_summit':
        case 'paragon_realm':
          return 'snow_field';
        default:
          return 'grass';
      }
    };
    const isForgeMap = data.mapId === 'crimson_forge';
    const isSnowMap =
      data.mapId === 'snowlisten_pass' ||
      data.mapId === 'snow_summit' ||
      data.mapId === 'paragon_realm';

    if (useChunkedTerrain && nextTerrain) {
      this.groundLayer.addChild(groundG);
      this.groundLayer.addChild(nextTerrain);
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
        .stroke({ color: 0xf2cf82, width: 2.5, alpha: 0.36 });
      this.groundLayer.addChild(safeRingG);
    } else {
    const grassTile =
      this.registry.getTilePattern(resolveBaseTileKey(data.mapId)) ??
      this.registry.getTilePattern('grass');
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
      this.baseGrassTiling = grassTiling;
      this.baseGrassMask = grassMask;
      this.baseGrassHalfExtent = ext;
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
    const blueBrickTile = this.registry.getTilePattern('blue_brick');
    const earthTile = this.registry.getTilePattern('earth');
    const grassTilePattern = this.registry.getTilePattern('grass');
    const autumnTile = this.registry.getTilePattern('autumn_leaf');
    const barrenTile = this.registry.getTilePattern('barren_rock');
    const waterfallStoneTile = this.registry.getTilePattern('waterfall_stone');
    const bambooTile = this.registry.getTilePattern('bamboo_moss');
    const lavaStreamTile = this.registry.getTilePattern('lava_stream');
    const creekWaterTile = this.registry.getTilePattern('creek_water');

    // Macro sunlit/dappled-shade ground variation to eliminate wallpaper repetition
    const macroG = new Graphics();
    const macroPatches: Array<[number, number, number, number, number, number]> =
      data.mapId === 'taoxi_road'
        ? [
            // 桃溪春野青绿 + 东南桃林柔暖日光 + 北谷青翠林荫
            [96, 120, 120, 72, 0xf7cfd6, 0.08],
            [-68, 126, 96, 58, 0xf7e3a8, 0.07],
            [24, -148, 120, 68, 0x3b6e49, 0.08],
            [-172, -18, 86, 54, 0x62a898, 0.07],
            [176, -42, 82, 52, 0x6f9e52, 0.07],
          ]
        : data.mapId === 'starter_village'
          ? [
              // 2:1 母图四向分区柔光微变，消除平铺地砖重复感
              [-235, -235, 130, 82, 0xd8a862, 0.08], // NW 黄土荒坡暖赭
              [120, -220, 140, 84, 0xe8b862, 0.085], // NE 秋枫金暖
              [268, -228, 92, 68, 0x8ea0ab, 0.08], // ENE 乱石坪冷灰青
              [180, 210, 128, 76, 0x3b6e49, 0.075], // SE 竹林梯田翠绿
              [-190, 200, 135, 80, 0xf7cfd6, 0.075], // SW 桃林晴暖粉光
              [-20, 120, 110, 62, 0xffe49e, 0.06],
              [35, -135, 110, 60, 0xf2df9b, 0.055],
            ]
          : [];
    for (const [mx, mz, rx, ry, color, alpha] of macroPatches) {
      const mp = worldToIsoScreen(mx, mz);
      macroG.ellipse(mp.sx, mp.sy, rx * 28, ry * 14).fill({ color, alpha });
    }
    this.groundLayer.addChild(macroG);

    const buildTiledRect = (
      pts: Array<{ sx: number; sy: number }>,
      tile: NonNullable<typeof stoneTile>,
      alpha: number,
      scaleFallback: number,
      targetList?: Container[],
      scaleYFactor = 1.0,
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
      tiling.tileScale.set(tScale, tScale * scaleYFactor);
      tiling.alpha = alpha;
      const maskG = new Graphics()
        .poly(pts.map((p) => ({ x: p.sx, y: p.sy })))
        .fill({ color: 0xffffff });
      tiling.mask = maskG;
      this.groundCullables.push({ node: tiling, mask: maskG, minX, maxX, minY, maxY });
      if (targetList) {
        targetList.push(maskG, tiling);
      } else {
        this.groundLayer.addChild(maskG, tiling);
      }
    };

    const renderOrganicDirtStrip = (
      rawPts: ReadonlyArray<{ x: number; z: number }>,
      baseHalfW: number,
      taperStart: boolean,
      taperEnd: boolean,
      pinchNearBridge = false,
      seedPhase = 0,
    ) => {
      if (rawPts.length < 2) return;
      // 1) Catmull-Rom smooth subdivision
      const sampled: Array<{ x: number; z: number }> = [];
      for (let i = 0; i < rawPts.length - 1; i++) {
        const p0 = rawPts[Math.max(0, i - 1)]!;
        const p1 = rawPts[i]!;
        const p2 = rawPts[i + 1]!;
        const p3 = rawPts[Math.min(rawPts.length - 1, i + 2)]!;
        const segLen = Math.hypot(p2.x - p1.x, p2.z - p1.z);
        const steps = Math.max(4, Math.ceil(segLen / 4));
        for (let s = 0; s < steps; s++) {
          const t = s / steps;
          const t2 = t * t;
          const t3 = t2 * t;
          sampled.push({
            x:
              0.5 *
              (2 * p1.x +
                (-p0.x + p2.x) * t +
                (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
                (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
            z:
              0.5 *
              (2 * p1.z +
                (-p0.z + p2.z) * t +
                (2 * p0.z - 5 * p1.z + 4 * p2.z - p3.z) * t2 +
                (-p0.z + 3 * p1.z - 3 * p2.z + p3.z) * t3),
          });
        }
      }
      sampled.push(rawPts[rawPts.length - 1]!);

      const cumLen: number[] = [0];
      for (let i = 1; i < sampled.length; i++) {
        const dx = sampled[i]!.x - sampled[i - 1]!.x;
        const dz = sampled[i]!.z - sampled[i - 1]!.z;
        cumLen.push(cumLen[i - 1]! + Math.hypot(dx, dz));
      }
      const totalLen = Math.max(1, cumLen[cumLen.length - 1]!);
      const taperSpan = Math.min(24, totalLen * 0.14);

      const buildCap = (
        center: { x: number; z: number },
        tx: number,
        tz: number,
        nx: number,
        nz: number,
        hw: number,
      ): Array<{ sx: number; sy: number }> => {
        const cap: Array<{ sx: number; sy: number }> = [];
        const steps = 5;
        for (let k = 1; k < steps; k++) {
          const ang = (k / steps) * Math.PI;
          const along = Math.sin(ang) * hw * 0.65;
          const across = Math.cos(ang) * hw;
          cap.push(worldToIsoScreen(center.x + tx * along + nx * across, center.z + tz * along + nz * across));
        }
        return cap;
      };

      const makeRibbon = (extraHalfW: number, wobAmp: number, phaseShift: number) => {
        const left: Array<{ sx: number; sy: number }> = [];
        const right: Array<{ sx: number; sy: number }> = [];
        let startTx = 1;
        let startTz = 0;
        let startHw = baseHalfW + extraHalfW;
        let endTx = 1;
        let endTz = 0;
        let endHw = baseHalfW + extraHalfW;

        for (let i = 0; i < sampled.length; i++) {
          const cur = sampled[i]!;
          const prev = sampled[Math.max(0, i - 1)]!;
          const next = sampled[Math.min(sampled.length - 1, i + 1)]!;
          let tx = next.x - prev.x;
          let tz = next.z - prev.z;
          const len = Math.hypot(tx, tz) || 1;
          tx /= len;
          tz /= len;
          const nx = -tz;
          const nz = tx;

          const sDist = cumLen[i]!;
          const eDist = totalLen - sDist;
          let endFactor = 1.0;
          if (taperStart && sDist < taperSpan) {
            const u = sDist / taperSpan;
            endFactor = Math.min(endFactor, 0.45 + 0.55 * (u * u * (3 - 2 * u)));
          }
          if (taperEnd && eDist < taperSpan) {
            const u = eDist / taperSpan;
            endFactor = Math.min(endFactor, 0.45 + 0.55 * (u * u * (3 - 2 * u)));
          }

          let bridgeFactor = 1.0;
          if (pinchNearBridge) {
            if (data.mapId === 'taoxi_road') {
              for (const br of TAOXI_BRIDGES) {
                const distB = Math.hypot(cur.x - br.x, cur.z - br.z);
                if (distB < 15) {
                  const t = Math.max(0, Math.min(1, (distB - 6) / 9));
                  bridgeFactor = Math.min(bridgeFactor, 0.6 + 0.4 * (t * t * (3 - 2 * t)));
                }
              }
            } else if (
              data.mapId === 'starter_village' &&
              STARTER_VILLAGE_BRIDGE_ZS.some((bz) => Math.abs(cur.z - bz) < 12)
            ) {
              const bx = getStarterVillageCreekEdges(cur.z).centerX;
              const dxBridge = Math.abs(cur.x - bx);
              if (dxBridge < 16) {
                const t = Math.max(0, Math.min(1, (dxBridge - 7) / 9));
                bridgeFactor = 0.62 + 0.38 * (t * t * (3 - 2 * t));
              }
            }
          }

          const lw =
            (Math.sin(sDist * 0.085 + seedPhase + phaseShift) * 0.62 +
              Math.cos(sDist * 0.21 + seedPhase * 1.7 + phaseShift) * 0.38) *
            wobAmp;
          const rw =
            (Math.cos(sDist * 0.078 - seedPhase * 0.8 + phaseShift) * 0.62 +
              Math.sin(sDist * 0.19 - seedPhase * 1.3 + phaseShift) * 0.38) *
            wobAmp;
          const hwL = Math.max(0.8, (baseHalfW + extraHalfW + lw) * endFactor * bridgeFactor);
          const hwR = Math.max(0.8, (baseHalfW + extraHalfW + rw) * endFactor * bridgeFactor);
          if (i === 0) {
            startTx = -tx;
            startTz = -tz;
            startHw = (hwL + hwR) * 0.5;
          }
          if (i === sampled.length - 1) {
            endTx = tx;
            endTz = tz;
            endHw = (hwL + hwR) * 0.5;
          }
          left.push(worldToIsoScreen(cur.x + nx * hwL, cur.z + nz * hwL));
          right.push(worldToIsoScreen(cur.x - nx * hwR, cur.z - nz * hwR));
        }

        const endCap = taperEnd
          ? buildCap(sampled[sampled.length - 1]!, endTx, endTz, -endTz, endTx, endHw)
          : [];
        const startCap = taperStart
          ? buildCap(sampled[0]!, startTx, startTz, startTz, -startTx, startHw)
          : [];
        return [...left, ...endCap, ...right.reverse(), ...startCap];
      };

      const outerEdge = makeRibbon(2.1, 0.55, 0.0);
      const midPoly = makeRibbon(0.85, 0.45, 1.3);
      const corePoly = makeRibbon(-0.2, 0.32, 2.5);
      const centerTrack = makeRibbon(-baseHalfW * 0.58, 0.18, 0.7);

      underRoadG
        .poly(outerEdge.map((p) => ({ x: p.sx, y: p.sy })))
        .fill({ color: 0xb7a070, alpha: 0.18 });
      if (earthTile) {
        buildTiledRect(midPoly, earthTile, 0.42, 0.65);
        buildTiledRect(corePoly, earthTile, 0.86, 0.65);
      } else {
        underRoadG
          .poly(corePoly.map((p) => ({ x: p.sx, y: p.sy })))
          .fill({ color: 0xcab082, alpha: 0.82 });
      }
      underRoadG
        .poly(centerTrack.map((p) => ({ x: p.sx, y: p.sy })))
        .fill({ color: 0xe2cfa4, alpha: 0.24 });
    };

    const underRoadG = new Graphics();
    const creekG = new Graphics();
    const creekLayers: Container[] = [];
    const creekShimmers: Graphics[] = [];
    const curbOverlays: Container[] = [];
    const roadOverlays: Container[] = [];
    const roadCurbOverlays: Container[] = [];
    const plazaOverlays: Container[] = [];

    // 青墨镇八角城墙内全覆盖暖浅石板底面（消除城内草皮空隙，主干大道与广场叠于其上）
    if (data.mapId === 'starter_village' && stoneTile) {
      const H = STARTER_VILLAGE_WALL_HALF;
      const E = STARTER_VILLAGE_WALL_STRAIGHT_END;
      const townOctPts = [
        worldToIsoScreen(-E, -H),
        worldToIsoScreen(E, -H),
        worldToIsoScreen(H, -E),
        worldToIsoScreen(H, E),
        worldToIsoScreen(E, H),
        worldToIsoScreen(-E, H),
        worldToIsoScreen(-H, E),
        worldToIsoScreen(-H, -E),
      ];
      buildTiledRect(townOctPts, stoneTile, 0.96, 0.42, undefined, 0.74);
    }

    for (const d of data.decals) {
      if (d.kind === 'creek') {
        // S 形多段线溪流 / 熔岩槽 / 冰溪（桃溪古道与 03-11 大域共用）
        if (d.points && d.points.length >= 2) {
          const pts = d.points;
          const baseHalfW = d.w * 0.5;
          const isLava = isForgeMap && d.colorHex.toLowerCase().includes('e0');
          const streamTile = isLava ? (lavaStreamTile ?? creekWaterTile) : creekWaterTile;
          const makePolyRibbon = (extraHalfW: number, wobAmp: number, phaseShift: number) => {
            const left: Array<{ x: number; y: number }> = [];
            const right: Array<{ x: number; y: number }> = [];
            for (let i = 0; i < pts.length; i++) {
              const prev = pts[Math.max(0, i - 1)]!;
              const cur = pts[i]!;
              const next = pts[Math.min(pts.length - 1, i + 1)]!;
              let tx = next.x - prev.x;
              let tz = next.z - prev.z;
              const len = Math.hypot(tx, tz) || 1;
              tx /= len;
              tz /= len;
              const nx = -tz;
              const nz = tx;
              const nearBridge =
                data.mapId === 'taoxi_road' &&
                TAOXI_BRIDGES.some((b) => Math.hypot(cur.x - b.x, cur.z - b.z) < 14);
              const pinch = nearBridge ? 0.2 : 1.0;
              const lw = (Math.sin(i * 0.7 + phaseShift) * 0.6 + Math.cos(i * 1.4 - phaseShift) * 0.4) * wobAmp * pinch;
              const rw = (Math.cos(i * 0.65 - phaseShift) * 0.6 + Math.sin(i * 1.3 + phaseShift) * 0.4) * wobAmp * pinch;
              const pl = worldToIsoScreen(cur.x + nx * (baseHalfW + extraHalfW + lw), cur.z + nz * (baseHalfW + extraHalfW + lw));
              const pr = worldToIsoScreen(cur.x - nx * (baseHalfW + extraHalfW + rw), cur.z - nz * (baseHalfW + extraHalfW + rw));
              left.push({ x: pl.sx, y: pl.sy });
              right.push({ x: pr.sx, y: pr.sy });
            }
            return [...left, ...right.reverse()];
          };

          if (isLava) {
            creekG
              .poly(makePolyRibbon(4.0, 0.6, 0.4))
              .fill({ color: 0x6b3f2b, alpha: 0.42 })
              .poly(makePolyRibbon(2.2, 0.45, 1.5))
              .fill({ color: 0x8f4d28, alpha: 0.62 })
              .poly(makePolyRibbon(1.0, 0.3, 2.7))
              .fill({ color: 0xc9732a, alpha: 0.88 })
              .poly(makePolyRibbon(0.25, 0.2, 3.6))
              .fill({ color: 0xffb347, alpha: 0.94 });
          } else if (isSnowMap) {
            creekG
              .poly(makePolyRibbon(4.0, 0.6, 0.4))
              .fill({ color: 0x8baec4, alpha: 0.34 })
              .poly(makePolyRibbon(2.2, 0.45, 1.5))
              .fill({ color: 0xb6d3e6, alpha: 0.56 })
              .poly(makePolyRibbon(1.0, 0.3, 2.7))
              .fill({ color: 0xd9edf7, alpha: 0.88 })
              .poly(makePolyRibbon(0.25, 0.2, 3.6))
              .fill({ color: 0x88cde8, alpha: 0.94 });
          } else {
            creekG
              .poly(makePolyRibbon(4.0, 0.7, 0.4))
              .fill({ color: 0x6f9458, alpha: 0.34 })
              .poly(makePolyRibbon(2.3, 0.55, 1.5))
              .fill({ color: 0x9ab072, alpha: 0.46 })
              .poly(makePolyRibbon(1.2, 0.4, 2.7))
              .fill({ color: 0xcab88c, alpha: 0.84 })
              .poly(makePolyRibbon(0.25, 0.22, 3.6))
              .fill({ color: 0x7fd2da, alpha: 0.94 });
          }

          const waterPoly = makePolyRibbon(0.0, 0.0, 0.0);
          let wMinX = Infinity;
          let wMaxX = -Infinity;
          let wMinY = Infinity;
          let wMaxY = -Infinity;
          for (const p of waterPoly) {
            if (p.x < wMinX) wMinX = p.x;
            if (p.x > wMaxX) wMaxX = p.x;
            if (p.y < wMinY) wMinY = p.y;
            if (p.y > wMaxY) wMaxY = p.y;
          }
          if (streamTile) {
            const waterTiling = new TilingSprite({
              texture: streamTile.texture,
              width: Math.max(1, Math.ceil(wMaxX - wMinX)),
              height: Math.max(1, Math.ceil(wMaxY - wMinY)),
            });
            waterTiling.position.set(wMinX, wMinY);
            const wtScale = streamTile.meta.tileScale ?? 0.65;
            waterTiling.tileScale.set(wtScale, wtScale);
            waterTiling.alpha = 0.95;
            const waterMask = new Graphics().poly(waterPoly).fill({ color: 0xffffff });
            waterTiling.mask = waterMask;
            creekLayers.push(waterMask, waterTiling);
            this.creekWaterTilings.push({
              tiling: waterTiling,
              mask: waterMask,
              speedX: isLava ? -12 : -24,
              speedY: isLava ? 8 : 16,
              minX: wMinX,
              maxX: wMaxX,
              minY: wMinY,
              maxY: wMaxY,
            });
          } else {
            creekG.poly(waterPoly).fill({ color: isLava ? 0xf59e0b : 0x7ed4df, alpha: 0.94 });
          }

          const shimmer = new Graphics();
          const shimColor = isLava ? 0xffe082 : 0xe8fbff;
          for (let i = 0; i < pts.length; i += 3) {
            const p = pts[i]!;
            const sc = worldToIsoScreen(p.x, p.z);
            shimmer.ellipse(sc.sx, sc.sy, 20, 5).fill({ color: shimColor, alpha: 0.28 });
            if (i % 6 === 0) {
              shimmer.ellipse(sc.sx + 8, sc.sy - 2.5, 11, 2.8).fill({ color: 0xffffff, alpha: isLava ? 0.36 : 0.44 });
            }
          }
          this.creekShimmers.push({
            node: shimmer,
            minX: wMinX,
            maxX: wMaxX,
            minY: wMinY,
            maxY: wMaxY,
          });
          creekShimmers.push(shimmer);
          continue;
        }

        const getCreekEdges =
          data.mapId === 'starter_village' ? getStarterVillageCreekEdges : null;
        const creekZList: number[] = [];
        const zStart = d.z - d.d * 0.5;
        const zEnd = d.z + d.d * 0.5;
        for (let z = zStart; z < zEnd; z += 3) {
          creekZList.push(z);
        }
        creekZList.push(zEnd);

        const makeCreekRibbon = (
          extraHalfW: number,
          wobAmp: number,
          phaseShift: number,
        ) => {
          const left: Array<{ x: number; y: number }> = [];
          const right: Array<{ x: number; y: number }> = [];
          for (let i = 0; i < creekZList.length; i++) {
            const z = creekZList[i]!;
            const lw =
              (Math.sin(z * 0.085 + phaseShift) * 0.62 +
                Math.cos(z * 0.19 + phaseShift * 1.4) * 0.38) *
              wobAmp;
            const rw =
              (Math.cos(z * 0.079 - phaseShift * 0.9) * 0.62 +
                Math.sin(z * 0.18 - phaseShift * 1.2) * 0.38) *
              wobAmp;
            let lx: number;
            let rx: number;
            if (getCreekEdges) {
              const edges = getCreekEdges(z);
              lx = edges.leftX - extraHalfW - lw;
              rx = edges.rightX + extraHalfW + rw;
            } else {
              lx = d.x - d.w * 0.5 - extraHalfW - lw;
              rx = d.x + d.w * 0.5 + extraHalfW + rw;
            }
            const pl = worldToIsoScreen(lx, z);
            const pr = worldToIsoScreen(rx, z);
            left.push({ x: pl.sx, y: pl.sy });
            right.push({ x: pr.sx, y: pr.sy });
          }
          return [...left, ...right.reverse()];
        };

        // Organic painterly creek banks with independent wavy edges per layer
        creekG
          .poly(makeCreekRibbon(4.2, 0.75, 0.4))
          .fill({ color: 0x6f9458, alpha: 0.34 })
          .poly(makeCreekRibbon(2.5, 0.6, 1.5))
          .fill({ color: 0x9ab072, alpha: 0.46 })
          .poly(makeCreekRibbon(1.4, 0.45, 2.7))
          .fill({ color: 0xcab88c, alpha: 0.84 })
          .poly(makeCreekRibbon(0.25, 0.25, 3.6))
          .fill({ color: 0x7fd2da, alpha: 0.94 });

        const waterPoly = makeCreekRibbon(0.0, 0.0, 0.0);
        let wMinX = Infinity;
        let wMaxX = -Infinity;
        let wMinY = Infinity;
        let wMaxY = -Infinity;
        for (const p of waterPoly) {
          if (p.x < wMinX) wMinX = p.x;
          if (p.x > wMaxX) wMaxX = p.x;
          if (p.y < wMinY) wMinY = p.y;
          if (p.y > wMaxY) wMaxY = p.y;
        }
        if (creekWaterTile) {
          const waterTiling = new TilingSprite({
            texture: creekWaterTile.texture,
            width: Math.max(1, Math.ceil(wMaxX - wMinX)),
            height: Math.max(1, Math.ceil(wMaxY - wMinY)),
          });
          waterTiling.position.set(wMinX, wMinY);
          const wtScale = creekWaterTile.meta.tileScale ?? 0.65;
          waterTiling.tileScale.set(wtScale, wtScale);
          waterTiling.alpha = 0.95;
          const waterMask = new Graphics().poly(waterPoly).fill({ color: 0xffffff });
          waterTiling.mask = waterMask;
          creekLayers.push(waterMask, waterTiling);
          // Isometric downstream flow vector follows +Z -> screen (-ISO_HALF_W, +ISO_HALF_H)
          this.creekWaterTilings.push({
            tiling: waterTiling,
            mask: waterMask,
            speedX: -28,
            speedY: 14,
            minX: wMinX,
            maxX: wMaxX,
            minY: wMinY,
            maxY: wMaxY,
          });
        } else {
          creekG
            .poly(waterPoly)
            .fill({ color: 0x7ed4df, alpha: 0.94 })
            .poly(makeCreekRibbon(-d.w * 0.14, 0.2, 0.9))
            .fill({ color: 0x4caeca, alpha: 0.88 })
            .poly(makeCreekRibbon(-d.w * 0.3, 0.12, 1.8))
            .fill({ color: 0x358eab, alpha: 0.68 });
        }

        // Shallow foam line along meandering banks & sunlit caustic sparkles
        const shimmer = new Graphics();
        for (let i = 0; i < creekZList.length; i += 4) {
          const z = creekZList[i]!;
          const edges = getCreekEdges
            ? getCreekEdges(z)
            : { centerX: d.x, leftX: d.x - d.w * 0.5, rightX: d.x + d.w * 0.5 };
          const pt = worldToIsoScreen(edges.centerX + Math.sin(i * 0.9) * 1.2, z);
          shimmer.ellipse(pt.sx, pt.sy, 22, 5.5).fill({ color: 0xe8fbff, alpha: 0.28 });
          if (i % 8 === 0) {
            shimmer.ellipse(pt.sx + 9, pt.sy - 3, 12, 3).fill({ color: 0xffffff, alpha: 0.44 });
          }
          if (i % 4 === 0) {
            const bl = worldToIsoScreen(edges.leftX + 0.85, z);
            const br = worldToIsoScreen(edges.rightX - 0.85, z);
            shimmer.ellipse(bl.sx, bl.sy, 11, 3.2).fill({ color: 0xf4feff, alpha: 0.26 });
            shimmer.ellipse(br.sx, br.sy, 10, 3).fill({ color: 0xf4feff, alpha: 0.22 });
          }
        }
        this.creekShimmers.push({
          node: shimmer,
          minX: wMinX,
          maxX: wMaxX,
          minY: wMinY,
          maxY: wMaxY,
        });
        creekShimmers.push(shimmer);
        continue;
      }

      if (data.mapId === 'starter_village' && d.kind === 'plaza') {
        const isCenterPlaza = Math.abs(d.x) < 1 && Math.abs(d.z) < 1;
        if (isCenterPlaza) {
          const hw = d.w * 0.5;
          const hd = d.d * 0.5;
          const sqPts = [
            worldToIsoScreen(d.x - hw, d.z - hd),
            worldToIsoScreen(d.x + hw, d.z - hd),
            worldToIsoScreen(d.x + hw, d.z + hd),
            worldToIsoScreen(d.x - hw, d.z + hd),
          ];
          if (stoneTile) {
            buildTiledRect(sqPts, stoneTile, d.alpha ?? 0.96, 0.42, plazaOverlays, 0.74);
          } else {
            const fillG = new Graphics()
              .poly(sqPts.map((p) => ({ x: p.sx, y: p.sy })))
              .fill({ color: d.colorHex, alpha: d.alpha ?? 0.94 });
            plazaOverlays.push(fillG);
          }
          const inHw = Math.max(2, hw - 3.5);
          const inHd = Math.max(2, hd - 3.5);
          const innerPts = [
            worldToIsoScreen(d.x - inHw, d.z - inHd),
            worldToIsoScreen(d.x + inHw, d.z - inHd),
            worldToIsoScreen(d.x + inHw, d.z + inHd),
            worldToIsoScreen(d.x - inHw, d.z + inHd),
          ];
          const decoG = new Graphics()
            .poly(sqPts.map((p) => ({ x: p.sx, y: p.sy })))
            .stroke({ color: 0x7a7060, width: 7, alpha: 0.68 })
            .poly(sqPts.map((p) => ({ x: p.sx, y: p.sy })))
            .stroke({ color: 0xd5cab6, width: 3, alpha: 0.9 })
            .poly(innerPts.map((p) => ({ x: p.sx, y: p.sy })))
            .stroke({ color: 0x9c8e78, width: 2.5, alpha: 0.58 });
          plazaOverlays.push(decoG);
          continue;
        }

        const radius = Math.min(d.w, d.d) * 0.5;
        const circlePts: Array<{ sx: number; sy: number }> = [];
        for (let i = 0; i < 48; i++) {
          const a = (i / 48) * Math.PI * 2;
          circlePts.push(
            worldToIsoScreen(d.x + Math.cos(a) * radius, d.z + Math.sin(a) * radius),
          );
        }
        if (stoneTile) {
          buildTiledRect(circlePts, stoneTile, d.alpha ?? 0.96, 0.42, plazaOverlays, 0.74);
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
          const targetMetersW = Math.min(d.w, d.d) * 0.86;
          const targetPxW = targetMetersW * PX_PER_WORLD_METER;
          const scaleX = targetPxW / Math.max(1, medallion.meta.width);
          // 动态按贴图纵横比压回严格 2:1 等距圆，使圆盘四周与广场石沿完美同心
          const medallionAspect = medallion.meta.height / Math.max(1, medallion.meta.width);
          const scaleY = scaleX * (ISO_HALF_H / ISO_HALF_W / medallionAspect);
          medSp.scale.set(scaleX, scaleY);
          medSp.alpha = 0.96;
          const medWrap = new Graphics();
          medWrap.addChild(medSp);
          plazaOverlays.push(decoG, medWrap);
        } else {
          decoG
            .ellipse(ctr.sx, ctr.sy, isoRx(radius * 0.78), isoRy(radius * 0.78))
            .stroke({ color: 0x9c8e78, width: 3.5, alpha: 0.62 })
            .ellipse(ctr.sx, ctr.sy, isoRx(radius * 0.44), isoRy(radius * 0.44))
            .fill({ color: 0xd9a74a, alpha: 0.22 })
            .stroke({ color: 0xd9a74a, width: 4, alpha: 0.88 })
            .ellipse(ctr.sx, ctr.sy, isoRx(radius * 0.34), isoRy(radius * 0.34))
            .stroke({ color: 0xf2cf82, width: 2.5, alpha: 0.9 })
            .ellipse(ctr.sx, ctr.sy, isoRx(radius * 0.18), isoRy(radius * 0.18))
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
        if (!stoneTile) {
          groundG
            .poly(pts.map((p) => ({ x: p.sx, y: p.sy })))
            .fill({ color: d.colorHex, alpha: d.alpha ?? 0.9 });
        }
        const curbG = new Graphics();
        curbG
          .poly(pts.map((p) => ({ x: p.sx, y: p.sy })))
          .stroke({ color: 0x8d826e, width: 4.5, alpha: 0.58 });
        curbOverlays.push(curbG);
        continue;
      }

      if (data.mapId === 'starter_village' && d.kind === 'road' && (blueBrickTile || stoneTile)) {
        const avenueTile = blueBrickTile ?? stoneTile!;
        const wallR = STARTER_VILLAGE_WALL_HALF;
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
        buildTiledRect(innerPts, avenueTile, d.alpha ?? 0.96, 0.42, roadOverlays, 0.74);
        const roadCurb = new Graphics();
        if (isVertical) {
          const l0 = worldToIsoScreen(d.x - d.w * 0.5, -wallR);
          const l1 = worldToIsoScreen(d.x - d.w * 0.5, wallR);
          const r0 = worldToIsoScreen(d.x + d.w * 0.5, -wallR);
          const r1 = worldToIsoScreen(d.x + d.w * 0.5, wallR);
          roadCurb
            .moveTo(l0.sx, l0.sy).lineTo(l1.sx, l1.sy)
            .moveTo(r0.sx, r0.sy).lineTo(r1.sx, r1.sy)
            .stroke({ color: 0x5c6d7a, width: 5, alpha: 0.78 })
            .moveTo(l0.sx, l0.sy).lineTo(l1.sx, l1.sy)
            .moveTo(r0.sx, r0.sy).lineTo(r1.sx, r1.sy)
            .stroke({ color: 0xcad5de, width: 2, alpha: 0.65 });
        } else {
          const t0 = worldToIsoScreen(-wallR, d.z - d.d * 0.5);
          const t1 = worldToIsoScreen(wallR, d.z - d.d * 0.5);
          const b0 = worldToIsoScreen(-wallR, d.z + d.d * 0.5);
          const b1 = worldToIsoScreen(wallR, d.z + d.d * 0.5);
          roadCurb
            .moveTo(t0.sx, t0.sy).lineTo(t1.sx, t1.sy)
            .moveTo(b0.sx, b0.sy).lineTo(b1.sx, b1.sy)
            .stroke({ color: 0x5c6d7a, width: 5, alpha: 0.78 })
            .moveTo(t0.sx, t0.sy).lineTo(t1.sx, t1.sy)
            .moveTo(b0.sx, b0.sy).lineTo(b1.sx, b1.sy)
            .stroke({ color: 0xcad5de, width: 2, alpha: 0.65 });
        }
        roadCurbOverlays.push(roadCurb);
        continue;
      }

      if (data.mapId !== 'starter_village' && d.kind === 'camp_pad') {
        // 规整方形（等距正菱形）暖青石板营地（桃溪古道与 03-11 大域共用）
        const hw = d.w * 0.5;
        const hd = d.d * 0.5;
        const sqPts = [
          worldToIsoScreen(d.x - hw, d.z - hd),
          worldToIsoScreen(d.x + hw, d.z - hd),
          worldToIsoScreen(d.x + hw, d.z + hd),
          worldToIsoScreen(d.x - hw, d.z + hd),
        ];
        if (stoneTile) {
          buildTiledRect(sqPts, stoneTile, d.alpha ?? 0.96, 0.42, plazaOverlays, 0.74);
        } else {
          const fillG = new Graphics()
            .poly(sqPts.map((p) => ({ x: p.sx, y: p.sy })))
            .fill({ color: d.colorHex, alpha: d.alpha ?? 0.94 });
          plazaOverlays.push(fillG);
        }
        const decoG = new Graphics();
        decoG
          .poly(sqPts.map((p) => ({ x: p.sx, y: p.sy })))
          .stroke({ color: isSnowMap ? 0x9ab4c8 : isForgeMap ? 0x7c4e32 : 0x807462, width: 6, alpha: 0.66 })
          .stroke({ color: isSnowMap ? 0xeaf4fa : isForgeMap ? 0xd9a774 : 0xd8cab2, width: 2.5, alpha: 0.85 });
        plazaOverlays.push(decoG);
        continue;
      }

      if (data.mapId === 'taoxi_road' && d.kind === 'biome_barren') {
        // 与双青峰木栅围墙严丝合缝贴合的方形暖黄夯土场坪
        const hw = d.w * 0.5;
        const hd = d.d * 0.5;
        const sqPts = [
          worldToIsoScreen(d.x - hw, d.z - hd),
          worldToIsoScreen(d.x + hw, d.z - hd),
          worldToIsoScreen(d.x + hw, d.z + hd),
          worldToIsoScreen(d.x - hw, d.z + hd),
        ];
        if (earthTile) {
          buildTiledRect(sqPts, earthTile, 0.92, 0.62);
        }
        underRoadG
          .poly(sqPts.map((p) => ({ x: p.sx, y: p.sy })))
          .fill({ color: 0xc9a876, alpha: 0.54 })
          .stroke({ color: 0x8d6e42, width: 4, alpha: 0.5 });
        continue;
      }

      if (d.kind === 'dirt_path' && d.points && d.points.length >= 2) {
        const first = d.points[0]!;
        const last = d.points[d.points.length - 1]!;
        const isJunctionPt = (p: { x: number; z: number }) =>
          data.mapId === 'taoxi_road'
            ? (Math.abs(p.x) <= 27 && Math.abs(p.z) <= 27) ||
              (Math.abs(Math.abs(p.x) - 185) <= 10 && Math.abs(p.z + 153) <= 10) ||
              TAOXI_BRIDGES.some((b) => Math.hypot(p.x - b.x, p.z - b.z) <= 10)
            : (Math.abs(p.x) <= 22 && Math.abs(p.z) <= 22) ||
              (Math.abs(Math.abs(p.x) - STARTER_VILLAGE_WALL_HALF) <= 12 && Math.abs(p.z) <= 14) ||
              (Math.abs(Math.abs(p.z) - STARTER_VILLAGE_WALL_HALF) <= 12 && Math.abs(p.x) <= 14) ||
              STARTER_VILLAGE_BRIDGE_ZS.some(
                (bz) =>
                  Math.abs(p.z - bz) <= 8 &&
                  Math.abs(p.x - getStarterVillageCreekEdges(bz).centerX) <= 16,
              );
        const seedPhase = (first.x * 0.03 + first.z * 0.05) % 6.28;
        renderOrganicDirtStrip(
          d.points,
          d.w * 0.5,
          !isJunctionPt(first),
          !isJunctionPt(last),
          data.mapId === 'taoxi_road' || data.mapId === 'starter_village',
          seedPhase,
        );
        continue;
      }

      if (d.kind === 'pond') {
        const rx = d.w * 0.5;
        const rz = d.d * 0.5;
        const seed = d.x * 0.07 + d.z * 0.11;
        const makePondPoly = (scale: number): Array<{ x: number; y: number }> => {
          const pts: Array<{ x: number; y: number }> = [];
          for (let i = 0; i < 36; i++) {
            const a = (i / 36) * Math.PI * 2;
            const wob = 1 + 0.09 * Math.sin(a * 2 + seed) + 0.05 * Math.cos(a * 3 - seed);
            const sp = worldToIsoScreen(
              d.x + Math.cos(a) * rx * scale * wob,
              d.z + Math.sin(a) * rz * scale * wob,
            );
            pts.push({ x: sp.sx, y: sp.sy });
          }
          return pts;
        };
        creekG
          .poly(makePondPoly(1.2))
          .fill({ color: 0x6f9458, alpha: 0.34 })
          .poly(makePondPoly(1.11))
          .fill({ color: 0x9ab072, alpha: 0.46 })
          .poly(makePondPoly(1.04))
          .fill({ color: 0xcab88c, alpha: 0.85 })
          .poly(makePondPoly(0.99))
          .fill({ color: 0x7fd2da, alpha: 0.94 });

        const waterPoly = makePondPoly(0.94);
        let pMinX = Infinity;
        let pMaxX = -Infinity;
        let pMinY = Infinity;
        let pMaxY = -Infinity;
        for (const p of waterPoly) {
          if (p.x < pMinX) pMinX = p.x;
          if (p.x > pMaxX) pMaxX = p.x;
          if (p.y < pMinY) pMinY = p.y;
          if (p.y > pMaxY) pMaxY = p.y;
        }
        if (creekWaterTile) {
          const waterTiling = new TilingSprite({
            texture: creekWaterTile.texture,
            width: Math.max(1, Math.ceil(pMaxX - pMinX)),
            height: Math.max(1, Math.ceil(pMaxY - pMinY)),
          });
          waterTiling.position.set(pMinX, pMinY);
          waterTiling.tileScale.set(0.62, 0.62);
          waterTiling.alpha = 0.94;
          const waterMask = new Graphics().poly(waterPoly).fill({ color: 0xffffff });
          waterTiling.mask = waterMask;
          creekLayers.push(waterMask, waterTiling);
          this.creekWaterTilings.push({
            tiling: waterTiling,
            mask: waterMask,
            speedX: -10,
            speedY: 6,
            minX: pMinX,
            maxX: pMaxX,
            minY: pMinY,
            maxY: pMaxY,
          });
        } else {
          creekG.poly(waterPoly).fill({ color: 0x5cb3c9, alpha: 0.94 });
        }

        const shimmer = new Graphics();
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2 + seed * 0.5;
          const rFrac = 0.28 + (i % 3) * 0.18;
          const sp = worldToIsoScreen(
            d.x + Math.cos(a) * rx * rFrac,
            d.z + Math.sin(a) * rz * rFrac,
          );
          shimmer
            .ellipse(sp.sx, sp.sy, i % 2 === 0 ? 18 : 12, i % 2 === 0 ? 4.5 : 3)
            .fill({ color: i % 2 === 0 ? 0xe8fbff : 0xffffff, alpha: i % 2 === 0 ? 0.28 : 0.4 });
        }
        this.creekShimmers.push({
          node: shimmer,
          minX: pMinX,
          maxX: pMaxX,
          minY: pMinY,
          maxY: pMaxY,
        });
        creekShimmers.push(shimmer);
        continue;
      }

      if (d.kind === 'terrace_field') {
        const hw = d.w * 0.5;
        const hd = d.d * 0.5;
        const basePts = [
          worldToIsoScreen(d.x - hw, d.z - hd),
          worldToIsoScreen(d.x + hw, d.z - hd),
          worldToIsoScreen(d.x + hw, d.z + hd),
          worldToIsoScreen(d.x - hw, d.z + hd),
        ];
        const baseTile = bambooTile ?? grassTilePattern;
        if (baseTile) {
          buildTiledRect(basePts, baseTile, 0.78, 0.54);
        }
        const bandCount = 5;
        const zStart = -hd * 0.7;
        const zEnd = hd * 0.7;
        const stepZ = (zEnd - zStart) / bandCount;
        for (let b = 0; b < bandCount; b++) {
          const bz0 = d.z + zStart + b * stepZ;
          const bz1 = bz0 + stepZ * 0.78;
          const upper: Array<{ x: number; y: number }> = [];
          const lower: Array<{ x: number; y: number }> = [];
          const ridgeLine: Array<{ x: number; y: number }> = [];
          const samples = 10;
          for (let s = 0; s <= samples; s++) {
            const t = s / samples;
            const wx = d.x - hw * 0.88 + t * hw * 1.76;
            const curve = Math.sin(t * Math.PI) * 3.8 + Math.sin(t * Math.PI * 2 + b) * 1.4;
            const pu = worldToIsoScreen(wx, bz0 + curve);
            const pl = worldToIsoScreen(wx, bz1 + curve);
            upper.push({ x: pu.sx, y: pu.sy });
            lower.push({ x: pl.sx, y: pl.sy });
            ridgeLine.push({ x: pu.sx, y: pu.sy });
          }
          const bandPoly = [...upper, ...lower.reverse()];
          underRoadG
            .poly(bandPoly)
            .fill({ color: 0x76ab56, alpha: 0.26 });
          underRoadG.moveTo(ridgeLine[0]!.x, ridgeLine[0]!.y);
          for (let s = 1; s < ridgeLine.length; s++) {
            underRoadG.lineTo(ridgeLine[s]!.x, ridgeLine[s]!.y);
          }
          underRoadG.stroke({ color: 0x466b3b, width: 5, alpha: 0.46 });
          underRoadG.moveTo(ridgeLine[0]!.x, ridgeLine[0]!.y - 2);
          for (let s = 1; s < ridgeLine.length; s++) {
            underRoadG.lineTo(ridgeLine[s]!.x, ridgeLine[s]!.y - 2);
          }
          underRoadG.stroke({ color: 0xdbe89c, width: 2.2, alpha: 0.52 });
        }
        continue;
      }

      if (d.kind === 'biome_autumn' || d.kind === 'biome_barren' || d.kind === 'bamboo_grove') {
        const hw = d.w * 0.5;
        const hd = d.d * 0.5;
        const seedOffset = Math.round(d.x * 0.13 + d.z * 0.17);
        const makeOrganicPoly = (scale: number) => {
          const pts: Array<{ sx: number; sy: number }> = [];
          for (let i = 0; i < 28; i++) {
            const a = (i / 28) * Math.PI * 2;
            const wob =
              1.0 +
              0.08 * Math.sin(a * 3 + seedOffset) +
              0.055 * Math.cos(a * 5 - seedOffset * 0.5) +
              0.03 * Math.sin(a * 7 + seedOffset * 1.3);
            pts.push(
              worldToIsoScreen(
                d.x + Math.cos(a) * hw * scale * wob,
                d.z + Math.sin(a) * hd * scale * wob,
              ),
            );
          }
          return pts;
        };
        const outerPoly = makeOrganicPoly(1.16);
        const midPoly = makeOrganicPoly(1.03);
        const innerPoly = makeOrganicPoly(0.88);
        const isSlateRock =
          d.kind === 'biome_barren' && d.colorHex.toLowerCase().startsWith('#9');
        const tile =
          d.kind === 'biome_autumn'
            ? autumnTile
            : isSlateRock
              ? (waterfallStoneTile ?? barrenTile)
              : d.kind === 'biome_barren'
                ? barrenTile
                : bambooTile;
        const skirtColor =
          d.kind === 'biome_autumn'
            ? 0xc49558
            : isSlateRock
              ? 0x7d888f
              : d.kind === 'biome_barren'
                ? 0xc2a97d
                : 0x55844d;
        underRoadG
          .poly(outerPoly.map((p) => ({ x: p.sx, y: p.sy })))
          .fill({ color: skirtColor, alpha: 0.22 });
        if (tile) {
          // 3-pass feathered organic blend so biome borders dissolve smoothly into meadow grass
          buildTiledRect(outerPoly, tile, 0.3, 0.52);
          buildTiledRect(midPoly, tile, 0.68, 0.52);
          buildTiledRect(innerPoly, tile, d.alpha ?? 0.96, 0.52);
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
        (this.registry.getLandmark('sv_wood_bridge') ||
          this.registry.getLandmark('sv_stone_bridge') ||
          this.registry.getLandmark('tx_wood_bridge_ew'))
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
    for (const cl of creekLayers) {
      this.groundLayer.addChild(cl);
    }
    for (const sh of creekShimmers) {
      this.groundLayer.addChild(sh);
    }
    this.groundLayer.addChild(safeRingG);
    for (const ov of curbOverlays) {
      this.groundLayer.addChild(ov);
    }
    for (const ov of roadOverlays) {
      this.groundLayer.addChild(ov);
    }
    for (const ov of roadCurbOverlays) {
      this.groundLayer.addChild(ov);
    }
    for (const ov of plazaOverlays) {
      this.groundLayer.addChild(ov);
    }
    }

    this.buildConceptOverlay(data, currentToken);

    // 4. Props (baked buildings, gates, circular perimeter wall, trees, lanterns)
    for (const prop of data.props) {
      this.spawnProp(prop);
    }
    if (data.mapId === 'starter_village') {
      this.buildStarterVillageWall();
    } else if (data.mapId === 'taoxi_road') {
      this.buildTaoxiStrongholdWalls();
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

    // 6. Subtle atmospheric tint + soft slow-drifting cloud shadows
    this.ambientOverlay.clear();
    if (data.ambientLight.darknessAlpha > 0) {
      this.ambientOverlay
        .poly(groundPoly.map((p) => ({ x: p.sx, y: p.sy })))
        .fill({ color: data.ambientLight.tintHex, alpha: data.ambientLight.darknessAlpha });
    }
    if (data.mapId === 'starter_village') {
      const cloudDefs: Array<[number, number, number, number, number]> = [
        [-2800, -1400, 680, 260, 18],
        [400, -1800, 760, 280, 14],
        [2400, -600, 640, 240, 20],
        [-1600, 400, 820, 300, 16],
        [1200, 1100, 720, 270, 15],
        [-600, -400, 620, 230, 12],
      ];
      for (const [cx, cy, rw, rh, speed] of cloudDefs) {
        const cg = new Graphics();
        cg.ellipse(0, 0, rw, rh)
          .fill({ color: 0x1d3428, alpha: 0.042 })
          .ellipse(rw * 0.28, -rh * 0.14, rw * 0.65, rh * 0.68)
          .fill({ color: 0x1d3428, alpha: 0.032 });
        cg.position.set(cx, cy);
        this.ambientLayer.addChild(cg);
        this.cloudShadows.push({ node: cg, baseX: cx, baseY: cy, speed, span: 6800, rw, rh });
      }

      // Ground micro-decals: fallen peach petals, autumn maple leaves & subtle path stepping stones
      const microDecalG = new Graphics();
      const randDet = (seed: number) => {
        const s = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
        return s - Math.floor(s);
      };
      // Peach blossom petal carpets around town & Chunfeng Inn / south meadow
      for (let i = 0; i < 140; i++) {
        const angle = randDet(i * 3 + 1) * Math.PI * 2;
        const dist = 16 + randDet(i * 3 + 2) * 105;
        const px = Math.cos(angle) * dist + (i % 3 === 0 ? -36 : 0);
        const pz = Math.sin(angle) * dist + (i % 3 === 0 ? 44 : 18);
        const sp = worldToIsoScreen(px, pz);
        microDecalG
          .ellipse(sp.sx, sp.sy, 3.2 + randDet(i) * 2.2, 1.8)
          .fill({ color: i % 2 === 0 ? 0xf7b2c4 : 0xfde2e8, alpha: 0.72 });
      }
      // Autumn maple fallen leaves across north & northeast groves
      for (let i = 0; i < 130; i++) {
        const mx = -95 + randDet(i * 5 + 11) * 320;
        const mz = -245 + randDet(i * 5 + 12) * 185;
        const sp = worldToIsoScreen(mx, mz);
        const col = i % 3 === 0 ? 0xd95736 : i % 3 === 1 ? 0xeb9834 : 0xf0c954;
        microDecalG
          .ellipse(sp.sx, sp.sy, 3.8 + randDet(i + 7) * 2.4, 2.1)
          .fill({ color: col, alpha: 0.75 });
      }
      // Barren highland scree pebbles & weathered earth shadows (NW & NE bull zones)
      const screeZones: Array<[number, number, number, number, number]> = [
        [-285, -155, -285, -155, 70],
        [165, 292, -292, -168, 52],
      ];
      let screeIdx = 0;
      for (const [x0, x1, z0, z1, count] of screeZones) {
        for (let i = 0; i < count; i++) {
          const sx = x0 + randDet(screeIdx * 7 + 31) * (x1 - x0);
          const sz = z0 + randDet(screeIdx * 7 + 32) * (z1 - z0);
          const sp = worldToIsoScreen(sx, sz);
          if (i % 5 === 0) {
            microDecalG
              .ellipse(sp.sx, sp.sy, 16 + randDet(screeIdx) * 20, 7 + randDet(screeIdx + 2) * 8)
              .fill({ color: i % 2 === 0 ? 0x87704e : 0xcfb98f, alpha: 0.2 });
          } else {
            const pCol = i % 3 === 0 ? 0x7a6a55 : i % 3 === 1 ? 0x9c8b70 : 0xb8a382;
            microDecalG
              .ellipse(sp.sx, sp.sy, 4 + randDet(screeIdx + 4) * 5.5, 2.2 + randDet(screeIdx + 5) * 2.4)
              .fill({ color: pCol, alpha: 0.58 });
          }
          screeIdx++;
        }
      }
      this.decalLayer.addChild(microDecalG);

      // Pooled ambient particles: drifting peach petals, autumn maple leaves, Bailian forge smoke & embers
      const addParticle = (
        kind: 'petal' | 'leaf' | 'smoke' | 'ember',
        wx: number,
        wz: number,
        vyOffset: number,
        maxLife: number,
        vx: number,
        vy: number,
        phase: number,
      ) => {
        const sc = worldToIsoScreen(wx, wz);
        const g = new Graphics();
        if (kind === 'petal') {
          g.ellipse(0, 0, 4.2, 2.5).fill({ color: phase > 3 ? 0xfde2e8 : 0xf7a8be, alpha: 0.88 });
        } else if (kind === 'leaf') {
          g.ellipse(0, 0, 5.2, 3.0).fill({ color: phase > 3 ? 0xf0c248 : 0xde5b35, alpha: 0.88 });
        } else if (kind === 'smoke') {
          g.circle(0, 0, 12).fill({ color: 0xf4f0e8, alpha: 0.34 });
        } else {
          g.circle(0, 0, 2.6).fill({ color: 0xffb347, alpha: 0.92 });
        }
        g.position.set(sc.sx, sc.sy + vyOffset);
        this.ambientLayer.addChild(g);
        this.ambientParticles.push({
          g,
          kind,
          originX: sc.sx,
          originY: sc.sy + vyOffset,
          life: (phase / (Math.PI * 2)) * maxLife,
          maxLife,
          vx,
          vy,
          phase,
        });
      };

      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2;
        const r = 18 + (i % 5) * 14;
        addParticle('petal', Math.cos(a) * r - 12, Math.sin(a) * r + 18, -140, 6 + (i % 4), 22, 28, (i * 1.1) % (Math.PI * 2));
      }
      for (let i = 0; i < 18; i++) {
        const mx = -65 + ((i * 37) % 245);
        const mz = -215 + ((i * 29) % 130);
        addParticle('leaf', mx, mz, -160, 7 + (i % 3), 26, 32, (i * 0.9) % (Math.PI * 2));
      }
      for (let i = 0; i < 6; i++) {
        addParticle('smoke', -54, -2, -165, 3.8 + (i % 3) * 0.4, 8, -28, i * 1.05);
      }
      for (let i = 0; i < 6; i++) {
        addParticle('ember', -38, -11, -38, 1.8 + (i % 3) * 0.3, 6, -34, i * 1.1);
      }
    } else if (data.mapId === 'taoxi_road') {
      const addTaoxiParticle = (
        kind: 'petal' | 'ember',
        wx: number,
        wz: number,
        vyOffset: number,
        maxLife: number,
        vx: number,
        vy: number,
        phase: number,
      ) => {
        const sc = worldToIsoScreen(wx, wz);
        const g = new Graphics();
        if (kind === 'petal') {
          g.ellipse(0, 0, 4.4, 2.6).fill({ color: phase > 3 ? 0xfde2e8 : 0xf7a8be, alpha: 0.9 });
        } else {
          g.circle(0, 0, 2.5).fill({ color: 0xffb347, alpha: 0.92 });
        }
        g.position.set(sc.sx, sc.sy + vyOffset);
        this.ambientLayer.addChild(g);
        this.ambientParticles.push({
          g,
          kind,
          originX: sc.sx,
          originY: sc.sy + vyOffset,
          life: (phase / (Math.PI * 2)) * maxLife,
          maxLife,
          vx,
          vy,
          phase,
        });
      };
      // 十里桃林中心营地与四向官道落花氛围粒子
      for (let i = 0; i < 36; i++) {
        const a = (i / 36) * Math.PI * 2;
        const r = 16 + (i % 6) * 24;
        addTaoxiParticle('petal', Math.cos(a) * r, Math.sin(a) * r, -135, 6.5 + (i % 4), 24, 30, (i * 0.95) % (Math.PI * 2));
      }
      // 营地大篝火与双寨营火火星
      for (const [fx, fz] of [
        [0, 0],
        [-185, -177],
        [185, -177],
      ] as const) {
        for (let i = 0; i < 5; i++) {
          addTaoxiParticle('ember', fx, fz, -34, 1.8 + (i % 3) * 0.3, 6, -34, i * 1.25);
        }
      }
    } else {
      const addBiomeParticle = (
        kind: 'petal' | 'leaf' | 'ember' | 'snow',
        wx: number,
        wz: number,
        vyOffset: number,
        maxLife: number,
        vx: number,
        vy: number,
        phase: number,
      ) => {
        const sc = worldToIsoScreen(wx, wz);
        const g = new Graphics();
        if (kind === 'snow') {
          g.circle(0, 0, 2.2 + (phase > 3 ? 0.9 : 0)).fill({ color: 0xffffff, alpha: 0.88 });
        } else if (kind === 'ember') {
          g.circle(0, 0, 2.4).fill({ color: phase > 3 ? 0xffd166 : 0xff9f43, alpha: 0.9 });
        } else if (kind === 'petal') {
          g.ellipse(0, 0, 4.2, 2.4).fill({ color: phase > 3 ? 0xfee2e2 : 0xf9a8d4, alpha: 0.86 });
        } else {
          const leafCol =
            data.mapId === 'redmaple_valley'
              ? phase > 3
                ? 0xe05a3a
                : 0xf4a261
              : data.mapId === 'bamboo_mist'
                ? 0x76b87f
                : 0x5fa667;
          g.ellipse(0, 0, 4.6, 2.2).fill({ color: leafCol, alpha: 0.86 });
        }
        g.position.set(sc.sx, sc.sy + vyOffset);
        this.ambientLayer.addChild(g);
        this.ambientParticles.push({
          g,
          kind,
          originX: sc.sx,
          originY: sc.sy + vyOffset,
          life: (phase / (Math.PI * 2)) * maxLife,
          maxLife,
          vx,
          vy,
          phase,
        });
      };
      const kind: 'petal' | 'leaf' | 'ember' | 'snow' = isSnowMap
        ? 'snow'
        : isForgeMap
          ? 'ember'
          : data.mapId === 'herb_marsh'
            ? 'petal'
            : 'leaf';
      const count = isSnowMap ? 44 : 28;
      const spread = Math.min(200, ext - 20);
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2;
        const r = 18 + (i % 7) * (spread / 7);
        const wx = cfg.safeZone.x + Math.cos(a) * r;
        const wz = cfg.safeZone.z + Math.sin(a) * r;
        addBiomeParticle(
          kind,
          wx,
          wz,
          kind === 'ember' ? -30 : -140,
          kind === 'ember' ? 2.8 + (i % 3) * 0.4 : 6.2 + (i % 4),
          kind === 'ember' ? 8 : 22,
          kind === 'ember' ? -38 : 30,
          (i * 0.91) % (Math.PI * 2),
        );
      }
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

        const propScale = prop.scale ?? 1.0;
        const targetPxW = baked.meta.worldUnitsWidth * PX_PER_WORLD_METER;
        const scale = (targetPxW / Math.max(1, baked.meta.width)) * propScale;

        if (prop.kind === 'gate') {
          // 宽城门按左翼墙 / 中央门楼 / 右翼墙三段无缝切片独立深度排序，防止角色站在翼墙外侧时被中心 zIndex 反向遮挡
          const w = baked.texture.width;
          const h = baked.texture.height;
          const x1 = Math.round(w * 0.33);
          const x2 = Math.round(w * 0.67);
          const wingOffset = 5.0 * propScale;
          const isNS =
            prop.assetKey === 'sv_town_gate_n' ||
            prop.assetKey === 'sv_town_gate_s' ||
            prop.assetKey === 'tx_bandit_gate';
          const slices = isNS
            ? [
                { x0: 0, sw: x1, zSy: worldToIsoScreen(prop.x - wingOffset, prop.z + 0.5).sy },
                { x0: x1, sw: x2 - x1, zSy: worldToIsoScreen(prop.x, prop.z + 0.2).sy },
                { x0: x2, sw: w - x2, zSy: worldToIsoScreen(prop.x + wingOffset, prop.z + 0.2).sy },
              ]
            : [
                { x0: 0, sw: x1, zSy: worldToIsoScreen(prop.x + 0.5, prop.z + wingOffset).sy },
                { x0: x1, sw: x2 - x1, zSy: worldToIsoScreen(prop.x + 0.2, prop.z).sy },
                { x0: x2, sw: w - x2, zSy: worldToIsoScreen(prop.x + 0.2, prop.z - wingOffset).sy },
              ];
          const baseOriginX = -baked.meta.width * baked.meta.anchorX * scale;
          const baseOriginY = -baked.meta.height * baked.meta.anchorY * scale;
          const gateOccHalfW = baked.meta.width * scale * 0.42;
          const gateOccH = baked.meta.height * baked.meta.anchorY * scale * 0.92;
          for (const sl of slices) {
            const seg = new Container();
            seg.position.set(scr.sx, scr.sy);
            seg.zIndex = Math.round(sl.zSy);
            const sliceTex = new Texture({
              source: baked.texture.source,
              frame: new Rectangle(sl.x0, 0, sl.sw, h),
            });
            const sliceSp = new Sprite(sliceTex);
            sliceSp.position.set(baseOriginX + sl.x0 * scale, baseOriginY);
            sliceSp.scale.set(scale);
            seg.addChild(sliceSp);
            this.propNodes.push(seg);
            this.worldSortableLayer.addChild(seg);
            this.cullables.push({ node: seg, sx: scr.sx, sy: scr.sy, pad: 460 });
            this.occludables.push({
              node: seg,
              sx: scr.sx,
              sy: scr.sy,
              halfW: gateOccHalfW,
              heightPx: gateOccH,
            });
          }
          // 保留原 container 仅作底部柔和接地阴影
          container.zIndex = Math.round(scr.sy) - 240;
          this.propNodes.push(container);
          this.worldSortableLayer.addChild(container);
          this.cullables.push({ node: container, sx: scr.sx, sy: scr.sy, pad: 460 });
          return;
        }

        const sp = new Sprite(baked.texture);
        sp.anchor.set(baked.meta.anchorX, baked.meta.anchorY);
        sp.scale.set(scale);
        container.addChild(sp);
        this.occludables.push({
          node: container,
          sx: scr.sx,
          sy: scr.sy,
          halfW: baked.meta.width * scale * 0.46,
          heightPx: baked.meta.height * baked.meta.anchorY * scale * 0.94,
        });

        if (prop.label && prop.kind === 'building' && !baked.meta.hasBakedPlaque) {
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
            .ellipse(10, 6, prop.w * 11, prop.d * 6.2)
            .fill({ color: 0x223026, alpha: 0.16 });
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
          this.waterwheelEffects.push({ splashG, sx: scr.sx, sy: scr.sy });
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
          prop.assetKey === 'sv_wetland_pond' ||
          prop.assetKey === 'sv_low_hill' ||
          prop.assetKey === 'sv_terrace_slope' ||
          prop.assetKey === 'sv_plaza_flowerbed';
        if (!isGroundOverlay) {
          const shadow = new Graphics();
          shadow
            .ellipse(14, 10, prop.w * 12.5, prop.d * 6.8)
            .fill({ color: 0x223026, alpha: 0.16 });
          container.addChild(shadow);
        }
        const sp = new Sprite(landmark.texture);
        sp.anchor.set(landmark.meta.anchorX, landmark.meta.anchorY);
        const targetPxW = landmark.meta.worldUnitsWidth * PX_PER_WORLD_METER;
        sp.scale.set((targetPxW / Math.max(1, landmark.meta.width)) * (prop.scale ?? 1.0));
        container.addChild(sp);

        if (isGroundOverlay && prop.assetKey !== 'sv_plaza_flowerbed') {
          this.cullables.push({ node: container, sx: scr.sx, sy: scr.sy, pad: 520 });
          this.decalLayer.addChild(container);
          return;
        }
      }
      this.cullables.push({ node: container, sx: scr.sx, sy: scr.sy, pad: 760 });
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
      this.teleportCircles.push({ ringOuter, ringInner, wisps, sx: scr.sx, sy: scr.sy });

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
        // Soft warm golden glow halo around carved stone lantern firebox
        const halo = new Graphics();
        halo.circle(0, -56, 34).fill({ color: 0xffd27a, alpha: 0.14 });
        halo.circle(0, -56, 18).fill({ color: 0xffe8a6, alpha: 0.22 });
        container.addChild(halo, sp);
        this.lanternHalos.push({ g: halo, phase: prop.x * 0.21 + prop.z * 0.37, sx: scr.sx, sy: scr.sy });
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

        // 月亮门按左翼 / 中拱 / 右翼三段无缝切片独立深度排序，确保门两侧遮挡准确
        const w = propAsset.texture.width;
        const h = propAsset.texture.height;
        const x1 = Math.round(w * 0.33);
        const x2 = Math.round(w * 0.67);
        const slices = [
          { x0: 0, sw: x1, zSy: worldToIsoScreen(prop.x - 4.0, prop.z + 0.2).sy },
          { x0: x1, sw: x2 - x1, zSy: worldToIsoScreen(prop.x, prop.z + 0.2).sy },
          { x0: x2, sw: w - x2, zSy: worldToIsoScreen(prop.x + 4.0, prop.z + 0.2).sy },
        ];
        const baseOriginX = -propAsset.meta.width * propAsset.meta.anchorX * scale;
        const baseOriginY = -propAsset.meta.height * propAsset.meta.anchorY * scale;
        for (const sl of slices) {
          const seg = new Container();
          seg.position.set(scr.sx, scr.sy);
          seg.zIndex = Math.round(sl.zSy);
          const sliceTex = new Texture({
            source: propAsset.texture.source,
            frame: new Rectangle(sl.x0, 0, sl.sw, h),
          });
          const sliceSp = new Sprite(sliceTex);
          sliceSp.position.set(baseOriginX + sl.x0 * scale, baseOriginY);
          sliceSp.scale.set(scale);
          seg.addChild(sliceSp);
          this.propNodes.push(seg);
          this.worldSortableLayer.addChild(seg);
          this.cullables.push({ node: seg, sx: scr.sx, sy: scr.sy, pad: 340 });
        }
        container.zIndex = Math.round(scr.sy) - 240;
        this.propNodes.push(container);
        this.worldSortableLayer.addChild(container);
        this.cullables.push({ node: container, sx: scr.sx, sy: scr.sy, pad: 340 });
        return;
      }
      this.cullables.push({ node: container, sx: scr.sx, sy: scr.sy, pad: 340 });
    } else {
      const propAsset =
        this.registry.getPropAsset(prop.kind) ?? this.registry.getPropAsset(prop.assetKey);
      if (propAsset) {
        if (propAsset.meta.worldUnitsWidth >= 2.2) {
          const shadow = new Graphics();
          shadow
            .ellipse(10, 5, propAsset.meta.worldUnitsWidth * 9.5, propAsset.meta.worldUnitsWidth * 4.6)
            .fill({ color: 0x223026, alpha: 0.18 });
          container.addChild(shadow);
        }
        const sp = new Sprite(propAsset.texture);
        sp.anchor.set(propAsset.meta.anchorX, propAsset.meta.anchorY);
        const targetPxW = propAsset.meta.worldUnitsWidth * PX_PER_WORLD_METER;
        const propScale = (targetPxW / Math.max(1, propAsset.meta.width)) * (prop.scale ?? 1.0);
        sp.scale.set(propScale);
        container.addChild(sp);
        if (propAsset.meta.sway) {
          this.swayingTrees.push({ node: container, phase: prop.x * 0.13 + prop.z * 0.17 });
        }
        if (
          prop.kind === 'peach_tree' ||
          prop.kind === 'pine_tree' ||
          prop.kind === 'maple_tree' ||
          prop.kind === 'maple_tree_gold' ||
          prop.kind === 'oak_tree' ||
          prop.kind === 'willow_tree' ||
          prop.kind === 'bamboo'
        ) {
          this.occludables.push({
            node: container,
            sx: scr.sx,
            sy: scr.sy,
            halfW: propAsset.meta.width * propScale * 0.42,
            heightPx: propAsset.meta.height * propAsset.meta.anchorY * propScale * 0.92,
          });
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
   * 沿轴对齐切角八边形主城边界（|x|<=96, |z|<=96, |x|+|z|<=174）绘制零扭曲（skew=0）青瓦白墙围墙。
   * 四类手绘模块 1:1 匹配屏幕正交方向：
   * - 北/南直墙 (斜率 +0.5) -> sv_wall_seg_nw
   * - 西/东直墙 (斜率 -0.5) -> sv_wall_seg_ne
   * - 西北/东南 45° 斜切 (水平) -> sv_wall_seg_h
   * - 东北/西南 45° 斜切 (竖直) -> sv_wall_seg_v
   */
  /**
   * 桃溪古道双青峰山寨四面闭合原木木栅围墙（与 TAOXI_STRONGHOLDS / TAOXI_ROAD_STATIC_COLLIDERS 1:1 对齐）。
   * - 北/南边（世界 X 轴，屏幕左上->右下，斜率 +0.5）使用 tx_palisade_nw
   * - 西/东边（世界 Z 轴，屏幕右上->左下，斜率 -0.5）使用 tx_palisade_ne
   */
  private buildTaoxiStrongholdWalls(): void {
    const palNw = this.registry.getLandmark('tx_palisade_nw');
    const palNe = this.registry.getLandmark('tx_palisade_ne');
    if (!palNw || !palNe) return;

    for (const sh of TAOXI_STRONGHOLDS) {
      const minX = sh.cx - sh.half;
      const maxX = sh.cx + sh.half;
      const minZ = sh.cz - sh.half;
      const maxZ = sh.cz + sh.half;
      const runs: Array<{
        x0: number;
        z0: number;
        x1: number;
        z1: number;
        kind: 'nw' | 'ne';
        segs: number;
      }> = [
        { x0: minX, z0: minZ, x1: maxX, z1: minZ, kind: 'nw', segs: 8 },
        { x0: minX, z0: minZ, x1: minX, z1: maxZ, kind: 'ne', segs: 8 },
        { x0: maxX, z0: minZ, x1: maxX, z1: maxZ, kind: 'ne', segs: 8 },
        { x0: minX, z0: maxZ, x1: sh.cx - sh.gateGapHalf, z1: maxZ, kind: 'nw', segs: 3 },
        { x0: sh.cx + sh.gateGapHalf, z0: maxZ, x1: maxX, z1: maxZ, kind: 'nw', segs: 3 },
      ];
      for (const run of runs) {
        const asset = run.kind === 'nw' ? palNw : palNe;
        for (let i = 0; i < run.segs; i++) {
          const t0 = i / run.segs;
          const t1 = (i + 1) / run.segs;
          const tMid = (t0 + t1) * 0.5;
          const p0 = worldToIsoScreen(run.x0 + (run.x1 - run.x0) * t0, run.z0 + (run.z1 - run.z0) * t0);
          const p1 = worldToIsoScreen(run.x0 + (run.x1 - run.x0) * t1, run.z0 + (run.z1 - run.z0) * t1);
          const pMid = worldToIsoScreen(run.x0 + (run.x1 - run.x0) * tMid, run.z0 + (run.z1 - run.z0) * tMid);
          const dx = Math.abs(p1.sx - p0.sx);
          const dy = Math.abs(p1.sy - p0.sy);

          const seg = new Container();
          seg.position.set(pMid.sx, pMid.sy);
          seg.zIndex = Math.round(pMid.sy);

          const shG = new Graphics();
          shG.ellipse(6, 7, Math.max(22, dx * 0.52), 14).fill({ color: 0x2a2115, alpha: 0.16 });
          seg.addChild(shG);

          const sp = new Sprite(asset.texture);
          sp.anchor.set(0.5, 0.74);
          sp.scale.set(
            dx / Math.max(1, asset.meta.width * 0.94),
            dy / Math.max(1, asset.meta.height * 0.48),
          );
          seg.addChild(sp);

          this.propNodes.push(seg);
          this.worldSortableLayer.addChild(seg);
          this.cullables.push({ node: seg, sx: pMid.sx, sy: pMid.sy, pad: 460 });
        }
      }
    }
  }

  private buildStarterVillageWall(): void {
    const H = STARTER_VILLAGE_WALL_HALF;
    const E = STARTER_VILLAGE_WALL_STRAIGHT_END;
    const G = STARTER_VILLAGE_WALL_GATE_HALF + 0.2;
    const straightSegs = Math.max(8, Math.round((E - G) / 7.0));
    const horizSegs = Math.max(4, Math.round(((H - E) * 2 * ISO_HALF_W) / 252));
    const vertSegs = Math.max(2, Math.round(((H - E) * 2 * ISO_HALF_H) / 252));

    const wallRuns: Array<{
      x0: number;
      z0: number;
      x1: number;
      z1: number;
      kind: 'nw' | 'ne' | 'h' | 'v';
      segs: number;
    }> = [
      // 北/南直墙 (斜率 +0.5)
      { x0: -E, z0: -H, x1: -G, z1: -H, kind: 'nw', segs: straightSegs },
      { x0: G, z0: -H, x1: E, z1: -H, kind: 'nw', segs: straightSegs },
      { x0: -E, z0: H, x1: -G, z1: H, kind: 'nw', segs: straightSegs },
      { x0: G, z0: H, x1: E, z1: H, kind: 'nw', segs: straightSegs },
      // 西/东直墙 (斜率 -0.5)
      { x0: -H, z0: -E, x1: -H, z1: -G, kind: 'ne', segs: straightSegs },
      { x0: -H, z0: G, x1: -H, z1: E, kind: 'ne', segs: straightSegs },
      { x0: H, z0: -E, x1: H, z1: -G, kind: 'ne', segs: straightSegs },
      { x0: H, z0: G, x1: H, z1: E, kind: 'ne', segs: straightSegs },
      // 西北/东南 45° 斜切 (屏幕严格水平)
      { x0: -H, z0: -E, x1: -E, z1: -H, kind: 'h', segs: horizSegs },
      { x0: E, z0: H, x1: H, z1: E, kind: 'h', segs: horizSegs },
      // 东北/西南 45° 斜切 (屏幕严格竖直)
      { x0: E, z0: -H, x1: H, z1: -E, kind: 'v', segs: vertSegs },
      { x0: -H, z0: E, x1: -E, z1: H, kind: 'v', segs: vertSegs },
    ];

    const wallNe = this.registry.getLandmark('sv_wall_seg_ne');
    const wallNw = this.registry.getLandmark('sv_wall_seg_nw');
    const wallVert = this.registry.getLandmark('sv_wall_seg_v');
    const wallHoriz = this.registry.getLandmark('sv_wall_seg_h');

    if (wallNe && wallNw && wallVert && wallHoriz) {
      for (const run of wallRuns) {
        for (let i = 0; i < run.segs; i++) {
          const t0 = i / run.segs;
          const t1 = (i + 1) / run.segs;
          const tMid = (t0 + t1) * 0.5;
          const p0 = worldToIsoScreen(
            run.x0 + (run.x1 - run.x0) * t0,
            run.z0 + (run.z1 - run.z0) * t0,
          );
          const p1 = worldToIsoScreen(
            run.x0 + (run.x1 - run.x0) * t1,
            run.z0 + (run.z1 - run.z0) * t1,
          );
          const pMid = worldToIsoScreen(
            run.x0 + (run.x1 - run.x0) * tMid,
            run.z0 + (run.z1 - run.z0) * tMid,
          );
          const dx = Math.abs(p1.sx - p0.sx);
          const dy = Math.abs(p1.sy - p0.sy);

          const seg = new Container();
          seg.position.set(pMid.sx, pMid.sy);
          seg.zIndex = Math.round(pMid.sy);

          if (run.kind === 'h') {
            const sh = new Graphics();
            sh.ellipse(6, 8, Math.max(24, dx * 0.54), 16).fill({ color: 0x223026, alpha: 0.16 });
            seg.addChild(sh);

            const sp = new Sprite(wallHoriz.texture);
            sp.anchor.set(0.5, 0.9);
            sp.scale.set(dx / Math.max(1, wallHoriz.meta.width * 0.88), 0.54);
            sp.skew.set(0, 0);
            seg.addChild(sp);
          } else if (run.kind === 'v') {
            const sh = new Graphics();
            sh.ellipse(8, 8, 28, Math.max(30, dy * 0.54)).fill({ color: 0x223026, alpha: 0.16 });
            seg.addChild(sh);

            const sp = new Sprite(wallVert.texture);
            sp.anchor.set(0.5, 0.62);
            sp.scale.set(0.68, dy / Math.max(1, wallVert.meta.height * 0.72));
            sp.skew.set(0, 0);
            seg.addChild(sp);
          } else {
            const asset = run.kind === 'nw' ? wallNw : wallNe;
            const sh = new Graphics();
            sh.ellipse(8, 8, Math.max(24, dx * 0.54), 18).fill({ color: 0x223026, alpha: 0.16 });
            seg.addChild(sh);

            const sp = new Sprite(asset.texture);
            sp.anchor.set(0.5, 0.72);
            sp.scale.set(
              dx / Math.max(1, asset.meta.width * 0.8),
              dy / Math.max(1, asset.meta.height * 0.4),
            );
            sp.skew.set(0, 0);
            seg.addChild(sp);
          }

          this.propNodes.push(seg);
          this.worldSortableLayer.addChild(seg);
          this.cullables.push({ node: seg, sx: pMid.sx, sy: pMid.sy, pad: 460 });
        }
      }
      return;
    }

    // 程序化兜底渲染（与八边形贴图使用完全相同的 12 条线段）
    const plinthH = 16;
    const wallH = 58;
    const ridgeH = 78;
    const drawPillar = (g: Graphics, px: number, py: number, w: number, h: number) => {
      g.roundRect(px - w * 0.5, py - h, w, h, 2)
        .fill({ color: 0x9b9588 })
        .stroke({ color: 0x6f695e, width: 1.4, alpha: 0.75 });
      g.poly([px - w * 0.65, py - h, px, py - h - 9, px + w * 0.65, py - h])
        .fill({ color: 0x3b819e })
        .stroke({ color: 0xd8b26a, width: 1.6, alpha: 0.9 });
    };

    for (const run of wallRuns) {
      const len = Math.hypot(run.x1 - run.x0, run.z1 - run.z0);
      const nx = (-(run.z1 - run.z0) / len) * 1.4;
      const nz = ((run.x1 - run.x0) / len) * 1.4;
      for (let i = 0; i < run.segs; i++) {
        const t0 = i / run.segs;
        const t1 = (i + 1) / run.segs;
        const tMid = (t0 + t1) * 0.5;
        const wx0 = run.x0 + (run.x1 - run.x0) * t0;
        const wz0 = run.z0 + (run.z1 - run.z0) * t0;
        const wx1 = run.x0 + (run.x1 - run.x0) * t1;
        const wz1 = run.z0 + (run.z1 - run.z0) * t1;
        const pMid = worldToIsoScreen(
          run.x0 + (run.x1 - run.x0) * tMid,
          run.z0 + (run.z1 - run.z0) * tMid,
        );
        const out0 = worldToIsoScreen(wx0 + nx, wz0 + nz);
        const out1 = worldToIsoScreen(wx1 + nx, wz1 + nz);
        const in0 = worldToIsoScreen(wx0 - nx, wz0 - nz);
        const in1 = worldToIsoScreen(wx1 - nx, wz1 - nz);
        const mid0 = worldToIsoScreen(wx0, wz0);
        const mid1 = worldToIsoScreen(wx1, wz1);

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

        const outIsFront = oy0 + oy1 >= iy0 + iy1;
        const fx0 = outIsFront ? ox0 : ix0;
        const fy0 = outIsFront ? oy0 : iy0;
        const fx1 = outIsFront ? ox1 : ix1;
        const fy1 = outIsFront ? oy1 : iy1;

        const g = new Graphics();
        g.poly([ox0, oy0 + 4, ox1, oy1 + 4, ix1, iy1 + 4, ix0, iy0 + 4]).fill({
          color: 0x16201a,
          alpha: 0.2,
        });
        g.poly([fx0, fy0, fx1, fy1, fx1, fy1 - plinthH, fx0, fy0 - plinthH])
          .fill({ color: 0x8e897e })
          .stroke({ color: 0x6f695e, width: 1.4, alpha: 0.65 });
        g.poly([fx0, fy0 - plinthH, fx1, fy1 - plinthH, fx1, fy1 - wallH, fx0, fy0 - wallH])
          .fill({ color: outIsFront ? 0xf3ede0 : 0xe4dccb })
          .stroke({ color: 0xc2b8a3, width: 1.2, alpha: 0.7 });
        g.poly([
          fx0, fy0 - wallH + 2, fx1, fy1 - wallH + 2,
          mx1, my1 - ridgeH, mx0, my0 - ridgeH,
        ])
          .fill({ color: outIsFront ? 0x458ea9 : 0x397f9a })
          .stroke({ color: 0x24556b, width: 1.4, alpha: 0.85 });
        g.moveTo(mx0, my0 - ridgeH)
          .lineTo(mx1, my1 - ridgeH)
          .stroke({ color: 0xddb668, width: 4, alpha: 0.96 });
        if (i % 2 === 0 || i === 0) {
          drawPillar(g, fx0, fy0, 11, wallH + 2);
        }
        if (i === run.segs - 1) {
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
    const geomKey = `${target.radius.toFixed(3)}:${target.color}`;
    if (geomKey !== this.targetRingGeomKey) {
      this.targetRingGeomKey = geomKey;
      this.targetRing.clear();
      this.targetRing
        .ellipse(0, 0, target.radius * 22, target.radius * 11)
        .stroke({ color: target.color, width: 2.5, alpha: 0.92 });
      this.targetRing
        .ellipse(0, 0, target.radius * 16, target.radius * 8)
        .fill({ color: target.color, alpha: 0.14 });
    }
    this.targetRing.visible = true;
    this.targetRing.position.set(scr.sx, scr.sy);
    this.targetRing.scale.set(pulse);
  }

  update(
    dt: number,
    nowSec: number,
    viewMinX: number,
    viewMaxX: number,
    viewMinY: number,
    viewMaxY: number,
    playerSx?: number,
    playerSy?: number,
  ): void {
    // Animate chunked hand-painted terrain streaming
    this.chunkedTerrain?.updateViewport(viewMinX, viewMaxX, viewMinY, viewMaxY, dt);

    // Disable base grass stencil mask when viewport is safely inside the world diamond
    if (this.baseGrassTiling && this.baseGrassMask) {
      const inside = isViewportInsideIsoDiamond(
        viewMinX,
        viewMaxX,
        viewMinY,
        viewMaxY,
        this.baseGrassHalfExtent,
        4,
      );
      if (inside) {
        if (this.baseGrassTiling.mask !== null) {
          this.baseGrassTiling.mask = null;
          this.baseGrassMask.visible = false;
        }
      } else if (this.baseGrassTiling.mask !== this.baseGrassMask) {
        this.baseGrassTiling.mask = this.baseGrassMask;
        this.baseGrassMask.visible = true;
      }
    }

    // Frustum-cull stencil-masked ground decals (roads, plazas, biomes, terraces)
    for (const gd of this.groundCullables) {
      const vis = intersectsIsoViewBounds(
        gd.minX,
        gd.maxX,
        gd.minY,
        gd.maxY,
        viewMinX,
        viewMaxX,
        viewMinY,
        viewMaxY,
        160,
      );
      if (gd.node.visible !== vis) {
        gd.node.visible = vis;
        if (gd.mask) gd.mask.visible = vis;
      }
    }

    // Frustum-cull creek water tilings & shimmers
    for (const cw of this.creekWaterTilings) {
      const vis = intersectsIsoViewBounds(
        cw.minX,
        cw.maxX,
        cw.minY,
        cw.maxY,
        viewMinX,
        viewMaxX,
        viewMinY,
        viewMaxY,
        180,
      );
      if (cw.tiling.visible !== vis) {
        cw.tiling.visible = vis;
        cw.mask.visible = vis;
      }
      if (vis) {
        cw.tiling.tilePosition.x += cw.speedX * dt;
        cw.tiling.tilePosition.y += cw.speedY * dt;
      }
    }
    for (const sh of this.creekShimmers) {
      const vis = intersectsIsoViewBounds(
        sh.minX,
        sh.maxX,
        sh.minY,
        sh.maxY,
        viewMinX,
        viewMaxX,
        viewMinY,
        viewMaxY,
        180,
      );
      if (sh.node.visible !== vis) {
        sh.node.visible = vis;
      }
      if (vis) {
        sh.node.alpha = 0.68 + Math.sin(nowSec * 2.2) * 0.16;
        sh.node.position.y = Math.sin(nowSec * 1.4) * 3;
      }
    }
    for (const cs of this.cloudShadows) {
      const offset = ((nowSec * cs.speed) % cs.span) - cs.span * 0.5;
      const cx = cs.baseX + offset;
      const cy = cs.baseY + offset * 0.35;
      const vis =
        cx + cs.rw + 180 >= viewMinX &&
        cx - cs.rw - 180 <= viewMaxX &&
        cy + cs.rh + 180 >= viewMinY &&
        cy - cs.rh - 180 <= viewMaxY;
      cs.node.visible = vis;
      if (vis) {
        cs.node.position.set(cx, cy);
      }
    }
    for (const lh of this.lanternHalos) {
      const vis =
        lh.sx + 220 >= viewMinX &&
        lh.sx - 220 <= viewMaxX &&
        lh.sy + 220 >= viewMinY &&
        lh.sy - 220 <= viewMaxY;
      lh.g.visible = vis;
      if (!vis) continue;
      lh.g.alpha = 0.78 + Math.sin(nowSec * 3.2 + lh.phase) * 0.22;
      lh.g.scale.set(0.95 + Math.sin(nowSec * 2.4 + lh.phase) * 0.06);
    }
    for (const p of this.ambientParticles) {
      p.life += dt;
      if (p.life >= p.maxLife) p.life -= p.maxLife;
      const sway = Math.sin(nowSec * 2.1 + p.phase) * (p.kind === 'smoke' ? 14 : 26);
      const px = p.originX + p.vx * p.life + sway;
      const py = p.originY + p.vy * p.life;
      const vis =
        px + 180 >= viewMinX &&
        px - 180 <= viewMaxX &&
        py + 180 >= viewMinY &&
        py - 180 <= viewMaxY;
      p.g.visible = vis;
      if (!vis) continue;
      const t = p.life / p.maxLife;
      p.g.position.set(px, py);
      if (p.kind === 'smoke') {
        p.g.scale.set(0.55 + t * 1.45);
        p.g.alpha = (1 - t) * 0.45;
      } else if (p.kind === 'ember') {
        p.g.scale.set(1.0 - t * 0.65);
        p.g.alpha = Math.sin(t * Math.PI);
      } else if (p.kind === 'snow') {
        p.g.alpha = Math.sin(t * Math.PI) * 0.92;
      } else {
        p.g.rotation = Math.sin(nowSec * 1.8 + p.phase) * 0.5;
        p.g.alpha = Math.sin(t * Math.PI) * 0.9;
      }
    }
    for (const tc of this.teleportCircles) {
      if (
        tc.sx + 240 < viewMinX ||
        tc.sx - 240 > viewMaxX ||
        tc.sy + 240 < viewMinY ||
        tc.sy - 240 > viewMaxY
      ) {
        continue;
      }
      const pulse = 0.97 + Math.sin(nowSec * 3.1) * 0.04;
      tc.ringOuter.scale.set(pulse);
      tc.ringInner.alpha = 0.72 + Math.sin(nowSec * 4.6) * 0.28;
      tc.wisps.position.y = Math.sin(nowSec * 2.4) * 5;
      tc.wisps.alpha = 0.72 + Math.cos(nowSec * 3.4) * 0.25;
    }
    for (const ww of this.waterwheelEffects) {
      if (
        ww.sx + 240 < viewMinX ||
        ww.sx - 240 > viewMaxX ||
        ww.sy + 240 < viewMinY ||
        ww.sy - 240 > viewMaxY
      ) {
        continue;
      }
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
    const fadeLerp = Math.min(1, dt * 12);
    for (const occ of this.occludables) {
      if (!occ.node.visible) continue;
      const isBehind =
        playerSx !== undefined &&
        playerSy !== undefined &&
        playerSy < occ.sy - 8 &&
        playerSy > occ.sy - occ.heightPx &&
        Math.abs(playerSx - occ.sx) < occ.halfW;
      const targetAlpha = isBehind ? 0.45 : 1.0;
      if (Math.abs(occ.node.alpha - targetAlpha) > 0.005) {
        occ.node.alpha += (targetAlpha - occ.node.alpha) * fadeLerp;
      } else {
        occ.node.alpha = targetAlpha;
      }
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
    if (this.chunkedTerrain) {
      this.groundLayer.removeChild(this.chunkedTerrain);
      this.chunkedTerrain.dispose();
      this.chunkedTerrain = null;
    }
    this.disposeConceptOverlay();
    this.clearLayer(this.groundLayer);
    this.clearLayer(this.decalLayer);
    this.clearLayer(this.worldSortableLayer);
    this.clearLayer(this.vfxLayer);
    this.clearLayer(this.ambientLayer);
    this.worldContainer.destroy({ children: true });
  }
}
