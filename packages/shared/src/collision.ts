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
