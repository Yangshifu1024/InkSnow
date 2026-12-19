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
  // 4 座城门左右翼墙与门墩（[-7.5,-1.9] 与 [1.9,7.5] 严丝合缝衔接围墙 ±6.4，中央 [-1.9,1.9] 拱门洞畅通）
  { kind: 'box', id: 'gate_north_l', minX: -7.5, maxX: -1.9, minZ: -97.4, maxZ: -94.4 },
  { kind: 'box', id: 'gate_north_r', minX: 1.9, maxX: 7.5, minZ: -97.4, maxZ: -94.6 },
  { kind: 'box', id: 'gate_south_l', minX: -7.5, maxX: -1.9, minZ: 94.6, maxZ: 97.6 },
  { kind: 'box', id: 'gate_south_r', minX: 1.9, maxX: 7.5, minZ: 94.6, maxZ: 97.4 },
  { kind: 'box', id: 'gate_west_n', minX: -97.4, maxX: -94.6, minZ: -7.5, maxZ: -1.9 },
  { kind: 'box', id: 'gate_west_s', minX: -97.4, maxX: -94.4, minZ: 1.9, maxZ: 7.5 },
  { kind: 'box', id: 'gate_east_n', minX: 94.6, maxX: 97.4, minZ: -7.5, maxZ: -1.9 },
  { kind: 'box', id: 'gate_east_s', minX: 94.6, maxX: 97.6, minZ: 1.9, maxZ: 7.5 },
  // 南大道跨街月亮门左右实墙（中央拱门洞通透可通行）
  { kind: 'box', id: 'moon_gate_l', minX: -6.1, maxX: -1.5, minZ: 58.3, maxZ: 59.7 },
  { kind: 'box', id: 'moon_gate_r', minX: 1.5, maxX: 6.1, minZ: 58.3, maxZ: 59.7 },
  // 城外边脊与荒坡环抱岩崖/乱石台/苍松峰（与 starter_village_map.png 及 isoMap.ts 1:1 绑定）
  { kind: 'circle', id: 'cliff_nw_summit', x: -286, z: -284, radius: 12 },
  { kind: 'circle', id: 'cliff_nw_inner', x: -262, z: -268, radius: 9 },
  { kind: 'circle', id: 'cliff_nw_west', x: -280, z: -218, radius: 10 },
  { kind: 'circle', id: 'cliff_nw_sw', x: -242, z: -172, radius: 8.5 },
  { kind: 'circle', id: 'cliff_nw_north', x: -218, z: -282, radius: 10 },
  { kind: 'circle', id: 'cliff_nw_ne', x: -172, z: -244, radius: 8.5 },
  { kind: 'circle', id: 'plateau_ne_west', x: 212, z: -268, radius: 11 },
  { kind: 'circle', id: 'plateau_ne_main', x: 282, z: -274, radius: 12 },
  { kind: 'circle', id: 'plateau_ne_east', x: 282, z: -198, radius: 9.5 },
  { kind: 'circle', id: 'peak_west_north', x: -300, z: -135, radius: 11 },
  { kind: 'circle', id: 'peak_west_inner', x: -232, z: -132, radius: 9 },
  { kind: 'circle', id: 'peak_west_south', x: -276, z: 42, radius: 10 },
  { kind: 'circle', id: 'peak_west_mid', x: -300, z: 18, radius: 10 },
];

export const STARTER_VILLAGE_WALL_HALF = 96;
export const STARTER_VILLAGE_WALL_CHAMFER = 18;
export const STARTER_VILLAGE_WALL_STRAIGHT_END = 78; // 96 - 18
export const STARTER_VILLAGE_WALL_DIAG = 174; // 96 * 2 - 18 (|x| + |z| = 174)
export const STARTER_VILLAGE_WALL_GATE_HALF = 6.4;
export const STARTER_VILLAGE_WALL_THICKNESS_HALF = 1.4;

export const STARTER_VILLAGE_BRIDGE_ZS = [-140, 0, 140] as const;
export const STARTER_VILLAGE_BRIDGE_DECK_HALF_Z = 2.2;
export const STARTER_VILLAGE_BRIDGE_RAIL_OUTER_Z = 4.2;
export const STARTER_VILLAGE_BRIDGE_HALF_X = 8.8;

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
 * 以 x = 129.5 为基准做自然双频 S 形蜿蜒（x ∈ [121.3, 137.7]），
 * 保持西岸距城外环路（x = 106）充足净距、东岸避开野外刷怪区（x ≥ 148）。
 */
export function getStarterVillageCreekCenterX(z: number): number {
  return Number(
    (129.5 + Math.sin(z * 0.036) * 5.8 + Math.sin(z * 0.088 + 1.2) * 2.4).toFixed(3),
  );
}

/**
 * 青墨镇村东清溪左右水岸边界 X 坐标（碰撞、导航与客户端渲染共享单一真值）。
 * 在三座拱桥（z = -140 / 0 / 140）附近平滑收束微起伏以贴合桥墩。
 */
export function getStarterVillageCreekEdges(z: number): {
  centerX: number;
  leftX: number;
  rightX: number;
  halfWidth: number;
} {
  const centerX = getStarterVillageCreekCenterX(z);
  const bridgeDist = Math.min(Math.abs(z + 140), Math.abs(z), Math.abs(z - 140));
  const bridgePinch = Math.min(1, Math.max(0, (bridgeDist - 4) / 14));
  const leftWob =
    (Math.sin(z * 0.073 + 0.5) * 0.65 + Math.cos(z * 0.155 + 1.7) * 0.32) * bridgePinch;
  const rightWob =
    (Math.cos(z * 0.068 - 0.8) * 0.65 + Math.sin(z * 0.148 + 0.4) * 0.32) * bridgePinch;
  const leftHalf = 4.7 + leftWob;
  const rightHalf = 4.7 + rightWob;
  return {
    centerX,
    leftX: Number((centerX - leftHalf).toFixed(3)),
    rightX: Number((centerX + rightHalf).toFixed(3)),
    halfWidth: Number(((leftHalf + rightHalf) * 0.5).toFixed(3)),
  };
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
