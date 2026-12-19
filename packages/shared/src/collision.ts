import { WORLD_MAPS } from './constants/maps.js';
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
  // 7 座主城建筑石基（晴雪亭为圆形石台，驿站为八角石台）
  { kind: 'box', id: 'sv_moxue_hall', minX: -8.0, maxX: 7.7, minZ: -60.5, maxZ: -48.3 },
  { kind: 'box', id: 'sv_bailian_forge', minX: -60.5, maxX: -49.9, minZ: -9.2, maxZ: 4.4 },
  { kind: 'box', id: 'sv_jubao_shop', minX: 47.7, maxX: 60.6, minZ: -7.4, maxZ: 2.8 },
  { kind: 'box', id: 'sv_chunfeng_inn', minX: -51.9, maxX: -41.7, minZ: 37.8, maxZ: 50.3 },
  { kind: 'box', id: 'sv_jinxiu_dye', minX: -51.0, maxX: -42.9, minZ: -47.5, maxZ: -37.2 },
  { kind: 'circle', id: 'sv_yizhan_pavilion', x: 48.4, z: -43.6, radius: 5.8 },
  { kind: 'circle', id: 'sv_gaze_pavilion', x: 44.2, z: 44.1, radius: 4.4 },
  // 4 座城门左右柱础（中央官道完全留空可通行）
  { kind: 'box', id: 'gate_north_l', minX: -4.0, maxX: -2.4, minZ: -97.2, maxZ: -92.4 },
  { kind: 'box', id: 'gate_north_r', minX: 3.0, maxX: 4.6, minZ: -98.8, maxZ: -93.4 },
  { kind: 'box', id: 'gate_south_l', minX: -4.0, maxX: -2.4, minZ: 94.8, maxZ: 99.6 },
  { kind: 'box', id: 'gate_south_r', minX: 3.0, maxX: 4.6, minZ: 93.2, maxZ: 98.6 },
  { kind: 'box', id: 'gate_west_s', minX: -98.8, maxX: -93.4, minZ: 3.0, maxZ: 4.6 },
  { kind: 'box', id: 'gate_west_n', minX: -97.2, maxX: -92.4, minZ: -4.0, maxZ: -2.4 },
  { kind: 'box', id: 'gate_east_s', minX: 93.2, maxX: 98.6, minZ: 3.0, maxZ: 4.6 },
  { kind: 'box', id: 'gate_east_n', minX: 94.8, maxX: 99.6, minZ: -4.0, maxZ: -2.4 },
  // 南大道跨街月亮门左右实墙（中央拱门洞通透可通行）
  { kind: 'box', id: 'moon_gate_l', minX: -6.1, maxX: -1.5, minZ: 58.3, maxZ: 59.7 },
  { kind: 'box', id: 'moon_gate_r', minX: 1.5, maxX: 6.1, minZ: 58.3, maxZ: 59.7 },
  // 城外边脊大型岩崖/石台/苍松峰（严格避开全部 17 片刷怪区、官道、桥梁与 NPC）
  { kind: 'circle', id: 'cliff_nw_summit', x: -296, z: -296, radius: 13 },
  { kind: 'circle', id: 'cliff_nw_west', x: -300, z: -210, radius: 10 },
  { kind: 'circle', id: 'cliff_nw_north', x: -195, z: -300, radius: 10 },
  { kind: 'circle', id: 'plateau_ne_main', x: 298, z: -288, radius: 13 },
  { kind: 'circle', id: 'plateau_ne_east', x: 300, z: -188, radius: 9 },
  { kind: 'circle', id: 'peak_west_north', x: -300, z: -135, radius: 11 },
  { kind: 'circle', id: 'peak_west_mid', x: -300, z: 18, radius: 10 },
  { kind: 'circle', id: 'peak_west_inner', x: -232, z: -132, radius: 9 },
];

const EMPTY_COLLIDERS: readonly MapStaticCollider[] = [];

export function getMapStaticColliders(mapId: MapId): readonly MapStaticCollider[] {
  if (mapId === 'starter_village') return STARTER_VILLAGE_BUILDING_COLLIDERS;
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
 * - 对青墨镇同步约束 R=96m 环形城墙（四门开口畅通）与东清溪水域（三座拱桥畅通）。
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
            // 位于 AABB 内部：选择距四边最近的边缘沿最短法线推出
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
    // 环形主城围墙 R=96m（四门通道 |x| < 6.4 或 |z| < 6.4 保持畅通）
    const r = Math.hypot(x, z);
    const inWallBand =
      r > 94.6 - entityRadius &&
      r < 97.4 + entityRadius &&
      Math.abs(x) >= 6.4 &&
      Math.abs(z) >= 6.4;
    if (inWallBand && r > 1e-4) {
      const prevR = Math.hypot(prevX, prevZ);
      const targetR = prevR < 96 ? 94.6 - entityRadius : 97.4 + entityRadius;
      x = (x / r) * targetR;
      z = (z / r) * targetR;
    }

    // 东清溪水体（z = -140 / 0 / 140 三座拱桥处放行）
    const creekHalfW = 4.4 + entityRadius;
    const onBridge =
      Math.abs(z + 140) <= 4.5 || Math.abs(z) <= 4.5 || Math.abs(z - 140) <= 4.5;
    if (!onBridge) {
      const creekX = getStarterVillageCreekCenterX(z);
      if (Math.abs(x - creekX) < creekHalfW) {
        const prevCreekX = getStarterVillageCreekCenterX(prevZ);
        x = prevX < prevCreekX ? creekX - creekHalfW : creekX + creekHalfW;
      }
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

/**
 * 青墨镇村东清溪中心线 X 坐标（前后端共享）：
 * 以 x = 128 为基准做缓曲线蜿蜒（x ∈ [125.8, 130.2]），
 * 确保河道（x ∈ [122, 134]）避开 110m 安全区与东岸刷怪区（x ≥ 142）。
 */
export function getStarterVillageCreekCenterX(z: number): number {
  return Number((128 + Math.sin(z * 0.015) * 2.2).toFixed(3));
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

    // 4) 东清溪河槽 (-0.45m) 与 z = -140 / 0 / 140 三座木拱桥拱面 (+0.35m)
    const creekDx = Math.abs(x - getStarterVillageCreekCenterX(z));
    if (creekDx < 11.5) {
      const minBridgeDz = Math.min(Math.abs(z + 140), Math.abs(z), Math.abs(z - 140));
      const bridgeMask = 1 - smoothstep(4.5, 13.5, minBridgeDz);
      const bankFade = 1 - smoothstep(5.5, 11.5, creekDx);
      const riverbedY = -0.45 * (1 - smoothstep(0, 9.2, creekDx));
      const bridgeDeckY = 0.35 * Math.cos(Math.min(1, creekDx / 9.0) * Math.PI * 0.5);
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
