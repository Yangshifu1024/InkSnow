import { WORLD_MAPS } from './constants/maps.js';
import { TILED_MAP_COLLIDERS, TILED_MAP_RIVER_SPECS } from './generated/tiledMaps.js';
import type { MapId } from './types.js';

export interface Vec2 {
  x: number;
  z: number;
}

export interface CircleObstacle {
  x: number;
  z: number;
  radius: number;
}

export interface BoxObstacle {
  x: number;
  z: number;
  halfX: number;
  halfZ: number;
}

export type MapStaticCollider =
  | {
      kind: 'box';
      id: string;
      minX: number;
      maxX: number;
      minZ: number;
      maxZ: number;
    }
  | {
      kind: 'circle';
      id: string;
      x: number;
      z: number;
      radius: number;
    };

/**
 * 青墨镇全部建筑、四门柱础与南大道月亮门的精确接地碰撞体积（前后端与寻路网格共享单一真值）。
 * 数值均基于 2.5D 等距建筑 PNG 贴图石基轮廓与锚点反算标定。
 */
export const STARTER_VILLAGE_BUILDING_COLLIDERS: readonly MapStaticCollider[] = [
  // 7 座主城建筑石基（与 starter_village_map_2to1.png 六大院落 1:1 像素标定）
  { kind: 'box', id: 'sv_moxue_hall', minX: -74.5, maxX: -53.5, minZ: -118.0, maxZ: -102.0 },
  { kind: 'box', id: 'sv_bailian_forge', minX: -114.0, maxX: -98.0, minZ: 60.0, maxZ: 76.0 },
  { kind: 'box', id: 'sv_jubao_shop', minX: 45.5, maxX: 62.5, minZ: -64.0, maxZ: -48.0 },
  { kind: 'box', id: 'sv_chunfeng_inn', minX: 19.5, maxX: 36.5, minZ: 88.0, maxZ: 104.0 },
  { kind: 'box', id: 'sv_jinxiu_dye', minX: -125.0, maxX: -111.0, minZ: -65.0, maxZ: -51.0 },
  { kind: 'circle', id: 'sv_yizhan_pavilion', x: 76, z: -140, radius: 6.8 },
  { kind: 'circle', id: 'sv_gaze_pavilion', x: 88, z: 78, radius: 5.2 },
  // 4 座城门左右翼墙与门墩（[-9.5,-2.4] 与 [2.4,9.5] 衔接八角围墙 ±8.4，中央 [-2.4,2.4] 拱门洞畅通）
  { kind: 'box', id: 'gate_north_l', minX: -9.5, maxX: -2.4, minZ: -175.6, maxZ: -172.4 },
  { kind: 'box', id: 'gate_north_r', minX: 2.4, maxX: 9.5, minZ: -175.6, maxZ: -172.4 },
  { kind: 'box', id: 'gate_south_l', minX: -9.5, maxX: -2.4, minZ: 172.4, maxZ: 175.6 },
  { kind: 'box', id: 'gate_south_r', minX: 2.4, maxX: 9.5, minZ: 172.4, maxZ: 175.6 },
  { kind: 'box', id: 'gate_west_n', minX: -175.6, maxX: -172.4, minZ: -9.5, maxZ: -2.4 },
  { kind: 'box', id: 'gate_west_s', minX: -175.6, maxX: -172.4, minZ: 2.4, maxZ: 9.5 },
  { kind: 'box', id: 'gate_east_n', minX: 172.4, maxX: 175.6, minZ: -9.5, maxZ: -2.4 },
  { kind: 'box', id: 'gate_east_s', minX: 172.4, maxX: 175.6, minZ: 2.4, maxZ: 9.5 },
  // 东北驿站庭院月亮门左右实墙（中央 (60, -90) 拱门洞畅通）
  { kind: 'box', id: 'moon_gate_l', minX: 53.5, maxX: 58.3, minZ: -91.0, maxZ: -89.0 },
  { kind: 'box', id: 'moon_gate_r', minX: 61.7, maxX: 66.5, minZ: -91.0, maxZ: -89.0 },
  // 两处手绘浅水池塘（南荷塘与西芦苇塘）
  { kind: 'circle', id: 'pond_south_lotus', x: 115, z: 281, radius: 22 },
  { kind: 'circle', id: 'pond_west_reed', x: -253, z: 108, radius: 24 },
  // 城外西北荒坡与东北乱石坪外缘峭壁（内部平坪与石阶畅通）
  { kind: 'circle', id: 'cliff_nw_summit', x: -296, z: -294, radius: 12 },
  { kind: 'circle', id: 'cliff_nw_west', x: -298, z: -242, radius: 10 },
  { kind: 'circle', id: 'cliff_nw_north', x: -242, z: -298, radius: 10 },
  { kind: 'circle', id: 'plateau_ne_main', x: 294, z: -292, radius: 12 },
  { kind: 'circle', id: 'plateau_ne_west', x: 246, z: -298, radius: 10 },
  { kind: 'circle', id: 'plateau_ne_east', x: 298, z: -242, radius: 10 },
  { kind: 'circle', id: 'peak_west_north', x: -304, z: -142, radius: 11 },
];

export const STARTER_VILLAGE_WALL_HALF = 174;
export const STARTER_VILLAGE_WALL_CHAMFER = 75;
export const STARTER_VILLAGE_WALL_STRAIGHT_END = 99; // 174 - 75
export const STARTER_VILLAGE_WALL_DIAG = 273; // 174 * 2 - 75 (|x| + |z| = 273)
export const STARTER_VILLAGE_WALL_GATE_HALF = 8.4;
export const STARTER_VILLAGE_WALL_THICKNESS_HALF = 1.4;

export const STARTER_VILLAGE_BRIDGE_ZS = [-166, -10, 174] as const;
export const STARTER_VILLAGE_BRIDGE_DECK_HALF_Z = 2.6;
export const STARTER_VILLAGE_BRIDGE_RAIL_OUTER_Z = 4.8;
export const STARTER_VILLAGE_BRIDGE_HALF_X = 10.5;

/**
 * 青墨镇轴对齐切角八边形围墙有符号距离函数（负值在城内，正值在城外，0 为墙中线）。
 */
export function getStarterVillageWallSignedDist(x: number, z: number): number {
  const ax = Math.abs(x);
  const az = Math.abs(z);
  const dBox = Math.max(ax, az) - STARTER_VILLAGE_WALL_HALF;
  const dDiag = (ax + az - STARTER_VILLAGE_WALL_DIAG) * Math.SQRT1_2;
  return Math.max(dBox, dDiag);
}

export interface TaoxiBridgeSpec {
  id: string;
  x: number;
  z: number;
  axis: 'ew' | 'ns';
  halfAlong: number;
  deckHalfAcross: number;
  railOuterAcross: number;
  assetKey: 'tx_wood_bridge_ew' | 'tx_wood_bridge_ns';
}

export interface TaoxiStrongholdSpec {
  id: 'nw' | 'ne';
  cx: number;
  cz: number;
  half: number;
  gateGapHalf: number;
}

/**
 * 与手绘舆图 taoxi_road_map.png 1:1 对齐的 3 座原木拱桥（北桥/中桥跨 X 轴，南桥跨 Z 轴）。
 */
export const TAOXI_BRIDGES: readonly TaoxiBridgeSpec[] = [
  { id: 'tx_bridge_n', x: -154, z: -4, axis: 'ew', halfAlong: 8.6, deckHalfAcross: 2.3, railOuterAcross: 4.2, assetKey: 'tx_wood_bridge_ew' },
  { id: 'tx_bridge_m', x: -152, z: 118, axis: 'ew', halfAlong: 8.6, deckHalfAcross: 2.3, railOuterAcross: 4.2, assetKey: 'tx_wood_bridge_ew' },
  { id: 'tx_bridge_s', x: -16, z: 158, axis: 'ns', halfAlong: 8.6, deckHalfAcross: 2.3, railOuterAcross: 4.2, assetKey: 'tx_wood_bridge_ns' },
];

/**
 * 桃溪古道双青峰山寨四面闭合木栅围墙参数（完全包住 tx_boss_nw / tx_boss_ne 刷新区）。
 */
export const TAOXI_STRONGHOLDS: readonly TaoxiStrongholdSpec[] = [
  { id: 'nw', cx: -185, cz: -185, half: 32, gateGapHalf: 3.4 },
  { id: 'ne', cx: 185, cz: -185, half: 32, gateGapHalf: 3.4 },
];

export const TAOXI_CREEK_HALF_WIDTH = 4.6;

const TAOXI_CREEK_CONTROL_POINTS: ReadonlyArray<{ x: number; z: number }> = [
  { x: -238, z: -92 },
  { x: -192, z: -80 },
  { x: -158, z: -46 },
  { x: -154, z: -4 },
  { x: -166, z: 56 },
  { x: -152, z: 118 },
  { x: -108, z: 152 },
  { x: -54, z: 156 },
  { x: -16, z: 158 },
  { x: 26, z: 182 },
  { x: 68, z: 224 },
  { x: 84, z: 244 },
];

let cachedTaoxiPolyline: Array<{ x: number; z: number }> | null = null;

function sampleCatmullRomPolyline(
  pts: ReadonlyArray<{ x: number; z: number }>,
  stepMeters = 6,
): Array<{ x: number; z: number }> {
  const out: Array<{ x: number; z: number }> = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)]!;
    const p1 = pts[i]!;
    const p2 = pts[i + 1]!;
    const p3 = pts[Math.min(pts.length - 1, i + 2)]!;
    const segLen = Math.hypot(p2.x - p1.x, p2.z - p1.z);
    const steps = Math.max(4, Math.ceil(segLen / stepMeters));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const t2 = t * t;
      const t3 = t2 * t;
      out.push({
        x: Number(
          (
            0.5 *
            (2 * p1.x +
              (-p0.x + p2.x) * t +
              (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
              (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3)
          ).toFixed(2),
        ),
        z: Number(
          (
            0.5 *
            (2 * p1.z +
              (-p0.z + p2.z) * t +
              (2 * p0.z - 5 * p1.z + 4 * p2.z - p3.z) * t2 +
              (-p0.z + 3 * p1.z - 3 * p2.z + p3.z) * t3)
          ).toFixed(2),
        ),
      });
    }
  }
  const last = pts[pts.length - 1]!;
  out.push({ x: last.x, z: last.z });
  return out;
}

export function getTaoxiCreekPolyline(): ReadonlyArray<{ x: number; z: number }> {
  if (!cachedTaoxiPolyline) {
    cachedTaoxiPolyline = sampleCatmullRomPolyline(TAOXI_CREEK_CONTROL_POINTS, 6);
  }
  return cachedTaoxiPolyline;
}

/**
 * 查询任意世界点到桃溪曲流中心线的最近点、法向与水体距离（前后端共享单一真值）。
 */
export function getTaoxiCreekNearest(
  x: number,
  z: number,
): { cx: number; cz: number; nx: number; nz: number; dist: number; inWater: boolean } {
  const poly = getTaoxiCreekPolyline();
  let bestDistSq = Infinity;
  let bestCx = poly[0]!.x;
  let bestCz = poly[0]!.z;
  let bestNx = 1;
  let bestNz = 0;
  for (let i = 0; i < poly.length - 1; i++) {
    const a = poly[i]!;
    const b = poly[i + 1]!;
    const vx = b.x - a.x;
    const vz = b.z - a.z;
    const lenSq = vx * vx + vz * vz || 1;
    const t = Math.max(0, Math.min(1, ((x - a.x) * vx + (z - a.z) * vz) / lenSq));
    const cx = a.x + vx * t;
    const cz = a.z + vz * t;
    const dx = x - cx;
    const dz = z - cz;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestCx = cx;
      bestCz = cz;
      const segLen = Math.sqrt(lenSq);
      bestNx = -vz / segLen;
      bestNz = vx / segLen;
    }
  }
  const dist = Math.sqrt(bestDistSq);
  return { cx: bestCx, cz: bestCz, nx: bestNx, nz: bestNz, dist, inWater: dist <= TAOXI_CREEK_HALF_WIDTH };
}

function buildTaoxiStrongholdWallColliders(): MapStaticCollider[] {
  const out: MapStaticCollider[] = [];
  const thickHalf = 1.1;
  for (const sh of TAOXI_STRONGHOLDS) {
    const minX = sh.cx - sh.half;
    const maxX = sh.cx + sh.half;
    const minZ = sh.cz - sh.half;
    const maxZ = sh.cz + sh.half;
    // 北墙 / 西墙 / 东墙
    out.push(
      { kind: 'box', id: `tx_${sh.id}_wall_n`, minX: minX - thickHalf, maxX: maxX + thickHalf, minZ: minZ - thickHalf, maxZ: minZ + thickHalf },
      { kind: 'box', id: `tx_${sh.id}_wall_w`, minX: minX - thickHalf, maxX: minX + thickHalf, minZ: minZ - thickHalf, maxZ: maxZ + thickHalf },
      { kind: 'box', id: `tx_${sh.id}_wall_e`, minX: maxX - thickHalf, maxX: maxX + thickHalf, minZ: minZ - thickHalf, maxZ: maxZ + thickHalf },
      // 南墙（在寨门处留出 [-gateGapHalf, +gateGapHalf] 畅通通道）
      { kind: 'box', id: `tx_${sh.id}_wall_sl`, minX: minX - thickHalf, maxX: sh.cx - sh.gateGapHalf, minZ: maxZ - thickHalf, maxZ: maxZ + thickHalf },
      { kind: 'box', id: `tx_${sh.id}_wall_sr`, minX: sh.cx + sh.gateGapHalf, maxX: maxX + thickHalf, minZ: maxZ - thickHalf, maxZ: maxZ + thickHalf },
    );
  }
  return out;
}

/**
 * 桃溪古道全部营地建筑、双寨闭合木栅围墙、哨塔、营房、聚义堂与嵌入式青绿岩峰碰撞体积（前后端与寻路网格共享单一真值）。
 */
export const TAOXI_ROAD_STATIC_COLLIDERS: readonly MapStaticCollider[] = [
  // 中心「桃溪驿」方形石板营地建筑（严格避开 5 位 NPC 与中央出生点 (0, 4)）
  { kind: 'box', id: 'tx_tea_pavilion', minX: -23.0, maxX: -13.0, minZ: -22.5, maxZ: -13.5 },
  { kind: 'box', id: 'tx_camp_tent_w', minX: -25.5, maxX: -18.5, minZ: 2.5, maxZ: 9.5 },
  { kind: 'box', id: 'tx_camp_tent_e', minX: 4.5, maxX: 11.5, minZ: -25.5, maxZ: -18.5 },
  // 双青峰山寨四面闭合木栅围墙
  ...buildTaoxiStrongholdWallColliders(),
  // 西北青峰寨前哨 (-185, -185) 内部建筑
  { kind: 'box', id: 'tx_nw_tower_l', minX: -213.0, maxX: -207.0, minZ: -163.0, maxZ: -157.0 },
  { kind: 'box', id: 'tx_nw_tower_r', minX: -165.0, maxX: -159.0, minZ: -163.0, maxZ: -157.0 },
  { kind: 'box', id: 'tx_nw_hut', minX: -173.5, maxX: -162.5, minZ: -204.5, maxZ: -195.5 },
  // 东北青峰聚义坪 (185, -185) 内部建筑
  { kind: 'box', id: 'tx_ne_tower_l', minX: 157.0, maxX: 163.0, minZ: -163.0, maxZ: -157.0 },
  { kind: 'box', id: 'tx_ne_tower_r', minX: 205.0, maxX: 211.0, minZ: -163.0, maxZ: -157.0 },
  { kind: 'box', id: 'tx_ne_bandit_hall', minX: 177.5, maxX: 192.5, minZ: -207.0, maxZ: -197.0 },
  { kind: 'box', id: 'tx_ne_hut', minX: 199.0, maxX: 209.0, minZ: -184.5, maxZ: -175.5 },
  // 西岸与北谷嵌入式青绿岩峰（避开全部主路、桥口与刷怪中心）
  { kind: 'circle', id: 'tx_peak_w_north', x: -206, z: -112, radius: 11 },
  { kind: 'circle', id: 'tx_peak_w_mid', x: -208, z: 54, radius: 11 },
  { kind: 'circle', id: 'tx_peak_w_south', x: -184, z: 184, radius: 10 },
  { kind: 'circle', id: 'tx_peak_valley_e', x: 118, z: -156, radius: 11 },
  { kind: 'circle', id: 'tx_peak_se_outer', x: 196, z: -72, radius: 10.5 },
];

const EMPTY_COLLIDERS: readonly MapStaticCollider[] = [];

export interface RiverBridgeSpec {
  id: string;
  x: number;
  z: number;
  axis: 'ew' | 'ns';
  halfAlong: number;
  deckHalfAcross: number;
  railOuterAcross: number;
  assetKey: string;
}

export interface RiverChannelSpec {
  controlPoints: ReadonlyArray<Vec2>;
  halfWidth: number;
  bridges: readonly RiverBridgeSpec[];
  colorHex?: string;
}

export function getPolylineNearest(
  pts: ReadonlyArray<Vec2>,
  x: number,
  z: number,
  halfWidth: number,
): { cx: number; cz: number; nx: number; nz: number; dist: number; inWater: boolean } {
  let bestDistSq = Infinity;
  let bestCx = pts[0]?.x ?? x;
  let bestCz = pts[0]?.z ?? z;
  let bestNx = 1;
  let bestNz = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const vx = b.x - a.x;
    const vz = b.z - a.z;
    const lenSq = vx * vx + vz * vz;
    if (lenSq < 1e-6) continue;
    const t = Math.max(0, Math.min(1, ((x - a.x) * vx + (z - a.z) * vz) / lenSq));
    const cx = a.x + vx * t;
    const cz = a.z + vz * t;
    const dx = x - cx;
    const dz = z - cz;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestCx = cx;
      bestCz = cz;
      const segLen = Math.sqrt(lenSq);
      bestNx = -vz / segLen;
      bestNz = vx / segLen;
    }
  }
  const dist = Math.sqrt(bestDistSq);
  return { cx: bestCx, cz: bestCz, nx: bestNx, nz: bestNz, dist, inWater: dist <= halfWidth };
}

function resolveRiverChannelMovement(
  prevX: number,
  prevZ: number,
  x: number,
  z: number,
  polyline: ReadonlyArray<Vec2>,
  halfWidth: number,
  bridges: readonly RiverBridgeSpec[],
  entityRadius: number,
): { x: number; z: number } {
  let onBridgeDeck = false;
  for (const br of bridges) {
    const isEW = br.axis === 'ew';
    const along = isEW ? x - br.x : z - br.z;
    const across = isEW ? z - br.z : x - br.x;
    const prevAlong = isEW ? prevX - br.x : prevZ - br.z;
    const prevAcross = isEW ? prevZ - br.z : prevX - br.x;
    if (Math.abs(along) > br.halfAlong + 1.5 && Math.abs(prevAlong) > br.halfAlong + 1.5) {
      continue;
    }
    if (Math.abs(across) > 10 && Math.abs(prevAcross) > 10) {
      continue;
    }
    const deckLimit = br.deckHalfAcross - Math.min(0.4, entityRadius * 0.5);
    const prevOnDeck =
      Math.abs(prevAlong) < br.halfAlong &&
      Math.abs(prevAcross) <= br.deckHalfAcross + 0.35;
    const enteringDeck =
      !prevOnDeck &&
      Math.abs(prevAlong) >= br.halfAlong - 1.4 &&
      Math.abs(across) <= deckLimit &&
      Math.abs(along) <= br.halfAlong + 1.0;

    if (prevOnDeck || enteringDeck) {
      onBridgeDeck = true;
      if (Math.abs(along) < br.halfAlong - 0.6) {
        const clampedAcross = Math.max(-deckLimit, Math.min(deckLimit, across));
        if (isEW) z = br.z + clampedAcross;
        else x = br.x + clampedAcross;
      }
      break;
    } else {
      const railOuter = br.railOuterAcross + entityRadius;
      if (Math.abs(along) < br.halfAlong - 0.8 && Math.abs(across) < railOuter) {
        const pushedAcross = prevAcross < 0 ? -railOuter : railOuter;
        if (isEW) z = br.z + pushedAcross;
        else x = br.x + pushedAcross;
      }
    }
  }
  if (!onBridgeDeck) {
    const cur = getPolylineNearest(polyline, x, z, halfWidth);
    const prev = getPolylineNearest(polyline, prevX, prevZ, halfWidth);
    const waterLimit = halfWidth + entityRadius + 0.35;
    const prevDot = (prevX - prev.cx) * prev.nx + (prevZ - prev.cz) * prev.nz;
    const curDot = (x - cur.cx) * cur.nx + (z - cur.cz) * cur.nz;
    const sideSign = prevDot >= 0 ? 1 : -1;
    const crossed =
      prevDot * curDot < 0 &&
      Math.hypot(x - prevX, z - prevZ) < 28 &&
      prev.dist < 24 &&
      cur.dist < 24;
    if (cur.dist < waterLimit || crossed) {
      x = cur.cx + cur.nx * sideSign * waterLimit;
      z = cur.cz + cur.nz * sideSign * waterLimit;
    }
  }
  return { x, z };
}

// ===== 03 翠松林海（A 类，中心松风营 (0,0) + 东南松溪两桥 + 双首领台）=====
export const CUISONG_FOREST_RIVER: RiverChannelSpec = {
  halfWidth: 4.5,
  colorHex: '#5ca9b8',
  controlPoints: [
    { x: 242, z: 10 },
    { x: 196, z: 22 },
    { x: 152, z: 42 },
    { x: 122, z: 66 },
    { x: 108, z: 102 },
    { x: 76, z: 132 },
    { x: 38, z: 152 },
    { x: 18, z: 192 },
    { x: 10, z: 242 },
  ],
  bridges: [
    { id: 'cs_bridge_e', x: 112, z: 86, axis: 'ew', halfAlong: 8.6, deckHalfAcross: 2.3, railOuterAcross: 4.1, assetKey: 'cs_log_bridge_ew' },
    { id: 'cs_bridge_s', x: 26, z: 174, axis: 'ns', halfAlong: 8.6, deckHalfAcross: 2.3, railOuterAcross: 4.1, assetKey: 'cs_log_bridge_ns' },
  ],
};

const cachedMapPolylines = new Map<string, Array<Vec2>>();
export function getMapRiverPolyline(mapId: MapId): ReadonlyArray<Vec2> | null {
  const spec = getMapRiverSpec(mapId);
  if (!spec) return null;
  let poly = cachedMapPolylines.get(mapId);
  if (!poly) {
    poly = sampleCatmullRomPolyline(spec.controlPoints, 6);
    cachedMapPolylines.set(mapId, poly);
  }
  return poly;
}

// ===== 04 红枫剑谷（B 类，南麓营地 (0,195) + 东西枫溪双桥 + 北端东西双剑台）=====
export const REDMAPLE_VALLEY_RIVER: RiverChannelSpec = {
  halfWidth: 4.5,
  colorHex: '#639ca8',
  controlPoints: [
    { x: -242, z: 98 },
    { x: -165, z: 102 },
    { x: -85, z: 112 },
    { x: 0, z: 114 },
    { x: 88, z: 106 },
    { x: 165, z: 96 },
    { x: 242, z: 92 },
  ],
  bridges: [
    { id: 'rm_bridge_w', x: -70, z: 112, axis: 'ns', halfAlong: 8.8, deckHalfAcross: 2.5, railOuterAcross: 4.2, assetKey: 'rm_stone_bridge_ns' },
    { id: 'rm_bridge_c', x: 0, z: 114, axis: 'ns', halfAlong: 8.8, deckHalfAcross: 3.0, railOuterAcross: 4.6, assetKey: 'rm_stone_bridge_ns' },
    { id: 'rm_bridge_e', x: 74, z: 108, axis: 'ns', halfAlong: 8.8, deckHalfAcross: 2.5, railOuterAcross: 4.2, assetKey: 'rm_stone_bridge_ns' },
  ],
};

export const REDMAPLE_VALLEY_STATIC_COLLIDERS: readonly MapStaticCollider[] = [
  // 南麓营地 (0, 195) 建筑（避开 5 位 NPC: (0,179),(14,191),(-14,191),(-12,207),(12,207) 与出生点 (0,198)）
  { kind: 'box', id: 'rm_gate_l', minX: -12.0, maxX: -6.0, minZ: 215.5, maxZ: 219.5 },
  { kind: 'box', id: 'rm_gate_r', minX: 6.0, maxX: 12.0, minZ: 215.5, maxZ: 219.5 },
  { kind: 'box', id: 'rm_maple_pavilion', minX: -24.5, maxX: -14.5, minZ: 205.5, maxZ: 214.5 },
  { kind: 'box', id: 'rm_forge_furnace', minX: -24.0, maxX: -18.0, minZ: 185.0, maxZ: 191.0 },
  { kind: 'box', id: 'rm_merchant_tent', minX: 18.0, maxX: 25.0, minZ: 186.0, maxZ: 193.0 },
  // 试剑石碑（东西演武坡与双剑台外沿）
  { kind: 'circle', id: 'rm_stele_nw', x: -155, z: -214, radius: 2.4 },
  { kind: 'circle', id: 'rm_stele_ne', x: 155, z: -214, radius: 2.4 },
  { kind: 'circle', id: 'rm_stele_w', x: -112, z: 12, radius: 2.2 },
  { kind: 'circle', id: 'rm_stele_e', x: 112, z: 12, radius: 2.2 },
];

// ===== 05 飞瀑栈道（B 类，南麓营地 (0,195) + 中峡急流三吊桥 + 北端银练东西双瀑）=====
export const WATERFALL_PLANK_RIVER: RiverChannelSpec = {
  halfWidth: 4.8,
  colorHex: '#47b8c9',
  controlPoints: [
    { x: -155, z: -236 },
    { x: -115, z: -175 },
    { x: -58, z: -116 },
    { x: -12, z: -56 },
    { x: 0, z: 8 },
    { x: -8, z: 84 },
    { x: -46, z: 132 },
    { x: -96, z: 158 },
    { x: -170, z: 162 },
    { x: -242, z: 168 },
  ],
  bridges: [
    { id: 'wf_bridge_mid', x: 0, z: 8, axis: 'ew', halfAlong: 8.8, deckHalfAcross: 2.5, railOuterAcross: 4.2, assetKey: 'wf_plank_bridge_ew' },
    { id: 'wf_bridge_s_w', x: -88, z: 154, axis: 'ns', halfAlong: 8.8, deckHalfAcross: 2.5, railOuterAcross: 4.2, assetKey: 'wf_plank_bridge_ns' },
    { id: 'wf_bridge_n_w', x: -64, z: -122, axis: 'ew', halfAlong: 8.8, deckHalfAcross: 2.5, railOuterAcross: 4.2, assetKey: 'wf_plank_bridge_ew' },
  ],
};

export const WATERFALL_PLANK_STATIC_COLLIDERS: readonly MapStaticCollider[] = [
  // 南麓听瀑营 (0, 195) 建筑（避开 5 位 NPC: (0,179),(14,191),(-14,191),(-12,207),(12,207) 与出生点 (0,198)）
  { kind: 'box', id: 'wf_gate_l', minX: -12.0, maxX: -6.0, minZ: 215.5, maxZ: 219.5 },
  { kind: 'box', id: 'wf_gate_r', minX: 6.0, maxX: 12.0, minZ: 215.5, maxZ: 219.5 },
  { kind: 'box', id: 'wf_lotus_pavilion', minX: -24.5, maxX: -14.5, minZ: 205.5, maxZ: 214.5 },
  { kind: 'box', id: 'wf_waterwheel_forge', minX: -25.5, maxX: -18.5, minZ: 184.5, maxZ: 192.5 },
  { kind: 'box', id: 'wf_supply_stall', minX: 18.0, maxX: 25.0, minZ: 186.0, maxZ: 193.0 },
  // 银练东西双瀑崖壁后景（留出 (-155,-196) 与 (155,-196) 首领水潭石台）
  { kind: 'box', id: 'wf_cliff_nw', minX: -172, maxX: -138, minZ: -228, maxZ: -213 },
  { kind: 'box', id: 'wf_cliff_ne', minX: 138, maxX: 172, minZ: -228, maxZ: -213 },
];

// ===== 06 烟雨竹海（A 类，中心竹舍营地 (0,0) + 翡翠曲流竹桥 + 西北/东南双八卦阵坛）=====
export const BAMBOO_MIST_RIVER: RiverChannelSpec = {
  halfWidth: 4.5,
  colorHex: '#6ab4ab',
  controlPoints: [
    { x: -242, z: 32 },
    { x: -168, z: 46 },
    { x: -96, z: 68 },
    { x: -42, z: 92 },
    { x: 18, z: 108 },
    { x: 86, z: 96 },
    { x: 158, z: 64 },
    { x: 242, z: 36 },
  ],
  bridges: [
    { id: 'bm_bridge_w', x: -86, z: 72, axis: 'ns', halfAlong: 8.8, deckHalfAcross: 2.4, railOuterAcross: 4.1, assetKey: 'bm_bamboo_bridge_ns' },
    { id: 'bm_bridge_c', x: 0, z: 104, axis: 'ns', halfAlong: 8.8, deckHalfAcross: 2.6, railOuterAcross: 4.3, assetKey: 'bm_bamboo_bridge_ns' },
    { id: 'bm_bridge_e', x: 108, z: 86, axis: 'ns', halfAlong: 8.8, deckHalfAcross: 2.4, railOuterAcross: 4.1, assetKey: 'bm_bamboo_bridge_ns' },
  ],
};

export const BAMBOO_MIST_STATIC_COLLIDERS: readonly MapStaticCollider[] = [
  // 中心竹舍营地 (0,0) 建筑（避开 5 位 NPC: (0,-16),(14,-4),(-14,-4),(-12,12),(12,12) 与出生点 (0,4)）
  { kind: 'box', id: 'bm_bamboo_post', minX: -6.0, maxX: 6.0, minZ: -30.0, maxZ: -21.5 },
  { kind: 'box', id: 'bm_mechanism_forge', minX: -25.2, maxX: -18.2, minZ: -8.5, maxZ: -1.5 },
  { kind: 'box', id: 'bm_gadget_stall', minX: 18.0, maxX: 25.0, minZ: -8.5, maxZ: -2.0 },
  { kind: 'box', id: 'bm_bamboo_teahouse', minX: -25.5, maxX: -14.5, minZ: 13.0, maxZ: 21.5 },
  // 机关木甲阵柱（外环四角）
  { kind: 'circle', id: 'bm_pillar_nw', x: -128, z: -128, radius: 1.8 },
  { kind: 'circle', id: 'bm_pillar_ne', x: 128, z: -128, radius: 1.8 },
  { kind: 'circle', id: 'bm_pillar_sw', x: -128, z: 128, radius: 1.8 },
  { kind: 'circle', id: 'bm_pillar_se', x: 128, z: 128, radius: 1.8 },
];

// ===== 07 百草灵泽（A 类，中心药庐花岛 (0,0) + 碧玉莲溪三栈桥 + 西南/东北双灵王池）=====
export const HERB_MARSH_RIVER: RiverChannelSpec = {
  halfWidth: 4.5,
  colorHex: '#5db9ad',
  controlPoints: [
    { x: -242, z: 104 },
    { x: -162, z: 110 },
    { x: -92, z: 108 },
    { x: 0, z: 104 },
    { x: 92, z: 108 },
    { x: 166, z: 102 },
    { x: 242, z: 92 },
  ],
  bridges: [
    { id: 'hm_bridge_w', x: -92, z: 108, axis: 'ns', halfAlong: 8.8, deckHalfAcross: 2.5, railOuterAcross: 4.2, assetKey: 'hm_boardwalk_ns' },
    { id: 'hm_bridge_c', x: 0, z: 104, axis: 'ns', halfAlong: 8.8, deckHalfAcross: 2.7, railOuterAcross: 4.4, assetKey: 'hm_boardwalk_ns' },
    { id: 'hm_bridge_e', x: 92, z: 108, axis: 'ns', halfAlong: 8.8, deckHalfAcross: 2.5, railOuterAcross: 4.2, assetKey: 'hm_boardwalk_ns' },
  ],
};

export const HERB_MARSH_STATIC_COLLIDERS: readonly MapStaticCollider[] = [
  // 中心药庐花岛 (0,0) 建筑（避开 5 位 NPC: (0,-16),(14,-4),(-14,-4),(-12,12),(12,12) 与出生点 (0,4)）
  { kind: 'box', id: 'hm_herb_hall', minX: -7.5, maxX: 7.5, minZ: -31.0, maxZ: -21.5 },
  { kind: 'box', id: 'hm_forge_furnace', minX: -24.5, maxX: -18.5, minZ: -8.5, maxZ: -2.0 },
  { kind: 'box', id: 'hm_herb_stall', minX: 18.0, maxX: 25.0, minZ: -8.5, maxZ: -2.0 },
  { kind: 'box', id: 'hm_floral_pavilion', minX: -25.5, maxX: -14.5, minZ: 13.0, maxZ: 21.5 },
  { kind: 'box', id: 'hm_herb_rack', minX: 16.0, maxX: 21.5, minZ: 13.5, maxZ: 19.0 },
];

// ===== 08 赤金熔炉谷（B 类，南麓天工营 (0,195) + 赤金流火渠三铁桥 + 北端双天炉台）=====
export const CRIMSON_FORGE_RIVER: RiverChannelSpec = {
  halfWidth: 4.5,
  colorHex: '#e08e36',
  controlPoints: [
    { x: -242, z: 68 },
    { x: -165, z: 72 },
    { x: -95, z: 70 },
    { x: 0, z: 68 },
    { x: 95, z: 70 },
    { x: 165, z: 66 },
    { x: 242, z: 62 },
  ],
  bridges: [
    { id: 'cf_bridge_w', x: -95, z: 70, axis: 'ns', halfAlong: 8.8, deckHalfAcross: 2.5, railOuterAcross: 4.2, assetKey: 'cf_iron_bridge_ns' },
    { id: 'cf_bridge_c', x: 0, z: 68, axis: 'ns', halfAlong: 8.8, deckHalfAcross: 2.8, railOuterAcross: 4.5, assetKey: 'cf_iron_bridge_ns' },
    { id: 'cf_bridge_e', x: 95, z: 70, axis: 'ns', halfAlong: 8.8, deckHalfAcross: 2.5, railOuterAcross: 4.2, assetKey: 'cf_iron_bridge_ns' },
  ],
};

export const CRIMSON_FORGE_STATIC_COLLIDERS: readonly MapStaticCollider[] = [
  // 南麓天工营 (0, 195) 建筑（避开 5 位 NPC: (0,179),(14,191),(-14,191),(-12,207),(12,207) 与出生点 (0,198)）
  { kind: 'box', id: 'cf_gate_l', minX: -12.0, maxX: -6.0, minZ: 215.5, maxZ: 219.5 },
  { kind: 'box', id: 'cf_gate_r', minX: 6.0, maxX: 12.0, minZ: 215.5, maxZ: 219.5 },
  { kind: 'box', id: 'cf_ice_tea_pavilion', minX: -24.5, maxX: -14.5, minZ: 205.5, maxZ: 214.5 },
  { kind: 'box', id: 'cf_forge_furnace', minX: -24.5, maxX: -18.5, minZ: 185.0, maxZ: 191.5 },
  { kind: 'box', id: 'cf_supply_stall', minX: 18.0, maxX: 25.0, minZ: 186.0, maxZ: 193.0 },
  // 北腹双巨型高炉基座（错开主路与刷怪中心）
  { kind: 'circle', id: 'cf_furnace_w', x: -56, z: -112, radius: 5.5 },
  { kind: 'circle', id: 'cf_furnace_e', x: 56, z: -112, radius: 5.5 },
];

// ===== 09 听雪雄关（B 类，南端雄关大营 (0,195) + 覆雪女墙/双箭楼 + 北端双点将台）=====
export const SNOWLISTEN_PASS_STATIC_COLLIDERS: readonly MapStaticCollider[] = [
  // 南端雄关大营 (0, 195) 建筑与女墙（避开 5 位 NPC: (0,179),(14,191),(-14,191),(-12,207),(12,207) 与出生点 (0,198)）
  { kind: 'box', id: 'sp_gate_l', minX: -12.5, maxX: -6.2, minZ: 215.5, maxZ: 219.5 },
  { kind: 'box', id: 'sp_gate_r', minX: 6.2, maxX: 12.5, minZ: 215.5, maxZ: 219.5 },
  { kind: 'box', id: 'sp_wall_nw', minX: -28.0, maxX: -10.0, minZ: 171.2, maxZ: 173.4 },
  { kind: 'box', id: 'sp_wall_ne', minX: 10.0, maxX: 28.0, minZ: 171.2, maxZ: 173.4 },
  { kind: 'box', id: 'sp_tea_tower', minX: -25.0, maxX: -14.5, minZ: 205.5, maxZ: 214.5 },
  { kind: 'box', id: 'sp_forge_furnace', minX: -24.5, maxX: -18.5, minZ: 185.0, maxZ: 191.5 },
  { kind: 'box', id: 'sp_supply_stall', minX: 18.0, maxX: 25.0, minZ: 186.0, maxZ: 193.0 },
  // 中腹东西演武箭楼（错开主路与刷怪中心）
  { kind: 'box', id: 'sp_watchtower_w', minX: -196.0, maxX: -187.5, minZ: 4.0, maxZ: 12.0 },
  { kind: 'box', id: 'sp_watchtower_e', minX: 187.5, maxX: 196.0, minZ: 4.0, maxZ: 12.0 },
];

// ===== 10 映雪绝巅 · 墨雪论剑台（C 类，南麓大营 (0,195) + 冰蓝云涧三白玉云桥 + 双论剑台）=====
export const SNOW_SUMMIT_RIVER: RiverChannelSpec = {
  halfWidth: 4.5,
  colorHex: '#7ac2d8',
  controlPoints: [
    { x: -242, z: 68 },
    { x: -165, z: 72 },
    { x: -95, z: 70 },
    { x: 0, z: 68 },
    { x: 95, z: 70 },
    { x: 165, z: 68 },
    { x: 242, z: 66 },
  ],
  bridges: [
    { id: 'ss_bridge_w', x: -95, z: 70, axis: 'ns', halfAlong: 8.8, deckHalfAcross: 2.5, railOuterAcross: 4.2, assetKey: 'ss_jade_stair_ns' },
    { id: 'ss_bridge_c', x: 0, z: 68, axis: 'ns', halfAlong: 8.8, deckHalfAcross: 2.8, railOuterAcross: 4.5, assetKey: 'ss_jade_stair_ns' },
    { id: 'ss_bridge_e', x: 95, z: 70, axis: 'ns', halfAlong: 8.8, deckHalfAcross: 2.5, railOuterAcross: 4.2, assetKey: 'ss_jade_stair_ns' },
  ],
};

export const SNOW_SUMMIT_STATIC_COLLIDERS: readonly MapStaticCollider[] = [
  // 南麓映雪山门大营 (0, 195) 建筑（避开 5 位 NPC: (0,179),(14,191),(-14,191),(-12,207),(12,207) 与出生点 (0,198)）
  { kind: 'box', id: 'ss_gate_l', minX: -12.5, maxX: -6.2, minZ: 215.5, maxZ: 219.5 },
  { kind: 'box', id: 'ss_gate_r', minX: 6.2, maxX: 12.5, minZ: 215.5, maxZ: 219.5 },
  { kind: 'box', id: 'ss_cloud_pavilion', minX: -24.8, maxX: -14.8, minZ: 205.5, maxZ: 214.5 },
  { kind: 'box', id: 'ss_forge_furnace', minX: -24.5, maxX: -18.5, minZ: 185.0, maxZ: 191.5 },
  { kind: 'box', id: 'ss_supply_stall', minX: 18.0, maxX: 25.0, minZ: 186.0, maxZ: 193.0 },
  // 云海观剑坪古剑碑柱（对称点缀，错开主路）
  { kind: 'circle', id: 'ss_pillar_w', x: -32, z: -112, radius: 1.8 },
  { kind: 'circle', id: 'ss_pillar_e', x: 32, z: -112, radius: 1.8 },
];

// ===== ∞ 无极雪境 · 墨雪巅峰秘境（halfExtent=130，中心阵枢岛 (0,0) + 冰蓝星河渠三白玉桥 + 正北无极雪坛）=====
export const PARAGON_REALM_RIVER: RiverChannelSpec = {
  halfWidth: 4.2,
  colorHex: '#6ebfd8',
  controlPoints: [
    { x: -128, z: 40 },
    { x: -72, z: 39 },
    { x: -32, z: 37 },
    { x: 0, z: 36 },
    { x: 32, z: 37 },
    { x: 72, z: 39 },
    { x: 128, z: 40 },
  ],
  bridges: [
    { id: 'pr_bridge_w', x: -56, z: 38, axis: 'ns', halfAlong: 8.6, deckHalfAcross: 2.5, railOuterAcross: 4.1, assetKey: 'pr_jade_bridge_ns' },
    { id: 'pr_bridge_c', x: 0, z: 36, axis: 'ns', halfAlong: 8.6, deckHalfAcross: 2.7, railOuterAcross: 4.3, assetKey: 'pr_jade_bridge_ns' },
    { id: 'pr_bridge_e', x: 56, z: 38, axis: 'ns', halfAlong: 8.6, deckHalfAcross: 2.5, railOuterAcross: 4.1, assetKey: 'pr_jade_bridge_ns' },
  ],
};

export const PARAGON_REALM_STATIC_COLLIDERS: readonly MapStaticCollider[] = [
  // 中心无极阵枢岛 (0,0) 建筑（避开 3 位 NPC: (0,-14),(12,-2),(-12,-2) 与出生点 (0,4)）
  { kind: 'box', id: 'pr_array_spire', minX: -5.2, maxX: 5.2, minZ: -26.5, maxZ: -18.5 },
  { kind: 'box', id: 'pr_forge_furnace', minX: -21.5, maxX: -15.5, minZ: -5.2, maxZ: 1.2 },
  { kind: 'box', id: 'pr_supply_stall', minX: 15.5, maxX: 21.5, minZ: -5.2, maxZ: 1.2 },
  // 北坛两侧冰晶剑碑
  { kind: 'circle', id: 'pr_obelisk_nw', x: -32, z: -89, radius: 1.6 },
  { kind: 'circle', id: 'pr_obelisk_ne', x: 32, z: -89, radius: 1.6 },
];

export function getMapRiverSpec(mapId: MapId): RiverChannelSpec | null {
  const tiled = TILED_MAP_RIVER_SPECS[mapId];
  if (tiled) return tiled;
  if (mapId === 'cuisong_forest') return CUISONG_FOREST_RIVER;
  if (mapId === 'redmaple_valley') return REDMAPLE_VALLEY_RIVER;
  if (mapId === 'waterfall_plank') return WATERFALL_PLANK_RIVER;
  if (mapId === 'bamboo_mist') return BAMBOO_MIST_RIVER;
  if (mapId === 'herb_marsh') return HERB_MARSH_RIVER;
  if (mapId === 'crimson_forge') return CRIMSON_FORGE_RIVER;
  if (mapId === 'snow_summit') return SNOW_SUMMIT_RIVER;
  if (mapId === 'paragon_realm') return PARAGON_REALM_RIVER;
  return null;
}

export const CUISONG_FOREST_STATIC_COLLIDERS: readonly MapStaticCollider[] = [
  // 中心松风营 (0,0) 建筑（避开 5 位 NPC: (0,-16),(14,-4),(-14,-4),(-12,12),(12,12) 与出生点 (0,4)）
  { kind: 'box', id: 'cs_post_pavilion', minX: -6.2, maxX: 6.2, minZ: -30.5, maxZ: -21.5 },
  { kind: 'box', id: 'cs_herb_stall', minX: 18.0, maxX: 25.0, minZ: -8.5, maxZ: -2.0 },
  { kind: 'box', id: 'cs_forge_furnace', minX: -24.5, maxX: -18.5, minZ: -8.5, maxZ: -2.5 },
  { kind: 'box', id: 'cs_tea_pavilion', minX: -24.8, maxX: -14.8, minZ: 13.0, maxZ: 21.0 },
  // 松木低栏四向围合（±28，四向留出 [-7.5, +7.5] 宽口）
  { kind: 'box', id: 'cs_rail_nw', minX: -28.6, maxX: -7.5, minZ: -28.6, maxZ: -27.4 },
  { kind: 'box', id: 'cs_rail_ne', minX: 7.5, maxX: 28.6, minZ: -28.6, maxZ: -27.4 },
  { kind: 'box', id: 'cs_rail_sw', minX: -28.6, maxX: -7.5, minZ: 27.4, maxZ: 28.6 },
  { kind: 'box', id: 'cs_rail_se', minX: 7.5, maxX: 28.6, minZ: 27.4, maxZ: 28.6 },
  { kind: 'box', id: 'cs_rail_wn', minX: -28.6, maxX: -27.4, minZ: -28.6, maxZ: -7.5 },
  { kind: 'box', id: 'cs_rail_ws', minX: -28.6, maxX: -27.4, minZ: 7.5, maxZ: 28.6 },
  { kind: 'box', id: 'cs_rail_en', minX: 27.4, maxX: 28.6, minZ: -28.6, maxZ: -7.5 },
  { kind: 'box', id: 'cs_rail_es', minX: 27.4, maxX: 28.6, minZ: 7.5, maxZ: 28.6 },
  // 西南巨熊林洞洞壁 backdrop（留出 (-185,185) 首领活动石台）
  { kind: 'box', id: 'cs_bear_cavern_back', minX: -214, maxX: -186, minZ: 155, maxZ: 171 },
  // 东南断松岗边缘古松石根
  { kind: 'circle', id: 'cs_broken_pine_trunk', x: 204, z: 164, radius: 3.5 },
];

export function getMapStaticColliders(mapId: MapId): readonly MapStaticCollider[] {
  const tiled = TILED_MAP_COLLIDERS[mapId];
  if (tiled) return tiled;
  if (mapId === 'starter_village') return STARTER_VILLAGE_BUILDING_COLLIDERS;
  if (mapId === 'taoxi_road') return TAOXI_ROAD_STATIC_COLLIDERS;
  if (mapId === 'cuisong_forest') return CUISONG_FOREST_STATIC_COLLIDERS;
  if (mapId === 'redmaple_valley') return REDMAPLE_VALLEY_STATIC_COLLIDERS;
  if (mapId === 'waterfall_plank') return WATERFALL_PLANK_STATIC_COLLIDERS;
  if (mapId === 'bamboo_mist') return BAMBOO_MIST_STATIC_COLLIDERS;
  if (mapId === 'herb_marsh') return HERB_MARSH_STATIC_COLLIDERS;
  if (mapId === 'crimson_forge') return CRIMSON_FORGE_STATIC_COLLIDERS;
  if (mapId === 'snowlisten_pass') return SNOWLISTEN_PASS_STATIC_COLLIDERS;
  if (mapId === 'snow_summit') return SNOW_SUMMIT_STATIC_COLLIDERS;
  if (mapId === 'paragon_realm') return PARAGON_REALM_STATIC_COLLIDERS;
  return EMPTY_COLLIDERS;
}

export function isPointInsideStaticCollider(
  mapId: MapId,
  x: number,
  z: number,
  entityRadius = 0.55,
): boolean {
  const colliders = getMapStaticColliders(mapId);
  const eps = 1e-6;
  for (const col of colliders) {
    if (col.kind === 'box') {
      const cx = Math.max(col.minX, Math.min(col.maxX, x));
      const cz = Math.max(col.minZ, Math.min(col.maxZ, z));
      if (Math.hypot(x - cx, z - cz) < entityRadius - eps) {
        return true;
      }
    } else {
      if (Math.hypot(x - col.x, z - col.z) < col.radius + entityRadius - eps) {
        return true;
      }
    }
  }
  return false;
}

/**
 * 连续移动碰撞解算（前后端完全一致）：
 * - 对所有静态建筑/城门柱础/月亮门执行 3 轮圆-AABB 与圆-圆最小穿透滑行推离；
 * - 若实体起点已位于碰撞体内（如旧存档落点），沿最短轴平稳推出；
 * - 对青墨镇同步约束轴对齐切角八边形城墙（四门开口畅通）与东清溪水域（三座拱桥畅通）。
 */
export function resolveMapMovement(
  mapId: MapId,
  prevX: number,
  prevZ: number,
  targetX: number,
  targetZ: number,
  entityRadius = 0.55,
): Vec2 {
  const clampedStart = clampToMap(mapId, targetX, targetZ);
  let x = clampedStart.x;
  let z = clampedStart.z;

  const colliders = getMapStaticColliders(mapId);
  if (colliders.length > 0) {
    for (let iter = 0; iter < 3; iter++) {
      for (const col of colliders) {
        if (col.kind === 'box') {
          const cx = Math.max(col.minX, Math.min(col.maxX, x));
          const cz = Math.max(col.minZ, Math.min(col.maxZ, z));
          const dx = x - cx;
          const dz = z - cz;
          const dist = Math.hypot(dx, dz);
          if (dist >= entityRadius) continue;

          if (dist > 1e-5) {
            const push = entityRadius - dist;
            x += (dx / dist) * push;
            z += (dz / dist) * push;
          } else {
            // 位于 AABB 内部：若起点在盒外，优先推回起点所在侧防止单步穿薄墙；否则选择最近边缘推出
            const prevLeft = prevX < col.minX;
            const prevRight = prevX > col.maxX;
            const prevTop = prevZ < col.minZ;
            const prevBottom = prevZ > col.maxZ;
            if (prevBottom) z = col.maxZ + entityRadius;
            else if (prevTop) z = col.minZ - entityRadius;
            else if (prevLeft) x = col.minX - entityRadius;
            else if (prevRight) x = col.maxX + entityRadius;
            else {
              const dLeft = x - col.minX;
              const dRight = col.maxX - x;
              const dTop = z - col.minZ;
              const dBottom = col.maxZ - z;
              const minD = Math.min(dLeft, dRight, dTop, dBottom);
              if (minD === dLeft) x = col.minX - entityRadius;
              else if (minD === dRight) x = col.maxX + entityRadius;
              else if (minD === dTop) z = col.minZ - entityRadius;
              else z = col.maxZ + entityRadius;
            }
          }
        } else {
          const dx = x - col.x;
          const dz = z - col.z;
          const dist = Math.hypot(dx, dz);
          const minDist = col.radius + entityRadius;
          if (dist >= minDist) continue;
          if (dist > 1e-5) {
            const push = minDist - dist;
            x += (dx / dist) * push;
            z += (dz / dist) * push;
          } else {
            const pdx = prevX - col.x;
            const pdz = prevZ - col.z;
            const pDist = Math.hypot(pdx, pdz);
            if (pDist > 1e-5) {
              x = col.x + (pdx / pDist) * minDist;
              z = col.z + (pdz / pDist) * minDist;
            } else {
              z = col.z + minDist;
            }
          }
        }
      }
    }
  }

  if (mapId === 'starter_village') {
    // 轴对齐切角八边形主城围墙（|x|<=96, |z|<=96, |x|+|z|<=174；四门通道 |x|<6.4 或 |z|<6.4 畅通）
    const halfBand = STARTER_VILLAGE_WALL_THICKNESS_HALF + entityRadius;
    const prevD = getStarterVillageWallSignedDist(prevX, prevZ);
    const pushInward = prevD < 0;
    const targetD = pushInward ? -halfBand : halfBand;
    for (let iter = 0; iter < 2; iter++) {
      const inGateCorridor =
        Math.abs(x) < STARTER_VILLAGE_WALL_GATE_HALF ||
        Math.abs(z) < STARTER_VILLAGE_WALL_GATE_HALF;
      if (inGateCorridor) break;
      const ax = Math.abs(x);
      const az = Math.abs(z);
      const dBox = Math.max(ax, az) - STARTER_VILLAGE_WALL_HALF;
      const dDiag = (ax + az - STARTER_VILLAGE_WALL_DIAG) * Math.SQRT1_2;
      const dOct = Math.max(dBox, dDiag);
      const crossedWall =
        (pushInward && dOct > -halfBand) || (!pushInward && dOct < halfBand);
      if (!crossedWall) break;
      if (dBox >= dDiag) {
        if (ax >= az) {
          x = Math.sign(x || prevX || 1) * (STARTER_VILLAGE_WALL_HALF + targetD);
        } else {
          z = Math.sign(z || prevZ || 1) * (STARTER_VILLAGE_WALL_HALF + targetD);
        }
      } else {
        const delta = (targetD - dDiag) * Math.SQRT1_2;
        x += Math.sign(x || prevX || 1) * delta;
        z += Math.sign(z || prevZ || 1) * delta;
      }
    }

    // 东清溪水体（z = -140 / 0 / 140 三座拱桥处按栏杆净宽放行，杜绝走进桥洞与踩水）
    let nearBridgeZ: number | null = null;
    for (const bz of STARTER_VILLAGE_BRIDGE_ZS) {
      if (Math.abs(z - bz) <= 10 || Math.abs(prevZ - bz) <= 10) {
        nearBridgeZ = bz;
        break;
      }
    }
    let onBridgeDeck = false;
    if (nearBridgeZ !== null) {
      const bz = nearBridgeZ;
      const bridgeX = getStarterVillageCreekCenterX(bz);
      const deckLimitZ =
        STARTER_VILLAGE_BRIDGE_DECK_HALF_Z - Math.min(0.4, entityRadius * 0.5);
      const prevOnBridgeDeck =
        Math.abs(prevX - bridgeX) < STARTER_VILLAGE_BRIDGE_HALF_X &&
        Math.abs(prevZ - bz) <= STARTER_VILLAGE_BRIDGE_DECK_HALF_Z + 0.35;
      const enteringBridgeDeck =
        !prevOnBridgeDeck &&
        Math.abs(prevX - bridgeX) >= STARTER_VILLAGE_BRIDGE_HALF_X - 1.4 &&
        Math.abs(z - bz) <= deckLimitZ &&
        Math.abs(x - bridgeX) <= STARTER_VILLAGE_BRIDGE_HALF_X + 1.0;

      if (prevOnBridgeDeck || enteringBridgeDeck) {
        onBridgeDeck = true;
        if (Math.abs(x - bridgeX) < STARTER_VILLAGE_BRIDGE_HALF_X - 0.6) {
          z = Math.max(bz - deckLimitZ, Math.min(bz + deckLimitZ, z));
        }
      } else {
        const railOuter = STARTER_VILLAGE_BRIDGE_RAIL_OUTER_Z + entityRadius;
        if (
          Math.abs(x - bridgeX) < STARTER_VILLAGE_BRIDGE_HALF_X - 0.8 &&
          Math.abs(z - bz) < railOuter
        ) {
          z = prevZ < bz ? bz - railOuter : bz + railOuter;
        }
      }
    }
    if (!onBridgeDeck) {
      const edges = getStarterVillageCreekEdges(z);
      const prevEdges = getStarterVillageCreekEdges(prevZ);
      const leftLimit = edges.leftX - entityRadius - 0.35;
      const rightLimit = edges.rightX + entityRadius + 0.35;
      const prevWest = prevX < prevEdges.centerX;
      const crossedCreek =
        (prevWest && x > leftLimit) || (!prevWest && x < rightLimit);
      if ((x > leftLimit && x < rightLimit) || crossedCreek) {
        x = prevWest ? leftLimit : rightLimit;
      }
    }
  } else if (mapId === 'taoxi_road') {
    // 桃溪多段线 S 曲流与 3 座原木拱桥（北/中桥跨 X 轴，南桥跨 Z 轴）
    let onBridgeDeck = false;
    for (const br of TAOXI_BRIDGES) {
      const isEW = br.axis === 'ew';
      const along = isEW ? x - br.x : z - br.z;
      const across = isEW ? z - br.z : x - br.x;
      const prevAlong = isEW ? prevX - br.x : prevZ - br.z;
      const prevAcross = isEW ? prevZ - br.z : prevX - br.x;
      if (Math.abs(along) > br.halfAlong + 1.5 && Math.abs(prevAlong) > br.halfAlong + 1.5) {
        continue;
      }
      if (Math.abs(across) > 10 && Math.abs(prevAcross) > 10) {
        continue;
      }
      const deckLimit = br.deckHalfAcross - Math.min(0.4, entityRadius * 0.5);
      const prevOnDeck =
        Math.abs(prevAlong) < br.halfAlong &&
        Math.abs(prevAcross) <= br.deckHalfAcross + 0.35;
      const enteringDeck =
        !prevOnDeck &&
        Math.abs(prevAlong) >= br.halfAlong - 1.4 &&
        Math.abs(across) <= deckLimit &&
        Math.abs(along) <= br.halfAlong + 1.0;

      if (prevOnDeck || enteringDeck) {
        onBridgeDeck = true;
        if (Math.abs(along) < br.halfAlong - 0.6) {
          const clampedAcross = Math.max(-deckLimit, Math.min(deckLimit, across));
          if (isEW) z = br.z + clampedAcross;
          else x = br.x + clampedAcross;
        }
        break;
      } else {
        const railOuter = br.railOuterAcross + entityRadius;
        if (Math.abs(along) < br.halfAlong - 0.8 && Math.abs(across) < railOuter) {
          const pushedAcross = prevAcross < 0 ? -railOuter : railOuter;
          if (isEW) z = br.z + pushedAcross;
          else x = br.x + pushedAcross;
        }
      }
    }
    if (!onBridgeDeck) {
      const cur = getTaoxiCreekNearest(x, z);
      const prev = getTaoxiCreekNearest(prevX, prevZ);
      const waterLimit = TAOXI_CREEK_HALF_WIDTH + entityRadius + 0.35;
      const prevDot = (prevX - prev.cx) * prev.nx + (prevZ - prev.cz) * prev.nz;
      const curDot = (x - cur.cx) * cur.nx + (z - cur.cz) * cur.nz;
      const sideSign = prevDot >= 0 ? 1 : -1;
      const crossedCreek = prevDot * curDot < 0 && Math.hypot(x - prevX, z - prevZ) < 28 && prev.dist < 24 && cur.dist < 24;
      if (cur.dist < waterLimit || crossedCreek) {
        x = cur.cx + cur.nx * sideSign * waterLimit;
        z = cur.cz + cur.nz * sideSign * waterLimit;
      }
    }
  } else {
    const riverSpec = getMapRiverSpec(mapId);
    const riverPoly = getMapRiverPolyline(mapId);
    if (riverSpec && riverPoly && riverPoly.length >= 2) {
      const resolved = resolveRiverChannelMovement(
        prevX,
        prevZ,
        x,
        z,
        riverPoly,
        riverSpec.halfWidth,
        riverSpec.bridges,
        entityRadius,
      );
      x = resolved.x;
      z = resolved.z;
    }
  }

  return clampToMap(mapId, x, z);
}

export function distance2D(a: Vec2, b: Vec2): number {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  return Math.hypot(dx, dz);
}

export function clampToMap(
  mapId: MapId,
  x: number,
  z: number,
  padding = 2,
): { x: number; z: number } {
  const map = WORLD_MAPS[mapId];
  const limit = Math.max(10, map.halfExtent - padding);
  return {
    x: Math.max(-limit, Math.min(limit, x)),
    z: Math.max(-limit, Math.min(limit, z)),
  };
}

export function isInsideSafeZone(mapId: MapId, x: number, z: number): boolean {
  const { safeZone } = WORLD_MAPS[mapId];
  return Math.hypot(x - safeZone.x, z - safeZone.z) <= safeZone.radius;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

const STARTER_VILLAGE_CREEK_PTS: ReadonlyArray<readonly [number, number]> = [
  [-320, 174],
  [-280, 170],
  [-225, 166],
  [-166, 183],
  [-106, 228],
  [-55, 239],
  [-10, 241],
  [40, 241],
  [100, 231],
  [174, 244],
  [240, 252],
  [320, 256],
];

/**
 * 青墨镇村东清溪中心线 X 坐标（前后端共享）：
 * 基于 `starter_village_terrain_base.png` 水域像素掩码逐点采样并采用单调分段三次 Hermite (PCHIP) 插值，
 * 精确穿越三座石拱桥河心 (z = -166 / -10 / 174 -> x = 183 / 241 / 244)。
 */
export function getStarterVillageCreekCenterX(z: number): number {
  const pts = STARTER_VILLAGE_CREEK_PTS;
  const n = pts.length;
  if (z <= pts[0]![0]) return pts[0]![1];
  if (z >= pts[n - 1]![0]) return pts[n - 1]![1];

  const slopes: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    slopes.push((pts[i + 1]![1] - pts[i]![1]) / (pts[i + 1]![0] - pts[i]![0]));
  }
  const tangents = new Array<number>(n).fill(0);
  tangents[0] = slopes[0]!;
  tangents[n - 1] = slopes[n - 2]!;
  for (let i = 1; i < n - 1; i++) {
    const s0 = slopes[i - 1]!;
    const s1 = slopes[i]!;
    if (s0 === 0 || s1 === 0 || Math.sign(s0) !== Math.sign(s1)) {
      tangents[i] = 0;
    } else {
      tangents[i] = (2 * s0 * s1) / (s0 + s1);
    }
  }

  let seg = 0;
  for (let i = 0; i < n - 1; i++) {
    if (z >= pts[i]![0] && z <= pts[i + 1]![0]) {
      seg = i;
      break;
    }
  }
  const z0 = pts[seg]![0];
  const z1 = pts[seg + 1]![0];
  const h = z1 - z0;
  const t = (z - z0) / h;
  const t2 = t * t;
  const t3 = t2 * t;
  const x =
    (2 * t3 - 3 * t2 + 1) * pts[seg]![1] +
    (t3 - 2 * t2 + t) * h * tangents[seg]! +
    (-2 * t3 + 3 * t2) * pts[seg + 1]![1] +
    (t3 - t2) * h * tangents[seg + 1]!;
  return Number(x.toFixed(3));
}

/**
 * 青墨镇村东清溪左右水岸边界 X 坐标（碰撞、导航与客户端渲染共享单一真值）。
 * 在三座石拱桥（z = -166 / -10 / 174）附近平滑收束微起伏以贴合桥墩。
 */
export function getStarterVillageCreekEdges(z: number): {
  centerX: number;
  leftX: number;
  rightX: number;
  halfWidth: number;
} {
  const centerX = getStarterVillageCreekCenterX(z);
  const bridgeDist = Math.min(...STARTER_VILLAGE_BRIDGE_ZS.map((bz) => Math.abs(z - bz)));
  const bridgePinch = Math.min(1, Math.max(0, (bridgeDist - 4) / 14));
  const leftWob =
    (Math.sin(z * 0.073 + 0.5) * 0.65 + Math.cos(z * 0.155 + 1.7) * 0.32) * bridgePinch;
  const rightWob =
    (Math.cos(z * 0.068 - 0.8) * 0.65 + Math.sin(z * 0.148 + 0.4) * 0.32) * bridgePinch;
  const leftHalf = 6.0 + leftWob;
  const rightHalf = 6.0 + rightWob;
  return {
    centerX,
    leftX: Number((centerX - leftHalf).toFixed(3)),
    rightX: Number((centerX + rightHalf).toFixed(3)),
    halfWidth: Number(((leftHalf + rightHalf) * 0.5).toFixed(3)),
  };
}

/**
 * 兼容旧调用的辅助查询：按桃溪多段线返回给定 Z 附近溪流中心点。
 */
export function getTaoxiCreekCenterX(z: number): number {
  const poly = getTaoxiCreekPolyline();
  let bestX = poly[0]!.x;
  let bestDz = Infinity;
  for (const pt of poly) {
    const dz = Math.abs(pt.z - z);
    if (dz < bestDz) {
      bestDz = dz;
      bestX = pt.x;
    }
  }
  return Number(bestX.toFixed(3));
}

/**
 * 轻量确定性地形高度函数（前后端共享）：
 * 主城与野外安全营地保持绝对平坦；
 * 青墨镇城外按六大微地貌平滑起伏，并雕琢村东清溪河槽与三座木拱桥拱高；
 * C 类（映雪绝巅）沿南向北盘山阶梯平滑攀升至山巅双论剑台；
 * 其余野外呈舒缓地形起伏，无需加载重型物理引擎。
 */
export function getTerrainHeight(mapId: MapId, x: number, z: number): number {
  if (isInsideSafeZone(mapId, x, z)) {
    return 0;
  }
  const cfg = WORLD_MAPS[mapId];
  const distFromSafe =
    Math.hypot(x - cfg.safeZone.x, z - cfg.safeZone.z) - cfg.safeZone.radius;
  const blend = Math.max(0, Math.min(1, distFromSafe / 28));

  if (mapId === 'starter_village') {
    const wave =
      Math.sin(x * 0.022) * Math.cos(z * 0.022) * 0.32 +
      Math.sin((x + z) * 0.012) * 0.18;

    // 1) 三处湿地（南门大湿地 / 东门浅滩 / 西门芦苇塘）保持平缓低地
    const southWet =
      (1 - smoothstep(55, 85, Math.abs(x))) *
      smoothstep(115, 130, z) *
      (1 - smoothstep(175, 200, z));
    const eastWet =
      smoothstep(135, 148, x) *
      (1 - smoothstep(192, 215, x)) *
      (1 - smoothstep(60, 88, Math.abs(z)));
    const westWet =
      smoothstep(-132, -145, x) *
      (1 - smoothstep(-192, -218, x)) *
      (1 - smoothstep(60, 88, Math.abs(z)));
    const wetlandMask = Math.min(1, southWet + eastWet + westWet);

    // 2) 北郊枫林坡与东桥北岸赤狐林缓丘 (+0.85m)
    const mapleSlope =
      smoothstep(-112, -145, z) *
      (1 - smoothstep(-215, -245, z)) *
      smoothstep(-115, -75, x) *
      (1 - smoothstep(225, 260, x)) *
      0.88;

    // 3) 远郊苍松林与狂牛乱石坪高坡 (+1.2..2.2m)
    const westHighland = smoothstep(-165, -235, x) * 1.15;
    const northHighland = smoothstep(-185, -255, z) * 1.25;
    const neBoulderHighland =
      smoothstep(155, 215, x) * smoothstep(-165, -225, z) * 1.1;

    let h =
      (wave * (1 - wetlandMask * 0.72) + mapleSlope + westHighland + northHighland + neBoulderHighland) *
      blend;

    // 4) 东清溪河槽 (-0.45m) 与三座石拱桥 (z = -166 / -10 / 174) 拱面 (+0.35m)
    const creekDx = Math.abs(x - getStarterVillageCreekCenterX(z));
    if (creekDx < 12.5) {
      const minBridgeDz = Math.min(...STARTER_VILLAGE_BRIDGE_ZS.map((bz) => Math.abs(z - bz)));
      const bridgeMask = 1 - smoothstep(4.5, 13.5, minBridgeDz);
      const bankFade = 1 - smoothstep(6.2, 12.5, creekDx);
      const riverbedY = -0.45 * (1 - smoothstep(0, 9.8, creekDx));
      const bridgeDeckY = 0.35 * Math.cos(Math.min(1, creekDx / 10.5) * Math.PI * 0.5);
      const creekTargetY = riverbedY * (1 - bridgeMask) + bridgeDeckY * bridgeMask;
      h = h * (1 - bankFade) + creekTargetY * bankFade;
    }

    return Number(h.toFixed(3));
  }

  if (mapId === 'taoxi_road') {
    const wave =
      Math.sin(x * 0.024) * Math.cos(z * 0.024) * 0.42 +
      Math.sin((x - z) * 0.013) * 0.22;
    const valleyDip =
      (1 - smoothstep(95, 130, Math.abs(x))) *
      smoothstep(110, 145, Math.abs(z)) *
      -0.35;
    const nwStronghold =
      smoothstep(-142, -162, x) * smoothstep(-142, -162, z) * 1.15;
    const neStronghold =
      smoothstep(142, 162, x) * smoothstep(-142, -162, z) * 1.25;
    let h = (wave + valleyDip + nwStronghold + neStronghold) * blend;

    const nearest = getTaoxiCreekNearest(x, z);
    if (nearest.dist < 11.0) {
      let bridgeMask = 0;
      for (const br of TAOXI_BRIDGES) {
        const dAlong = Math.abs(br.axis === 'ew' ? x - br.x : z - br.z);
        const dAcross = Math.abs(br.axis === 'ew' ? z - br.z : x - br.x);
        if (dAlong < br.halfAlong + 1.5 && dAcross < 12) {
          const m = 1 - smoothstep(4.2, 12.0, dAcross);
          if (m > bridgeMask) bridgeMask = m;
        }
      }
      const bankFade = 1 - smoothstep(5.2, 11.0, nearest.dist);
      const riverbedY = -0.45 * (1 - smoothstep(0, 8.8, nearest.dist));
      const bridgeDeckY = 0.35 * Math.cos(Math.min(1, nearest.dist / 8.6) * Math.PI * 0.5);
      const creekTargetY = riverbedY * (1 - bridgeMask) + bridgeDeckY * bridgeMask;
      h = h * (1 - bankFade) + creekTargetY * bankFade;
    }

    return Number(h.toFixed(3));
  }

  if (cfg.terrainParadigm === 'C') {
    // 映雪绝巅：由南麓大营 (z ≈ 162) 向北巅双论剑台 (z ≈ -170) 平滑上升至 11.5m，山顶坪保持平展
    const t = Math.max(0, Math.min(1, (162 - z) / 332));
    const smoothSlope = t * t * (3 - 2 * t) * 11.5;
    const summitPlateau = z <= -165 ? 0 : Math.sin(x * 0.025) * Math.cos(z * 0.022) * 0.35;
    return Number(((smoothSlope + summitPlateau) * blend).toFixed(3));
  }

  if (cfg.terrainParadigm === 'paragon') {
    const radial = Math.max(0, Math.min(1, (Math.hypot(x, z) - cfg.safeZone.radius) / 70));
    const altarRipple = Math.sin(x * 0.03) * Math.cos(z * 0.03) * 0.35;
    return Number(((radial * 1.8 + altarRipple) * blend).toFixed(3));
  }

  const wave =
    Math.sin(x * 0.024) * Math.cos(z * 0.024) * 0.65 +
    Math.sin((x + z) * 0.013) * 0.35;
  return Number((wave * blend).toFixed(3));
}
