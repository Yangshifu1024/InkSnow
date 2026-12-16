const COMPASS_LABELS = [
  '正北',
  '东北',
  '正东',
  '东南',
  '正南',
  '西南',
  '正西',
  '西北',
] as const;

export interface MapPoint2D {
  mx: number;
  my: number;
}

export interface WorldPoint2D {
  x: number;
  z: number;
}

/**
 * 将世界坐标 (x, z) 投影到中心为 (0, 0)、边长为 mapSize 的正北朝上地图坐标系。
 * 世界 -Z 为正北（上方 -my），+Z 为正南（下方 +my），+X 为正东（右侧 +mx）。
 */
export function worldToMapPoint(
  x: number,
  z: number,
  halfExtent: number,
  mapSize: number,
): MapPoint2D {
  const scale = mapSize / Math.max(1, halfExtent * 2);
  return {
    mx: x * scale,
    my: z * scale,
  };
}

/**
 * 将正北朝上地图坐标 (mx, my) 反算为受地图边界约束的世界坐标 (x, z)。
 */
export function mapPointToWorld(
  mx: number,
  my: number,
  halfExtent: number,
  mapSize: number,
): WorldPoint2D {
  const safeHalf = Math.max(1, halfExtent);
  const scale = mapSize / (safeHalf * 2);
  const clampCoord = (v: number) => Math.max(-safeHalf, Math.min(safeHalf, v));
  return {
    x: clampCoord(mx / scale),
    z: clampCoord(my / scale),
  };
}

/**
 * 将角色朝向 yaw (= atan2(dx, dz)) 换算为以正北（SVG 向上 -Y）为 0° 的顺时针罗盘角度 [0, 360)。
 */
export function yawToMapHeadingDeg(yaw: number): number {
  const deg = 180 - (yaw * 180) / Math.PI;
  const wrapped = ((deg % 360) + 360) % 360;
  return wrapped === 360 ? 0 : wrapped;
}

/**
 * 将角色朝向 yaw 格式化为八方位中文罗盘文字。
 */
export function formatCompassDirection(yaw: number): string {
  const deg = yawToMapHeadingDeg(yaw);
  const idx = Math.round(deg / 45) % COMPASS_LABELS.length;
  return COMPASS_LABELS[idx];
}
