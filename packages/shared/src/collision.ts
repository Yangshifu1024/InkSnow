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

/**
 * 轻量确定性地形高度函数（前后端共享）：
 * 主城与野外安全营地保持绝对平坦；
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
