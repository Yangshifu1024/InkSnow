import {
  clampToMap,
  getStarterVillageCreekCenterX,
  isInsideSafeZone,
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
  kind: 'plaza' | 'road' | 'creek' | 'bridge' | 'wetland' | 'arena_ring' | 'camp_pad';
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
    | 'oak_tree'
    | 'bamboo'
    | 'reed'
    | 'boulder'
    | 'lantern'
    | 'banner'
    | 'furnace'
    | 'stall'
    | 'dye_rack'
    | 'bridge'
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
  isOpenPavilion?: boolean;
}

const STARTER_BUILDINGS: readonly TownBuildingDef[] = [
  { assetKey: 'sv_moxue_hall', label: '墨雪堂', x: 0, z: -54, w: 26, d: 14, faceX: 0, faceZ: -36 },
  { assetKey: 'sv_bailian_forge', label: '百炼坊', x: -54, z: -2, w: 24, d: 14, faceX: -38, faceZ: -2 },
  { assetKey: 'sv_jubao_shop', label: '聚宝斋', x: 54, z: -2, w: 24, d: 14, faceX: 38, faceZ: -2 },
  { assetKey: 'sv_chunfeng_inn', label: '春风楼', x: -46, z: 44, w: 18, d: 14, faceX: -30, faceZ: 42 },
  { assetKey: 'sv_jinxiu_dye', label: '霓裳染坊', x: -46, z: -42, w: 14, d: 12, faceX: -30, faceZ: -34 },
  { assetKey: 'sv_yizhan_pavilion', label: '江湖驿站', x: 48, z: -44, w: 14, d: 12, faceX: 36, faceZ: -34 },
  {
    assetKey: 'sv_gaze_pavilion',
    label: '晴雪亭',
    x: 44,
    z: 44,
    w: 10,
    d: 10,
    faceX: 0,
    faceZ: 0,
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
      { kind: 'plaza', x: 0, z: 0, w: 68, d: 68, colorHex: '#d5ccb8', alpha: 0.92 },
      { kind: 'road', x: 0, z: 0, w: 11, d: 520, colorHex: '#c7bdab', alpha: 0.88 },
      { kind: 'road', x: 0, z: 0, w: 520, d: 11, colorHex: '#c7bdab', alpha: 0.88 },
      { kind: 'wetland', x: 0, z: 154, w: 132, d: 62, colorHex: '#63945f', alpha: 0.45 },
      { kind: 'wetland', x: 169, z: 0, w: 56, d: 140, colorHex: '#63945f', alpha: 0.45 },
      { kind: 'wetland', x: -163, z: 0, w: 66, d: 140, colorHex: '#63945f', alpha: 0.45 },
    );

    const creekPts: Array<{ x: number; z: number }> = [];
    for (let z = -316; z <= 316; z += 8) {
      creekPts.push({ x: getStarterVillageCreekCenterX(z), z });
    }
    decals.push({
      kind: 'creek',
      x: 128,
      z: 0,
      w: 10,
      d: 632,
      colorHex: cfg.theme.waterHex ?? '#5cb3c9',
      alpha: 0.9,
      points: creekPts,
    });

    for (const bz of [-140, 0, 140]) {
      const bx = getStarterVillageCreekCenterX(bz);
      decals.push({
        kind: 'bridge',
        x: bx,
        z: bz,
        w: 17,
        d: 9,
        colorHex: '#9c6e44',
        alpha: 0.98,
      });
    }

    // Mark creek cells blocked + water except on the 3 wooden bridges
    for (let gz = 0; gz < gridDim; gz++) {
      const wz = -halfExtent + (gz + 0.5) * cellSize;
      const creekX = getStarterVillageCreekCenterX(wz);
      const nearBridge =
        Math.abs(wz + 140) <= 4.5 || Math.abs(wz) <= 4.5 || Math.abs(wz - 140) <= 4.5;
      if (nearBridge) continue;
      for (let gx = 0; gx < gridDim; gx++) {
        const wx = -halfExtent + (gx + 0.5) * cellSize;
        if (Math.abs(wx - creekX) <= 4.4) {
          cellMap.set(gz * gridDim + gx, IsoCellFlag.BLOCKED | IsoCellFlag.WATER);
        }
      }
    }

    // 7 main town buildings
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
        isOpenPavilion: b.isOpenPavilion,
        lightHex: b.assetKey === 'sv_bailian_forge' ? '#fb923c' : '#fde68a',
      });
      if (!b.isOpenPavilion) {
        stampBoxBlocked(
          cellMap,
          gridDim,
          halfExtent,
          cellSize,
          b.x,
          b.z,
          Math.max(2, b.w * 0.42),
          Math.max(2, b.d * 0.4),
          IsoCellFlag.LOS_BLOCKED,
          yaw,
        );
      }
    }

    // 4 town gates with gate pillars blocked on sides and road archway open
    const gates: Array<{ id: string; key: string; x: number; z: number; yaw: number; pillarSide: 'x' | 'z' }> = [
      { id: 'gate_north', key: 'sv_town_gate_n', x: 0, z: -96, yaw: 0, pillarSide: 'x' },
      { id: 'gate_south', key: 'sv_town_gate_s', x: 0, z: 96, yaw: Math.PI, pillarSide: 'x' },
      { id: 'gate_west', key: 'sv_town_gate_w', x: -96, z: 0, yaw: -Math.PI / 2, pillarSide: 'z' },
      { id: 'gate_east', key: 'sv_town_gate_e', x: 96, z: 0, yaw: Math.PI / 2, pillarSide: 'z' },
    ];
    for (const g of gates) {
      props.push({
        id: g.id,
        kind: 'gate',
        assetKey: g.key,
        x: g.x,
        z: g.z,
        w: 18,
        d: 8,
        label: '青墨城门',
        rotationYaw: g.yaw,
      });
      if (g.pillarSide === 'x') {
        stampBoxBlocked(cellMap, gridDim, halfExtent, cellSize, g.x - 8, g.z, 2.2, 2.5, IsoCellFlag.LOS_BLOCKED);
        stampBoxBlocked(cellMap, gridDim, halfExtent, cellSize, g.x + 8, g.z, 2.2, 2.5, IsoCellFlag.LOS_BLOCKED);
      } else {
        stampBoxBlocked(cellMap, gridDim, halfExtent, cellSize, g.x, g.z - 8, 2.5, 2.2, IsoCellFlag.LOS_BLOCKED);
        stampBoxBlocked(cellMap, gridDim, halfExtent, cellSize, g.x, g.z + 8, 2.5, 2.2, IsoCellFlag.LOS_BLOCKED);
      }
    }

    // 4.5 Starter village 2D landmarks (bridges, forge furnaces, market stalls, dye racks)
    for (const bz of [-140, 0, 140]) {
      props.push({
        id: `bridge_prop_${bz}`,
        kind: 'bridge',
        assetKey: 'sv_wood_bridge',
        x: getStarterVillageCreekCenterX(bz),
        z: bz,
        w: 16,
        d: 9,
      });
    }
    const landmarkPlacements: Array<{
      id: string;
      kind: 'furnace' | 'stall' | 'dye_rack';
      assetKey: string;
      x: number;
      z: number;
      w: number;
      d: number;
    }> = [
      { id: 'sv_furnace_n', kind: 'furnace', assetKey: 'sv_forge_furnace', x: -38, z: -10, w: 4, d: 4 },
      { id: 'sv_furnace_s', kind: 'furnace', assetKey: 'sv_forge_furnace', x: -38, z: 6, w: 4, d: 4 },
      { id: 'sv_stall_s', kind: 'stall', assetKey: 'sv_market_stall', x: 36, z: 14, w: 6, d: 5 },
      { id: 'sv_stall_n', kind: 'stall', assetKey: 'sv_market_stall', x: 36, z: -16, w: 6, d: 5 },
      { id: 'sv_dye_rack_e', kind: 'dye_rack', assetKey: 'sv_dye_rack', x: -34, z: -34, w: 5, d: 4 },
      { id: 'sv_dye_rack_w', kind: 'dye_rack', assetKey: 'sv_dye_rack', x: -56, z: -30, w: 5, d: 4 },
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

    // Stone lanterns along main roads & safe square
    const lanternCoords: Array<[number, number]> = [
      [-18, -18], [18, -18], [-18, 18], [18, 18],
      [-8, -74], [8, -74], [-8, 74], [8, 74],
      [-74, -8], [-74, 8], [74, -8], [74, 8],
    ];
    lanternCoords.forEach(([lx, lz], i) => {
      props.push({
        id: `lantern_${i}`,
        kind: 'lantern',
        assetKey: 'prop_stone_lantern',
        x: lx,
        z: lz,
        w: 2,
        d: 2,
        lightHex: '#ffd166',
      });
    });

    // Peach trees inside town & outer biome groves (avoiding roads, buildings, creek, NPCs)
    const rand = makePrng(hashSeed('starter_village_foliage_v1'));
    const townPeach: Array<[number, number]> = [
      [-24, -24], [24, -24], [-24, 24], [24, 24],
      [-26, -72], [26, -72], [-76, -42], [76, -42],
      [-76, 42], [76, 42], [-46, 76], [46, 76],
    ];
    townPeach.forEach(([tx, tz], i) => {
      props.push({
        id: `town_peach_${i}`,
        kind: 'peach_tree',
        assetKey: 'prop_peach_tree',
        x: tx,
        z: tz,
        w: 4.5,
        d: 4.5,
        scale: 0.95 + rand() * 0.2,
      });
    });

    for (let i = 0; i < 120; i++) {
      const tx = Math.round((rand() * 2 - 1) * (halfExtent - 20));
      const tz = Math.round((rand() * 2 - 1) * (halfExtent - 20));
      if (Math.hypot(tx, tz) < 118) continue;
      if (Math.abs(tx) < 12 || Math.abs(tz) < 12) continue;
      if (Math.abs(tx - getStarterVillageCreekCenterX(tz)) < 14) continue;
      if (!isClearOfPoints(tx, tz, npcs, 8)) continue;
      const kind: IsoPropSpec['kind'] =
        tx < -150 || tz < -200
          ? 'pine_tree'
          : tz < -115
            ? 'maple_tree'
            : rand() < 0.4
              ? 'peach_tree'
              : 'oak_tree';
      props.push({
        id: `wild_tree_${i}`,
        kind,
        assetKey: `prop_${kind}`,
        x: tx,
        z: tz,
        w: 4.8,
        d: 4.8,
        scale: 0.9 + rand() * 0.3,
      });
      stampBoxBlocked(cellMap, gridDim, halfExtent, cellSize, tx, tz, 1.0, 1.0, IsoCellFlag.BLOCKED);
    }

    gameObjects.push({
      id: 'sv_waypoint',
      kind: 'waypoint',
      name: '青墨驿碑',
      x: 32,
      z: -30,
    });
    zones.push(
      { id: 'sv_south_wetland', name: '南门清莲湿地 · Lv.1 蛤蟆', x: 0, z: 154, radius: 46, isSafe: false, tintHex: '#5fa35b' },
      { id: 'sv_east_fox', name: '赤狐红枫坡 · Lv.4 狐狸', x: 190, z: -100, radius: 52, isSafe: false, tintHex: '#d95d39' },
      { id: 'sv_west_pine', name: '苍松古林 · Lv.8 灰狼', x: -235, z: 0, radius: 58, isSafe: false, tintHex: '#64748b' },
      { id: 'sv_nw_bull', name: '荒坡石坪 · Lv.10 狂牛首领', x: -225, z: -225, radius: 55, isSafe: false, tintHex: '#ef4444' },
    );
  } else {
    // Generic data-driven outdoor / camp layout (including taoxi_road and 03-10 extended maps)
    const sx = cfg.safeZone.x;
    const sz = cfg.safeZone.z;
    decals.push(
      { kind: 'camp_pad', x: sx, z: sz, w: cfg.safeZone.radius * 1.6, d: cfg.safeZone.radius * 1.6, colorHex: '#d4c8b2', alpha: 0.85 },
      { kind: 'road', x: sx, z: 0, w: 9, d: halfExtent * 1.85, colorHex: '#c6b497', alpha: 0.78 },
      { kind: 'road', x: 0, z: sz, w: halfExtent * 1.85, d: 9, colorHex: '#c6b497', alpha: 0.78 },
    );

    if (mapId === 'taoxi_road') {
      decals.push(
        { kind: 'creek', x: -165, z: 0, w: 9, d: 460, colorHex: cfg.theme.waterHex ?? '#5cb3c9', alpha: 0.85 },
        { kind: 'bridge', x: -165, z: 0, w: 16, d: 10, colorHex: '#9c6e44', alpha: 0.96 },
      );
      zones.push(
        { id: 'tx_nw_stronghold', name: '青峰寨前哨 · Lv.20 三当家', x: -185, z: -185, radius: 42, isSafe: false, tintHex: '#f43f5e' },
        { id: 'tx_ne_stronghold', name: '青峰聚义坪 · Lv.20 三当家', x: 185, z: -185, radius: 42, isSafe: false, tintHex: '#f43f5e' },
      );
    }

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
    const treeKind: IsoPropSpec['kind'] =
      mapId === 'taoxi_road'
        ? 'peach_tree'
        : mapId === 'redmaple_valley'
          ? 'maple_tree'
          : mapId === 'bamboo_mist'
            ? 'bamboo'
            : mapId === 'snowlisten_pass' || mapId === 'snow_summit' || mapId === 'paragon_realm'
              ? 'pine_tree'
              : 'oak_tree';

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

    gameObjects.push({
      id: `${mapId}_waypoint`,
      kind: 'waypoint',
      name: `${cfg.name.split('·')[0].trim()}驿碑`,
      x: sx + 8,
      z: sz - 14,
    });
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
          ? clampedGoal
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
      smoothed.push(isFinalGoal ? clampedGoal : this.cellToWorld(chosen.gx, chosen.gz));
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
