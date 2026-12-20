import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ISO_DEFAULT_CELL_SIZE,
  ISO_HALF_H,
  ISO_HALF_W,
  IsoCellFlag,
  STARTER_VILLAGE_BRIDGE_DECK_HALF_Z,
  STARTER_VILLAGE_BRIDGE_HALF_X,
  STARTER_VILLAGE_BRIDGE_RAIL_OUTER_Z,
  STARTER_VILLAGE_BRIDGE_ZS,
  STARTER_VILLAGE_WALL_GATE_HALF,
  STARTER_VILLAGE_WALL_HALF,
  STARTER_VILLAGE_WALL_STRAIGHT_END,
  STARTER_VILLAGE_WALL_THICKNESS_HALF,
  TAOXI_BRIDGES,
  TAOXI_CREEK_HALF_WIDTH,
  getPolylineNearest,
  getStarterVillageCreekCenterX,
  getStarterVillageCreekEdges,
  getTaoxiCreekNearest,
} from '../packages/shared/dist/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');
export const TILED_DIR = path.join(ROOT_DIR, 'assets/tiled');
export const TILESETS_DIR = path.join(TILED_DIR, 'tilesets');
export const MAPS_DIR = path.join(TILED_DIR, 'maps');
export const PUBLIC_ISO_DIR = path.join(ROOT_DIR, 'apps/client/public/assets/iso');
export const PUBLIC_MAPS_DIR = path.join(PUBLIC_ISO_DIR, 'maps');
export const GENERATED_SHARED_PATH = path.join(ROOT_DIR, 'packages/shared/src/generated/tiledMaps.ts');

export const TILED_VERSION = '1.12.2';
export const FORMAT_VERSION = '1.10';
export const CELL_SIZE = ISO_DEFAULT_CELL_SIZE; // 2m
export const TILE_WIDTH = 2 * CELL_SIZE * ISO_HALF_W; // 112
export const TILE_HEIGHT = 2 * CELL_SIZE * ISO_HALF_H; // 56
export const PX_PER_METER = TILE_HEIGHT / CELL_SIZE; // 28
export const PX_PER_WORLD_METER_VISUAL = ISO_HALF_W * Math.SQRT2; // ~39.598

export const TILESET_FIRSTGIDS = [
  { name: 'collision_flags', firstgid: 1, source: '../tilesets/collision_flags.tsj' },
  { name: 'buildings', firstgid: 101, source: '../tilesets/buildings.tsj' },
  { name: 'landmarks', firstgid: 1101, source: '../tilesets/landmarks.tsj' },
  { name: 'props', firstgid: 2101, source: '../tilesets/props.tsj' },
  { name: 'npcs', firstgid: 3101, source: '../tilesets/npcs.tsj' },
  { name: 'tiles', firstgid: 4101, source: '../tilesets/tiles.tsj' },
];

export const COLLISION_FLAG_TO_GID = new Map([
  [IsoCellFlag.BLOCKED, 2], // 32
  [IsoCellFlag.WATER, 3], // 64
  [IsoCellFlag.LOS_BLOCKED, 4], // 96 (also BLOCKED | WATER)
]);

export const GID_TO_COLLISION_ACTION = new Map([
  [1, { kind: 'clear' }],
  [2, { kind: 'set', flag: IsoCellFlag.BLOCKED }],
  [3, { kind: 'set', flag: IsoCellFlag.WATER }],
  [4, { kind: 'set', flag: IsoCellFlag.LOS_BLOCKED }],
]);

export function round2(v) {
  return Number(v.toFixed(2));
}

export function round3(v) {
  return Number(v.toFixed(3));
}

export function worldToTiled(wx, wz, halfExtent) {
  return {
    x: round2((wx + halfExtent) * PX_PER_METER),
    y: round2((wz + halfExtent) * PX_PER_METER),
  };
}

export function tiledToWorld(ox, oy, halfExtent) {
  return {
    x: round3(ox / PX_PER_METER - halfExtent),
    z: round3(oy / PX_PER_METER - halfExtent),
  };
}

export function propsToRecord(properties) {
  const rec = {};
  for (const p of properties ?? []) {
    rec[p.name] = p.value;
  }
  return rec;
}

export function makeTiledProp(name, value) {
  if (typeof value === 'boolean') return { name, type: 'bool', value };
  if (typeof value === 'number') {
    if (Number.isInteger(value) && !name.toLowerCase().includes('alpha') && !name.toLowerCase().includes('scale') && !name.toLowerCase().includes('yaw') && !name.toLowerCase().includes('width') && !name.toLowerCase().includes('half')) {
      return { name, type: 'int', value };
    }
    return { name, type: 'float', value };
  }
  return { name, type: 'string', value: String(value) };
}

export function loadTilesetCatalog() {
  const byName = new Map();
  const byGid = new Map();
  const byAssetKey = new Map(); // `${name}:${assetKey}` -> { gid, tile, tilesetName, props }

  for (const entry of TILESET_FIRSTGIDS) {
    const abs = path.join(TILESETS_DIR, `${entry.name}.tsj`);
    if (!fs.existsSync(abs)) {
      throw new Error(`Missing tileset file: ${abs} (run pnpm tiled:sync first)`);
    }
    const tsj = JSON.parse(fs.readFileSync(abs, 'utf8'));
    byName.set(entry.name, { ...entry, tsj });
    for (const tile of tsj.tiles ?? []) {
      const gid = entry.firstgid + tile.id;
      const props = propsToRecord(tile.properties);
      const info = { gid, tile, tilesetName: entry.name, props };
      byGid.set(gid, info);
      if (typeof props.assetKey === 'string') {
        byAssetKey.set(`${entry.name}:${props.assetKey}`, info);
      }
    }
  }
  return { byName, byGid, byAssetKey };
}

export function resolvePropTile(catalog, prop) {
  const candidates = [];
  if (prop.kind === 'building' || prop.kind === 'gate') {
    candidates.push('buildings', 'landmarks', 'props');
  } else if (
    prop.kind === 'terrain_landmark' ||
    prop.kind === 'bridge' ||
    prop.kind === 'furnace' ||
    prop.kind === 'stall' ||
    prop.kind === 'dye_rack' ||
    prop.kind === 'waterwheel' ||
    prop.kind === 'waypoint'
  ) {
    candidates.push('landmarks', 'buildings', 'props');
  } else {
    candidates.push('props', 'landmarks', 'buildings');
  }

  const keyCandidates = [prop.assetKey];
  const stripped = prop.assetKey.replace(/^prop_/, '');
  if (stripped !== prop.assetKey) keyCandidates.push(stripped);
  if (prop.kind === 'lantern') keyCandidates.push('lantern');
  if (prop.kind && !keyCandidates.includes(prop.kind)) keyCandidates.push(prop.kind);

  for (const ts of candidates) {
    for (const k of keyCandidates) {
      const hit = catalog.byAssetKey.get(`${ts}:${k}`);
      if (hit) return hit;
    }
  }
  return null;
}

export function sampleCatmullRomPolyline(pts, stepMeters = 6) {
  if (pts.length < 2) return pts.map((p) => ({ x: p.x, z: p.z }));
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const segLen = Math.hypot(p2.x - p1.x, p2.z - p1.z);
    const steps = Math.max(4, Math.ceil(segLen / stepMeters));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const t2 = t * t;
      const t3 = t2 * t;
      out.push({
        x: round2(
          0.5 *
            (2 * p1.x +
              (-p0.x + p2.x) * t +
              (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
              (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
        ),
        z: round2(
          0.5 *
            (2 * p1.z +
              (-p0.z + p2.z) * t +
              (2 * p0.z - 5 * p1.z + 4 * p2.z - p3.z) * t2 +
              (-p0.z + 3 * p1.z - 3 * p2.z + p3.z) * t3),
        ),
      });
    }
  }
  const last = pts[pts.length - 1];
  out.push({ x: last.x, z: last.z });
  return out;
}

export function stampBoxBlocked(cellMap, gridDim, halfExtent, cellSize, cx, cz, halfW, halfD, flag) {
  const bound = Math.hypot(halfW, halfD) + cellSize;
  const minGx = Math.max(0, Math.floor((cx - bound + halfExtent) / cellSize));
  const maxGx = Math.min(gridDim - 1, Math.floor((cx + bound + halfExtent) / cellSize));
  const minGz = Math.max(0, Math.floor((cz - bound + halfExtent) / cellSize));
  const maxGz = Math.min(gridDim - 1, Math.floor((cz + bound + halfExtent) / cellSize));
  for (let gz = minGz; gz <= maxGz; gz++) {
    for (let gx = minGx; gx <= maxGx; gx++) {
      const wx = -halfExtent + (gx + 0.5) * cellSize;
      const wz = -halfExtent + (gz + 0.5) * cellSize;
      if (Math.abs(wx - cx) <= halfW && Math.abs(wz - cz) <= halfD) {
        const key = gz * gridDim + gx;
        cellMap.set(key, (cellMap.get(key) ?? 0) | flag);
      }
    }
  }
}

export function stampStaticColliderBlocked(cellMap, gridDim, halfExtent, cellSize, col, flag) {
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
        if (wx >= col.minX - pad && wx <= col.maxX + pad && wz >= col.minZ - pad && wz <= col.maxZ + pad) {
          const key = gz * gridDim + gx;
          cellMap.set(key, (cellMap.get(key) ?? 0) | flag);
        }
      }
    }
  } else {
    const r =
      col.id.startsWith('col_tree_') || col.id.startsWith('col_table_')
        ? col.radius + 0.15
        : col.radius + 0.35;
    const minGx = Math.max(0, Math.floor((col.x - r + halfExtent) / cellSize));
    const maxGx = Math.min(gridDim - 1, Math.floor((col.x + r + halfExtent) / cellSize));
    const minGz = Math.max(0, Math.floor((col.z - r + halfExtent) / cellSize));
    const maxGz = Math.min(gridDim - 1, Math.floor((col.z + r + halfExtent) / cellSize));
    for (let gz = minGz; gz <= maxGz; gz++) {
      const cellMinZ = -halfExtent + gz * cellSize;
      const cellMaxZ = cellMinZ + cellSize;
      const nearZ = Math.max(cellMinZ, Math.min(cellMaxZ, col.z));
      for (let gx = minGx; gx <= maxGx; gx++) {
        const cellMinX = -halfExtent + gx * cellSize;
        const cellMaxX = cellMinX + cellSize;
        const nearX = Math.max(cellMinX, Math.min(cellMaxX, col.x));
        if (Math.hypot(col.x - nearX, col.z - nearZ) <= r) {
          const key = gz * gridDim + gx;
          cellMap.set(key, (cellMap.get(key) ?? 0) | flag);
        }
      }
    }
  }
}

export function clearCircleWalkable(cellMap, gridDim, halfExtent, cellSize, cx, cz, radius) {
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

/**
 * Computes deterministic automatic blockedCells from static colliders + formula walls/rivers.
 * Any delta between this and hand-edited/legacy cells is stored losslessly in `collision_grid`.
 */
export function computeAutoBlockedCells(mapId, halfExtent, cellSize, staticColliders, riverSpec) {
  const gridDim = Math.round((halfExtent * 2) / cellSize);
  const cellMap = new Map();

  if (mapId === 'starter_village') {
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
    for (const bz of STARTER_VILLAGE_BRIDGE_ZS) {
      const bridgeX = getStarterVillageCreekCenterX(bz);
      const minX = bridgeX - (STARTER_VILLAGE_BRIDGE_HALF_X - 0.8);
      const maxX = bridgeX + (STARTER_VILLAGE_BRIDGE_HALF_X - 0.8);
      const minGx = Math.max(0, Math.floor((minX + halfExtent) / cellSize));
      const maxGx = Math.min(gridDim - 1, Math.floor((maxX + halfExtent) / cellSize));
      const minGz = Math.max(0, Math.floor((bz - STARTER_VILLAGE_BRIDGE_RAIL_OUTER_Z + halfExtent) / cellSize));
      const maxGz = Math.min(gridDim - 1, Math.floor((bz + STARTER_VILLAGE_BRIDGE_RAIL_OUTER_Z + halfExtent) / cellSize));
      for (let gz = minGz; gz <= maxGz; gz++) {
        const wz = -halfExtent + (gz + 0.5) * cellSize;
        const absDz = Math.abs(wz - bz);
        if (absDz <= STARTER_VILLAGE_BRIDGE_DECK_HALF_Z || absDz > STARTER_VILLAGE_BRIDGE_RAIL_OUTER_Z) continue;
        for (let gx = minGx; gx <= maxGx; gx++) {
          const idx = gz * gridDim + gx;
          if (!cellMap.has(idx)) cellMap.set(idx, IsoCellFlag.BLOCKED);
        }
      }
    }
    const wallH = STARTER_VILLAGE_WALL_HALF;
    const wallE = STARTER_VILLAGE_WALL_STRAIGHT_END;
    const gateG = STARTER_VILLAGE_WALL_GATE_HALF;
    const wallSegments = [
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
        stampBoxBlocked(
          cellMap,
          gridDim,
          halfExtent,
          cellSize,
          x0 + (x1 - x0) * t,
          z0 + (z1 - z0) * t,
          STARTER_VILLAGE_WALL_THICKNESS_HALF,
          STARTER_VILLAGE_WALL_THICKNESS_HALF,
          IsoCellFlag.LOS_BLOCKED,
        );
      }
    }
    for (const [gx, gz] of [[0, -174], [0, 174], [-174, 0], [174, 0]]) {
      clearCircleWalkable(cellMap, gridDim, halfExtent, cellSize, gx, gz, 2.6);
    }
    const colliderFlag = (id) => {
      if (id.startsWith('pond_')) return IsoCellFlag.BLOCKED | IsoCellFlag.WATER;
      if (id.startsWith('col_tree_') || id.startsWith('col_table_')) return IsoCellFlag.BLOCKED;
      return IsoCellFlag.LOS_BLOCKED;
    };
    for (const col of staticColliders) {
      stampStaticColliderBlocked(cellMap, gridDim, halfExtent, cellSize, col, colliderFlag(col.id));
    }
  } else if (mapId === 'taoxi_road') {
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
    for (const col of staticColliders) {
      const flag =
        col.id.startsWith('col_tree_') || col.id.startsWith('col_table_')
          ? IsoCellFlag.BLOCKED
          : IsoCellFlag.LOS_BLOCKED;
      stampStaticColliderBlocked(cellMap, gridDim, halfExtent, cellSize, col, flag);
    }
  } else {
    if (riverSpec && riverSpec.controlPoints.length >= 2) {
      const riverPoly = sampleCatmullRomPolyline(riverSpec.controlPoints, 6);
      for (let gz = 0; gz < gridDim; gz++) {
        for (let gx = 0; gx < gridDim; gx++) {
          const wx = -halfExtent + (gx + 0.5) * cellSize;
          const wz = -halfExtent + (gz + 0.5) * cellSize;
          const near = getPolylineNearest(riverPoly, wx, wz, riverSpec.halfWidth + 0.6);
          if (!near.inWater) continue;
          const onBridge = riverSpec.bridges.some((br) =>
            br.axis === 'ew'
              ? Math.abs(wx - br.x) <= br.halfAlong && Math.abs(wz - br.z) <= br.deckHalfAcross + 0.4
              : Math.abs(wz - br.z) <= br.halfAlong && Math.abs(wx - br.x) <= br.deckHalfAcross + 0.4,
          );
          if (!onBridge) {
            cellMap.set(gz * gridDim + gx, IsoCellFlag.WATER | IsoCellFlag.BLOCKED);
          }
        }
      }
    }
    for (const col of staticColliders) {
      const flag =
        col.id.startsWith('col_tree_') || col.id.startsWith('col_table_')
          ? IsoCellFlag.BLOCKED
          : IsoCellFlag.LOS_BLOCKED;
      stampStaticColliderBlocked(cellMap, gridDim, halfExtent, cellSize, col, flag);
    }
  }

  return cellMap;
}
