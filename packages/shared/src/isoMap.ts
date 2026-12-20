import {
  STARTER_VILLAGE_BRIDGE_DECK_HALF_Z,
  STARTER_VILLAGE_BRIDGE_HALF_X,
  STARTER_VILLAGE_BRIDGE_RAIL_OUTER_Z,
  STARTER_VILLAGE_BRIDGE_ZS,
  STARTER_VILLAGE_BUILDING_COLLIDERS,
  STARTER_VILLAGE_WALL_GATE_HALF,
  STARTER_VILLAGE_WALL_HALF,
  STARTER_VILLAGE_WALL_STRAIGHT_END,
  STARTER_VILLAGE_WALL_THICKNESS_HALF,
  TAOXI_BRIDGES,
  TAOXI_CREEK_HALF_WIDTH,
  TAOXI_ROAD_STATIC_COLLIDERS,
  TAOXI_STRONGHOLDS,
  clampToMap,
  getMapRiverPolyline,
  getMapRiverSpec,
  getMapStaticColliders,
  getPolylineNearest,
  getStarterVillageCreekCenterX,
  getStarterVillageCreekEdges,
  getStarterVillageWallSignedDist,
  getTaoxiCreekNearest,
  getTaoxiCreekPolyline,
  isInsideSafeZone,
  isPointInsideStaticCollider,
  resolveMapMovement,
  type MapStaticCollider,
} from './collision.js';
import { WORLD_MAPS, getNpcsForMap } from './constants/maps.js';
import type { MapId } from './types.js';

export const ISO_HALF_W = 28;
export const ISO_HALF_H = 14;
export const ISO_DEFAULT_CELL_SIZE = 2;

export const IsoCellFlag = {
  WALKABLE: 0x00,
  BLOCKED: 0x20,
  WATER: 0x40,
  LOS_BLOCKED: 0x60,
} as const;

export type IsoCellFlagValue = number;

export interface IsoScreenPoint {
  sx: number;
  sy: number;
}

export interface IsoWorldPoint {
  x: number;
  z: number;
}

export interface IsoZoneRegion {
  id: string;
  name: string;
  x: number;
  z: number;
  radius: number;
  isSafe: boolean;
  tintHex: string;
}

export interface IsoDecalSpec {
  kind:
    | 'plaza'
    | 'road'
    | 'courtyard'
    | 'creek'
    | 'bridge'
    | 'wetland'
    | 'arena_ring'
    | 'camp_pad'
    | 'bamboo_grove'
    | 'biome_autumn'
    | 'biome_barren'
    | 'dirt_path'
    | 'hill_mound'
    | 'pond'
    | 'terrace_field';
  x: number;
  z: number;
  w: number;
  d: number;
  colorHex: string;
  alpha?: number;
  points?: Array<{ x: number; z: number }>;
}

export interface IsoPropSpec {
  id: string;
  kind:
    | 'building'
    | 'gate'
    | 'peach_tree'
    | 'pine_tree'
    | 'maple_tree'
    | 'maple_tree_gold'
    | 'oak_tree'
    | 'willow_tree'
    | 'bamboo'
    | 'reed'
    | 'tall_grass'
    | 'fern'
    | 'flower_shrub'
    | 'wildflower_yellow'
    | 'camellia_bush'
    | 'moss_rock'
    | 'boulder'
    | 'lantern'
    | 'red_lantern'
    | 'stone_lion_l'
    | 'stone_lion_r'
    | 'moon_gate'
    | 'bronze_ding'
    | 'drum_stand'
    | 'wine_jar'
    | 'goods_chest'
    | 'plum_bonsai'
    | 'lotus_bowl'
    | 'peony_pot'
    | 'trail_sign'
    | 'water_bucket'
    | 'camp_fire'
    | 'firewood'
    | 'tea_table'
    | 'weapon_rack'
    | 'banner'
    | 'furnace'
    | 'stall'
    | 'dye_rack'
    | 'waterwheel'
    | 'bridge'
    | 'terrain_landmark'
    | 'waypoint';
  assetKey: string;
  x: number;
  z: number;
  w: number;
  d: number;
  label?: string;
  rotationYaw?: number;
  scale?: number;
  lightHex?: string;
  isOpenPavilion?: boolean;
}

export interface IsoGameObjectSpec {
  id: string;
  kind: 'waypoint' | 'portal' | 'chest' | 'camp_fire';
  name: string;
  x: number;
  z: number;
  targetMapId?: MapId;
}

export interface IsoMapData {
  version: 1;
  mapId: MapId;
  name: string;
  subtitle: string;
  cellSize: number;
  halfExtent: number;
  gridDim: number;
  theme: {
    skyHex: string;
    groundHex: string;
    accentHex: string;
    foliageHex: string;
    waterHex: string;
  };
  ambientLight: {
    tintHex: string;
    darknessAlpha: number;
  };
  zones: IsoZoneRegion[];
  /** Sparse blocked/water/LOS cells: [gx, gz, flags] */
  blockedCells: Array<[number, number, number]>;
  decals: IsoDecalSpec[];
  props: IsoPropSpec[];
  gameObjects: IsoGameObjectSpec[];
}

export function worldToIsoScreen(x: number, z: number): IsoScreenPoint {
  return {
    sx: (x - z) * ISO_HALF_W,
    sy: (x + z) * ISO_HALF_H,
  };
}

export function isoScreenToWorld(sx: number, sy: number): IsoWorldPoint {
  const sum = sy / ISO_HALF_H;
  const diff = sx / ISO_HALF_W;
  return {
    x: (sum + diff) * 0.5,
    z: (sum - diff) * 0.5,
  };
}

/**
 * Converts screen-space directional input (e.g. W=(0,-1), S=(0,1), A=(-1,0), D=(1,0))
 * into a unit world-space (moveX, moveZ) vector in the isometric projection.
 */
export function isoScreenDirToWorld(screenDx: number, screenDy: number): IsoWorldPoint {
  if (screenDx === 0 && screenDy === 0) {
    return { x: 0, z: 0 };
  }
  const wx = screenDx / ISO_HALF_W + screenDy / ISO_HALF_H;
  const wz = screenDy / ISO_HALF_H - screenDx / ISO_HALF_W;
  const len = Math.hypot(wx, wz);
  if (len < 1e-6) {
    return { x: 0, z: 0 };
  }
  return {
    x: wx / len,
    z: wz / len,
  };
}

/**
 * Maps an isometric direction index (0..7 clockwise starting from screen-down/front)
 * to a Three.js world yaw in radians where forward is (sin(yaw), 0, cos(yaw)).
 */
export function isoDirToWorldYaw(dir: number): number {
  const d = ((Math.round(dir) % 8) + 8) % 8;
  return Math.PI / 4 - d * (Math.PI / 4);
}

/**
 * Quantizes a Three.js world yaw (radians) into 8 isometric sprite directions:
 * 0=S (front), 1=SW, 2=W, 3=NW, 4=N (back), 5=NE, 6=E, 7=SE.
 */
export function worldYawToIsoDir(yaw: number): number {
  const twoPi = Math.PI * 2;
  let diff = (Math.PI / 4 - yaw) % twoPi;
  if (diff < 0) diff += twoPi;
  return Math.round(diff / (Math.PI / 4)) % 8;
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function makePrng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

interface TownBuildingDef {
  assetKey: string;
  label: string;
  x: number;
  z: number;
  w: number;
  d: number;
  faceX: number;
  faceZ: number;
  scale?: number;
  isOpenPavilion?: boolean;
}

const STARTER_BUILDINGS: readonly TownBuildingDef[] = [
  { assetKey: 'sv_moxue_hall', label: '墨雪堂', x: -64, z: -110, w: 28, d: 18, faceX: -64, faceZ: -88, scale: 1.32 },
  { assetKey: 'sv_bailian_forge', label: '百炼坊', x: -106, z: 68, w: 22, d: 16, faceX: -70, faceZ: 68, scale: 1.28 },
  { assetKey: 'sv_jubao_shop', label: '聚宝斋', x: 54, z: -56, w: 22, d: 16, faceX: 54, faceZ: -30, scale: 1.28 },
  { assetKey: 'sv_chunfeng_inn', label: '春风楼', x: 28, z: 96, w: 22, d: 16, faceX: 52, faceZ: 96, scale: 1.28 },
  { assetKey: 'sv_jinxiu_dye', label: '霓裳染坊', x: -118, z: -58, w: 18, d: 15, faceX: -76, faceZ: -58, scale: 1.25 },
  { assetKey: 'sv_yizhan_pavilion', label: '江湖驿站', x: 76, z: -140, w: 16, d: 16, faceX: 76, faceZ: -106, scale: 1.25 },
  {
    assetKey: 'sv_gaze_pavilion',
    label: '晴雪亭',
    x: 88,
    z: 78,
    w: 12,
    d: 12,
    faceX: 52,
    faceZ: 78,
    scale: 1.2,
    isOpenPavilion: true,
  },
];

function stampBoxBlocked(
  cellMap: Map<number, number>,
  gridDim: number,
  halfExtent: number,
  cellSize: number,
  cx: number,
  cz: number,
  halfW: number,
  halfD: number,
  flag: number,
  yaw = 0,
): void {
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);
  const bound = Math.hypot(halfW, halfD) + cellSize;
  const minGx = Math.max(0, Math.floor((cx - bound + halfExtent) / cellSize));
  const maxGx = Math.min(gridDim - 1, Math.floor((cx + bound + halfExtent) / cellSize));
  const minGz = Math.max(0, Math.floor((cz - bound + halfExtent) / cellSize));
  const maxGz = Math.min(gridDim - 1, Math.floor((cz + bound + halfExtent) / cellSize));

  for (let gz = minGz; gz <= maxGz; gz++) {
    for (let gx = minGx; gx <= maxGx; gx++) {
      const wx = -halfExtent + (gx + 0.5) * cellSize;
      const wz = -halfExtent + (gz + 0.5) * cellSize;
      const dx = wx - cx;
      const dz = wz - cz;
      const localX = dx * cosY - dz * sinY;
      const localZ = dx * sinY + dz * cosY;
      if (Math.abs(localX) <= halfW && Math.abs(localZ) <= halfD) {
        const key = gz * gridDim + gx;
        cellMap.set(key, (cellMap.get(key) ?? 0) | flag);
      }
    }
  }
}

function stampStaticColliderBlocked(
  cellMap: Map<number, number>,
  gridDim: number,
  halfExtent: number,
  cellSize: number,
  col: MapStaticCollider,
  flag: number,
): void {
  if (col.kind === 'box') {
    const pad = 0.45;
    const minGx = Math.max(0, Math.floor((col.minX - pad + halfExtent) / cellSize));
    const maxGx = Math.min(gridDim - 1, Math.floor((col.maxX + pad + halfExtent) / cellSize));
    const minGz = Math.max(0, Math.floor((col.minZ - pad + halfExtent) / cellSize));
    const maxGz = Math.min(gridDim - 1, Math.floor((col.maxZ + pad + halfExtent) / cellSize));
    for (let gz = minGz; gz <= maxGz; gz++) {
      for (let gx = minGx; gx <= maxGx; gx++) {
        const wx = -halfExtent + (gx + 0.5) * cellSize;
        const wz = -halfExtent + (gz + 0.5) * cellSize;
        if (
          wx >= col.minX - pad &&
          wx <= col.maxX + pad &&
          wz >= col.minZ - pad &&
          wz <= col.maxZ + pad
        ) {
          const key = gz * gridDim + gx;
          cellMap.set(key, (cellMap.get(key) ?? 0) | flag);
        }
      }
    }
  } else {
    const r = col.radius + 0.35;
    const minGx = Math.max(0, Math.floor((col.x - r + halfExtent) / cellSize));
    const maxGx = Math.min(gridDim - 1, Math.floor((col.x + r + halfExtent) / cellSize));
    const minGz = Math.max(0, Math.floor((col.z - r + halfExtent) / cellSize));
    const maxGz = Math.min(gridDim - 1, Math.floor((col.z + r + halfExtent) / cellSize));
    for (let gz = minGz; gz <= maxGz; gz++) {
      for (let gx = minGx; gx <= maxGx; gx++) {
        const wx = -halfExtent + (gx + 0.5) * cellSize;
        const wz = -halfExtent + (gz + 0.5) * cellSize;
        if (Math.hypot(wx - col.x, wz - col.z) <= r) {
          const key = gz * gridDim + gx;
          cellMap.set(key, (cellMap.get(key) ?? 0) | flag);
        }
      }
    }
  }
}

function clearCircleWalkable(
  cellMap: Map<number, number>,
  gridDim: number,
  halfExtent: number,
  cellSize: number,
  cx: number,
  cz: number,
  radius: number,
): void {
  const minGx = Math.max(0, Math.floor((cx - radius + halfExtent) / cellSize));
  const maxGx = Math.min(gridDim - 1, Math.floor((cx + radius + halfExtent) / cellSize));
  const minGz = Math.max(0, Math.floor((cz - radius + halfExtent) / cellSize));
  const maxGz = Math.min(gridDim - 1, Math.floor((cz + radius + halfExtent) / cellSize));
  for (let gz = minGz; gz <= maxGz; gz++) {
    for (let gx = minGx; gx <= maxGx; gx++) {
      const wx = -halfExtent + (gx + 0.5) * cellSize;
      const wz = -halfExtent + (gz + 0.5) * cellSize;
      if (Math.hypot(wx - cx, wz - cz) <= radius) {
        cellMap.delete(gz * gridDim + gx);
      }
    }
  }
}

function isClearOfPoints(
  x: number,
  z: number,
  points: ReadonlyArray<{ x: number; z: number }>,
  minDist: number,
): boolean {
  for (const p of points) {
    if (Math.hypot(x - p.x, z - p.z) < minDist) return false;
  }
  return true;
}

export function buildIsoMapData(mapId: MapId): IsoMapData {
  const cfg = WORLD_MAPS[mapId];
  const cellSize = ISO_DEFAULT_CELL_SIZE;
  const halfExtent = cfg.halfExtent;
  const gridDim = Math.round((halfExtent * 2) / cellSize);
  const cellMap = new Map<number, number>();
  const decals: IsoDecalSpec[] = [];
  const props: IsoPropSpec[] = [];
  const gameObjects: IsoGameObjectSpec[] = [];
  const zones: IsoZoneRegion[] = [
    {
      id: `${mapId}_safe`,
      name: mapId === 'starter_village' ? '青墨主城安全区' : `${cfg.name} · 安全营地`,
      x: cfg.safeZone.x,
      z: cfg.safeZone.z,
      radius: cfg.safeZone.radius,
      isSafe: true,
      tintHex: '#fbbf24',
    },
  ];

  const npcs = getNpcsForMap(mapId).map((n) => ({ x: n.x, z: n.z }));

  if (mapId === 'starter_village') {
    decals.push(
      // 中央方形十字石板广场 + 东北圆形传驿星阵石台 + 四门贯通青石大道（严格贴合 ±174 八角城墙）
      { kind: 'plaza', x: 0, z: 0, w: 44, d: 44, colorHex: '#d5ccb8', alpha: 0.95 },
      { kind: 'plaza', x: 76, z: -106, w: 28, d: 28, colorHex: '#d8d0be', alpha: 0.96 },
      { kind: 'road', x: 0, z: 0, w: 18, d: 348, colorHex: '#c7bdab', alpha: 0.94 },
      { kind: 'road', x: 0, z: 0, w: 348, d: 18, colorHex: '#c7bdab', alpha: 0.94 },
      // 7 座齐缝青石庭院底座，无缝衔接 ±9 十字主街与所有建筑/NPC/摊位/炉台/茶桌/月亮门
      { kind: 'courtyard', x: -52, z: -100, w: 86, d: 52, colorHex: '#d5ccb8', alpha: 0.95 }, // 墨雪堂院落
      { kind: 'courtyard', x: -98, z: -42, w: 68, d: 66, colorHex: '#d2c9b6', alpha: 0.94 }, // 霓裳染坊院落
      { kind: 'courtyard', x: -92, z: 52, w: 76, d: 86, colorHex: '#cfc6b3', alpha: 0.94 }, // 百炼坊院落
      { kind: 'courtyard', x: 54, z: 88, w: 90, d: 52, colorHex: '#d5ccb8', alpha: 0.94 }, // 春风楼与晴雪亭院落
      { kind: 'courtyard', x: 52, z: -38, w: 86, d: 58, colorHex: '#d5ccb8', alpha: 0.95 }, // 聚宝斋集市大石坪
      { kind: 'courtyard', x: 60, z: -78, w: 18, d: 24, colorHex: '#d5ccb8', alpha: 0.94 }, // 月亮门石径
      { kind: 'courtyard', x: 70, z: -122, w: 50, d: 64, colorHex: '#d5ccb8', alpha: 0.94 }, // 江湖驿站与传驿北院
      // 两处手绘清溪浅水池塘（南荷塘与西芦苇塘）
      { kind: 'pond', x: 115, z: 281, w: 46, d: 46, colorHex: '#5cb3c9', alpha: 0.95 },
      { kind: 'pond', x: -253, z: 108, w: 50, d: 50, colorHex: '#5cb3c9', alpha: 0.95 },
      // 东南双层梯田农畦
      { kind: 'terrace_field', x: 176, z: 208, w: 72, d: 64, colorHex: '#6da155', alpha: 0.92 },
      { kind: 'terrace_field', x: 218, z: 278, w: 46, d: 42, colorHex: '#6da155', alpha: 0.9 },
      // 生物群落地表分区（羽化柔边叠加高清无缝地砖：2 秋枫、1 NW 暖赭荒坡、1 ENE 冷灰乱石坪）
      { kind: 'biome_autumn', x: 58, z: -236, w: 236, d: 128, colorHex: '#d49b4b', alpha: 0.94 },
      { kind: 'biome_autumn', x: 132, z: -158, w: 118, d: 124, colorHex: '#d49b4b', alpha: 0.92 },
      { kind: 'biome_barren', x: -234, z: -234, w: 168, d: 168, colorHex: '#c8a675', alpha: 0.94 },
      { kind: 'biome_barren', x: 266, z: -232, w: 98, d: 156, colorHex: '#9aa3a8', alpha: 0.94 },
      // 9 条城外弯曲土路（严格按 starter_village_map_2to1.png 描线，贯通四门、三桥、双高台与双池塘）
      {
        kind: 'dirt_path',
        x: 90,
        z: -196,
        w: 8.2,
        d: 8.2,
        colorHex: '#cab082',
        alpha: 0.9,
        points: [
          { x: 0, z: -175 },
          { x: 10, z: -204 },
          { x: 56, z: -218 },
          { x: 112, z: -202 },
          { x: 152, z: -174 },
          { x: 173, z: -166 },
        ],
      },
      {
        kind: 'dirt_path',
        x: 230,
        z: -192,
        w: 7.4,
        d: 7.4,
        colorHex: '#cab082',
        alpha: 0.9,
        points: [
          { x: 193, z: -166 },
          { x: 224, z: -170 },
          { x: 248, z: -196 },
          { x: 256, z: -222 },
        ],
      },
      {
        kind: 'dirt_path',
        x: -102,
        z: -214,
        w: 7.6,
        d: 7.6,
        colorHex: '#cab082',
        alpha: 0.9,
        points: [
          { x: 0, z: -175 },
          { x: -44, z: -202 },
          { x: -106, z: -214 },
          { x: -158, z: -234 },
          { x: -198, z: -252 },
        ],
      },
      {
        kind: 'dirt_path',
        x: 204,
        z: -4,
        w: 8.6,
        d: 8.6,
        colorHex: '#cab082',
        alpha: 0.9,
        points: [
          { x: 175, z: 0 },
          { x: 204, z: -4 },
          { x: 231, z: -10 },
        ],
      },
      {
        kind: 'dirt_path',
        x: 274,
        z: 2,
        w: 7.2,
        d: 7.2,
        colorHex: '#cab082',
        alpha: 0.9,
        points: [
          { x: 251, z: -10 },
          { x: 278, z: -6 },
          { x: 296, z: 18 },
        ],
      },
      {
        kind: 'dirt_path',
        x: 118,
        z: 196,
        w: 8.4,
        d: 8.4,
        colorHex: '#cab082',
        alpha: 0.9,
        points: [
          { x: 0, z: 175 },
          { x: 12, z: 204 },
          { x: 66, z: 214 },
          { x: 136, z: 200 },
          { x: 196, z: 182 },
          { x: 234, z: 174 },
        ],
      },
      {
        kind: 'dirt_path',
        x: 280,
        z: 186,
        w: 7.2,
        d: 7.2,
        colorHex: '#cab082',
        alpha: 0.9,
        points: [
          { x: 254, z: 174 },
          { x: 282, z: 182 },
          { x: 304, z: 204 },
        ],
      },
      {
        kind: 'dirt_path',
        x: -194,
        z: -116,
        w: 7.6,
        d: 7.6,
        colorHex: '#cab082',
        alpha: 0.9,
        points: [
          { x: -175, z: 0 },
          { x: -204, z: -8 },
          { x: -212, z: -64 },
          { x: -198, z: -128 },
          { x: -178, z: -188 },
          { x: -158, z: -234 },
        ],
      },
      {
        kind: 'dirt_path',
        x: -112,
        z: 158,
        w: 7.6,
        d: 7.6,
        colorHex: '#cab082',
        alpha: 0.9,
        points: [
          { x: -204, z: -8 },
          { x: -202, z: 54 },
          { x: -192, z: 122 },
          { x: -162, z: 178 },
          { x: -104, z: 208 },
          { x: -38, z: 206 },
          { x: 12, z: 204 },
        ],
      },
    );

    const creekPts: Array<{ x: number; z: number }> = [];
    for (let z = -316; z <= 316; z += 4) {
      creekPts.push({ x: getStarterVillageCreekCenterX(z), z });
    }
    decals.push({
      kind: 'creek',
      x: 129.5,
      z: 0,
      w: 9.4,
      d: 632,
      colorHex: cfg.theme.waterHex ?? '#5cb3c9',
      alpha: 0.9,
      points: creekPts,
    });

    for (const bz of STARTER_VILLAGE_BRIDGE_ZS) {
      const bx = getStarterVillageCreekCenterX(bz);
      decals.push({
        kind: 'bridge',
        x: bx,
        z: bz,
        w: STARTER_VILLAGE_BRIDGE_HALF_X * 2,
        d: STARTER_VILLAGE_BRIDGE_DECK_HALF_Z * 2 + 0.8,
        colorHex: '#9c6e44',
        alpha: 0.98,
      });
    }

    // Mark creek cells blocked + water using shared meandering shoreline, leaving only true inner bridge decks open
    for (let gz = 0; gz < gridDim; gz++) {
      const wz = -halfExtent + (gz + 0.5) * cellSize;
      const edges = getStarterVillageCreekEdges(wz);
      const onBridgeDeckZ = STARTER_VILLAGE_BRIDGE_ZS.some(
        (bz) => Math.abs(wz - bz) <= STARTER_VILLAGE_BRIDGE_DECK_HALF_Z,
      );
      if (onBridgeDeckZ) continue;
      for (let gx = 0; gx < gridDim; gx++) {
        const wx = -halfExtent + (gx + 0.5) * cellSize;
        if (wx >= edges.leftX - 0.6 && wx <= edges.rightX + 0.6) {
          cellMap.set(gz * gridDim + gx, IsoCellFlag.BLOCKED | IsoCellFlag.WATER);
        }
      }
    }
    // Block bridge side railings & pier aprons so A* routes cleanly through the bridge steps
    for (const bz of STARTER_VILLAGE_BRIDGE_ZS) {
      const bridgeX = getStarterVillageCreekCenterX(bz);
      const minX = bridgeX - (STARTER_VILLAGE_BRIDGE_HALF_X - 0.8);
      const maxX = bridgeX + (STARTER_VILLAGE_BRIDGE_HALF_X - 0.8);
      const minGx = Math.max(0, Math.floor((minX + halfExtent) / cellSize));
      const maxGx = Math.min(gridDim - 1, Math.floor((maxX + halfExtent) / cellSize));
      const minGz = Math.max(
        0,
        Math.floor((bz - STARTER_VILLAGE_BRIDGE_RAIL_OUTER_Z + halfExtent) / cellSize),
      );
      const maxGz = Math.min(
        gridDim - 1,
        Math.floor((bz + STARTER_VILLAGE_BRIDGE_RAIL_OUTER_Z + halfExtent) / cellSize),
      );
      for (let gz = minGz; gz <= maxGz; gz++) {
        const wz = -halfExtent + (gz + 0.5) * cellSize;
        const absDz = Math.abs(wz - bz);
        if (absDz <= STARTER_VILLAGE_BRIDGE_DECK_HALF_Z || absDz > STARTER_VILLAGE_BRIDGE_RAIL_OUTER_Z) {
          continue;
        }
        for (let gx = minGx; gx <= maxGx; gx++) {
          const idx = gz * gridDim + gx;
          if (!cellMap.has(idx)) {
            cellMap.set(idx, IsoCellFlag.BLOCKED);
          }
        }
      }
    }

    // 7 main town buildings (1:1 aligned to starter_village_map_2to1.png courtyards)
    for (const b of STARTER_BUILDINGS) {
      const yaw = Math.atan2(b.faceX - b.x, b.faceZ - b.z);
      props.push({
        id: `prop_${b.assetKey}`,
        kind: 'building',
        assetKey: b.assetKey,
        x: b.x,
        z: b.z,
        w: b.w,
        d: b.d,
        label: b.label,
        rotationYaw: yaw,
        scale: b.scale,
        isOpenPavilion: b.isOpenPavilion,
        lightHex: b.assetKey === 'sv_bailian_forge' ? '#fb923c' : '#fde68a',
      });
    }

    // 4 town gates aligned strictly to octagon wall axes (±174)
    const gates: Array<{ id: string; key: string; x: number; z: number; yaw: number; pillarSide: 'x' | 'z' }> = [
      { id: 'gate_north', key: 'sv_town_gate_n', x: 0, z: -174, yaw: 0, pillarSide: 'x' },
      { id: 'gate_south', key: 'sv_town_gate_s', x: 0, z: 174, yaw: Math.PI, pillarSide: 'x' },
      { id: 'gate_west', key: 'sv_town_gate_w', x: -174, z: 0, yaw: -Math.PI / 2, pillarSide: 'z' },
      { id: 'gate_east', key: 'sv_town_gate_e', x: 174, z: 0, yaw: Math.PI / 2, pillarSide: 'z' },
    ];
    for (const g of gates) {
      props.push({
        id: g.id,
        kind: 'gate',
        assetKey: g.key,
        x: g.x,
        z: g.z,
        w: 22,
        d: 9,
        scale: 1.32,
        label: '青墨城门',
        rotationYaw: g.yaw,
      });
    }

    // 4.2 Axis-aligned chamfered octagon perimeter wall collision (|x|<=174, |z|<=174, |x|+|z|<=273; gates at N/S/W/E)
    const wallH = STARTER_VILLAGE_WALL_HALF;
    const wallE = STARTER_VILLAGE_WALL_STRAIGHT_END;
    const gateG = STARTER_VILLAGE_WALL_GATE_HALF;
    const wallSegments: Array<[number, number, number, number]> = [
      [-wallE, -wallH, -gateG, -wallH],
      [gateG, -wallH, wallE, -wallH],
      [-wallE, wallH, -gateG, wallH],
      [gateG, wallH, wallE, wallH],
      [-wallH, -wallE, -wallH, -gateG],
      [-wallH, gateG, -wallH, wallE],
      [wallH, -wallE, wallH, -gateG],
      [wallH, gateG, wallH, wallE],
      [-wallH, -wallE, -wallE, -wallH],
      [wallE, -wallH, wallH, -wallE],
      [wallH, wallE, wallE, wallH],
      [-wallE, wallH, -wallH, wallE],
    ];
    for (const [x0, z0, x1, z1] of wallSegments) {
      const segLen = Math.hypot(x1 - x0, z1 - z0);
      const steps = Math.max(1, Math.ceil(segLen / 0.8));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const wx = x0 + (x1 - x0) * t;
        const wz = z0 + (z1 - z0) * t;
        stampBoxBlocked(
          cellMap,
          gridDim,
          halfExtent,
          cellSize,
          wx,
          wz,
          STARTER_VILLAGE_WALL_THICKNESS_HALF,
          STARTER_VILLAGE_WALL_THICKNESS_HALF,
          IsoCellFlag.LOS_BLOCKED,
        );
      }
    }

    // 4.5 Starter village 2D landmarks (3 pale stone arch bridges, forge furnaces, market stalls, dye racks, dual banners & waterwheel)
    for (const bz of STARTER_VILLAGE_BRIDGE_ZS) {
      props.push({
        id: `bridge_prop_${bz}`,
        kind: 'bridge',
        assetKey: 'sv_stone_bridge',
        x: getStarterVillageCreekCenterX(bz),
        z: bz,
        w: STARTER_VILLAGE_BRIDGE_HALF_X * 2,
        d: STARTER_VILLAGE_BRIDGE_DECK_HALF_Z * 2 + 0.8,
        scale: 1.18,
      });
    }
    const landmarkPlacements: Array<{
      id: string;
      kind: 'furnace' | 'stall' | 'dye_rack' | 'banner' | 'waterwheel';
      assetKey: string;
      x: number;
      z: number;
      w: number;
      d: number;
    }> = [
      // 墨雪堂双盟战旗
      { id: 'sv_banner_righteous_hall', kind: 'banner', assetKey: 'sv_banner_righteous', x: -76, z: -98, w: 2.6, d: 2.6 },
      { id: 'sv_banner_evil_hall', kind: 'banner', assetKey: 'sv_banner_evil', x: -52, z: -98, w: 2.6, d: 2.6 },
      // 百炼坊露天锻炉
      { id: 'sv_furnace_n', kind: 'furnace', assetKey: 'sv_forge_furnace', x: -122, z: 80, w: 4.8, d: 3.2 },
      { id: 'sv_furnace_s', kind: 'furnace', assetKey: 'sv_forge_furnace', x: -88, z: 52, w: 4.8, d: 3.2 },
      // 聚宝斋彩色棚摊群（整齐围合于大石坪四周，留出聚宝斋门前与钱满贯通透视距）
      { id: 'sv_stall_1', kind: 'stall', assetKey: 'sv_market_stall', x: 28, z: -46, w: 6, d: 5 },
      { id: 'sv_stall_2', kind: 'stall', assetKey: 'sv_market_stall_tea', x: 28, z: -26, w: 6, d: 5 },
      { id: 'sv_stall_3', kind: 'stall', assetKey: 'sv_market_stall_cloth', x: 62, z: -24, w: 6, d: 5 },
      { id: 'sv_stall_4', kind: 'stall', assetKey: 'sv_market_stall', x: 80, z: -38, w: 6, d: 5 },
      // 霓裳染坊 2×2 彩绸晾布架与青瓷染缸群
      { id: 'sv_dye_rack_1', kind: 'dye_rack', assetKey: 'sv_dye_rack', x: -98, z: -58, w: 5, d: 4 },
      { id: 'sv_dye_rack_2', kind: 'dye_rack', assetKey: 'sv_dye_rack', x: -84, z: -58, w: 5, d: 4 },
      { id: 'sv_dye_rack_3', kind: 'dye_rack', assetKey: 'sv_dye_rack', x: -98, z: -42, w: 5, d: 4 },
      { id: 'sv_dye_rack_4', kind: 'dye_rack', assetKey: 'sv_dye_rack', x: -84, z: -42, w: 5, d: 4 },
      { id: 'sv_dye_vats_1', kind: 'dye_rack', assetKey: 'sv_dye_vats', x: -108, z: -44, w: 4.8, d: 3.4 },
      {
        id: 'sv_waterwheel_se',
        kind: 'waterwheel',
        assetKey: 'sv_waterwheel',
        x: Number((getStarterVillageCreekEdges(46).leftX + 0.7).toFixed(2)),
        z: 46,
        w: 6,
        d: 5,
      },
    ];
    for (const lm of landmarkPlacements) {
      props.push({
        id: lm.id,
        kind: lm.kind,
        assetKey: lm.assetKey,
        x: lm.x,
        z: lm.z,
        w: lm.w,
        d: lm.d,
      });
    }

    // Ensure all 4 gate corridors & NPC spots stay cleanly walkable, then stamp exact building/pillar/moon-gate/pond colliders
    for (const g of gates) {
      clearCircleWalkable(cellMap, gridDim, halfExtent, cellSize, g.x, g.z, 2.6);
    }
    for (const col of STARTER_VILLAGE_BUILDING_COLLIDERS) {
      const flag = col.id.startsWith('pond_')
        ? IsoCellFlag.BLOCKED | IsoCellFlag.WATER
        : IsoCellFlag.LOS_BLOCKED;
      stampStaticColliderBlocked(
        cellMap,
        gridDim,
        halfExtent,
        cellSize,
        col,
        flag,
      );
    }
    for (const npc of npcs) {
      clearCircleWalkable(cellMap, gridDim, halfExtent, cellSize, npc.x, npc.z, 2.0);
    }

    // Curated HD town & gate props (1:1 aligned to starter_village_map_2to1.png)
    const curatedTownProps: Array<{
      kind: IsoPropSpec['kind'];
      x: number;
      z: number;
      w?: number;
      d?: number;
      scale?: number;
    }> = [
      // 墨雪堂与南北城门石狮
      { kind: 'stone_lion_l', x: -78, z: -96 },
      { kind: 'stone_lion_r', x: -50, z: -96 },
      { kind: 'stone_lion_l', x: -11, z: -182 },
      { kind: 'stone_lion_r', x: 11, z: -182 },
      { kind: 'stone_lion_l', x: -11, z: 182 },
      { kind: 'stone_lion_r', x: 11, z: 182 },
      // 春风楼户外茶桌
      { kind: 'tea_table', x: 50, z: 84 },
      { kind: 'tea_table', x: 62, z: 96 },
      { kind: 'tea_table', x: 44, z: 106 },
      // 百炼坊实木兵器架
      { kind: 'weapon_rack', x: -88, z: 84 },
      { kind: 'weapon_rack', x: -76, z: 84 },
      { kind: 'weapon_rack', x: -64, z: 84 },
      // 聚宝斋货箱
      { kind: 'goods_chest', x: 64, z: -50 },
      { kind: 'goods_chest', x: 38, z: -52 },
      // 东北驿站庭院月亮门 (60, -90)
      { kind: 'moon_gate', x: 60, z: -90, w: 12.8, d: 3.2 },
      // 城内翠柳与桃花点缀（严格复刻母图位置）
      { kind: 'willow_tree', x: -84, z: -118, w: 5.2, d: 5.2, scale: 1.05 },
      { kind: 'willow_tree', x: -148, z: 26, w: 5.2, d: 5.2, scale: 1.02 },
      { kind: 'peach_tree', x: 0, z: 148, w: 4.8, d: 4.8, scale: 1.05 },
      // 广场与四门石灯笼
      { kind: 'lantern', x: -24, z: -24 },
      { kind: 'lantern', x: 24, z: -24 },
      { kind: 'lantern', x: -24, z: 24 },
      { kind: 'lantern', x: 24, z: 24 },
      { kind: 'lantern', x: -10, z: -158 },
      { kind: 'lantern', x: 10, z: -158 },
      { kind: 'lantern', x: -10, z: 158 },
      { kind: 'lantern', x: 10, z: 158 },
      { kind: 'lantern', x: -158, z: -10 },
      { kind: 'lantern', x: -158, z: 10 },
      { kind: 'lantern', x: 158, z: -10 },
      { kind: 'lantern', x: 158, z: 10 },
      // 四门外木指路牌
      { kind: 'trail_sign', x: 12, z: -190 },
      { kind: 'trail_sign', x: -12, z: 190 },
      { kind: 'trail_sign', x: -190, z: 12 },
      { kind: 'trail_sign', x: 188, z: -12 },
      // 池塘畔水草与芦苇点缀
      { kind: 'reed', x: 96, z: 266 },
      { kind: 'reed', x: 132, z: 268 },
      { kind: 'reed', x: -232, z: 96 },
      { kind: 'reed', x: -236, z: 124 },
      { kind: 'boulder', x: -272, z: 90 },
    ];
    curatedTownProps.forEach((tp, i) => {
      if (!isClearOfPoints(tp.x, tp.z, npcs, 3.2)) return;
      props.push({
        id: `town_deco_${i}`,
        kind: tp.kind,
        assetKey: tp.kind === 'lantern' ? 'prop_stone_lantern' : `prop_${tp.kind}`,
        x: tp.x,
        z: tp.z,
        w: tp.w ?? 2.2,
        d: tp.d ?? 2.2,
        scale: tp.scale ?? 1.0,
        ...(tp.kind === 'lantern' ? { lightHex: '#ffd166' } : {}),
      });
    });

    // Two lush bamboo groves covering both SE (east of creek) and SW boar zones
    decals.push(
      { kind: 'bamboo_grove', x: 284, z: 124, w: 44, d: 208, colorHex: '#5b8f54', alpha: 0.92 },
      { kind: 'bamboo_grove', x: -247, z: 227, w: 114, d: 150, colorHex: '#5b8f54', alpha: 0.92 },
    );
    const inBambooGrove = (x: number, z: number) =>
      (x >= 262 && x <= 306 && z >= 20 && z <= 228) ||
      (x >= -304 && x <= -190 && z >= 152 && z <= 302);

    const rand = makePrng(hashSeed('starter_village_2to1_foliage'));

    // 东桥南竹林与西南翠竹林精编竹簇（保持刷怪空地与道路畅通）
    const bambooZones = [
      { tag: 'se', xMin: 262, xMax: 304, zMin: 28, zMax: 218, bambooCount: 28, accentCount: 12 },
      { tag: 'sw', xMin: -298, xMax: -194, zMin: 158, zMax: 294, bambooCount: 32, accentCount: 14 },
    ];
    for (const bz of bambooZones) {
      const placed: Array<{ x: number; z: number }> = [];
      let tries = 0;
      while (placed.length < bz.bambooCount && tries < 600) {
        tries++;
        const bx = Math.round(bz.xMin + rand() * (bz.xMax - bz.xMin));
        const bzCoord = Math.round(bz.zMin + rand() * (bz.zMax - bz.zMin));
        if (getStarterVillageWallSignedDist(bx, bzCoord) < 12) continue;
        if (Math.abs(bx - getStarterVillageCreekCenterX(bzCoord)) < 15) continue;
        if (placed.some((p) => Math.hypot(p.x - bx, p.z - bzCoord) < 18)) continue;
        placed.push({ x: bx, z: bzCoord });
        props.push({
          id: `bamboo_${bz.tag}_${placed.length - 1}`,
          kind: 'bamboo',
          assetKey: 'prop_bamboo',
          x: bx,
          z: bzCoord,
          w: 4.2,
          d: 4.2,
          scale: 0.96 + rand() * 0.34,
        });
        stampBoxBlocked(cellMap, gridDim, halfExtent, cellSize, bx, bzCoord, 0.9, 0.9, IsoCellFlag.BLOCKED);
      }
      for (let i = 0; i < bz.accentCount; i++) {
        const ax = Math.round(bz.xMin + rand() * (bz.xMax - bz.xMin));
        const az = Math.round(bz.zMin + rand() * (bz.zMax - bz.zMin));
        if (Math.abs(ax - getStarterVillageCreekCenterX(az)) < 13) continue;
        const aKind: IsoPropSpec['kind'] = i % 3 === 0 ? 'moss_rock' : 'fern';
        props.push({
          id: `bamboo_${bz.tag}_accent_${i}`,
          kind: aKind,
          assetKey: `prop_${aKind}`,
          x: ax,
          z: az,
          w: 2.2,
          d: 2.2,
          scale: 0.9 + rand() * 0.25,
        });
      }
    }

    // 北郊与东桥北岸红金秋枫林
    const mapleZones = [
      { xMin: -108, xMax: 108, zMin: -286, zMax: -196, count: 16 },
      { xMin: 98, xMax: 152, zMin: -272, zMax: -192, count: 10 },
    ];
    let mapleIdx = 0;
    for (const mz of mapleZones) {
      const placed: Array<{ x: number; z: number }> = [];
      let tries = 0;
      while (placed.length < mz.count && tries < 300) {
        tries++;
        const mx = Math.round(mz.xMin + rand() * (mz.xMax - mz.xMin));
        const mzCoord = Math.round(mz.zMin + rand() * (mz.zMax - mz.zMin));
        if (Math.abs(mx) < 16) continue;
        if (Math.abs(mx - getStarterVillageCreekCenterX(mzCoord)) < 15) continue;
        if (getStarterVillageWallSignedDist(mx, mzCoord) < 14) continue;
        if (placed.some((p) => Math.hypot(p.x - mx, p.z - mzCoord) < 22)) continue;
        placed.push({ x: mx, z: mzCoord });
        const mKind: IsoPropSpec['kind'] = mapleIdx % 3 === 0 ? 'maple_tree_gold' : 'maple_tree';
        props.push({
          id: `maple_grove_${mapleIdx++}`,
          kind: mKind,
          assetKey: `prop_${mKind}`,
          x: mx,
          z: mzCoord,
          w: 4.8,
          d: 4.8,
          scale: 0.96 + rand() * 0.28,
        });
        stampBoxBlocked(cellMap, gridDim, halfExtent, cellSize, mx, mzCoord, 0.95, 0.95, IsoCellFlag.BLOCKED);
      }
    }

    // 南郊桃花草坪与西南橡树林
    const peachCoords: Array<[number, number, number]> = [
      [-136, 206, 1.12], [-96, 224, 1.08], [-58, 202, 1.04],
      [-26, 236, 1.1], [22, 204, 1.06], [76, 234, 1.1],
      [134, 212, 1.05], [164, 198, 1.08], [-152, 268, 1.06],
      [-86, 278, 1.02],
    ];
    peachCoords.forEach(([px, pz, sc], i) => {
      if (Math.abs(px - getStarterVillageCreekCenterX(pz)) < 15) return;
      if (Math.hypot(px - 115, pz - 281) < 30) return;
      props.push({
        id: `meadow_peach_${i}`,
        kind: 'peach_tree',
        assetKey: 'prop_peach_tree',
        x: px,
        z: pz,
        w: 4.8,
        d: 4.8,
        scale: sc,
      });
    });

    const oakCoords: Array<[number, number, number]> = [
      [-216, 168, 1.06], [-268, 178, 1.12], [-224, 228, 1.08],
      [-282, 242, 1.14], [-256, 274, 1.05],
    ];
    oakCoords.forEach(([ox, oz, sc], i) => {
      if (Math.hypot(ox + 253, oz - 108) < 32) return;
      props.push({
        id: `sw_oak_${i}`,
        kind: 'oak_tree',
        assetKey: 'prop_oak_tree',
        x: ox,
        z: oz,
        w: 5.0,
        d: 5.0,
        scale: sc,
      });
    });

    // 西苍松林 5 座低矮梯田草丘与松树（全部位于 x <= -205，城内无草丘遮挡）
    const westPineHills: Array<{ x: number; z: number; w: number; d: number; sc: number }> = [
      { x: -268, z: -96, w: 46, d: 34, sc: 1.2 },
      { x: -224, z: -124, w: 38, d: 28, sc: 1.05 },
      { x: -288, z: -38, w: 38, d: 28, sc: 1.0 },
      { x: -262, z: -14, w: 36, d: 26, sc: 0.96 },
      { x: -214, z: -64, w: 36, d: 26, sc: 0.95 },
    ];
    westPineHills.forEach((h, idx) => {
      props.push({
        id: `low_hill_${idx}`,
        kind: 'terrain_landmark',
        assetKey: idx % 2 === 0 ? 'sv_terrace_slope' : 'sv_low_hill',
        x: h.x,
        z: h.z,
        w: h.w,
        d: h.d,
        scale: h.sc,
      });
      const px = Math.round(h.x - 10);
      const pz = Math.round(h.z - 8);
      if (Math.abs(pz) > 15 && !inBambooGrove(px, pz)) {
        props.push({
          id: `west_pine_${idx}`,
          kind: 'pine_tree',
          assetKey: 'prop_pine_tree',
          x: px,
          z: pz,
          w: 4.8,
          d: 4.8,
          scale: 1.08,
        });
      }
    });

    // 7 座西北/东北峭壁与西苍松峰立体地标（严格贴合母图高台外缘，留出平台中央与石阶）
    const ridgeLandmarks: Array<{ id: string; key: string; x: number; z: number; scale: number; w: number }> = [
      { id: 'cliff_nw_summit', key: 'sv_cliff_mesa_nw', x: -296, z: -294, scale: 1.38, w: 42 },
      { id: 'cliff_nw_west', key: 'sv_cliff_mesa_nw', x: -298, z: -242, scale: 1.04, w: 42 },
      { id: 'cliff_nw_north', key: 'sv_cliff_mesa_nw', x: -242, z: -298, scale: 1.04, w: 42 },
      { id: 'plateau_ne_main', key: 'sv_rock_plateau_ne', x: 294, z: -292, scale: 1.34, w: 36 },
      { id: 'plateau_ne_west', key: 'sv_rock_plateau_ne', x: 246, z: -298, scale: 1.08, w: 36 },
      { id: 'plateau_ne_east', key: 'sv_rock_plateau_ne', x: 298, z: -242, scale: 0.98, w: 36 },
      { id: 'peak_west_north', key: 'sv_pine_peak_w', x: -304, z: -142, scale: 1.2, w: 34 },
      { id: 'creek_bank_rock_1', key: 'sv_creek_bank_rock', x: 204, z: -120, scale: 0.9, w: 4.2 },
      { id: 'creek_bank_rock_2', key: 'sv_creek_bank_rock', x: 232, z: 120, scale: 0.95, w: 4.2 },
      { id: 'creek_bank_rock_3', key: 'sv_creek_bank_rock', x: 212, z: 224, scale: 0.92, w: 4.2 },
      { id: 'pond_lotus_1', key: 'hm_giant_lotus', x: 108, z: 277, scale: 0.95, w: 6.6 },
      { id: 'pond_lotus_2', key: 'hm_giant_lotus', x: 123, z: 286, scale: 0.9, w: 6.6 },
    ];
    for (const rl of ridgeLandmarks) {
      props.push({
        id: rl.id,
        kind: 'terrain_landmark',
        assetKey: rl.key,
        x: rl.x,
        z: rl.z,
        w: rl.w * rl.scale,
        d: rl.w * rl.scale * 0.65,
        scale: rl.scale,
      });
    }

    // 东清溪两岸少量青苔河石与翠柳（保持三座石拱桥两端畅通）
    for (const cz of [-250, -90, 90, 250]) {
      const cx = getStarterVillageCreekCenterX(cz);
      const side = cz < 0 ? -1 : 1;
      props.push({
        id: `creek_flora_${cz}`,
        kind: 'willow_tree',
        assetKey: 'prop_willow_tree',
        x: Math.round(cx + side * 14),
        z: cz,
        w: 4.8,
        d: 4.8,
      });
    }

    gameObjects.push({
      id: 'sv_waypoint',
      kind: 'waypoint',
      name: '青墨驿碑',
      x: 76,
      z: -106,
    });
    zones.push(
      { id: 'sv_south_wetland', name: '南门清莲湿地 · Lv.1 蛤蟆', x: 24, z: 224, radius: 46, isSafe: false, tintHex: '#5fa35b' },
      { id: 'sv_east_fox', name: '赤狐红枫坡 · Lv.4 狐狸', x: 162, z: -228, radius: 48, isSafe: false, tintHex: '#d95d39' },
      { id: 'sv_west_pine', name: '苍松古林 · Lv.8 灰狼', x: -248, z: -32, radius: 56, isSafe: false, tintHex: '#64748b' },
      { id: 'sv_nw_bull', name: '荒坡石坪 · Lv.10 狂牛首领', x: -242, z: -242, radius: 52, isSafe: false, tintHex: '#ef4444' },
    );
  } else if (mapId === 'taoxi_road') {
    const sx = cfg.safeZone.x;
    const sz = cfg.safeZone.z;

    // 1) 生态地貌底层贴片：规整方形石板营地 / 方形双寨夯土场坪 / 北南青绿幽谷草坡
    decals.push(
      { kind: 'camp_pad', x: sx, z: sz, w: 52, d: 52, colorHex: '#d8cab0', alpha: 0.96 },
      { kind: 'biome_barren', x: -185, z: -185, w: 64, d: 64, colorHex: '#caa877', alpha: 0.88 },
      { kind: 'biome_barren', x: 185, z: -185, w: 64, d: 64, colorHex: '#caa877', alpha: 0.88 },
      { kind: 'bamboo_grove', x: 20, z: -146, w: 170, d: 86, colorHex: '#5e8f53', alpha: 0.28 },
      { kind: 'hill_mound', x: 86, z: -140, w: 38, d: 30, colorHex: '#7da85c', alpha: 0.34 },
      { kind: 'hill_mound', x: -58, z: -120, w: 38, d: 30, colorHex: '#7ea95e', alpha: 0.3 },
    );

    // 2) 1:1 复刻设定图的弯曲放射乡间土路网（彻底废除贯穿十字直道）
    const taoxiPaths: Array<{ w: number; points: Array<{ x: number; z: number }> }> = [
      // 道路 1：营地顶角 -> 蜿蜒北上 -> NW 青峰前哨寨门
      { w: 6.2, points: [{ x: -16, z: -24 }, { x: -58, z: -76 }, { x: -112, z: -112 }, { x: -162, z: -138 }, { x: -185, z: -153 }] },
      // 道路 2：营地西侧 -> 北桥 -> 西岸北坡小径
      { w: 5.8, points: [{ x: -24, z: -10 }, { x: -88, z: -14 }, { x: -154, z: -4 }, { x: -202, z: -16 }, { x: -224, z: -48 }] },
      // 道路 3：营地左下 -> 中桥 -> 西岸垂柳坡
      { w: 5.8, points: [{ x: -24, z: 14 }, { x: -86, z: 62 }, { x: -152, z: 118 }, { x: -204, z: 152 }, { x: -226, z: 184 }] },
      // 道路 4：营地南侧 -> 南桥 -> 西南林间
      { w: 5.6, points: [{ x: -10, z: 26 }, { x: -24, z: 92 }, { x: -16, z: 158 }, { x: -26, z: 206 }, { x: -68, z: 226 }] },
      // 道路 5：营地右上 -> 穿北花豹谷出山弯道
      { w: 5.6, points: [{ x: 12, z: -24 }, { x: 44, z: -92 }, { x: 64, z: -160 }, { x: 76, z: -222 }] },
      // 道路 6：营地东侧 -> NE 青峰聚义坪寨门
      { w: 6.2, points: [{ x: 26, z: -8 }, { x: 84, z: -42 }, { x: 142, z: -96 }, { x: 185, z: -153 }] },
      // 道路 7：东道分叉 -> 东南十里桃林主花径
      { w: 5.0, points: [{ x: 84, z: -42 }, { x: 112, z: 34 }, { x: 116, z: 118 }, { x: 96, z: 202 }] },
      // 道路 8：东南花径东支
      { w: 4.6, points: [{ x: 112, z: 34 }, { x: 168, z: 72 }, { x: 212, z: 116 }] },
      // 道路 9：西岸南北连线（中桥西 <-> 南桥西）
      { w: 4.8, points: [{ x: -204, z: 152 }, { x: -146, z: 198 }, { x: -68, z: 226 }] },
    ];
    for (const tp of taoxiPaths) {
      decals.push({
        kind: 'dirt_path',
        x: 0,
        z: 0,
        w: tp.w,
        d: tp.w,
        colorHex: '#cab082',
        alpha: 0.9,
        points: tp.points,
      });
    }

    // 3) S 形多段线桃溪曲流 + 3 座手绘原木拱桥
    const creekPoly = getTaoxiCreekPolyline();
    decals.push({
      kind: 'creek',
      x: -115,
      z: 65,
      w: TAOXI_CREEK_HALF_WIDTH * 2,
      d: 360,
      colorHex: cfg.theme.waterHex ?? '#5cb3c9',
      alpha: 0.92,
      points: creekPoly.map((p) => ({ x: p.x, z: p.z })),
    });

    for (const br of TAOXI_BRIDGES) {
      const isEW = br.axis === 'ew';
      const w = isEW ? br.halfAlong * 2 : br.deckHalfAcross * 2 + 0.8;
      const d = isEW ? br.deckHalfAcross * 2 + 0.8 : br.halfAlong * 2;
      decals.push({
        kind: 'bridge',
        x: br.x,
        z: br.z,
        w,
        d,
        colorHex: '#9c6e44',
        alpha: 0.98,
      });
      props.push({
        id: br.id,
        kind: 'bridge',
        assetKey: br.assetKey,
        x: br.x,
        z: br.z,
        w: isEW ? 17.5 : 10,
        d: isEW ? 10 : 17.5,
      });
    }

    // 标记桃溪水格（仅 3 座桥面净宽开放通行）与桥栏阻挡
    for (let gz = 0; gz < gridDim; gz++) {
      const wz = -halfExtent + (gz + 0.5) * cellSize;
      for (let gx = 0; gx < gridDim; gx++) {
        const wx = -halfExtent + (gx + 0.5) * cellSize;
        let onDeck = false;
        for (const br of TAOXI_BRIDGES) {
          const dAlong = Math.abs(br.axis === 'ew' ? wx - br.x : wz - br.z);
          const dAcross = Math.abs(br.axis === 'ew' ? wz - br.z : wx - br.x);
          if (dAlong <= br.halfAlong + 0.8 && dAcross <= br.deckHalfAcross) {
            onDeck = true;
            break;
          }
        }
        if (onDeck) continue;
        const nearest = getTaoxiCreekNearest(wx, wz);
        if (nearest.dist <= TAOXI_CREEK_HALF_WIDTH + 0.6) {
          cellMap.set(gz * gridDim + gx, IsoCellFlag.BLOCKED | IsoCellFlag.WATER);
        }
      }
    }
    for (const br of TAOXI_BRIDGES) {
      const isEW = br.axis === 'ew';
      const minX = br.x - (isEW ? br.halfAlong - 0.8 : br.railOuterAcross);
      const maxX = br.x + (isEW ? br.halfAlong - 0.8 : br.railOuterAcross);
      const minZ = br.z - (isEW ? br.railOuterAcross : br.halfAlong - 0.8);
      const maxZ = br.z + (isEW ? br.railOuterAcross : br.halfAlong - 0.8);
      const minGx = Math.max(0, Math.floor((minX + halfExtent) / cellSize));
      const maxGx = Math.min(gridDim - 1, Math.floor((maxX + halfExtent) / cellSize));
      const minGz = Math.max(0, Math.floor((minZ + halfExtent) / cellSize));
      const maxGz = Math.min(gridDim - 1, Math.floor((maxZ + halfExtent) / cellSize));
      for (let gz = minGz; gz <= maxGz; gz++) {
        const wz = -halfExtent + (gz + 0.5) * cellSize;
        for (let gx = minGx; gx <= maxGx; gx++) {
          const wx = -halfExtent + (gx + 0.5) * cellSize;
          const absAcross = Math.abs(isEW ? wz - br.z : wx - br.x);
          if (absAcross <= br.deckHalfAcross || absAcross > br.railOuterAcross) continue;
          const idx = gz * gridDim + gx;
          if (!cellMap.has(idx)) cellMap.set(idx, IsoCellFlag.BLOCKED);
        }
      }
    }

    zones.push(
      { id: 'tx_nw_stronghold', name: '青峰寨前哨 · Lv.20 三当家', x: -185, z: -185, radius: 42, isSafe: false, tintHex: '#f43f5e' },
      { id: 'tx_ne_stronghold', name: '青峰聚义坪 · Lv.20 三当家', x: 185, z: -185, radius: 42, isSafe: false, tintHex: '#f43f5e' },
    );

    // 4) 中心「桃溪驿」方形石板营地（精准对齐设定图等距方位）
    props.push(
      { id: 'tx_tea_pavilion', kind: 'building', assetKey: 'tx_tea_pavilion', x: -18, z: -18, w: 10.5, d: 10.5, label: '桃溪驿', isOpenPavilion: true, lightHex: '#fde68a' },
      { id: 'tx_camp_tent_w', kind: 'building', assetKey: 'tx_camp_tent', x: -22, z: 6, w: 7.5, d: 7, lightHex: '#fde68a' },
      { id: 'tx_camp_tent_e', kind: 'building', assetKey: 'tx_camp_tent_r', x: 8, z: -22, w: 7.5, d: 7, lightHex: '#fde68a' },
      { id: 'tx_camp_fire', kind: 'camp_fire', assetKey: 'prop_camp_fire', x: 0, z: 0, w: 2.6, d: 2.6, lightHex: '#fbbf24' },
      { id: 'tx_camp_furnace', kind: 'furnace', assetKey: 'sv_forge_furnace', x: -16, z: 14, w: 3.5, d: 3.5 },
      { id: 'tx_camp_goods_w', kind: 'goods_chest', assetKey: 'prop_goods_chest', x: -12, z: 18, w: 2.1, d: 2.1 },
      { id: 'tx_camp_tea_table', kind: 'tea_table', assetKey: 'prop_tea_table', x: 14, z: 4, w: 2.2, d: 2.2 },
      { id: 'tx_camp_goods_e', kind: 'goods_chest', assetKey: 'prop_goods_chest', x: 18, z: 0, w: 2.2, d: 2.2 },
      { id: 'tx_camp_flower_cart', kind: 'stall', assetKey: 'tx_flower_cart', x: 12, z: 18, w: 4.5, d: 3.8 },
      { id: 'tx_camp_lantern_1', kind: 'lantern', assetKey: 'prop_stone_lantern', x: 6, z: 22, w: 1.8, d: 1.8, lightHex: '#ffd166' },
      { id: 'tx_camp_lantern_2', kind: 'lantern', assetKey: 'prop_stone_lantern', x: 20, z: 14, w: 1.8, d: 1.8, lightHex: '#ffd166' },
      { id: 'tx_camp_lantern_3', kind: 'lantern', assetKey: 'prop_stone_lantern', x: -24, z: -2, w: 1.8, d: 1.8, lightHex: '#ffd166' },
      { id: 'tx_sign_e', kind: 'trail_sign', assetKey: 'prop_trail_sign', x: 26, z: -8, w: 2, d: 2 },
    );
    // 营地石板外缘精准环绕 12 棵手绘粉红桃花树（严格避开 6 条出营道路口与 NPC）
    const campRingPeaches: ReadonlyArray<[number, number, number]> = [
      [-31, -18, 1.05], [-32, -2, 0.98], [-31, 18, 1.04],
      [-22, 29, 1.0], [2, 31, 1.06], [24, 26, 0.96],
      [32, 10, 1.02], [32, -16, 1.04], [22, -31, 0.98],
      [2, -32, 1.0], [-24, -31, 1.05], [-8, 22, 0.94],
    ];
    campRingPeaches.forEach(([px, pz, sc], i) => {
      if (!isClearOfPoints(px, pz, npcs, 3.6)) return;
      props.push({
        id: `tx_camp_peach_${i}`,
        kind: 'peach_tree',
        assetKey: 'prop_peach_tree',
        x: px,
        z: pz,
        w: 4.5,
        d: 4.5,
        scale: sc,
      });
    });

    // 5) 双青峰山寨（NW 前哨 / NE 聚义坪，四面闭合木栅围墙由 IsoMapRenderer.buildTaoxiStrongholdWalls 绘制）
    for (const sh of TAOXI_STRONGHOLDS) {
      const gateZ = sh.cz + sh.half;
      props.push(
        { id: `tx_${sh.id}_gate`, kind: 'gate', assetKey: 'tx_bandit_gate', x: sh.cx, z: gateZ, w: 14, d: 6, label: '青峰寨' },
        { id: `tx_${sh.id}_tower_l`, kind: 'building', assetKey: 'tx_watchtower', x: sh.cx - 25, z: sh.cz + 25, w: 6.5, d: 6.5 },
        { id: `tx_${sh.id}_tower_r`, kind: 'building', assetKey: 'tx_watchtower', x: sh.cx + 23, z: sh.cz + 25, w: 6.5, d: 6.5 },
        { id: `tx_${sh.id}_banner_1`, kind: 'banner', assetKey: 'tx_bandit_banner', x: sh.cx - 26, z: sh.cz - 24, w: 2.6, d: 2.6 },
        { id: `tx_${sh.id}_banner_2`, kind: 'banner', assetKey: 'tx_bandit_banner', x: sh.cx + 26, z: sh.cz - 24, w: 2.6, d: 2.6 },
        { id: `tx_${sh.id}_banner_3`, kind: 'banner', assetKey: 'tx_bandit_banner', x: sh.cx - 9, z: gateZ + 2, w: 2.4, d: 2.4 },
        { id: `tx_${sh.id}_banner_4`, kind: 'banner', assetKey: 'tx_bandit_banner', x: sh.cx + 9, z: gateZ + 2, w: 2.4, d: 2.4 },
        { id: `tx_${sh.id}_fire`, kind: 'camp_fire', assetKey: 'prop_camp_fire', x: sh.cx, z: sh.cz + 8, w: 2.4, d: 2.4, lightHex: '#fb923c' },
        { id: `tx_${sh.id}_rack`, kind: 'weapon_rack', assetKey: 'prop_weapon_rack', x: sh.cx - 16, z: sh.cz - 2, w: 2.5, d: 2 },
        { id: `tx_${sh.id}_goods`, kind: 'goods_chest', assetKey: 'prop_goods_chest', x: sh.cx - 16, z: sh.cz + 10, w: 2.2, d: 2.2 },
      );
      if (sh.id === 'ne') {
        props.push(
          { id: 'tx_ne_bandit_hall', kind: 'building', assetKey: 'tx_bandit_hall', x: sh.cx, z: sh.cz - 17, w: 16, d: 10, label: '聚义堂', lightHex: '#fbbf24' },
          { id: 'tx_ne_hut', kind: 'building', assetKey: 'tx_bandit_hut', x: sh.cx + 19, z: sh.cz + 5, w: 10, d: 8 },
        );
      } else {
        props.push(
          { id: 'tx_nw_hut', kind: 'building', assetKey: 'tx_bandit_hut', x: sh.cx + 17, z: sh.cz - 15, w: 10, d: 8 },
          { id: 'tx_nw_tent', kind: 'building', assetKey: 'tx_camp_tent', x: sh.cx - 12, z: sh.cz - 16, w: 7.5, d: 7 },
        );
      }
    }

    // 6) 西溪两岸垂柳、青苔溪石、芦苇与桃花点缀（沿 S 曲流多段线分布，避开三座原木拱桥）
    for (let i = 0; i < creekPoly.length; i += 4) {
      const pt = creekPoly[i]!;
      const tooCloseBridge = TAOXI_BRIDGES.some((br) => Math.hypot(pt.x - br.x, pt.z - br.z) < 16);
      if (tooCloseBridge || Math.abs(pt.x) > halfExtent - 10 || Math.abs(pt.z) > halfExtent - 10) continue;
      const next = creekPoly[Math.min(creekPoly.length - 1, i + 1)]!;
      const vx = next.x - pt.x;
      const vz = next.z - pt.z;
      const len = Math.hypot(vx, vz) || 1;
      const nx = -vz / len;
      const nz = vx / len;
      const side = (i / 4) % 2 === 0 ? 1 : -1;
      props.push({
        id: `tx_creek_rock_${i}`,
        kind: 'terrain_landmark',
        assetKey: 'sv_creek_bank_rock',
        x: Number((pt.x + nx * side * 6.0).toFixed(1)),
        z: Number((pt.z + nz * side * 6.0).toFixed(1)),
        w: 3.4,
        d: 2.6,
        scale: 0.85 + (i % 4) * 0.08,
      });
      const fx = pt.x - nx * side * 10.5;
      const fz = pt.z - nz * side * 10.5;
      if (Math.abs(fx) < halfExtent - 12 && Math.abs(fz) < halfExtent - 12 && Math.hypot(fx, fz) > 34) {
        const fKind: IsoPropSpec['kind'] = i % 12 === 0 ? 'willow_tree' : i % 8 === 0 ? 'peach_tree' : 'reed';
        props.push({
          id: `tx_creek_flora_${i}`,
          kind: fKind,
          assetKey: `prop_${fKind}`,
          x: Number(fx.toFixed(1)),
          z: Number(fz.toFixed(1)),
          w: fKind === 'reed' ? 2.2 : 4.5,
          d: fKind === 'reed' ? 2.2 : 4.5,
        });
      }
    }

    // 7) 嵌入式青绿岩峰（西岸 3 座 + 北谷东脊 + 东南外坡，完全契合设定图立体幽谷）
    const innerPeaks: ReadonlyArray<{ id: string; key: 'tx_green_peak_1' | 'tx_green_peak_2'; x: number; z: number; sc: number; w: number }> = [
      { id: 'tx_peak_w_north', key: 'tx_green_peak_2', x: -206, z: -112, sc: 1.08, w: 30 },
      { id: 'tx_peak_w_mid', key: 'tx_green_peak_2', x: -208, z: 54, sc: 1.12, w: 30 },
      { id: 'tx_peak_w_south', key: 'tx_green_peak_2', x: -184, z: 184, sc: 0.98, w: 28 },
      { id: 'tx_peak_valley_e', key: 'tx_green_peak_2', x: 118, z: -156, sc: 1.12, w: 30 },
      { id: 'tx_peak_se_outer', key: 'tx_green_peak_2', x: 196, z: -72, sc: 1.05, w: 29 },
    ];
    for (const pk of innerPeaks) {
      props.push({
        id: pk.id,
        kind: 'terrain_landmark',
        assetKey: pk.key,
        x: pk.x,
        z: pk.z,
        w: pk.w * pk.sc,
        d: pk.w * pk.sc * 0.65,
        scale: pk.sc,
      });
    }

    // 8) 四大生态区精编植被（南/东南纯粹十里桃林零竹子，北谷苍翠阔叶松林）
    const peachMeadowCoords: ReadonlyArray<[number, number, number]> = [
      [56, 36, 1.02], [74, 52, 0.96], [46, 72, 1.08], [86, 86, 1.0], [134, 48, 1.06],
      [152, 92, 0.98], [186, 56, 1.05], [202, 146, 1.02], [168, 168, 1.08], [142, 144, 0.95],
      [136, 198, 1.04], [104, 158, 1.0], [72, 134, 1.06], [62, 178, 0.96], [46, 108, 1.02],
      [24, 72, 0.98], [28, 122, 1.04], [18, 158, 1.0], [42, 212, 1.06], [78, 216, 0.98],
      [-58, 42, 1.02], [-96, 26, 0.98], [-118, 66, 1.05], [-74, 102, 1.0], [-52, 126, 0.96],
      [-106, 122, 1.02], [-186, 26, 1.06], [-196, 98, 0.98], [-134, 182, 1.04], [-96, 212, 1.0],
      [-48, 188, 0.96], [-164, 214, 1.02], [192, 192, 1.05], [218, 92, 0.98], [168, 22, 1.02],
      [142, -16, 0.96], [116, -24, 1.04], [-118, -38, 1.0], [-142, -74, 1.04], [-198, -46, 0.98],
    ];
    peachMeadowCoords.forEach(([px, pz, sc], i) => {
      if (getTaoxiCreekNearest(px, pz).dist < 9.5) return;
      props.push({
        id: `tx_peach_${i}`,
        kind: 'peach_tree',
        assetKey: 'prop_peach_tree',
        x: px,
        z: pz,
        w: 4.5,
        d: 4.5,
        scale: sc,
      });
      stampBoxBlocked(cellMap, gridDim, halfExtent, cellSize, px, pz, 0.9, 0.9, IsoCellFlag.BLOCKED);
    });

    const meadowFlowers: ReadonlyArray<[number, number]> = [
      [58, 56], [96, 72], [148, 118], [178, 134], [122, 174], [84, 166], [42, 146],
      [66, 94], [18, 98], [156, 196], [206, 172], [168, 52], [-42, 68], [-82, 84],
      [-118, 96], [-72, 196], [-116, 168], [-152, 208], [32, 192], [108, 216],
    ];
    meadowFlowers.forEach(([fx, fz], i) => {
      if (getTaoxiCreekNearest(fx, fz).dist < 7.5) return;
      const fKind: IsoPropSpec['kind'] = i % 3 === 0 ? 'flower_shrub' : 'wildflower_yellow';
      props.push({
        id: `tx_flower_${i}`,
        kind: fKind,
        assetKey: `prop_${fKind}`,
        x: fx,
        z: fz,
        w: 2.2,
        d: 2.2,
        scale: 0.95 + (i % 3) * 0.1,
      });
    });

    // 北花豹幽谷与山寨周边苍翠阔叶树 / 青松 / 溪石蕨草
    const valleyTrees: ReadonlyArray<[number, number, 'oak_tree' | 'pine_tree', number]> = [
      [-118, -172, 'pine_tree', 1.06], [-86, -158, 'oak_tree', 1.08], [-58, -184, 'oak_tree', 1.02],
      [-26, -172, 'pine_tree', 1.04], [-12, -206, 'oak_tree', 1.06], [24, -196, 'pine_tree', 1.05],
      [38, -138, 'oak_tree', 1.0], [88, -188, 'oak_tree', 1.08], [116, -202, 'pine_tree', 1.06],
      [134, -128, 'oak_tree', 1.02], [96, -104, 'pine_tree', 1.0], [56, -78, 'oak_tree', 0.98],
      [-86, -86, 'oak_tree', 1.0], [-52, -138, 'pine_tree', 1.02], [-142, -128, 'oak_tree', 1.04],
      [-212, -18, 'oak_tree', 1.0], [-222, 16, 'oak_tree', 1.04], [-216, 118, 'pine_tree', 1.02],
      [-174, 152, 'oak_tree', 0.98], [-112, 224, 'oak_tree', 1.0], [-36, 222, 'oak_tree', 0.98],
      [164, -112, 'pine_tree', 1.06], [218, -108, 'oak_tree', 1.02], [224, -46, 'pine_tree', 1.04],
    ];
    valleyTrees.forEach(([vx, vz, kind, sc], i) => {
      if (getTaoxiCreekNearest(vx, vz).dist < 9.5) return;
      props.push({
        id: `tx_valley_tree_${i}`,
        kind,
        assetKey: `prop_${kind}`,
        x: vx,
        z: vz,
        w: 4.8,
        d: 4.8,
        scale: sc,
      });
      stampBoxBlocked(cellMap, gridDim, halfExtent, cellSize, vx, vz, 0.95, 0.95, IsoCellFlag.BLOCKED);
    });
    const valleyRocks: ReadonlyArray<[number, number, 'boulder' | 'moss_rock' | 'fern']> = [
      [-68, -142, 'boulder'], [-34, -196, 'moss_rock'], [38, -172, 'boulder'], [94, -168, 'moss_rock'],
      [108, -116, 'boulder'], [-124, -102, 'moss_rock'], [-196, -86, 'boulder'], [-204, 24, 'moss_rock'],
      [-8, -142, 'fern'], [72, -148, 'fern'], [128, -142, 'fern'], [-82, -128, 'fern'],
    ];
    valleyRocks.forEach(([rx, rz, kind], i) => {
      props.push({
        id: `tx_valley_rock_${i}`,
        kind,
        assetKey: `prop_${kind}`,
        x: rx,
        z: rz,
        w: kind === 'fern' ? 2.2 : 3.2,
        d: kind === 'fern' ? 2.2 : 3.2,
      });
    });

    // 9) 100% 纯青绿青山外缘视距合围环（零雪山、零红枫！）
    const txHorizon: Array<{ id: string; key: 'tx_green_peak_1' | 'tx_green_peak_2' | 'sv_terrace_slope'; x: number; z: number; scale: number; w: number }> = [
      { id: 'tx_horizon_nw_main', key: 'tx_green_peak_1', x: -246, z: -246, scale: 1.48, w: 58 },
      { id: 'tx_horizon_nw_side', key: 'tx_green_peak_2', x: -168, z: -252, scale: 1.22, w: 46 },
      { id: 'tx_horizon_n1', key: 'tx_green_peak_1', x: -64, z: -256, scale: 1.32, w: 56 },
      { id: 'tx_horizon_n2', key: 'tx_green_peak_2', x: 32, z: -254, scale: 1.18, w: 46 },
      { id: 'tx_horizon_n3', key: 'tx_green_peak_1', x: 126, z: -252, scale: 1.28, w: 54 },
      { id: 'tx_horizon_ne_main', key: 'tx_green_peak_1', x: 246, z: -246, scale: 1.45, w: 58 },
      { id: 'tx_horizon_e1', key: 'tx_green_peak_2', x: 256, z: -136, scale: 1.22, w: 46 },
      { id: 'tx_horizon_e2', key: 'tx_green_peak_2', x: 256, z: 34, scale: 1.15, w: 44 },
      { id: 'tx_horizon_w1', key: 'tx_green_peak_1', x: -256, z: -134, scale: 1.26, w: 52 },
      { id: 'tx_horizon_w2', key: 'tx_green_peak_2', x: -256, z: 42, scale: 1.2, w: 46 },
      { id: 'tx_horizon_w3', key: 'tx_green_peak_2', x: -252, z: 184, scale: 1.15, w: 44 },
      { id: 'tx_horizon_s1', key: 'sv_terrace_slope', x: -120, z: 256, scale: 1.18, w: 42 },
      { id: 'tx_horizon_s2', key: 'sv_terrace_slope', x: 56, z: 258, scale: 1.22, w: 42 },
      { id: 'tx_horizon_s3', key: 'sv_terrace_slope', x: 198, z: 254, scale: 1.16, w: 42 },
    ];
    for (const hl of txHorizon) {
      props.push({
        id: hl.id,
        kind: 'terrain_landmark',
        assetKey: hl.key,
        x: hl.x,
        z: hl.z,
        w: hl.w * hl.scale,
        d: hl.w * hl.scale * 0.65,
        scale: hl.scale,
      });
    }

    // 10) 写入全部静态建筑/围墙/哨塔/营房/聚义堂/岩峰碰撞并保障关键节点畅通
    for (const col of TAOXI_ROAD_STATIC_COLLIDERS) {
      stampStaticColliderBlocked(
        cellMap,
        gridDim,
        halfExtent,
        cellSize,
        col,
        IsoCellFlag.LOS_BLOCKED,
      );
    }
    clearCircleWalkable(cellMap, gridDim, halfExtent, cellSize, 0, 4, 2.4);
    clearCircleWalkable(cellMap, gridDim, halfExtent, cellSize, -185, -153, 2.8);
    clearCircleWalkable(cellMap, gridDim, halfExtent, cellSize, 185, -153, 2.8);
    clearCircleWalkable(cellMap, gridDim, halfExtent, cellSize, 8, -14, 2.0);
    for (const npc of npcs) {
      clearCircleWalkable(cellMap, gridDim, halfExtent, cellSize, npc.x, npc.z, 2.0);
    }

    gameObjects.push({
      id: 'taoxi_road_waypoint',
      kind: 'waypoint',
      name: '桃溪古道驿碑',
      x: 8,
      z: -14,
    });
  } else if (mapId === 'cuisong_forest') {
    const sx = cfg.safeZone.x;
    const sz = cfg.safeZone.z;
    const riverSpec = getMapRiverSpec(mapId)!;
    const riverPoly = getMapRiverPolyline(mapId)!;

    // 1) 规整方形「松风营」青石板营地 + 曲流松溪 + 双首领坪 + 四向泥土林道
    decals.push(
      { kind: 'camp_pad', x: sx, z: sz, w: 56, d: 56, colorHex: '#d4c8b2', alpha: 0.96 },
      { kind: 'creek', x: 0, z: 0, w: riverSpec.halfWidth * 2, d: 0, colorHex: '#5ca9b8', points: riverPoly.map((p) => ({ x: p.x, z: p.z })) },
      { kind: 'arena_ring', x: -185, z: 185, w: 46, d: 46, colorHex: '#b4afa0', alpha: 0.65 },
      { kind: 'arena_ring', x: 185, z: 185, w: 48, d: 48, colorHex: '#c2b9a2', alpha: 0.72 },
      // 四向蜿蜒林道（北/西/东桥/南桥/双首领支路）
      { kind: 'dirt_path', x: 0, z: 0, w: 8.5, d: 0, colorHex: '#c6ad84', points: [{ x: 0, z: -28 }, { x: -6, z: -82 }, { x: 8, z: -138 }, { x: 0, z: -206 }] },
      { kind: 'dirt_path', x: 0, z: 0, w: 8.5, d: 0, colorHex: '#c6ad84', points: [{ x: -28, z: 0 }, { x: -84, z: -8 }, { x: -146, z: 6 }, { x: -204, z: 0 }] },
      { kind: 'dirt_path', x: 0, z: 0, w: 8.0, d: 0, colorHex: '#c6ad84', points: [{ x: 28, z: 0 }, { x: 64, z: 26 }, { x: 88, z: 68 }, { x: 112, z: 86 }, { x: 158, z: 98 }, { x: 204, z: 94 }] },
      { kind: 'dirt_path', x: 0, z: 0, w: 8.0, d: 0, colorHex: '#c6ad84', points: [{ x: 0, z: 28 }, { x: -12, z: 86 }, { x: 6, z: 138 }, { x: 26, z: 174 }, { x: 76, z: 186 }, { x: 162, z: 185 }] },
      { kind: 'dirt_path', x: 0, z: 0, w: 7.5, d: 0, colorHex: '#c6ad84', points: [{ x: -12, z: 86 }, { x: -78, z: 118 }, { x: -136, z: 156 }, { x: -168, z: 182 }] },
    );

    // 2) 标记松溪水域阻挡 + 两座原木拱桥通行
    for (let gz = 0; gz < gridDim; gz++) {
      for (let gx = 0; gx < gridDim; gx++) {
        const pt = { x: -halfExtent + (gx + 0.5) * cellSize, z: -halfExtent + (gz + 0.5) * cellSize };
        const near = getPolylineNearest(riverPoly, pt.x, pt.z, riverSpec.halfWidth + 0.6);
        if (!near.inWater) continue;
        const onBridge = riverSpec.bridges.some((br) =>
          br.axis === 'ew'
            ? Math.abs(pt.x - br.x) <= br.halfAlong && Math.abs(pt.z - br.z) <= br.deckHalfAcross + 0.4
            : Math.abs(pt.z - br.z) <= br.halfAlong && Math.abs(pt.x - br.x) <= br.deckHalfAcross + 0.4,
        );
        if (!onBridge) {
          cellMap.set(gz * gridDim + gx, IsoCellFlag.WATER | IsoCellFlag.BLOCKED);
        }
      }
    }

    // 3) 营地建筑 + 双首领台地标 + 两座松木拱桥
    props.push(
      { id: 'cs_post_pavilion', kind: 'building', assetKey: 'cs_post_pavilion', x: 0, z: -26, w: 12.4, d: 9.0, label: '松林驿亭', lightHex: '#fde68a' },
      { id: 'cs_herb_stall', kind: 'stall', assetKey: 'cs_herb_stall', x: 21.5, z: -5.2, w: 7.0, d: 6.5, label: '山草堂' },
      { id: 'cs_forge_furnace', kind: 'furnace', assetKey: 'sv_forge_furnace', x: -21.5, z: -5.5, w: 6.0, d: 6.0, label: '林间锻炉', lightHex: '#ffaa55' },
      { id: 'cs_tea_pavilion', kind: 'building', assetKey: 'cs_tea_pavilion', x: -19.8, z: 17.0, w: 10.0, d: 8.0, label: '松风茶亭', lightHex: '#fde68a' },
      { id: 'cs_bounty_sign', kind: 'trail_sign', assetKey: 'prop_trail_sign', x: 18.5, z: 16.0, w: 2.2, d: 2.2 },
      { id: 'cs_camp_lantern_w', kind: 'lantern', assetKey: 'prop_stone_lantern', x: -10, z: -26, w: 2, d: 2, lightHex: '#ffd166' },
      { id: 'cs_camp_lantern_e', kind: 'lantern', assetKey: 'prop_stone_lantern', x: 10, z: -26, w: 2, d: 2, lightHex: '#ffd166' },
      // 双首领台
      { id: 'cs_bear_cavern', kind: 'terrain_landmark', assetKey: 'cs_bear_cavern', x: -200, z: 163, w: 22, d: 14, label: '巨熊林洞' },
      { id: 'cs_broken_pine_altar', kind: 'terrain_landmark', assetKey: 'cs_broken_pine_altar', x: 185, z: 185, w: 24, d: 16, label: '断松岗' },
      { id: 'cs_boss_pine_se', kind: 'terrain_landmark', assetKey: 'cs_giant_pine', x: 204, z: 164, w: 13.5, d: 9.0 },
    );
    for (const br of riverSpec.bridges) {
      props.push({
        id: br.id,
        kind: 'bridge',
        assetKey: br.assetKey,
        x: br.x,
        z: br.z,
        w: br.axis === 'ew' ? 18 : 10,
        d: br.axis === 'ew' ? 10 : 18,
      });
    }

    // 4) 古松林海植被（避开营地/主道/溪流/首领台/NPC）
    const rand = makePrng(hashSeed('cuisong_forest_v2'));
    for (let i = 0; i < 96; i++) {
      const tx = Math.round((rand() * 2 - 1) * (halfExtent - 20));
      const tz = Math.round((rand() * 2 - 1) * (halfExtent - 20));
      if (Math.hypot(tx - sx, tz - sz) < 42) continue;
      if (Math.hypot(tx + 185, tz - 185) < 34 || Math.hypot(tx - 185, tz - 185) < 34) continue;
      if (Math.abs(tx) < 12 || Math.abs(tz) < 12) continue;
      const nearRiver = getPolylineNearest(riverPoly, tx, tz, riverSpec.halfWidth + 8);
      if (nearRiver.inWater) continue;
      if (!isClearOfPoints(tx, tz, npcs, 8)) continue;
      const useGiant = i % 9 === 0;
      props.push({
        id: `cs_pine_${i}`,
        kind: useGiant ? 'terrain_landmark' : 'pine_tree',
        assetKey: useGiant ? 'cs_giant_pine' : 'prop_pine_tree',
        x: tx,
        z: tz,
        w: useGiant ? 11.5 : 4.8,
        d: useGiant ? 7.5 : 4.8,
        scale: useGiant ? 0.85 + rand() * 0.22 : 0.92 + rand() * 0.34,
      });
      stampBoxBlocked(cellMap, gridDim, halfExtent, cellSize, tx, tz, 1.0, 1.0, IsoCellFlag.BLOCKED);
    }

    // 5) 四周翠松远峰合围（零雪山零红枫）
    const csHorizon: Array<[string, string, number, number, number, number]> = [
      ['cs_h_n1', 'cs_pine_ridge_1', -145, -268, 1.3, 58],
      ['cs_h_n2', 'cs_pine_ridge_2', 0, -272, 1.4, 52],
      ['cs_h_n3', 'cs_pine_ridge_1', 148, -268, 1.3, 58],
      ['cs_h_e1', 'cs_pine_ridge_2', 268, -110, 1.3, 52],
      ['cs_h_e2', 'cs_pine_ridge_1', 270, 95, 1.35, 58],
      ['cs_h_w1', 'cs_pine_ridge_1', -268, -105, 1.3, 58],
      ['cs_h_w2', 'cs_pine_ridge_2', -270, 98, 1.35, 52],
      ['cs_h_s1', 'cs_pine_ridge_2', -120, 268, 1.3, 52],
      ['cs_h_s2', 'cs_pine_ridge_1', 120, 268, 1.3, 58],
    ];
    for (const [id, key, x, z, sc, w] of csHorizon) {
      props.push({ id, kind: 'terrain_landmark', assetKey: key, x, z, w: w * sc, d: w * sc * 0.45, scale: sc });
    }

    for (const col of getMapStaticColliders(mapId)) {
      stampStaticColliderBlocked(cellMap, gridDim, halfExtent, cellSize, col, IsoCellFlag.LOS_BLOCKED);
    }
    clearCircleWalkable(cellMap, gridDim, halfExtent, cellSize, 0, 4, 2.5);
    clearCircleWalkable(cellMap, gridDim, halfExtent, cellSize, -185, 185, 4.0);
    clearCircleWalkable(cellMap, gridDim, halfExtent, cellSize, 185, 185, 4.0);
    gameObjects.push({ id: 'cuisong_forest_waypoint', kind: 'waypoint', name: '翠松林海驿碑', x: 8, z: -14 });
  } else if (mapId === 'redmaple_valley') {
    const sx = cfg.safeZone.x;
    const sz = cfg.safeZone.z;
    const riverSpec = getMapRiverSpec(mapId)!;
    const riverPoly = getMapRiverPolyline(mapId)!;

    // 1) 南麓营地 + 横贯东西红枫溪 + 北向纵深剑道 + 双演武中坪 + 北端双剑台
    decals.push(
      { kind: 'camp_pad', x: sx, z: sz, w: 56, d: 52, colorHex: '#d9c6ad', alpha: 0.96 },
      { kind: 'creek', x: 0, z: 0, w: riverSpec.halfWidth * 2, d: 0, colorHex: '#639ca8', points: riverPoly.map((p) => ({ x: p.x, z: p.z })) },
      { kind: 'camp_pad', x: -110, z: 12, w: 38, d: 34, colorHex: '#d8c5aa', alpha: 0.85 },
      { kind: 'camp_pad', x: 110, z: 12, w: 38, d: 34, colorHex: '#d8c5aa', alpha: 0.85 },
      { kind: 'arena_ring', x: -155, z: -196, w: 48, d: 48, colorHex: '#d8c8b0', alpha: 0.7 },
      { kind: 'arena_ring', x: 155, z: -196, w: 48, d: 48, colorHex: '#d8c8b0', alpha: 0.7 },
      { kind: 'dirt_path', x: 0, z: 0, w: 9.5, d: 0, colorHex: '#c9a679', points: [{ x: 0, z: 170 }, { x: 0, z: 114 }, { x: 0, z: 42 }, { x: 0, z: -56 }, { x: 0, z: -146 }] },
      { kind: 'dirt_path', x: 0, z: 0, w: 8.0, d: 0, colorHex: '#c9a679', points: [{ x: -70, z: 145 }, { x: -70, z: 112 }, { x: -96, z: 54 }, { x: -110, z: 12 }, { x: -136, z: -92 }, { x: -155, z: -172 }] },
      { kind: 'dirt_path', x: 0, z: 0, w: 8.0, d: 0, colorHex: '#c9a679', points: [{ x: 74, z: 145 }, { x: 74, z: 108 }, { x: 96, z: 54 }, { x: 110, z: 12 }, { x: 136, z: -92 }, { x: 155, z: -172 }] },
      { kind: 'dirt_path', x: 0, z: 0, w: 7.5, d: 0, colorHex: '#c9a679', points: [{ x: -155, z: -172 }, { x: 0, z: -146 }, { x: 155, z: -172 }] },
    );

    for (let gz = 0; gz < gridDim; gz++) {
      for (let gx = 0; gx < gridDim; gx++) {
        const pt = { x: -halfExtent + (gx + 0.5) * cellSize, z: -halfExtent + (gz + 0.5) * cellSize };
        const near = getPolylineNearest(riverPoly, pt.x, pt.z, riverSpec.halfWidth + 0.6);
        if (!near.inWater) continue;
        const onBridge = riverSpec.bridges.some((br) =>
          br.axis === 'ns'
            ? Math.abs(pt.z - br.z) <= br.halfAlong && Math.abs(pt.x - br.x) <= br.deckHalfAcross + 0.4
            : Math.abs(pt.x - br.x) <= br.halfAlong && Math.abs(pt.z - br.z) <= br.deckHalfAcross + 0.4,
        );
        if (!onBridge) {
          cellMap.set(gz * gridDim + gx, IsoCellFlag.WATER | IsoCellFlag.BLOCKED);
        }
      }
    }

    props.push(
      { id: 'rm_valley_gate', kind: 'gate', assetKey: 'rm_valley_gate', x: 0, z: 217.5, w: 14.5, d: 4.5, label: '红枫谷口' },
      { id: 'rm_maple_pavilion', kind: 'building', assetKey: 'rm_maple_pavilion', x: -19.5, z: 210, w: 10.5, d: 8.5, label: '枫亭', lightHex: '#fde68a' },
      { id: 'rm_forge_furnace', kind: 'furnace', assetKey: 'sv_forge_furnace', x: -21, z: 188, w: 6, d: 6, label: '剑谷炉火', lightHex: '#ff9944' },
      { id: 'rm_merchant_stall', kind: 'stall', assetKey: 'sv_market_stall_cloth', x: 21.5, z: 189.5, w: 6.5, d: 6.5, label: '枫林商摊' },
      { id: 'rm_bounty_sign', kind: 'trail_sign', assetKey: 'prop_trail_sign', x: 18.5, z: 208, w: 2.2, d: 2.2 },
      // 北端双剑台 + 试剑石碑
      { id: 'rm_arena_nw', kind: 'terrain_landmark', assetKey: 'rm_sword_arena', x: -155, z: -196, w: 28, d: 20, label: '西剑台' },
      { id: 'rm_arena_ne', kind: 'terrain_landmark', assetKey: 'rm_sword_arena', x: 155, z: -196, w: 28, d: 20, label: '东剑台' },
      { id: 'rm_stele_nw', kind: 'terrain_landmark', assetKey: 'rm_sword_monument', x: -155, z: -214, w: 5.2, d: 3.6 },
      { id: 'rm_stele_ne', kind: 'terrain_landmark', assetKey: 'rm_sword_monument', x: 155, z: -214, w: 5.2, d: 3.6 },
      { id: 'rm_stele_w', kind: 'terrain_landmark', assetKey: 'rm_sword_monument', x: -112, z: 12, w: 4.8, d: 3.2 },
      { id: 'rm_stele_e', kind: 'terrain_landmark', assetKey: 'rm_sword_monument', x: 112, z: 12, w: 4.8, d: 3.2 },
    );
    for (const br of riverSpec.bridges) {
      props.push({ id: br.id, kind: 'bridge', assetKey: br.assetKey, x: br.x, z: br.z, w: 10, d: 18 });
    }

    const rand = makePrng(hashSeed('redmaple_valley_v2'));
    for (let i = 0; i < 88; i++) {
      const tx = Math.round((rand() * 2 - 1) * (halfExtent - 20));
      const tz = Math.round((rand() * 2 - 1) * (halfExtent - 20));
      if (Math.hypot(tx - sx, tz - sz) < 40) continue;
      if (Math.hypot(tx + 155, tz + 196) < 32 || Math.hypot(tx - 155, tz + 196) < 32) continue;
      if (Math.hypot(tx + 110, tz - 12) < 24 || Math.hypot(tx - 110, tz - 12) < 24) continue;
      if (Math.abs(tx) < 12) continue;
      if (getPolylineNearest(riverPoly, tx, tz, riverSpec.halfWidth + 8).inWater) continue;
      if (!isClearOfPoints(tx, tz, npcs, 8)) continue;
      props.push({
        id: `rm_maple_${i}`,
        kind: i % 3 === 0 ? 'maple_tree_gold' : 'maple_tree',
        assetKey: i % 3 === 0 ? 'prop_maple_tree_gold' : 'prop_maple_tree',
        x: tx,
        z: tz,
        w: 4.6,
        d: 4.6,
        scale: 0.9 + rand() * 0.34,
      });
      stampBoxBlocked(cellMap, gridDim, halfExtent, cellSize, tx, tz, 1.0, 1.0, IsoCellFlag.BLOCKED);
    }

    const rmHorizon: Array<[string, string, number, number, number, number]> = [
      ['rm_h_n1', 'rm_crimson_ridge_1', -145, -268, 1.32, 58],
      ['rm_h_n2', 'rm_crimson_ridge_2', 0, -272, 1.4, 54],
      ['rm_h_n3', 'rm_crimson_ridge_1', 148, -268, 1.32, 58],
      ['rm_h_e1', 'rm_crimson_ridge_2', 268, -110, 1.3, 54],
      ['rm_h_e2', 'rm_crimson_ridge_1', 270, 95, 1.35, 58],
      ['rm_h_w1', 'rm_crimson_ridge_1', -268, -105, 1.3, 58],
      ['rm_h_w2', 'rm_crimson_ridge_2', -270, 98, 1.35, 54],
      ['rm_h_s1', 'rm_crimson_ridge_2', -125, 268, 1.3, 54],
      ['rm_h_s2', 'rm_crimson_ridge_1', 125, 268, 1.3, 58],
    ];
    for (const [id, key, x, z, sc, w] of rmHorizon) {
      props.push({ id, kind: 'terrain_landmark', assetKey: key, x, z, w: w * sc, d: w * sc * 0.45, scale: sc });
    }

    for (const col of getMapStaticColliders(mapId)) {
      stampStaticColliderBlocked(cellMap, gridDim, halfExtent, cellSize, col, IsoCellFlag.LOS_BLOCKED);
    }
    clearCircleWalkable(cellMap, gridDim, halfExtent, cellSize, 0, 198, 3.0);
    clearCircleWalkable(cellMap, gridDim, halfExtent, cellSize, -155, -196, 4.0);
    clearCircleWalkable(cellMap, gridDim, halfExtent, cellSize, 155, -196, 4.0);
    gameObjects.push({ id: 'redmaple_valley_waypoint', kind: 'waypoint', name: '红枫剑谷驿碑', x: 8, z: 181 });
  } else if (mapId === 'waterfall_plank') {
    const sx = cfg.safeZone.x;
    const sz = cfg.safeZone.z;
    const riverSpec = getMapRiverSpec(mapId)!;
    const riverPoly = getMapRiverPolyline(mapId)!;

    // 1) 南麓听瀑营 + 飞瀑急流河道 + 木索栈道 + 银练双瀑水潭
    decals.push(
      { kind: 'camp_pad', x: sx, z: sz, w: 56, d: 52, colorHex: '#cbd5d2', alpha: 0.96 },
      { kind: 'creek', x: 0, z: 0, w: riverSpec.halfWidth * 2, d: 0, colorHex: '#47b8c9', points: riverPoly.map((p) => ({ x: p.x, z: p.z })) },
      { kind: 'arena_ring', x: -155, z: -196, w: 48, d: 48, colorHex: '#a8dce0', alpha: 0.72 },
      { kind: 'arena_ring', x: 155, z: -196, w: 48, d: 48, colorHex: '#a8dce0', alpha: 0.72 },
      { kind: 'dirt_path', x: 0, z: 0, w: 8.5, d: 0, colorHex: '#b99b72', points: [{ x: 0, z: 170 }, { x: 46, z: 108 }, { x: 64, z: 12 }, { x: 88, z: -88 }, { x: 155, z: -172 }] },
      { kind: 'dirt_path', x: 0, z: 0, w: 8.0, d: 0, colorHex: '#b99b72', points: [{ x: 64, z: 12 }, { x: 0, z: 8 }, { x: -72, z: 12 }, { x: -88, z: 108 }, { x: -88, z: 154 }, { x: -32, z: 185 }] },
      { kind: 'dirt_path', x: 0, z: 0, w: 8.0, d: 0, colorHex: '#b99b72', points: [{ x: -72, z: 12 }, { x: -112, z: -64 }, { x: -64, z: -122 }, { x: -155, z: -172 }] },
      { kind: 'dirt_path', x: 0, z: 0, w: 7.5, d: 0, colorHex: '#b99b72', points: [{ x: -64, z: -122 }, { x: 42, z: -138 }, { x: 155, z: -172 }] },
    );

    for (let gz = 0; gz < gridDim; gz++) {
      for (let gx = 0; gx < gridDim; gx++) {
        const pt = { x: -halfExtent + (gx + 0.5) * cellSize, z: -halfExtent + (gz + 0.5) * cellSize };
        const near = getPolylineNearest(riverPoly, pt.x, pt.z, riverSpec.halfWidth + 0.6);
        if (!near.inWater) continue;
        const onBridge = riverSpec.bridges.some((br) =>
          br.axis === 'ew'
            ? Math.abs(pt.x - br.x) <= br.halfAlong && Math.abs(pt.z - br.z) <= br.deckHalfAcross + 0.4
            : Math.abs(pt.z - br.z) <= br.halfAlong && Math.abs(pt.x - br.x) <= br.deckHalfAcross + 0.4,
        );
        if (!onBridge) {
          cellMap.set(gz * gridDim + gx, IsoCellFlag.WATER | IsoCellFlag.BLOCKED);
        }
      }
    }

    props.push(
      { id: 'wf_plank_gate', kind: 'gate', assetKey: 'wf_plank_gate', x: 0, z: 217.5, w: 13.5, d: 4.5, label: '飞瀑栈道' },
      { id: 'wf_lotus_pavilion', kind: 'building', assetKey: 'wf_lotus_pavilion', x: -19.5, z: 210, w: 10.5, d: 8.5, label: '听瀑亭', lightHex: '#fde68a' },
      { id: 'wf_waterwheel_forge', kind: 'building', assetKey: 'wf_waterwheel_forge', x: -22.0, z: 188.5, w: 11.5, d: 8.0, label: '水力锻坊', lightHex: '#ffaa55' },
      { id: 'wf_supply_stall', kind: 'stall', assetKey: 'sv_market_stall_tea', x: 21.5, z: 189.5, w: 6.5, d: 6.5, label: '瀑畔药摊' },
      { id: 'wf_bounty_sign', kind: 'trail_sign', assetKey: 'prop_trail_sign', x: 18.5, z: 208, w: 2.2, d: 2.2 },
      // 北端银练东西双瀑
      { id: 'wf_cascade_nw', kind: 'terrain_landmark', assetKey: 'wf_cascade_cliff', x: -155, z: -214, w: 30, d: 18, label: '银练西瀑' },
      { id: 'wf_cascade_ne', kind: 'terrain_landmark', assetKey: 'wf_cascade_cliff', x: 155, z: -214, w: 30, d: 18, label: '银练东瀑' },
    );
    for (const br of riverSpec.bridges) {
      props.push({
        id: br.id,
        kind: 'bridge',
        assetKey: br.assetKey,
        x: br.x,
        z: br.z,
        w: br.axis === 'ew' ? 18 : 10,
        d: br.axis === 'ew' ? 10 : 18,
      });
    }

    const rand = makePrng(hashSeed('waterfall_plank_v2'));
    for (let i = 0; i < 82; i++) {
      const tx = Math.round((rand() * 2 - 1) * (halfExtent - 20));
      const tz = Math.round((rand() * 2 - 1) * (halfExtent - 20));
      if (Math.hypot(tx - sx, tz - sz) < 40) continue;
      if (Math.hypot(tx + 155, tz + 196) < 34 || Math.hypot(tx - 155, tz + 196) < 34) continue;
      if (getPolylineNearest(riverPoly, tx, tz, riverSpec.halfWidth + 8).inWater) continue;
      if (!isClearOfPoints(tx, tz, npcs, 8)) continue;
      const kind: IsoPropSpec['kind'] = i % 3 === 0 ? 'bamboo' : i % 3 === 1 ? 'pine_tree' : 'fern';
      props.push({
        id: `wf_flora_${i}`,
        kind,
        assetKey: `prop_${kind}`,
        x: tx,
        z: tz,
        w: kind === 'fern' ? 2.4 : 4.4,
        d: kind === 'fern' ? 2.4 : 4.4,
        scale: 0.9 + rand() * 0.3,
      });
      if (kind !== 'fern') {
        stampBoxBlocked(cellMap, gridDim, halfExtent, cellSize, tx, tz, 1.0, 1.0, IsoCellFlag.BLOCKED);
      }
    }

    const wfHorizon: Array<[string, string, number, number, number, number]> = [
      ['wf_h_n1', 'wf_mist_cliff_1', -150, -268, 1.35, 42],
      ['wf_h_n2', 'wf_mist_cliff_2', 0, -272, 1.45, 56],
      ['wf_h_n3', 'wf_mist_cliff_1', 150, -268, 1.35, 42],
      ['wf_h_e1', 'wf_mist_cliff_2', 268, -110, 1.3, 56],
      ['wf_h_e2', 'wf_mist_cliff_1', 270, 95, 1.32, 42],
      ['wf_h_w1', 'wf_mist_cliff_1', -268, -105, 1.32, 42],
      ['wf_h_w2', 'wf_mist_cliff_2', -270, 98, 1.3, 56],
      ['wf_h_s1', 'wf_mist_cliff_2', -125, 268, 1.3, 56],
      ['wf_h_s2', 'wf_mist_cliff_2', 125, 268, 1.3, 56],
    ];
    for (const [id, key, x, z, sc, w] of wfHorizon) {
      props.push({ id, kind: 'terrain_landmark', assetKey: key, x, z, w: w * sc, d: w * sc * 0.45, scale: sc });
    }

    for (const col of getMapStaticColliders(mapId)) {
      stampStaticColliderBlocked(cellMap, gridDim, halfExtent, cellSize, col, IsoCellFlag.LOS_BLOCKED);
    }
    clearCircleWalkable(cellMap, gridDim, halfExtent, cellSize, 0, 198, 3.0);
    clearCircleWalkable(cellMap, gridDim, halfExtent, cellSize, -155, -196, 4.0);
    clearCircleWalkable(cellMap, gridDim, halfExtent, cellSize, 155, -196, 4.0);
    gameObjects.push({ id: 'waterfall_plank_waypoint', kind: 'waypoint', name: '飞瀑栈道驿碑', x: 8, z: 181 });
  } else if (mapId === 'bamboo_mist') {
    const sx = cfg.safeZone.x;
    const sz = cfg.safeZone.z;
    const riverSpec = getMapRiverSpec(mapId)!;
    const riverPoly = getMapRiverPolyline(mapId)!;

    decals.push(
      { kind: 'camp_pad', x: sx, z: sz, w: 56, d: 56, colorHex: '#cfd8c6', alpha: 0.96 },
      { kind: 'creek', x: 0, z: 0, w: riverSpec.halfWidth * 2, d: 0, colorHex: '#6ab4ab', points: riverPoly.map((p) => ({ x: p.x, z: p.z })) },
      { kind: 'arena_ring', x: -185, z: -185, w: 48, d: 48, colorHex: '#c8d4be', alpha: 0.72 },
      { kind: 'arena_ring', x: 185, z: 185, w: 48, d: 48, colorHex: '#c8d4be', alpha: 0.72 },
      { kind: 'dirt_path', x: 0, z: 0, w: 8.5, d: 0, colorHex: '#bfb594', points: [{ x: 0, z: -28 }, { x: -4, z: -86 }, { x: 0, z: -146 }, { x: 0, z: -206 }] },
      { kind: 'dirt_path', x: 0, z: 0, w: 8.0, d: 0, colorHex: '#bfb594', points: [{ x: -28, z: 0 }, { x: -86, z: 0 }, { x: -86, z: 72 }, { x: -112, z: 156 }] },
      { kind: 'dirt_path', x: 0, z: 0, w: 8.0, d: 0, colorHex: '#bfb594', points: [{ x: 0, z: 28 }, { x: 0, z: 104 }, { x: 0, z: 178 }] },
      { kind: 'dirt_path', x: 0, z: 0, w: 8.0, d: 0, colorHex: '#bfb594', points: [{ x: 28, z: 0 }, { x: 108, z: 12 }, { x: 108, z: 86 }, { x: 146, z: 146 }, { x: 185, z: 185 }] },
      { kind: 'dirt_path', x: 0, z: 0, w: 7.5, d: 0, colorHex: '#bfb594', points: [{ x: -28, z: 0 }, { x: -96, z: -64 }, { x: -146, z: -136 }, { x: -185, z: -185 }] },
    );

    for (let gz = 0; gz < gridDim; gz++) {
      for (let gx = 0; gx < gridDim; gx++) {
        const pt = { x: -halfExtent + (gx + 0.5) * cellSize, z: -halfExtent + (gz + 0.5) * cellSize };
        const near = getPolylineNearest(riverPoly, pt.x, pt.z, riverSpec.halfWidth + 0.6);
        if (!near.inWater) continue;
        const onBridge = riverSpec.bridges.some((br) =>
          br.axis === 'ns'
            ? Math.abs(pt.z - br.z) <= br.halfAlong && Math.abs(pt.x - br.x) <= br.deckHalfAcross + 0.4
            : Math.abs(pt.x - br.x) <= br.halfAlong && Math.abs(pt.z - br.z) <= br.deckHalfAcross + 0.4,
        );
        if (!onBridge) {
          cellMap.set(gz * gridDim + gx, IsoCellFlag.WATER | IsoCellFlag.BLOCKED);
        }
      }
    }

    props.push(
      { id: 'bm_bamboo_post', kind: 'building', assetKey: 'bm_bamboo_post', x: 0, z: -26, w: 12.2, d: 8.5, label: '竹海驿亭', lightHex: '#fde68a' },
      { id: 'bm_mechanism_forge', kind: 'building', assetKey: 'bm_mechanism_forge', x: -21.8, z: -5.0, w: 11.5, d: 7.5, label: '机关锻坊', lightHex: '#ffaa55' },
      { id: 'bm_gadget_stall', kind: 'stall', assetKey: 'sv_market_stall_tea', x: 21.5, z: -5.2, w: 6.5, d: 6.5, label: '机关百货' },
      { id: 'bm_bamboo_teahouse', kind: 'building', assetKey: 'bm_bamboo_teahouse', x: -20.0, z: 17.2, w: 13.0, d: 8.5, label: '烟雨竹舍', lightHex: '#fde68a' },
      { id: 'bm_bounty_sign', kind: 'trail_sign', assetKey: 'prop_trail_sign', x: 18.5, z: 16.0, w: 2.2, d: 2.2 },
      // 双八卦阵坛 + 机关木甲阵柱
      { id: 'bm_bagua_nw', kind: 'terrain_landmark', assetKey: 'bm_bagua_altar', x: -185, z: -185, w: 28, d: 20, label: '西北八卦阵坛' },
      { id: 'bm_bagua_se', kind: 'terrain_landmark', assetKey: 'bm_bagua_altar', x: 185, z: 185, w: 28, d: 20, label: '东南八卦阵坛' },
      { id: 'bm_pillar_nw', kind: 'terrain_landmark', assetKey: 'bm_mechanism_pillar', x: -128, z: -128, w: 3.4, d: 3.0 },
      { id: 'bm_pillar_ne', kind: 'terrain_landmark', assetKey: 'bm_mechanism_pillar', x: 128, z: -128, w: 3.4, d: 3.0 },
      { id: 'bm_pillar_sw', kind: 'terrain_landmark', assetKey: 'bm_mechanism_pillar', x: -128, z: 128, w: 3.4, d: 3.0 },
      { id: 'bm_pillar_se', kind: 'terrain_landmark', assetKey: 'bm_mechanism_pillar', x: 128, z: 128, w: 3.4, d: 3.0 },
    );
    for (const br of riverSpec.bridges) {
      props.push({ id: br.id, kind: 'bridge', assetKey: br.assetKey, x: br.x, z: br.z, w: 10, d: 18 });
    }

    const rand = makePrng(hashSeed('bamboo_mist_v2'));
    for (let i = 0; i < 102; i++) {
      const tx = Math.round((rand() * 2 - 1) * (halfExtent - 20));
      const tz = Math.round((rand() * 2 - 1) * (halfExtent - 20));
      if (Math.hypot(tx - sx, tz - sz) < 42) continue;
      if (Math.hypot(tx + 185, tz + 185) < 34 || Math.hypot(tx - 185, tz - 185) < 34) continue;
      if (Math.abs(tx) < 11 || Math.abs(tz) < 11) continue;
      if (getPolylineNearest(riverPoly, tx, tz, riverSpec.halfWidth + 8).inWater) continue;
      if (!isClearOfPoints(tx, tz, npcs, 8)) continue;
      props.push({
        id: `bm_bamboo_${i}`,
        kind: 'bamboo',
        assetKey: 'prop_bamboo',
        x: tx,
        z: tz,
        w: 4.5,
        d: 4.5,
        scale: 0.92 + rand() * 0.34,
      });
      stampBoxBlocked(cellMap, gridDim, halfExtent, cellSize, tx, tz, 1.0, 1.0, IsoCellFlag.BLOCKED);
    }

    const bmHorizon: Array<[string, string, number, number, number, number]> = [
      ['bm_h_n1', 'bm_bamboo_ridge_1', -145, -268, 1.32, 56],
      ['bm_h_n2', 'bm_bamboo_ridge_2', 0, -272, 1.4, 54],
      ['bm_h_n3', 'bm_bamboo_ridge_1', 148, -268, 1.32, 56],
      ['bm_h_e1', 'bm_bamboo_ridge_2', 268, -110, 1.3, 54],
      ['bm_h_e2', 'bm_bamboo_ridge_1', 270, 95, 1.32, 56],
      ['bm_h_w1', 'bm_bamboo_ridge_1', -268, -105, 1.32, 56],
      ['bm_h_w2', 'bm_bamboo_ridge_2', -270, 98, 1.3, 54],
      ['bm_h_s1', 'bm_bamboo_ridge_2', -125, 268, 1.3, 54],
      ['bm_h_s2', 'bm_bamboo_ridge_1', 125, 268, 1.3, 56],
    ];
    for (const [id, key, x, z, sc, w] of bmHorizon) {
      props.push({ id, kind: 'terrain_landmark', assetKey: key, x, z, w: w * sc, d: w * sc * 0.45, scale: sc });
    }

    for (const col of getMapStaticColliders(mapId)) {
      stampStaticColliderBlocked(cellMap, gridDim, halfExtent, cellSize, col, IsoCellFlag.LOS_BLOCKED);
    }
    clearCircleWalkable(cellMap, gridDim, halfExtent, cellSize, 0, 4, 2.5);
    clearCircleWalkable(cellMap, gridDim, halfExtent, cellSize, -185, -185, 4.0);
    clearCircleWalkable(cellMap, gridDim, halfExtent, cellSize, 185, 185, 4.0);
    gameObjects.push({ id: 'bamboo_mist_waypoint', kind: 'waypoint', name: '烟雨竹海驿碑', x: 8, z: -14 });
  } else if (mapId === 'herb_marsh') {
    const sx = cfg.safeZone.x;
    const sz = cfg.safeZone.z;
    const riverSpec = getMapRiverSpec(mapId)!;
    const riverPoly = getMapRiverPolyline(mapId)!;

    decals.push(
      { kind: 'camp_pad', x: sx, z: sz, w: 58, d: 58, colorHex: '#d8cfb8', alpha: 0.96 },
      { kind: 'creek', x: 0, z: 0, w: riverSpec.halfWidth * 2, d: 0, colorHex: '#5db9ad', points: riverPoly.map((p) => ({ x: p.x, z: p.z })) },
      { kind: 'arena_ring', x: -185, z: 185, w: 50, d: 50, colorHex: '#b8d7ca', alpha: 0.72 },
      { kind: 'arena_ring', x: 185, z: -185, w: 50, d: 50, colorHex: '#b8d7ca', alpha: 0.72 },
      { kind: 'dirt_path', x: 0, z: 0, w: 8.5, d: 0, colorHex: '#cab894', points: [{ x: 0, z: -29 }, { x: 0, z: -96 }, { x: 0, z: -178 }] },
      { kind: 'dirt_path', x: 0, z: 0, w: 8.5, d: 0, colorHex: '#cab894', points: [{ x: 0, z: 29 }, { x: 0, z: 104 }, { x: 0, z: 178 }] },
      { kind: 'dirt_path', x: 0, z: 0, w: 8.0, d: 0, colorHex: '#cab894', points: [{ x: -29, z: 0 }, { x: -92, z: 0 }, { x: -92, z: 108 }, { x: -145, z: 148 }, { x: -185, z: 185 }] },
      { kind: 'dirt_path', x: 0, z: 0, w: 8.0, d: 0, colorHex: '#cab894', points: [{ x: 29, z: 0 }, { x: 92, z: 0 }, { x: 92, z: 108 }, { x: 120, z: 162 }] },
      { kind: 'dirt_path', x: 0, z: 0, w: 7.5, d: 0, colorHex: '#cab894', points: [{ x: 29, z: 0 }, { x: 98, z: -64 }, { x: 146, z: -136 }, { x: 185, z: -185 }] },
    );

    for (let gz = 0; gz < gridDim; gz++) {
      for (let gx = 0; gx < gridDim; gx++) {
        const pt = { x: -halfExtent + (gx + 0.5) * cellSize, z: -halfExtent + (gz + 0.5) * cellSize };
        const near = getPolylineNearest(riverPoly, pt.x, pt.z, riverSpec.halfWidth + 0.6);
        if (!near.inWater) continue;
        const onBridge = riverSpec.bridges.some((br) =>
          br.axis === 'ns'
            ? Math.abs(pt.z - br.z) <= br.halfAlong && Math.abs(pt.x - br.x) <= br.deckHalfAcross + 0.4
            : Math.abs(pt.x - br.x) <= br.halfAlong && Math.abs(pt.z - br.z) <= br.deckHalfAcross + 0.4,
        );
        if (!onBridge) {
          cellMap.set(gz * gridDim + gx, IsoCellFlag.WATER | IsoCellFlag.BLOCKED);
        }
      }
    }

    props.push(
      { id: 'hm_herb_hall', kind: 'building', assetKey: 'hm_herb_hall', x: 0, z: -26.5, w: 15.0, d: 9.5, label: '百草药庐', lightHex: '#fde68a' },
      { id: 'hm_forge_furnace', kind: 'building', assetKey: 'sv_forge_furnace', x: -21.5, z: -5.2, w: 6.0, d: 6.5, label: '灵泽锻炉', lightHex: '#ffaa55' },
      { id: 'hm_herb_stall', kind: 'stall', assetKey: 'sv_market_stall_tea', x: 21.5, z: -5.2, w: 6.5, d: 6.5, label: '百年药铺' },
      { id: 'hm_floral_pavilion', kind: 'building', assetKey: 'hm_floral_pavilion', x: -20.0, z: 17.2, w: 11.0, d: 8.5, label: '百草茶亭', lightHex: '#fde68a' },
      { id: 'hm_herb_rack', kind: 'stall', assetKey: 'hm_herb_rack', x: 18.8, z: 16.2, w: 5.5, d: 5.0, label: '晒药架' },
      // 西南/东北双灵王莲池首领坪
      { id: 'hm_pool_sw', kind: 'terrain_landmark', assetKey: 'hm_spirit_pool', x: -185, z: 185, w: 28, d: 21, label: '西南灵王池' },
      { id: 'hm_pool_ne', kind: 'terrain_landmark', assetKey: 'hm_spirit_pool', x: 185, z: -185, w: 28, d: 21, label: '东北灵王池' },
    );
    for (const br of riverSpec.bridges) {
      props.push({ id: br.id, kind: 'bridge', assetKey: br.assetKey, x: br.x, z: br.z, w: 10, d: 18 });
    }

    // 碧玉灵莲簇与花泽柳桃点缀
    const lotusSpots: Array<[number, number, number]> = [
      [-34, -30, 1.05], [34, -30, 0.98], [-36, 30, 1.0], [36, 30, 1.08],
      [-150, 165, 1.15], [-212, 162, 1.1], [150, -165, 1.15], [212, -162, 1.1],
      [-64, 102, 0.92], [58, 102, 0.95], [134, 96, 0.92], [-132, 104, 0.9],
    ];
    lotusSpots.forEach(([lx, lz, sc], idx) => {
      props.push({ id: `hm_lotus_${idx}`, kind: 'terrain_landmark', assetKey: 'hm_giant_lotus', x: lx, z: lz, w: 6.2 * sc, d: 5.5 * sc, scale: sc });
    });

    const rand = makePrng(hashSeed('herb_marsh_v2'));
    for (let i = 0; i < 88; i++) {
      const tx = Math.round((rand() * 2 - 1) * (halfExtent - 20));
      const tz = Math.round((rand() * 2 - 1) * (halfExtent - 20));
      if (Math.hypot(tx - sx, tz - sz) < 42) continue;
      if (Math.hypot(tx + 185, tz - 185) < 35 || Math.hypot(tx - 185, tz + 185) < 35) continue;
      if (Math.abs(tx) < 11 || Math.abs(tz) < 11) continue;
      if (getPolylineNearest(riverPoly, tx, tz, riverSpec.halfWidth + 8).inWater) continue;
      if (!isClearOfPoints(tx, tz, npcs, 8)) continue;
      const roll = rand();
      const assetKey = roll < 0.45 ? 'prop_willow_tree' : roll < 0.78 ? 'prop_peach_tree' : 'hm_giant_lotus';
      props.push({
        id: `hm_flora_${i}`,
        kind: roll < 0.45 ? 'willow_tree' : roll < 0.78 ? 'peach_tree' : 'terrain_landmark',
        assetKey,
        x: tx,
        z: tz,
        w: assetKey === 'hm_giant_lotus' ? 5.2 : 4.8,
        d: assetKey === 'hm_giant_lotus' ? 4.8 : 4.8,
        scale: 0.85 + rand() * 0.34,
      });
      if (assetKey !== 'hm_giant_lotus') {
        stampBoxBlocked(cellMap, gridDim, halfExtent, cellSize, tx, tz, 0.9, 0.9, IsoCellFlag.BLOCKED);
      }
    }

    const hmHorizon: Array<[string, string, number, number, number, number]> = [
      ['hm_h_n1', 'hm_floral_hill_1', -145, -268, 1.32, 56],
      ['hm_h_n2', 'hm_floral_hill_2', 0, -272, 1.4, 54],
      ['hm_h_n3', 'hm_floral_hill_1', 148, -268, 1.32, 56],
      ['hm_h_e1', 'hm_floral_hill_2', 268, -110, 1.3, 54],
      ['hm_h_e2', 'hm_floral_hill_1', 270, 95, 1.32, 56],
      ['hm_h_w1', 'hm_floral_hill_1', -268, -105, 1.32, 56],
      ['hm_h_w2', 'hm_floral_hill_2', -270, 98, 1.3, 54],
      ['hm_h_s1', 'hm_floral_hill_2', -125, 268, 1.3, 54],
      ['hm_h_s2', 'hm_floral_hill_1', 125, 268, 1.32, 56],
    ];
    for (const [id, key, x, z, sc, w] of hmHorizon) {
      props.push({ id, kind: 'terrain_landmark', assetKey: key, x, z, w: w * sc, d: w * sc * 0.45, scale: sc });
    }

    for (const col of getMapStaticColliders(mapId)) {
      stampStaticColliderBlocked(cellMap, gridDim, halfExtent, cellSize, col, IsoCellFlag.LOS_BLOCKED);
    }
    clearCircleWalkable(cellMap, gridDim, halfExtent, cellSize, 0, 4, 2.5);
    clearCircleWalkable(cellMap, gridDim, halfExtent, cellSize, -185, 185, 4.0);
    clearCircleWalkable(cellMap, gridDim, halfExtent, cellSize, 185, -185, 4.0);
    gameObjects.push({ id: 'herb_marsh_waypoint', kind: 'waypoint', name: '百草灵泽驿碑', x: 8, z: -14 });
  } else if (mapId === 'crimson_forge') {
    const sx = cfg.safeZone.x;
    const sz = cfg.safeZone.z;
    const riverSpec = getMapRiverSpec(mapId)!;
    const riverPoly = getMapRiverPolyline(mapId)!;

    decals.push(
      { kind: 'camp_pad', x: sx, z: sz, w: 58, d: 54, colorHex: '#d6bea0', alpha: 0.96 },
      { kind: 'creek', x: 0, z: 0, w: riverSpec.halfWidth * 2, d: 0, colorHex: '#e08e36', points: riverPoly.map((p) => ({ x: p.x, z: p.z })) },
      { kind: 'arena_ring', x: -155, z: -196, w: 52, d: 52, colorHex: '#e8c48d', alpha: 0.72 },
      { kind: 'arena_ring', x: 155, z: -196, w: 52, d: 52, colorHex: '#e8c48d', alpha: 0.72 },
      { kind: 'dirt_path', x: 0, z: 0, w: 9.0, d: 0, colorHex: '#c8a87e', points: [{ x: 0, z: 168 }, { x: 0, z: 118 }, { x: 0, z: 68 }, { x: 0, z: -18 }, { x: 0, z: -112 }, { x: 0, z: -158 }] },
      { kind: 'dirt_path', x: 0, z: 0, w: 8.0, d: 0, colorHex: '#c8a87e', points: [{ x: -24, z: 168 }, { x: -95, z: 120 }, { x: -95, z: 70 }, { x: -118, z: -10 }, { x: -155, z: -120 }, { x: -155, z: -196 }] },
      { kind: 'dirt_path', x: 0, z: 0, w: 8.0, d: 0, colorHex: '#c8a87e', points: [{ x: 24, z: 168 }, { x: 95, z: 120 }, { x: 95, z: 70 }, { x: 118, z: -10 }, { x: 155, z: -120 }, { x: 155, z: -196 }] },
      { kind: 'dirt_path', x: 0, z: 0, w: 7.5, d: 0, colorHex: '#c8a87e', points: [{ x: -118, z: -10 }, { x: 0, z: -18 }, { x: 118, z: -10 }] },
    );

    for (let gz = 0; gz < gridDim; gz++) {
      for (let gx = 0; gx < gridDim; gx++) {
        const pt = { x: -halfExtent + (gx + 0.5) * cellSize, z: -halfExtent + (gz + 0.5) * cellSize };
        const near = getPolylineNearest(riverPoly, pt.x, pt.z, riverSpec.halfWidth + 0.6);
        if (!near.inWater) continue;
        const onBridge = riverSpec.bridges.some((br) =>
          br.axis === 'ns'
            ? Math.abs(pt.z - br.z) <= br.halfAlong && Math.abs(pt.x - br.x) <= br.deckHalfAcross + 0.4
            : Math.abs(pt.x - br.x) <= br.halfAlong && Math.abs(pt.z - br.z) <= br.deckHalfAcross + 0.4,
        );
        if (!onBridge) {
          cellMap.set(gz * gridDim + gx, IsoCellFlag.WATER | IsoCellFlag.BLOCKED);
        }
      }
    }

    props.push(
      { id: 'cf_forge_gate', kind: 'gate', assetKey: 'cf_forge_gate', x: 0, z: 217, w: 14.5, d: 4.5, label: '赤金熔炉谷', lightHex: '#ffd166' },
      { id: 'cf_ice_tea_pavilion', kind: 'building', assetKey: 'cf_ice_tea_pavilion', x: -19.5, z: 210, w: 10.5, d: 8.5, label: '冰心茶亭', lightHex: '#80deea' },
      { id: 'cf_forge_furnace', kind: 'building', assetKey: 'sv_forge_furnace', x: -21.5, z: 188, w: 6.2, d: 6.5, label: '天工分炉', lightHex: '#ffaa55' },
      { id: 'cf_supply_stall', kind: 'stall', assetKey: 'sv_market_stall', x: 21.5, z: 189, w: 6.5, d: 6.5, label: '万宝商摊' },
      { id: 'cf_bounty_sign', kind: 'trail_sign', assetKey: 'prop_trail_sign', x: 18.5, z: 207, w: 2.2, d: 2.2 },
      // 北腹双巨型天工高炉 + 西北/东北双天炉台首领坪
      { id: 'cf_furnace_w', kind: 'terrain_landmark', assetKey: 'cf_blast_furnace', x: -56, z: -112, w: 14.5, d: 12, label: '西天工高炉', lightHex: '#ffb74d' },
      { id: 'cf_furnace_e', kind: 'terrain_landmark', assetKey: 'cf_blast_furnace', x: 56, z: -112, w: 14.5, d: 12, label: '东天工高炉', lightHex: '#ffb74d' },
      { id: 'cf_altar_nw', kind: 'terrain_landmark', assetKey: 'cf_sky_furnace_altar', x: -155, z: -196, w: 28, d: 20, label: '西天炉台' },
      { id: 'cf_altar_ne', kind: 'terrain_landmark', assetKey: 'cf_sky_furnace_altar', x: 155, z: -196, w: 28, d: 20, label: '东天炉台' },
    );
    for (const br of riverSpec.bridges) {
      props.push({ id: br.id, kind: 'bridge', assetKey: br.assetKey, x: br.x, z: br.z, w: 10, d: 18 });
    }

    const cartSpots: Array<[number, number, number]> = [
      [-62, 126, 1.05], [64, 124, 1.02], [-128, 108, 0.98], [132, 106, 1.0],
      [-142, 18, 1.02], [146, 14, 1.02], [-116, -98, 0.95], [116, -98, 0.95],
    ];
    cartSpots.forEach(([cx, cz, sc], idx) => {
      props.push({ id: `cf_cart_${idx}`, kind: 'terrain_landmark', assetKey: 'cf_ore_cart', x: cx, z: cz, w: 6.2 * sc, d: 5.0 * sc, scale: sc });
    });

    const rand = makePrng(hashSeed('crimson_forge_v2'));
    for (let i = 0; i < 64; i++) {
      const tx = Math.round((rand() * 2 - 1) * (halfExtent - 20));
      const tz = Math.round((rand() * 2 - 1) * (halfExtent - 20));
      if (Math.hypot(tx - sx, tz - sz) < 42) continue;
      if (Math.hypot(tx + 155, tz + 196) < 35 || Math.hypot(tx - 155, tz + 196) < 35) continue;
      if (Math.hypot(tx + 56, tz + 112) < 16 || Math.hypot(tx - 56, tz + 112) < 16) continue;
      if (Math.abs(tx) < 11) continue;
      if (getPolylineNearest(riverPoly, tx, tz, riverSpec.halfWidth + 8).inWater) continue;
      if (!isClearOfPoints(tx, tz, npcs, 8)) continue;
      const roll = rand();
      const assetKey = roll < 0.45 ? 'prop_maple_tree' : roll < 0.78 ? 'prop_boulder_cluster' : 'cf_ore_cart';
      props.push({
        id: `cf_prop_${i}`,
        kind: roll < 0.45 ? 'maple_tree' : 'terrain_landmark',
        assetKey,
        x: tx,
        z: tz,
        w: assetKey === 'prop_maple_tree' ? 4.8 : 5.4,
        d: assetKey === 'prop_maple_tree' ? 4.8 : 4.8,
        scale: 0.85 + rand() * 0.34,
      });
      if (assetKey !== 'cf_ore_cart') {
        stampBoxBlocked(cellMap, gridDim, halfExtent, cellSize, tx, tz, 0.9, 0.9, IsoCellFlag.BLOCKED);
      }
    }

    const cfHorizon: Array<[string, string, number, number, number, number]> = [
      ['cf_h_n1', 'cf_redgold_peak_1', -145, -268, 1.32, 56],
      ['cf_h_n2', 'cf_redgold_peak_2', 0, -272, 1.4, 54],
      ['cf_h_n3', 'cf_redgold_peak_1', 148, -268, 1.32, 56],
      ['cf_h_e1', 'cf_redgold_peak_2', 268, -110, 1.3, 54],
      ['cf_h_e2', 'cf_redgold_peak_1', 270, 95, 1.32, 56],
      ['cf_h_w1', 'cf_redgold_peak_1', -268, -105, 1.32, 56],
      ['cf_h_w2', 'cf_redgold_peak_2', -270, 98, 1.3, 54],
      ['cf_h_s1', 'cf_redgold_peak_2', -125, 268, 1.3, 54],
      ['cf_h_s2', 'cf_redgold_peak_1', 125, 268, 1.32, 56],
    ];
    for (const [id, key, x, z, sc, w] of cfHorizon) {
      props.push({ id, kind: 'terrain_landmark', assetKey: key, x, z, w: w * sc, d: w * sc * 0.45, scale: sc });
    }

    for (const col of getMapStaticColliders(mapId)) {
      stampStaticColliderBlocked(cellMap, gridDim, halfExtent, cellSize, col, IsoCellFlag.LOS_BLOCKED);
    }
    clearCircleWalkable(cellMap, gridDim, halfExtent, cellSize, 0, 198, 3.0);
    clearCircleWalkable(cellMap, gridDim, halfExtent, cellSize, -155, -196, 4.0);
    clearCircleWalkable(cellMap, gridDim, halfExtent, cellSize, 155, -196, 4.0);
    gameObjects.push({ id: 'crimson_forge_waypoint', kind: 'waypoint', name: '赤金熔炉谷驿碑', x: 8, z: 181 });
  } else if (mapId === 'snowlisten_pass') {
    const sx = cfg.safeZone.x;
    const sz = cfg.safeZone.z;

    decals.push(
      { kind: 'camp_pad', x: sx, z: sz, w: 60, d: 54, colorHex: '#cfd7dc', alpha: 0.96 },
      { kind: 'arena_ring', x: -155, z: -196, w: 52, d: 52, colorHex: '#dde5ea', alpha: 0.72 },
      { kind: 'arena_ring', x: 155, z: -196, w: 52, d: 52, colorHex: '#dde5ea', alpha: 0.72 },
      { kind: 'dirt_path', x: 0, z: 0, w: 10.5, d: 0, colorHex: '#c8cfd3', points: [{ x: 0, z: 168 }, { x: 0, z: 96 }, { x: 0, z: 0 }, { x: 0, z: -108 }, { x: 0, z: -176 }] },
      { kind: 'dirt_path', x: 0, z: 0, w: 8.5, d: 0, colorHex: '#c8cfd3', points: [{ x: -12, z: 162 }, { x: -110, z: 112 }, { x: -135, z: 12 }, { x: -155, z: -120 }, { x: -155, z: -196 }] },
      { kind: 'dirt_path', x: 0, z: 0, w: 8.5, d: 0, colorHex: '#c8cfd3', points: [{ x: 12, z: 162 }, { x: 110, z: 112 }, { x: 135, z: 12 }, { x: 155, z: -120 }, { x: 155, z: -196 }] },
      { kind: 'dirt_path', x: 0, z: 0, w: 8.0, d: 0, colorHex: '#c8cfd3', points: [{ x: -135, z: 12 }, { x: 0, z: 0 }, { x: 135, z: 12 }] },
    );

    props.push(
      { id: 'sp_pass_gate', kind: 'gate', assetKey: 'sp_pass_gate', x: 0, z: 217, w: 15.5, d: 4.5, label: '听雪雄关', lightHex: '#ffd166' },
      { id: 'sp_wall_nw', kind: 'terrain_landmark', assetKey: 'sp_fort_wall_nw', x: -19, z: 172.3, w: 14, d: 3.5 },
      { id: 'sp_wall_ne', kind: 'terrain_landmark', assetKey: 'sp_fort_wall_ne', x: 19, z: 172.3, w: 14, d: 3.5 },
      { id: 'sp_tea_tower', kind: 'building', assetKey: 'sp_tea_tower', x: -19.8, z: 210, w: 11.5, d: 8.5, label: '听雪茶楼', lightHex: '#fde68a' },
      { id: 'sp_forge_furnace', kind: 'building', assetKey: 'sv_forge_furnace', x: -21.5, z: 188, w: 6.2, d: 6.5, label: '军械分炉', lightHex: '#ffaa55' },
      { id: 'sp_supply_stall', kind: 'stall', assetKey: 'sv_market_stall', x: 21.5, z: 189, w: 6.5, d: 6.5, label: '军需商摊' },
      { id: 'sp_bounty_sign', kind: 'trail_sign', assetKey: 'prop_trail_sign', x: 18.5, z: 207, w: 2.2, d: 2.2 },
      // 中腹东西箭楼 + 西北/东北双镇岳点将台
      { id: 'sp_watchtower_w', kind: 'terrain_landmark', assetKey: 'sp_watchtower', x: -192, z: 8, w: 10.5, d: 9.0, label: '西箭楼', lightHex: '#ffd166' },
      { id: 'sp_watchtower_e', kind: 'terrain_landmark', assetKey: 'sp_watchtower', x: 192, z: 8, w: 10.5, d: 9.0, label: '东箭楼', lightHex: '#ffd166' },
      { id: 'sp_stage_nw', kind: 'terrain_landmark', assetKey: 'sp_command_stage', x: -155, z: -196, w: 28, d: 24, label: '西校场点将台' },
      { id: 'sp_stage_ne', kind: 'terrain_landmark', assetKey: 'sp_command_stage', x: 155, z: -196, w: 28, d: 24, label: '东校场点将台' },
    );

    // 沿校场中轴与营门布置猎猎演武战旗
    const bannerSpots: Array<[number, number]> = [
      [-12, 148], [12, 148], [-12, 72], [12, 72],
      [-12, -24], [12, -24], [-12, -112], [12, -112],
      [-115, -162], [115, -162],
    ];
    bannerSpots.forEach(([bx, bz], idx) => {
      props.push({ id: `sp_banner_${idx}`, kind: 'terrain_landmark', assetKey: 'sp_war_banner', x: bx, z: bz, w: 4.4, d: 3.0 });
    });

    const rand = makePrng(hashSeed('snowlisten_pass_v2'));
    for (let i = 0; i < 66; i++) {
      const tx = Math.round((rand() * 2 - 1) * (halfExtent - 20));
      const tz = Math.round((rand() * 2 - 1) * (halfExtent - 20));
      if (Math.hypot(tx - sx, tz - sz) < 42) continue;
      if (Math.hypot(tx + 155, tz + 196) < 35 || Math.hypot(tx - 155, tz + 196) < 35) continue;
      if (Math.abs(tx) < 16) continue;
      if (!isClearOfPoints(tx, tz, npcs, 8)) continue;
      props.push({
        id: `sp_pine_${i}`,
        kind: 'pine_tree',
        assetKey: 'prop_pine_tree',
        x: tx,
        z: tz,
        w: 4.6,
        d: 4.6,
        scale: 0.88 + rand() * 0.34,
      });
      stampBoxBlocked(cellMap, gridDim, halfExtent, cellSize, tx, tz, 0.9, 0.9, IsoCellFlag.BLOCKED);
    }

    const spHorizon: Array<[string, string, number, number, number, number]> = [
      ['sp_h_n1', 'sp_snow_ridge_1', -145, -268, 1.32, 56],
      ['sp_h_n2', 'sp_snow_ridge_2', 0, -272, 1.4, 54],
      ['sp_h_n3', 'sp_snow_ridge_1', 148, -268, 1.32, 56],
      ['sp_h_e1', 'sp_snow_ridge_2', 268, -110, 1.3, 54],
      ['sp_h_e2', 'sp_snow_ridge_1', 270, 95, 1.32, 56],
      ['sp_h_w1', 'sp_snow_ridge_1', -268, -105, 1.32, 56],
      ['sp_h_w2', 'sp_snow_ridge_2', -270, 98, 1.3, 54],
      ['sp_h_s1', 'sp_snow_ridge_2', -125, 268, 1.3, 54],
      ['sp_h_s2', 'sp_snow_ridge_1', 125, 268, 1.32, 56],
    ];
    for (const [id, key, x, z, sc, w] of spHorizon) {
      props.push({ id, kind: 'terrain_landmark', assetKey: key, x, z, w: w * sc, d: w * sc * 0.45, scale: sc });
    }

    for (const col of getMapStaticColliders(mapId)) {
      stampStaticColliderBlocked(cellMap, gridDim, halfExtent, cellSize, col, IsoCellFlag.LOS_BLOCKED);
    }
    clearCircleWalkable(cellMap, gridDim, halfExtent, cellSize, 0, 198, 3.0);
    clearCircleWalkable(cellMap, gridDim, halfExtent, cellSize, -155, -196, 4.0);
    clearCircleWalkable(cellMap, gridDim, halfExtent, cellSize, 155, -196, 4.0);
    gameObjects.push({ id: 'snowlisten_pass_waypoint', kind: 'waypoint', name: '听雪雄关驿碑', x: 8, z: 181 });
  } else if (mapId === 'snow_summit') {
    const sx = cfg.safeZone.x;
    const sz = cfg.safeZone.z;
    const riverSpec = getMapRiverSpec(mapId)!;
    const riverPoly = getMapRiverPolyline(mapId)!;

    decals.push(
      { kind: 'camp_pad', x: sx, z: sz, w: 60, d: 54, colorHex: '#dce6ec', alpha: 0.96 },
      { kind: 'creek', x: 0, z: 0, w: riverSpec.halfWidth * 2, d: 0, colorHex: '#7ac2d8', points: riverPoly.map((p) => ({ x: p.x, z: p.z })) },
      { kind: 'arena_ring', x: -155, z: -196, w: 52, d: 52, colorHex: '#e3edf4', alpha: 0.78 },
      { kind: 'arena_ring', x: 155, z: -196, w: 52, d: 52, colorHex: '#e3edf4', alpha: 0.78 },
      { kind: 'dirt_path', x: 0, z: 0, w: 9.5, d: 0, colorHex: '#cfdbe3', points: [{ x: 0, z: 168 }, { x: 0, z: 118 }, { x: 0, z: 68 }, { x: 0, z: -12 }, { x: 0, z: -112 }, { x: 0, z: -162 }] },
      { kind: 'dirt_path', x: 0, z: 0, w: 8.5, d: 0, colorHex: '#cfdbe3', points: [{ x: -24, z: 168 }, { x: -95, z: 120 }, { x: -95, z: 70 }, { x: -120, z: -10 }, { x: -155, z: -120 }, { x: -155, z: -196 }] },
      { kind: 'dirt_path', x: 0, z: 0, w: 8.5, d: 0, colorHex: '#cfdbe3', points: [{ x: 24, z: 168 }, { x: 95, z: 120 }, { x: 95, z: 70 }, { x: 120, z: -10 }, { x: 155, z: -120 }, { x: 155, z: -196 }] },
      { kind: 'dirt_path', x: 0, z: 0, w: 7.5, d: 0, colorHex: '#cfdbe3', points: [{ x: -120, z: -10 }, { x: 0, z: -12 }, { x: 120, z: -10 }] },
    );

    for (let gz = 0; gz < gridDim; gz++) {
      for (let gx = 0; gx < gridDim; gx++) {
        const pt = { x: -halfExtent + (gx + 0.5) * cellSize, z: -halfExtent + (gz + 0.5) * cellSize };
        const near = getPolylineNearest(riverPoly, pt.x, pt.z, riverSpec.halfWidth + 0.6);
        if (!near.inWater) continue;
        const onBridge = riverSpec.bridges.some((br) =>
          br.axis === 'ns'
            ? Math.abs(pt.z - br.z) <= br.halfAlong && Math.abs(pt.x - br.x) <= br.deckHalfAcross + 0.4
            : Math.abs(pt.x - br.x) <= br.halfAlong && Math.abs(pt.z - br.z) <= br.deckHalfAcross + 0.4,
        );
        if (!onBridge) {
          cellMap.set(gz * gridDim + gx, IsoCellFlag.WATER | IsoCellFlag.BLOCKED);
        }
      }
    }

    props.push(
      { id: 'ss_jade_gate', kind: 'gate', assetKey: 'ss_jade_gate', x: 0, z: 217, w: 15.5, d: 4.5, label: '映雪山门', lightHex: '#ffd166' },
      { id: 'ss_cloud_pavilion', kind: 'building', assetKey: 'ss_cloud_pavilion', x: -19.8, z: 210, w: 11.0, d: 8.5, label: '云海茶亭', lightHex: '#fde68a' },
      { id: 'ss_forge_furnace', kind: 'building', assetKey: 'sv_forge_furnace', x: -21.5, z: 188, w: 6.2, d: 6.5, label: '铸雪分炉', lightHex: '#ffaa55' },
      { id: 'ss_supply_stall', kind: 'stall', assetKey: 'sv_market_stall_tea', x: 21.5, z: 189, w: 6.5, d: 6.5, label: '绝巅行囊' },
      { id: 'ss_bounty_sign', kind: 'trail_sign', assetKey: 'prop_trail_sign', x: 18.5, z: 207, w: 2.2, d: 2.2 },
      // 云海观剑坪古剑碑柱 + 西北/东北双白玉太极论剑台
      { id: 'ss_pillar_w', kind: 'terrain_landmark', assetKey: 'ss_sword_pillar', x: -32, z: -112, w: 4.2, d: 3.4 },
      { id: 'ss_pillar_e', kind: 'terrain_landmark', assetKey: 'ss_sword_pillar', x: 32, z: -112, w: 4.2, d: 3.4 },
      { id: 'ss_pillar_sw', kind: 'terrain_landmark', assetKey: 'ss_sword_pillar', x: -128, z: -158, w: 4.2, d: 3.4 },
      { id: 'ss_pillar_se', kind: 'terrain_landmark', assetKey: 'ss_sword_pillar', x: 128, z: -158, w: 4.2, d: 3.4 },
      { id: 'ss_lunjian_nw', kind: 'terrain_landmark', assetKey: 'ss_lunjian_platform', x: -155, z: -196, w: 28, d: 20, label: '墨雪西论剑台' },
      { id: 'ss_lunjian_ne', kind: 'terrain_landmark', assetKey: 'ss_lunjian_platform', x: 155, z: -196, w: 28, d: 20, label: '墨雪东论剑台' },
    );
    for (const br of riverSpec.bridges) {
      props.push({ id: br.id, kind: 'bridge', assetKey: br.assetKey === 'ss_jade_stair_ns' ? 'ss_jade_stair_nw' : br.assetKey, x: br.x, z: br.z, w: 10, d: 18 });
    }

    const rand = makePrng(hashSeed('snow_summit_v2'));
    for (let i = 0; i < 64; i++) {
      const tx = Math.round((rand() * 2 - 1) * (halfExtent - 20));
      const tz = Math.round((rand() * 2 - 1) * (halfExtent - 20));
      if (Math.hypot(tx - sx, tz - sz) < 42) continue;
      if (Math.hypot(tx + 155, tz + 196) < 35 || Math.hypot(tx - 155, tz + 196) < 35) continue;
      if (Math.abs(tx) < 14) continue;
      if (getPolylineNearest(riverPoly, tx, tz, riverSpec.halfWidth + 8).inWater) continue;
      if (!isClearOfPoints(tx, tz, npcs, 8)) continue;
      const isPeach = rand() < 0.25;
      props.push({
        id: `ss_tree_${i}`,
        kind: isPeach ? 'peach_tree' : 'pine_tree',
        assetKey: isPeach ? 'prop_peach_tree' : 'prop_pine_tree',
        x: tx,
        z: tz,
        w: 4.6,
        d: 4.6,
        scale: 0.86 + rand() * 0.34,
      });
      stampBoxBlocked(cellMap, gridDim, halfExtent, cellSize, tx, tz, 0.9, 0.9, IsoCellFlag.BLOCKED);
    }

    const ssHorizon: Array<[string, string, number, number, number, number]> = [
      ['ss_h_n1', 'ss_cloud_snow_peak_1', -145, -268, 1.32, 56],
      ['ss_h_n2', 'ss_cloud_snow_peak_2', 0, -272, 1.4, 54],
      ['ss_h_n3', 'ss_cloud_snow_peak_1', 148, -268, 1.32, 56],
      ['ss_h_e1', 'ss_cloud_snow_peak_2', 268, -110, 1.3, 54],
      ['ss_h_e2', 'ss_cloud_snow_peak_1', 270, 95, 1.32, 56],
      ['ss_h_w1', 'ss_cloud_snow_peak_1', -268, -105, 1.32, 56],
      ['ss_h_w2', 'ss_cloud_snow_peak_2', -270, 98, 1.3, 54],
      ['ss_h_s1', 'ss_cloud_snow_peak_2', -125, 268, 1.3, 54],
      ['ss_h_s2', 'ss_cloud_snow_peak_1', 125, 268, 1.32, 56],
    ];
    for (const [id, key, x, z, sc, w] of ssHorizon) {
      props.push({ id, kind: 'terrain_landmark', assetKey: key, x, z, w: w * sc, d: w * sc * 0.45, scale: sc });
    }

    for (const col of getMapStaticColliders(mapId)) {
      stampStaticColliderBlocked(cellMap, gridDim, halfExtent, cellSize, col, IsoCellFlag.LOS_BLOCKED);
    }
    clearCircleWalkable(cellMap, gridDim, halfExtent, cellSize, 0, 198, 3.0);
    clearCircleWalkable(cellMap, gridDim, halfExtent, cellSize, -155, -196, 4.0);
    clearCircleWalkable(cellMap, gridDim, halfExtent, cellSize, 155, -196, 4.0);
    gameObjects.push({ id: 'snow_summit_waypoint', kind: 'waypoint', name: '映雪绝巅驿碑', x: 8, z: 181 });
  } else if (mapId === 'paragon_realm') {
    const sx = cfg.safeZone.x;
    const sz = cfg.safeZone.z;
    const riverSpec = getMapRiverSpec(mapId)!;
    const riverPoly = getMapRiverPolyline(mapId)!;

    decals.push(
      { kind: 'camp_pad', x: sx, z: sz, w: 50, d: 50, colorHex: '#e1ecf4', alpha: 0.96 },
      { kind: 'creek', x: 0, z: 0, w: riverSpec.halfWidth * 2, d: 0, colorHex: '#6ebfd8', points: riverPoly.map((p) => ({ x: p.x, z: p.z })) },
      { kind: 'arena_ring', x: 0, z: -89, w: 56, d: 56, colorHex: '#d5e9f6', alpha: 0.8 },
      { kind: 'dirt_path', x: 0, z: 0, w: 8.5, d: 0, colorHex: '#d3e3ee', points: [{ x: 0, z: -26 }, { x: 0, z: -56 }, { x: 0, z: -89 }] },
      { kind: 'dirt_path', x: 0, z: 0, w: 8.5, d: 0, colorHex: '#d3e3ee', points: [{ x: 0, z: 24 }, { x: 0, z: 36 }, { x: 0, z: 96 }] },
      { kind: 'dirt_path', x: 0, z: 0, w: 7.5, d: 0, colorHex: '#d3e3ee', points: [{ x: -24, z: 0 }, { x: -56, z: 0 }, { x: -56, z: 38 }, { x: -72, z: 82 }] },
      { kind: 'dirt_path', x: 0, z: 0, w: 7.5, d: 0, colorHex: '#d3e3ee', points: [{ x: 24, z: 0 }, { x: 56, z: 0 }, { x: 56, z: 38 }, { x: 72, z: 82 }] },
      { kind: 'dirt_path', x: 0, z: 0, w: 7.0, d: 0, colorHex: '#d3e3ee', points: [{ x: -56, z: 0 }, { x: -82, z: -28 }, { x: -52, z: -72 }, { x: 0, z: -89 }] },
      { kind: 'dirt_path', x: 0, z: 0, w: 7.0, d: 0, colorHex: '#d3e3ee', points: [{ x: 56, z: 0 }, { x: 82, z: -28 }, { x: 52, z: -72 }, { x: 0, z: -89 }] },
    );

    for (let gz = 0; gz < gridDim; gz++) {
      for (let gx = 0; gx < gridDim; gx++) {
        const pt = { x: -halfExtent + (gx + 0.5) * cellSize, z: -halfExtent + (gz + 0.5) * cellSize };
        const near = getPolylineNearest(riverPoly, pt.x, pt.z, riverSpec.halfWidth + 0.6);
        if (!near.inWater) continue;
        const onBridge = riverSpec.bridges.some((br) =>
          br.axis === 'ns'
            ? Math.abs(pt.z - br.z) <= br.halfAlong && Math.abs(pt.x - br.x) <= br.deckHalfAcross + 0.4
            : Math.abs(pt.x - br.x) <= br.halfAlong && Math.abs(pt.z - br.z) <= br.deckHalfAcross + 0.4,
        );
        if (!onBridge) {
          cellMap.set(gz * gridDim + gx, IsoCellFlag.WATER | IsoCellFlag.BLOCKED);
        }
      }
    }

    props.push(
      { id: 'pr_array_spire', kind: 'building', assetKey: 'pr_array_spire', x: 0, z: -22.5, w: 10.5, d: 8.0, label: '无极阵枢', lightHex: '#80deea' },
      { id: 'pr_forge_furnace', kind: 'building', assetKey: 'sv_forge_furnace', x: -18.5, z: -2.0, w: 6.0, d: 6.4, label: '寒铁分炉', lightHex: '#ffaa55' },
      { id: 'pr_supply_stall', kind: 'stall', assetKey: 'sv_market_stall_tea', x: 18.5, z: -2.0, w: 6.0, d: 6.4, label: '雪境行商' },
      // 正北单核无极雪坛 + 冰晶剑碑
      { id: 'pr_wuji_altar', kind: 'terrain_landmark', assetKey: 'pr_wuji_altar', x: 0, z: -89, w: 34, d: 24, label: '无极雪坛', lightHex: '#b3e5fc' },
      { id: 'pr_obelisk_nw', kind: 'terrain_landmark', assetKey: 'pr_ice_obelisk', x: -32, z: -89, w: 3.4, d: 3.0 },
      { id: 'pr_obelisk_ne', kind: 'terrain_landmark', assetKey: 'pr_ice_obelisk', x: 32, z: -89, w: 3.4, d: 3.0 },
      { id: 'pr_obelisk_sw', kind: 'terrain_landmark', assetKey: 'pr_ice_obelisk', x: -20, z: 20, w: 3.4, d: 3.0 },
      { id: 'pr_obelisk_se', kind: 'terrain_landmark', assetKey: 'pr_ice_obelisk', x: 20, z: 20, w: 3.4, d: 3.0 },
      { id: 'pr_obelisk_cw', kind: 'terrain_landmark', assetKey: 'pr_ice_obelisk', x: -20, z: -20, w: 3.4, d: 3.0 },
      { id: 'pr_obelisk_ce', kind: 'terrain_landmark', assetKey: 'pr_ice_obelisk', x: 20, z: -20, w: 3.4, d: 3.0 },
    );
    for (const br of riverSpec.bridges) {
      props.push({ id: br.id, kind: 'bridge', assetKey: br.assetKey === 'pr_jade_bridge_ns' ? 'pr_jade_bridge_ew' : br.assetKey, x: br.x, z: br.z, w: 10, d: 18 });
    }

    const rand = makePrng(hashSeed('paragon_realm_v2'));
    for (let i = 0; i < 28; i++) {
      const tx = Math.round((rand() * 2 - 1) * (halfExtent - 16));
      const tz = Math.round((rand() * 2 - 1) * (halfExtent - 16));
      if (Math.hypot(tx - sx, tz - sz) < 34) continue;
      if (Math.hypot(tx, tz + 89) < 34) continue;
      if (Math.abs(tx) < 10) continue;
      if (getPolylineNearest(riverPoly, tx, tz, riverSpec.halfWidth + 7).inWater) continue;
      if (!isClearOfPoints(tx, tz, npcs, 8)) continue;
      props.push({
        id: `pr_pine_${i}`,
        kind: 'pine_tree',
        assetKey: 'prop_pine_tree',
        x: tx,
        z: tz,
        w: 4.4,
        d: 4.4,
        scale: 0.85 + rand() * 0.3,
      });
      stampBoxBlocked(cellMap, gridDim, halfExtent, cellSize, tx, tz, 0.8, 0.8, IsoCellFlag.BLOCKED);
    }

    const prHorizon: Array<[string, string, number, number, number, number]> = [
      ['pr_h_n1', 'ss_cloud_snow_peak_1', -88, -148, 1.15, 56],
      ['pr_h_n2', 'ss_cloud_snow_peak_2', 0, -152, 1.25, 54],
      ['pr_h_n3', 'ss_cloud_snow_peak_1', 88, -148, 1.15, 56],
      ['pr_h_e1', 'ss_cloud_snow_peak_2', 150, -56, 1.15, 54],
      ['pr_h_e2', 'ss_cloud_snow_peak_1', 150, 62, 1.12, 56],
      ['pr_h_w1', 'ss_cloud_snow_peak_1', -150, -56, 1.12, 56],
      ['pr_h_w2', 'ss_cloud_snow_peak_2', -150, 62, 1.15, 54],
      ['pr_h_s1', 'ss_cloud_snow_peak_2', -74, 150, 1.15, 54],
      ['pr_h_s2', 'ss_cloud_snow_peak_1', 74, 150, 1.15, 56],
    ];
    for (const [id, key, x, z, sc, w] of prHorizon) {
      props.push({ id, kind: 'terrain_landmark', assetKey: key, x, z, w: w * sc, d: w * sc * 0.45, scale: sc });
    }

    for (const col of getMapStaticColliders(mapId)) {
      stampStaticColliderBlocked(cellMap, gridDim, halfExtent, cellSize, col, IsoCellFlag.LOS_BLOCKED);
    }
    clearCircleWalkable(cellMap, gridDim, halfExtent, cellSize, 0, 4, 2.5);
    clearCircleWalkable(cellMap, gridDim, halfExtent, cellSize, 0, -89, 4.5);
    gameObjects.push({ id: 'paragon_realm_waypoint', kind: 'waypoint', name: '无极雪境驿碑', x: 7, z: -12 });
  } else {
    // Generic data-driven outdoor / camp layout (including taoxi_road and 03-10 extended maps)
    const sx = cfg.safeZone.x;
    const sz = cfg.safeZone.z;
    decals.push(
      { kind: 'camp_pad', x: sx, z: sz, w: cfg.safeZone.radius * 1.6, d: cfg.safeZone.radius * 1.6, colorHex: '#d4c8b2', alpha: 0.85 },
      { kind: 'road', x: sx, z: 0, w: 9, d: halfExtent * 1.85, colorHex: '#c6b497', alpha: 0.78 },
      { kind: 'road', x: 0, z: sz, w: halfExtent * 1.85, d: 9, colorHex: '#c6b497', alpha: 0.78 },
    );

    // Camp pavilion & lantern markers around safe zone
    props.push(
      {
        id: `${mapId}_camp_pavilion`,
        kind: 'building',
        assetKey: 'sv_gaze_pavilion',
        x: sx,
        z: sz - 24,
        w: 10,
        d: 10,
        label: `${cfg.name.split('·')[0].trim()}营地`,
        isOpenPavilion: true,
        lightHex: '#fde68a',
      },
      {
        id: `${mapId}_camp_lantern_w`,
        kind: 'lantern',
        assetKey: 'prop_stone_lantern',
        x: sx - 16,
        z: sz - 10,
        w: 2,
        d: 2,
        lightHex: '#ffd166',
      },
      {
        id: `${mapId}_camp_lantern_e`,
        kind: 'lantern',
        assetKey: 'prop_stone_lantern',
        x: sx + 16,
        z: sz - 10,
        w: 2,
        d: 2,
        lightHex: '#ffd166',
      },
    );

    const rand = makePrng(hashSeed(`${mapId}_foliage_v1`));
    const treeKind: IsoPropSpec['kind'] = 'oak_tree';

    for (let i = 0; i < 85; i++) {
      const tx = Math.round((rand() * 2 - 1) * (halfExtent - 16));
      const tz = Math.round((rand() * 2 - 1) * (halfExtent - 16));
      if (Math.hypot(tx - sx, tz - sz) < cfg.safeZone.radius + 10) continue;
      if (Math.abs(tx - sx) < 9 || Math.abs(tz - sz) < 9) continue;
      if (!isClearOfPoints(tx, tz, npcs, 7)) continue;
      props.push({
        id: `${mapId}_tree_${i}`,
        kind: treeKind,
        assetKey: `prop_${treeKind}`,
        x: tx,
        z: tz,
        w: 4.5,
        d: 4.5,
        scale: 0.9 + rand() * 0.28,
      });
      stampBoxBlocked(cellMap, gridDim, halfExtent, cellSize, tx, tz, 1.0, 1.0, IsoCellFlag.BLOCKED);
    }

    // 全图四边不可达视距带远山雪峰、红枫秋岭与苍松峰合围（消除菱形悬空边界）
    const horizonRingLandmarks: Array<{ id: string; key: string; x: number; z: number; scale: number; w: number }> = [
      // 北面连绵雪峰
      { id: 'horizon_snow_n1', key: 'sv_snow_mountain_n', x: -120, z: -332, scale: 1.45, w: 72 },
      { id: 'horizon_snow_n2', key: 'sv_snow_mountain_n', x: -20, z: -340, scale: 1.65, w: 72 },
      { id: 'horizon_snow_n3', key: 'sv_snow_mountain_n', x: 96, z: -334, scale: 1.4, w: 72 },
      // 东北红枫秋岭
      { id: 'horizon_autumn_ne1', key: 'sv_autumn_ridge_ne', x: 215, z: -330, scale: 1.32, w: 56 },
      { id: 'horizon_autumn_ne2', key: 'sv_autumn_ridge_ne', x: 332, z: -120, scale: 1.25, w: 56 },
      { id: 'horizon_autumn_ne3', key: 'sv_autumn_ridge_ne', x: 336, z: -12, scale: 1.15, w: 56 },
      // 西南/西侧青绿苍松峰
      { id: 'horizon_pine_w1', key: 'sv_pine_peak_w', x: -334, z: 120, scale: 1.32, w: 34 },
      { id: 'horizon_pine_w2', key: 'sv_pine_peak_w', x: -334, z: 228, scale: 1.28, w: 34 },
      // 东/南外缘丘陵与雪峰远景合围
      { id: 'horizon_ridge_se1', key: 'sv_rock_plateau_ne', x: 334, z: 150, scale: 1.25, w: 36 },
      { id: 'horizon_hill_s1', key: 'sv_terrace_slope', x: -120, z: 326, scale: 1.4, w: 42 },
      { id: 'horizon_hill_s2', key: 'sv_terrace_slope', x: 40, z: 328, scale: 1.45, w: 42 },
      { id: 'horizon_hill_s3', key: 'sv_terrace_slope', x: 210, z: 324, scale: 1.35, w: 42 },
    ];
    for (const hl of horizonRingLandmarks) {
      props.push({
        id: hl.id,
        kind: 'terrain_landmark',
        assetKey: hl.key,
        x: hl.x,
        z: hl.z,
        w: hl.w * hl.scale,
        d: hl.w * hl.scale * 0.65,
        scale: hl.scale,
      });
    }

    // 城内绿化环带补密（消除城墙内侧空旷草地，避开所有建筑/NPC/官道）
    const innerTownGreenery: Array<[number, number, IsoPropSpec['kind'], number]> = [
      [-68, -24, 'peach_tree', 0.94], [-68, 22, 'peach_tree', 0.96],
      [-74, 8, 'flower_shrub', 1.0], [-74, -14, 'camellia_bush', 1.0],
      [68, -22, 'maple_tree_gold', 0.92], [72, 26, 'peach_tree', 0.95],
      [26, -68, 'pine_tree', 0.92], [-26, 72, 'peach_tree', 0.96],
      [26, 72, 'bamboo', 0.95], [64, 58, 'bamboo', 1.05],
      [-66, -60, 'pine_tree', 0.95], [64, -60, 'maple_tree', 0.92],
      [-28, 30, 'flower_shrub', 0.92], [28, -22, 'camellia_bush', 0.92],
    ];
    innerTownGreenery.forEach(([gx, gz, kind, sc], i) => {
      if (!isClearOfPoints(gx, gz, npcs, 3.8)) return;
      props.push({
        id: `inner_green_${i}`,
        kind,
        assetKey: `prop_${kind}`,
        x: gx,
        z: gz,
        w: kind === 'flower_shrub' || kind === 'camellia_bush' ? 2.4 : 4.2,
        d: kind === 'flower_shrub' || kind === 'camellia_bush' ? 2.4 : 4.2,
        scale: sc,
      });
    });

    gameObjects.push({
      id: `${mapId}_waypoint`,
      kind: 'waypoint',
      name: `${cfg.name.split('·')[0].trim()}驿碑`,
      x: sx + 8,
      z: sz - 14,
    });
    clearCircleWalkable(cellMap, gridDim, halfExtent, cellSize, sx + 8, sz - 14, 3);
  }

  // Ensure every NPC position and spawnPoint is strictly walkable
  clearCircleWalkable(cellMap, gridDim, halfExtent, cellSize, cfg.spawnPoint.x, cfg.spawnPoint.z, 4);
  for (const n of npcs) {
    clearCircleWalkable(cellMap, gridDim, halfExtent, cellSize, n.x, n.z, 3);
  }

  const blockedCells: Array<[number, number, number]> = [];
  for (const [key, flag] of cellMap.entries()) {
    const gx = key % gridDim;
    const gz = Math.floor(key / gridDim);
    blockedCells.push([gx, gz, flag]);
  }

  return {
    version: 1,
    mapId,
    name: cfg.name,
    subtitle: cfg.subtitle,
    cellSize,
    halfExtent,
    gridDim,
    theme: {
      skyHex: cfg.theme.skyHex,
      groundHex: cfg.theme.groundHex,
      accentHex: cfg.theme.accentHex,
      foliageHex: cfg.theme.foliageHex,
      waterHex: cfg.theme.waterHex ?? '#5cb3c9',
    },
    ambientLight: {
      tintHex: mapId === 'snow_summit' || mapId === 'paragon_realm' ? '#e0f2fe' : '#fff8eb',
      darknessAlpha: mapId === 'starter_village' ? 0.02 : 0.06,
    },
    zones,
    blockedCells,
    decals,
    props,
    gameObjects,
  };
}

export class IsoNavGrid {
  readonly mapId: MapId;
  readonly cellSize: number;
  readonly halfExtent: number;
  readonly gridDim: number;
  private readonly cells: Uint8Array;

  constructor(data: IsoMapData) {
    this.mapId = data.mapId;
    this.cellSize = data.cellSize;
    this.halfExtent = data.halfExtent;
    this.gridDim = data.gridDim;
    this.cells = new Uint8Array(this.gridDim * this.gridDim);
    for (const [gx, gz, flag] of data.blockedCells) {
      if (gx >= 0 && gx < this.gridDim && gz >= 0 && gz < this.gridDim) {
        this.cells[gz * this.gridDim + gx] = flag;
      }
    }
  }

  worldToCell(x: number, z: number): { gx: number; gz: number } {
    const gx = Math.max(
      0,
      Math.min(this.gridDim - 1, Math.floor((x + this.halfExtent) / this.cellSize)),
    );
    const gz = Math.max(
      0,
      Math.min(this.gridDim - 1, Math.floor((z + this.halfExtent) / this.cellSize)),
    );
    return { gx, gz };
  }

  cellToWorld(gx: number, gz: number): IsoWorldPoint {
    return {
      x: -this.halfExtent + (gx + 0.5) * this.cellSize,
      z: -this.halfExtent + (gz + 0.5) * this.cellSize,
    };
  }

  getCellFlag(gx: number, gz: number): number {
    if (gx < 0 || gx >= this.gridDim || gz < 0 || gz >= this.gridDim) {
      return IsoCellFlag.LOS_BLOCKED;
    }
    return this.cells[gz * this.gridDim + gx] ?? 0;
  }

  getFlag(x: number, z: number): number {
    const { gx, gz } = this.worldToCell(x, z);
    return this.getCellFlag(gx, gz);
  }

  isCellWalkable(gx: number, gz: number): boolean {
    return (this.getCellFlag(gx, gz) & IsoCellFlag.BLOCKED) === 0;
  }

  isWalkable(x: number, z: number): boolean {
    return (this.getFlag(x, z) & IsoCellFlag.BLOCKED) === 0;
  }

  hasLineOfSight(x1: number, z1: number, x2: number, z2: number): boolean {
    const c1 = this.worldToCell(x1, z1);
    const c2 = this.worldToCell(x2, z2);
    let x = c1.gx;
    let z = c1.gz;
    const dx = Math.abs(c2.gx - c1.gx);
    const dz = Math.abs(c2.gz - c1.gz);
    const sx = c1.gx < c2.gx ? 1 : -1;
    const sz = c1.gz < c2.gz ? 1 : -1;
    let err = dx - dz;

    while (true) {
      if ((this.getCellFlag(x, z) & IsoCellFlag.LOS_BLOCKED) === IsoCellFlag.LOS_BLOCKED) {
        return false;
      }
      if (x === c2.gx && z === c2.gz) break;
      const e2 = 2 * err;
      if (e2 > -dz) {
        err -= dz;
        x += sx;
      }
      if (e2 < dx) {
        err += dx;
        z += sz;
      }
    }
    return true;
  }

  findNearestWalkableCell(gx: number, gz: number, maxRadius = 10): { gx: number; gz: number } | null {
    if (this.isCellWalkable(gx, gz)) return { gx, gz };
    for (let r = 1; r <= maxRadius; r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
          const nx = gx + dx;
          const nz = gz + dz;
          if (this.isCellWalkable(nx, nz)) {
            return { gx: nx, gz: nz };
          }
        }
      }
    }
    return null;
  }

  /**
   * 8-direction Octile A* pathfinding with line-of-sight string-pulling smoothing.
   */
  findPath(
    startX: number,
    startZ: number,
    goalX: number,
    goalZ: number,
    maxExpansions = 1800,
  ): IsoWorldPoint[] {
    const clampedGoal = clampToMap(this.mapId, goalX, goalZ, 2);
    const startCellRaw = this.worldToCell(startX, startZ);
    const goalCellRaw = this.worldToCell(clampedGoal.x, clampedGoal.z);

    const startCell = this.findNearestWalkableCell(startCellRaw.gx, startCellRaw.gz, 8);
    const goalCell = this.findNearestWalkableCell(goalCellRaw.gx, goalCellRaw.gz, 10);
    if (!startCell || !goalCell) {
      return [{ x: clampedGoal.x, z: clampedGoal.z }];
    }
    if (startCell.gx === goalCell.gx && startCell.gz === goalCell.gz) {
      return [{ x: clampedGoal.x, z: clampedGoal.z }];
    }

    // Fast path: direct clear walk
    if (this.isWalkableLine(startCell.gx, startCell.gz, goalCell.gx, goalCell.gz)) {
      const targetPt =
        goalCell.gx === goalCellRaw.gx && goalCell.gz === goalCellRaw.gz
          ? isPointInsideStaticCollider(this.mapId, clampedGoal.x, clampedGoal.z)
            ? resolveMapMovement(this.mapId, startX, startZ, clampedGoal.x, clampedGoal.z)
            : clampedGoal
          : this.cellToWorld(goalCell.gx, goalCell.gz);
      return [targetPt];
    }

    const dim = this.gridDim;
    const startKey = startCell.gz * dim + startCell.gx;
    const goalKey = goalCell.gz * dim + goalCell.gx;

    const gScore = new Map<number, number>([[startKey, 0]]);
    const cameFrom = new Map<number, number>();
    const closed = new Set<number>();

    const octile = (ax: number, az: number, bx: number, bz: number) => {
      const dx = Math.abs(ax - bx);
      const dz = Math.abs(az - bz);
      return dx + dz + (Math.SQRT2 - 2) * Math.min(dx, dz);
    };

    // Binary min-heap [f, key]
    const heap: Array<[number, number]> = [[octile(startCell.gx, startCell.gz, goalCell.gx, goalCell.gz), startKey]];
    const pushHeap = (item: [number, number]) => {
      heap.push(item);
      let idx = heap.length - 1;
      while (idx > 0) {
        const p = (idx - 1) >> 1;
        if (heap[p]![0] <= heap[idx]![0]) break;
        const tmp = heap[p]!;
        heap[p] = heap[idx]!;
        heap[idx] = tmp;
        idx = p;
      }
    };
    const popHeap = (): [number, number] | undefined => {
      const top = heap[0];
      const last = heap.pop();
      if (heap.length > 0 && last) {
        heap[0] = last;
        let idx = 0;
        while (true) {
          const l = idx * 2 + 1;
          const r = l + 1;
          let smallest = idx;
          if (l < heap.length && heap[l]![0] < heap[smallest]![0]) smallest = l;
          if (r < heap.length && heap[r]![0] < heap[smallest]![0]) smallest = r;
          if (smallest === idx) break;
          const tmp = heap[idx]!;
          heap[idx] = heap[smallest]!;
          heap[smallest] = tmp;
          idx = smallest;
        }
      }
      return top;
    };

    const dirs: Array<[number, number, number]> = [
      [1, 0, 1],
      [-1, 0, 1],
      [0, 1, 1],
      [0, -1, 1],
      [1, 1, Math.SQRT2],
      [1, -1, Math.SQRT2],
      [-1, 1, Math.SQRT2],
      [-1, -1, Math.SQRT2],
    ];

    let expansions = 0;
    let bestKey = startKey;
    let bestH = octile(startCell.gx, startCell.gz, goalCell.gx, goalCell.gz);
    let found = false;

    while (heap.length > 0 && expansions < maxExpansions) {
      const entry = popHeap();
      if (!entry) break;
      const curKey = entry[1];
      if (closed.has(curKey)) continue;
      closed.add(curKey);
      expansions++;

      if (curKey === goalKey) {
        found = true;
        break;
      }

      const cx = curKey % dim;
      const cz = Math.floor(curKey / dim);
      const curG = gScore.get(curKey) ?? Infinity;

      for (const [dx, dz, cost] of dirs) {
        const nx = cx + dx;
        const nz = cz + dz;
        if (!this.isCellWalkable(nx, nz)) continue;
        // Prevent corner-cutting through diagonal obstacles
        if (dx !== 0 && dz !== 0) {
          if (!this.isCellWalkable(cx + dx, cz) || !this.isCellWalkable(cx, cz + dz)) {
            continue;
          }
        }
        const nKey = nz * dim + nx;
        if (closed.has(nKey)) continue;
        const tentativeG = curG + cost;
        if (tentativeG < (gScore.get(nKey) ?? Infinity)) {
          cameFrom.set(nKey, curKey);
          gScore.set(nKey, tentativeG);
          const h = octile(nx, nz, goalCell.gx, goalCell.gz);
          if (h < bestH) {
            bestH = h;
            bestKey = nKey;
          }
          pushHeap([tentativeG + h, nKey]);
        }
      }
    }

    const endKey = found ? goalKey : bestKey;
    if (endKey === startKey) {
      return [];
    }

    const rawCells: Array<{ gx: number; gz: number }> = [];
    let trace: number | undefined = endKey;
    while (trace !== undefined && trace !== startKey) {
      rawCells.push({ gx: trace % dim, gz: Math.floor(trace / dim) });
      trace = cameFrom.get(trace);
    }
    rawCells.reverse();

    // String-pull smoothing on cell grid
    const smoothed: IsoWorldPoint[] = [];
    let anchor = startCell;
    let i = 0;
    while (i < rawCells.length) {
      let furthest = i;
      for (let j = rawCells.length - 1; j > i; j--) {
        if (this.isWalkableLine(anchor.gx, anchor.gz, rawCells[j]!.gx, rawCells[j]!.gz)) {
          furthest = j;
          break;
        }
      }
      const chosen = rawCells[furthest]!;
      const isFinalGoal =
        found &&
        furthest === rawCells.length - 1 &&
        goalCell.gx === goalCellRaw.gx &&
        goalCell.gz === goalCellRaw.gz;
      smoothed.push(
        isFinalGoal
          ? isPointInsideStaticCollider(this.mapId, clampedGoal.x, clampedGoal.z)
            ? resolveMapMovement(this.mapId, anchor.gx * this.cellSize - this.halfExtent, anchor.gz * this.cellSize - this.halfExtent, clampedGoal.x, clampedGoal.z)
            : clampedGoal
          : this.cellToWorld(chosen.gx, chosen.gz),
      );
      anchor = chosen;
      i = furthest + 1;
    }

    return smoothed;
  }

  private isWalkableLine(gx1: number, gz1: number, gx2: number, gz2: number): boolean {
    let x = gx1;
    let z = gz1;
    const dx = Math.abs(gx2 - gx1);
    const dz = Math.abs(gz2 - gz1);
    const sx = gx1 < gx2 ? 1 : -1;
    const sz = gz1 < gz2 ? 1 : -1;
    let err = dx - dz;

    while (true) {
      if (!this.isCellWalkable(x, z)) return false;
      if (x === gx2 && z === gz2) break;
      const e2 = 2 * err;
      if (e2 > -dz) {
        err -= dz;
        x += sx;
      }
      if (e2 < dx) {
        err += dx;
        z += sz;
      }
    }
    return true;
  }
}

export function resolveIsoSafePoint(mapId: MapId, x: number, z: number): IsoWorldPoint {
  const clamped = clampToMap(mapId, x, z, 2);
  if (isInsideSafeZone(mapId, clamped.x, clamped.z)) {
    return clamped;
  }
  return clamped;
}
