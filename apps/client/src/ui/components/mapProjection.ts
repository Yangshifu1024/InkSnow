import type { MapId } from '@inksnow/shared';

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

/**
 * 计算 2.5D 等距菱形全图视图下每米世界距离对应的 SVG 像素数，保持圆形与真实欧氏距离 1:1 比例。
 */
export function getIsoMapPixelsPerMeter(halfExtent: number, mapSize: number): number {
  return mapSize / (2 * Math.SQRT2 * Math.max(1, halfExtent));
}

/**
 * 将世界坐标 (x, z) 投影到与 2.5D 屏幕一致（顺时针旋转 45°）的菱形全图坐标系：
 * 世界 (-X, -Z) 为屏幕正上（-my），(+X, -Z) 为屏幕正右（+mx），(-Z) 世界正北位于右上方。
 */
export function worldToIsoMapPoint(
  x: number,
  z: number,
  halfExtent: number,
  mapSize: number,
): MapPoint2D {
  const scaleIso = mapSize / (4 * Math.max(1, halfExtent));
  return {
    mx: (x - z) * scaleIso,
    my: (x + z) * scaleIso,
  };
}

/**
 * 将 2.5D 菱形全图 SVG 坐标 (mx, my) 反算为受地图边界约束的世界坐标 (x, z)。
 */
export function isoMapPointToWorld(
  mx: number,
  my: number,
  halfExtent: number,
  mapSize: number,
): WorldPoint2D {
  const safeHalf = Math.max(1, halfExtent);
  const scaleIso = mapSize / (4 * safeHalf);
  const clampCoord = (v: number) => Math.max(-safeHalf, Math.min(safeHalf, v));
  return {
    x: clampCoord((mx + my) / (2 * scaleIso)),
    z: clampCoord((my - mx) / (2 * scaleIso)),
  };
}

/**
 * 将世界坐标 (x, z) 投影到以 (centerX, centerZ) 为原点、半径 viewRadius 米的 2.5D 实时雷达坐标系。
 */
export function worldToIsoRadarPoint(
  x: number,
  z: number,
  centerX: number,
  centerZ: number,
  viewRadius: number,
  mapSize: number,
): MapPoint2D {
  const pxPerMeter = (mapSize * 0.5) / Math.max(1, viewRadius);
  const dx = x - centerX;
  const dz = z - centerZ;
  return {
    mx: ((dx - dz) / Math.SQRT2) * pxPerMeter,
    my: ((dx + dz) / Math.SQRT2) * pxPerMeter,
  };
}

/**
 * 将 2.5D 实时雷达坐标 (mx, my) 反算为受地图边界约束的世界坐标 (x, z)。
 */
export function isoRadarPointToWorld(
  mx: number,
  my: number,
  centerX: number,
  centerZ: number,
  viewRadius: number,
  mapSize: number,
  halfExtent: number,
): WorldPoint2D {
  const safeHalf = Math.max(1, halfExtent);
  const pxPerMeter = (mapSize * 0.5) / Math.max(1, viewRadius);
  const u = mx / pxPerMeter;
  const v = my / pxPerMeter;
  const clampCoord = (val: number) => Math.max(-safeHalf, Math.min(safeHalf, val));
  return {
    x: clampCoord(centerX + (u + v) / Math.SQRT2),
    z: clampCoord(centerZ + (v - u) / Math.SQRT2),
  };
}

export interface DiamondVerticesUv {
  top: [number, number];
  right: [number, number];
  bottom: [number, number];
  left: [number, number];
}

export const DEFAULT_2TO1_DIAMOND_UV: DiamondVerticesUv = {
  top: [0.5, 0.03125],
  right: [0.96875, 0.5],
  bottom: [0.5, 0.96875],
  left: [0.03125, 0.5],
};

/**
 * 登记已完成「严格 2:1 独立菱形设定母图 + 地形布局对齐」的地图。
 * 未登记的地图自动保持既有 1:1 舆图映射，确保现网玩家点位零偏移。
 */
export const CALIBRATED_2TO1_MAPS: Partial<
  Record<MapId, { url: string; uv: DiamondVerticesUv }>
> = {
  starter_village: {
    url: './assets/iso/ui/starter_village_map.webp',
    uv: {
      top: [0.5, 0.041016],
      right: [0.912109, 0.498047],
      bottom: [0.5, 0.955078],
      left: [0.087891, 0.498047],
    },
  },
};

/**
 * 根据菱形四顶点归一化锚点计算 SVG `<image>` 放置矩形，使母图真实菱形边界精确对齐世界坐标边界。
 */
export function computeCalibratedImageRect(
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  uv: DiamondVerticesUv,
): { x: number; y: number; w: number; h: number } {
  const spanU = Math.max(0.01, uv.right[0] - uv.left[0]);
  const spanV = Math.max(0.01, uv.bottom[1] - uv.top[1]);
  const w = (maxX - minX) / spanU;
  const h = (maxY - minY) / spanV;
  return {
    x: minX - uv.left[0] * w,
    y: minY - uv.top[1] * h,
    w,
    h,
  };
}

/**
 * 将世界坐标 (x, z) 投影到严格 2:1 等距菱形全图坐标系（width = mapWidth, height = mapWidth / 2）。
 */
export function worldToIsoMapPoint2To1(
  x: number,
  z: number,
  halfExtent: number,
  mapWidth: number,
): MapPoint2D {
  const scaleIso = mapWidth / (4 * Math.max(1, halfExtent));
  return {
    mx: (x - z) * scaleIso,
    my: (x + z) * scaleIso * 0.5,
  };
}

/**
 * 将严格 2:1 等距菱形全图坐标 (mx, my) 反算为受地图边界约束的世界坐标 (x, z)。
 */
export function isoMapPointToWorld2To1(
  mx: number,
  my: number,
  halfExtent: number,
  mapWidth: number,
): WorldPoint2D {
  const safeHalf = Math.max(1, halfExtent);
  const scaleIso = mapWidth / (4 * safeHalf);
  const clampCoord = (v: number) => Math.max(-safeHalf, Math.min(safeHalf, v));
  const sum = (my * 2) / scaleIso;
  const diff = mx / scaleIso;
  return {
    x: clampCoord((sum + diff) * 0.5),
    z: clampCoord((sum - diff) * 0.5),
  };
}

/**
 * 将世界坐标 (x, z) 投影到以 (centerX, centerZ) 为原点的严格 2:1 实时雷达坐标系。
 */
export function worldToIsoRadarPoint2To1(
  x: number,
  z: number,
  centerX: number,
  centerZ: number,
  viewRadius: number,
  mapSize: number,
): MapPoint2D {
  const pxPerMeter = (mapSize * 0.5) / Math.max(1, viewRadius);
  const dx = x - centerX;
  const dz = z - centerZ;
  return {
    mx: ((dx - dz) / Math.SQRT2) * pxPerMeter,
    my: ((dx + dz) / Math.SQRT2) * pxPerMeter * 0.5,
  };
}

/**
 * 将严格 2:1 实时雷达坐标 (mx, my) 反算为受地图边界约束的世界坐标 (x, z)。
 */
export function isoRadarPointToWorld2To1(
  mx: number,
  my: number,
  centerX: number,
  centerZ: number,
  viewRadius: number,
  mapSize: number,
  halfExtent: number,
): WorldPoint2D {
  const safeHalf = Math.max(1, halfExtent);
  const pxPerMeter = (mapSize * 0.5) / Math.max(1, viewRadius);
  const u = mx / pxPerMeter;
  const v = (my * 2) / pxPerMeter;
  const clampCoord = (val: number) => Math.max(-safeHalf, Math.min(safeHalf, val));
  return {
    x: clampCoord(centerX + (u + v) / Math.SQRT2),
    z: clampCoord(centerZ + (v - u) / Math.SQRT2),
  };
}

/**
 * 将角色朝向 yaw (= atan2(dx, dz)) 换算为以 2.5D 屏幕上方向（-my）为 0° 的顺时针箭头角度 [0, 360)。
 */
export function yawToIsoMapHeadingDeg(yaw: number): number {
  const deg = 225 - (yaw * 180) / Math.PI;
  const wrapped = ((deg % 360) + 360) % 360;
  return wrapped === 360 ? 0 : wrapped;
}

/**
 * 将世界空间矩形（支持 rotationYaw 旋转，符号与 IsoMap 碰撞盒一致）投影为 SVG polygon points 字符串。
 */
export function worldRectToIsoPolygonPoints(
  cx: number,
  cz: number,
  w: number,
  d: number,
  project: (x: number, z: number) => MapPoint2D,
  rotationYaw = 0,
): string {
  const hw = w * 0.5;
  const hd = d * 0.5;
  const cosY = Math.cos(rotationYaw);
  const sinY = Math.sin(rotationYaw);
  const corners: ReadonlyArray<[number, number]> = [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd],
  ];
  return corners
    .map(([lx, lz]) => {
      const dx = lx * cosY + lz * sinY;
      const dz = -lx * sinY + lz * cosY;
      const pt = project(cx + dx, cz + dz);
      return `${pt.mx.toFixed(1)},${pt.my.toFixed(1)}`;
    })
    .join(' ');
}

/**
 * 将世界地图边界 [-halfExtent, +halfExtent]² 投影为 2.5D 等距菱形 SVG polygon points 字符串。
 */
export function worldBoundsToIsoDiamondPoints(
  halfExtent: number,
  project: (x: number, z: number) => MapPoint2D,
): string {
  const corners: ReadonlyArray<[number, number]> = [
    [-halfExtent, -halfExtent],
    [halfExtent, -halfExtent],
    [halfExtent, halfExtent],
    [-halfExtent, halfExtent],
  ];
  return corners
    .map(([x, z]) => {
      const pt = project(x, z);
      return `${pt.mx.toFixed(1)},${pt.my.toFixed(1)}`;
    })
    .join(' ');
}

export interface ProjectedNavPath {
  points: MapPoint2D[];
  pointsAttr: string;
  dest: MapPoint2D;
}

/**
 * 将角色当前位置与剩余寻路拐点序列投影为 SVG polyline 所需的点集与终点坐标。
 */
export function buildProjectedNavPath(
  origin: WorldPoint2D,
  waypoints: ReadonlyArray<WorldPoint2D>,
  project: (x: number, z: number) => MapPoint2D,
): ProjectedNavPath | null {
  if (waypoints.length === 0) return null;
  const points = [origin, ...waypoints].map((p) => project(p.x, p.z));
  const pointsAttr = points
    .map((pt) => `${pt.mx.toFixed(1)},${pt.my.toFixed(1)}`)
    .join(' ');
  return {
    points,
    pointsAttr,
    dest: points[points.length - 1]!,
  };
}
