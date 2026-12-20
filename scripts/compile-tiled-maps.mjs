import fs from 'node:fs';
import path from 'node:path';
import {
  MAP_ORDER,
  WORLD_MAPS,
  getNpcsForMap,
} from '../packages/shared/dist/index.js';
import {
  CELL_SIZE,
  GENERATED_SHARED_PATH,
  GID_TO_COLLISION_ACTION,
  MAPS_DIR,
  PUBLIC_MAPS_DIR,
  PX_PER_METER,
  computeAutoBlockedCells,
  loadTilesetCatalog,
  propsToRecord,
  round2,
  round3,
  tiledToWorld,
} from './tiled-shared.mjs';

const FLIP_FLAGS_MASK = 0xe0000000;

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i];
    if (!t.startsWith('--')) continue;
    const key = t.slice(2);
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) {
      out[key] = next;
      i++;
    } else {
      out[key] = true;
    }
  }
  return out;
}

function findLayer(tmj, name) {
  return (tmj.layers ?? []).find((l) => l.name === name);
}

function isInsideCollider(col, x, z, radius = 0.55) {
  if (col.kind === 'box') {
    const cx = Math.max(col.minX, Math.min(col.maxX, x));
    const cz = Math.max(col.minZ, Math.min(col.maxZ, z));
    return Math.hypot(x - cx, z - cz) < radius - 1e-6;
  }
  return Math.hypot(x - col.x, z - col.z) < col.radius + radius - 1e-6;
}

function buildMapGidResolver(tmj, catalog) {
  const byLocalGid = new Map();
  let collisionFirstGid = 1;
  for (const tsRef of tmj.tilesets ?? []) {
    const tsName = path.basename(String(tsRef.source ?? ''), '.tsj');
    const entry = catalog.byName.get(tsName);
    if (!entry) continue;
    if (tsName === 'collision_flags') {
      collisionFirstGid = tsRef.firstgid;
    }
    for (const tile of entry.tsj.tiles ?? []) {
      const gid = tsRef.firstgid + tile.id;
      const props = propsToRecord(tile.properties);
      byLocalGid.set(gid, { gid, tile, tilesetName: tsName, props });
    }
  }
  return { byLocalGid, collisionFirstGid };
}

function compileTmj(mapId, tmjPath, catalog) {
  const tmj = JSON.parse(fs.readFileSync(tmjPath, 'utf8'));
  const { byLocalGid, collisionFirstGid } = buildMapGidResolver(tmj, catalog);
  const mapProps = propsToRecord(tmj.properties);
  const cfg = WORLD_MAPS[mapId];
  if (!cfg) throw new Error(`Unknown mapId in Tiled maps dir: ${mapId}`);

  const cellSize = Number(mapProps.cellSize ?? CELL_SIZE);
  const halfExtent = Number(mapProps.halfExtent ?? cfg.halfExtent);
  const gridDim = Number(tmj.width ?? Math.round((halfExtent * 2) / cellSize));

  const theme = {
    skyHex: String(mapProps.themeSkyHex ?? cfg.theme.skyHex),
    groundHex: String(mapProps.themeGroundHex ?? cfg.theme.groundHex),
    accentHex: String(mapProps.themeAccentHex ?? cfg.theme.accentHex),
    foliageHex: String(mapProps.themeFoliageHex ?? cfg.theme.foliageHex),
    waterHex: String(mapProps.themeWaterHex ?? cfg.theme.waterHex),
  };
  const ambientLight = {
    tintHex: String(mapProps.ambientTintHex ?? '#ffffff'),
    darknessAlpha: Number(mapProps.ambientDarknessAlpha ?? 0),
  };

  // 1) ground_decals
  const decals = [];
  const decalsLayer = findLayer(tmj, 'ground_decals');
  for (const obj of decalsLayer?.objects ?? []) {
    const p = propsToRecord(obj.properties);
    const kind = String(p.decalKind ?? obj.name ?? 'dirt_path');
    const colorHex = String(p.colorHex ?? '#c6ad84');
    const alpha = typeof p.alpha === 'number' ? p.alpha : undefined;
    if (Array.isArray(obj.polyline) && obj.polyline.length >= 2) {
      const points = obj.polyline.map((rel) => {
        const w = tiledToWorld(obj.x + rel.x, obj.y + rel.y, halfExtent);
        return { x: round2(w.x), z: round2(w.z) };
      });
      const spec = {
        kind,
        x: typeof p.centerX === 'number' ? round2(p.centerX) : round2(points[0].x),
        z: typeof p.centerZ === 'number' ? round2(p.centerZ) : round2(points[0].z),
        w: typeof p.w === 'number' ? round2(p.w) : 8,
        d: typeof p.d === 'number' ? round2(p.d) : 0,
        colorHex,
        ...(alpha !== undefined ? { alpha } : {}),
        points,
      };
      decals.push(spec);
    } else {
      const w = typeof p.w === 'number' ? p.w : obj.width / PX_PER_METER;
      const d = typeof p.d === 'number' ? p.d : obj.height / PX_PER_METER;
      const center = tiledToWorld(obj.x + obj.width * 0.5, obj.y + obj.height * 0.5, halfExtent);
      const spec = {
        kind,
        x: round2(center.x),
        z: round2(center.z),
        w: round2(w),
        d: round2(d),
        colorHex,
        ...(alpha !== undefined ? { alpha } : {}),
      };
      decals.push(spec);
    }
  }

  // 2) colliders + riverSpec
  const staticColliders = [];
  let riverControlPoints = null;
  let riverHalfWidth = 4.5;
  let riverColorHex;
  const riverBridges = [];

  const collidersLayer = findLayer(tmj, 'colliders');
  for (const obj of collidersLayer?.objects ?? []) {
    const p = propsToRecord(obj.properties);
    if (p.formulaManaged === true) continue;

    if (obj.type === 'collider_box') {
      const minW = tiledToWorld(obj.x, obj.y, halfExtent);
      const maxW = tiledToWorld(obj.x + obj.width, obj.y + obj.height, halfExtent);
      staticColliders.push({
        kind: 'box',
        id: String(p.colliderId ?? obj.name ?? `box_${obj.id}`),
        minX: round3(minW.x),
        maxX: round3(maxW.x),
        minZ: round3(minW.z),
        maxZ: round3(maxW.z),
      });
    } else if (obj.type === 'collider_circle' || obj.ellipse) {
      const radius = round3((Math.max(obj.width, obj.height) * 0.5) / PX_PER_METER);
      const center = tiledToWorld(obj.x + obj.width * 0.5, obj.y + obj.height * 0.5, halfExtent);
      staticColliders.push({
        kind: 'circle',
        id: String(p.colliderId ?? obj.name ?? `circle_${obj.id}`),
        x: round3(center.x),
        z: round3(center.z),
        radius,
      });
    } else if (obj.type === 'river_channel' && Array.isArray(obj.polyline) && obj.polyline.length >= 2) {
      riverControlPoints = obj.polyline.map((rel) => {
        const w = tiledToWorld(obj.x + rel.x, obj.y + rel.y, halfExtent);
        return { x: round2(w.x), z: round2(w.z) };
      });
      riverHalfWidth = Number(p.halfWidth ?? 4.5);
      if (typeof p.colorHex === 'string') riverColorHex = p.colorHex;
    } else if (obj.type === 'river_bridge') {
      const center = tiledToWorld(obj.x + obj.width * 0.5, obj.y + obj.height * 0.5, halfExtent);
      const axis = p.axis === 'ew' ? 'ew' : 'ns';
      riverBridges.push({
        id: String(p.bridgeId ?? obj.name ?? `bridge_${obj.id}`),
        x: round2(center.x),
        z: round2(center.z),
        axis,
        halfAlong: Number(p.halfAlong ?? (axis === 'ew' ? obj.width : obj.height) * 0.5 / PX_PER_METER),
        deckHalfAcross: Number(p.deckHalfAcross ?? (axis === 'ew' ? obj.height : obj.width) * 0.5 / PX_PER_METER),
        railOuterAcross: Number(p.railOuterAcross ?? 4.2),
        assetKey: String(p.assetKey ?? ''),
      });
    }
  }

  const riverSpec = riverControlPoints
    ? {
        controlPoints: riverControlPoints,
        halfWidth: riverHalfWidth,
        bridges: riverBridges,
        ...(riverColorHex ? { colorHex: riverColorHex } : {}),
      }
    : null;

  // 3) props_and_buildings
  const props = [];
  const propsLayer = findLayer(tmj, 'props_and_buildings');
  for (const obj of propsLayer?.objects ?? []) {
    const p = propsToRecord(obj.properties);
    const rawGid = typeof obj.gid === 'number' ? obj.gid & ~FLIP_FLAGS_MASK : 0;
    const tileInfo = rawGid ? (byLocalGid.get(rawGid) ?? catalog.byGid.get(rawGid)) : null;
    const pos = tiledToWorld(obj.x, obj.y, halfExtent);

    const inferredAssetKey = tileInfo?.props?.assetKey ?? '';
    const inferredCategory = tileInfo?.props?.category;
    const assetKey = String(p.assetKey ?? inferredAssetKey);
    const kind = String(
      p.propKind ??
        obj.type ??
        (inferredCategory === 'building'
          ? 'building'
          : inferredCategory === 'landmark'
            ? 'terrain_landmark'
            : assetKey),
    );
    const defaultW =
      typeof tileInfo?.props?.worldUnitsWidth === 'number' ? tileInfo.props.worldUnitsWidth : 4;

    const spec = {
      id: String(p.propId ?? obj.name ?? `prop_${obj.id}`),
      kind,
      assetKey,
      x: round2(pos.x),
      z: round2(pos.z),
      w: typeof p.w === 'number' ? round2(p.w) : round2(defaultW),
      d: typeof p.d === 'number' ? round2(p.d) : round2(defaultW),
    };
    if (p.label !== undefined) spec.label = String(p.label);
    else if (typeof tileInfo?.props?.label === 'string') spec.label = tileInfo.props.label;
    if (typeof p.rotationYaw === 'number') spec.rotationYaw = p.rotationYaw;
    if (typeof p.scale === 'number') spec.scale = p.scale;
    if (typeof p.lightHex === 'string') spec.lightHex = p.lightHex;
    if (typeof p.isOpenPavilion === 'boolean') spec.isOpenPavilion = p.isOpenPavilion;
    props.push(spec);
  }

  // 4) zones_and_objects
  const zones = [];
  const gameObjects = [];
  const zonesLayer = findLayer(tmj, 'zones_and_objects');
  for (const obj of zonesLayer?.objects ?? []) {
    const p = propsToRecord(obj.properties);
    if (obj.type === 'zone' || obj.ellipse) {
      const radius = round2((Math.max(obj.width, obj.height) * 0.5) / PX_PER_METER);
      const center = tiledToWorld(obj.x + obj.width * 0.5, obj.y + obj.height * 0.5, halfExtent);
      zones.push({
        id: String(p.zoneId ?? obj.name ?? `zone_${obj.id}`),
        name: String(obj.name ?? p.zoneId ?? '区域'),
        x: round2(center.x),
        z: round2(center.z),
        radius,
        isSafe: Boolean(p.isSafe),
        tintHex: String(p.tintHex ?? '#fbbf24'),
      });
    } else if (obj.type === 'game_object' || obj.point) {
      const pos = tiledToWorld(obj.x, obj.y, halfExtent);
      const item = {
        id: String(p.objId ?? obj.name ?? `obj_${obj.id}`),
        kind: String(p.objKind ?? 'waypoint'),
        name: String(obj.name ?? ''),
        x: round2(pos.x),
        z: round2(pos.z),
      };
      if (typeof p.targetMapId === 'string') item.targetMapId = p.targetMapId;
      gameObjects.push(item);
    }
  }

  // 5) Recompute blockedCells + apply collision_grid overrides
  const cellMap = computeAutoBlockedCells(mapId, halfExtent, cellSize, staticColliders, riverSpec);
  const gridLayer = findLayer(tmj, 'collision_grid');
  if (gridLayer && Array.isArray(gridLayer.data)) {
    for (let idx = 0; idx < gridLayer.data.length; idx++) {
      const rawGid = gridLayer.data[idx] & ~FLIP_FLAGS_MASK;
      if (rawGid === 0) continue;
      const normalizedFlagGid = rawGid - collisionFirstGid + 1;
      const action = GID_TO_COLLISION_ACTION.get(normalizedFlagGid);
      if (!action) continue;
      if (action.kind === 'clear') cellMap.delete(idx);
      else cellMap.set(idx, action.flag);
    }
  }

  // Validate NPCs & spawn point against static colliders
  const warnings = [];
  for (const col of staticColliders) {
    if (isInsideCollider(col, cfg.spawnPoint.x, cfg.spawnPoint.z, 0.55)) {
      warnings.push(`[${mapId}] spawn (${cfg.spawnPoint.x}, ${cfg.spawnPoint.z}) overlaps collider ${col.id}`);
    }
  }
  for (const npc of getNpcsForMap(mapId)) {
    for (const col of staticColliders) {
      if (isInsideCollider(col, npc.x, npc.z, 0.55)) {
        warnings.push(`[${mapId}] NPC ${npc.id} (${npc.x}, ${npc.z}) overlaps collider ${col.id}`);
      }
    }
  }

  const blockedCells = [];
  for (const [idx, flag] of cellMap.entries()) {
    const gx = idx % gridDim;
    const gz = Math.floor(idx / gridDim);
    blockedCells.push([gx, gz, flag]);
  }
  blockedCells.sort((a, b) => a[1] - b[1] || a[0] - b[0]);

  const compiledJson = {
    version: 1,
    mapId,
    name: String(mapProps.name ?? cfg.name),
    subtitle: String(mapProps.subtitle ?? cfg.subtitle),
    cellSize,
    halfExtent,
    gridDim,
    theme,
    ambientLight,
    zones,
    blockedCells,
    decals,
    props,
    gameObjects,
  };

  return {
    mapId,
    compiledJson,
    staticColliders,
    riverSpec,
    warnings,
  };
}

function formatSharedGeneratedTs(entries) {
  const mapIds = entries.map((e) => e.mapId);
  const lines = [
    '// AUTO-GENERATED by scripts/compile-tiled-maps.mjs — DO NOT EDIT MANUALLY.',
    "import type { MapStaticCollider, RiverChannelSpec } from '../collision.js';",
    "import type { MapId } from '../types.js';",
    '',
    `export const TILED_COMPILED_MAP_IDS: readonly MapId[] = ${JSON.stringify(mapIds)};`,
    '',
    'export const TILED_MAP_COLLIDERS: Partial<Record<MapId, readonly MapStaticCollider[]>> = {',
  ];
  for (const entry of entries) {
    lines.push(`  ${entry.mapId}: ${JSON.stringify(entry.staticColliders)},`);
  }
  lines.push('};', '');
  lines.push('export const TILED_MAP_RIVER_SPECS: Partial<Record<MapId, RiverChannelSpec>> = {');
  for (const entry of entries) {
    if (!entry.riverSpec) continue;
    lines.push(`  ${entry.mapId}: ${JSON.stringify(entry.riverSpec)},`);
  }
  lines.push('};', '');
  return lines.join('\n');
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const checkOnly = Boolean(args.check);
  const onlyMap = args.map ? String(args.map) : null;

  if (!fs.existsSync(MAPS_DIR)) {
    throw new Error(`Missing Tiled maps dir: ${MAPS_DIR} (run pnpm tiled:export first)`);
  }
  const catalog = loadTilesetCatalog();

  const availableIds = MAP_ORDER.filter((id) => fs.existsSync(path.join(MAPS_DIR, `${id}.tmj`)));
  if (availableIds.length === 0) {
    throw new Error(`No .tmj files found in ${MAPS_DIR}`);
  }
  if (onlyMap && !availableIds.includes(onlyMap)) {
    throw new Error(`Missing .tmj file for map: ${onlyMap}`);
  }

  const allEntries = availableIds.map((id) =>
    compileTmj(id, path.join(MAPS_DIR, `${id}.tmj`), catalog),
  );

  const allWarnings = allEntries.flatMap((e) => e.warnings);
  const drift = [];

  for (const entry of allEntries) {
    if (onlyMap && entry.mapId !== onlyMap) continue;
    const outPath = path.join(PUBLIC_MAPS_DIR, `${entry.mapId}.json`);
    const nextContent = JSON.stringify(entry.compiledJson);
    if (checkOnly) {
      const cur = fs.existsSync(outPath) ? fs.readFileSync(outPath, 'utf8') : null;
      if (cur !== nextContent) drift.push(path.relative(process.cwd(), outPath));
    } else {
      fs.mkdirSync(PUBLIC_MAPS_DIR, { recursive: true });
      fs.writeFileSync(outPath, nextContent, 'utf8');
    }
  }

  const generatedContent = formatSharedGeneratedTs(allEntries);
  if (checkOnly) {
    const cur = fs.existsSync(GENERATED_SHARED_PATH)
      ? fs.readFileSync(GENERATED_SHARED_PATH, 'utf8')
      : null;
    if (cur !== generatedContent) drift.push(path.relative(process.cwd(), GENERATED_SHARED_PATH));
  } else {
    fs.mkdirSync(path.dirname(GENERATED_SHARED_PATH), { recursive: true });
    fs.writeFileSync(GENERATED_SHARED_PATH, generatedContent, 'utf8');
  }

  const summary = allEntries
    .filter((e) => !onlyMap || e.mapId === onlyMap)
    .map((e) => ({
      mapId: e.mapId,
      blocked: e.compiledJson.blockedCells.length,
      decals: e.compiledJson.decals.length,
      props: e.compiledJson.props.length,
      colliders: e.staticColliders.length,
      hasRiver: Boolean(e.riverSpec),
      sizeKB: Number((Buffer.byteLength(JSON.stringify(e.compiledJson)) / 1024).toFixed(1)),
    }));
  console.table(summary);

  if (allWarnings.length > 0) {
    console.warn('Warnings:', allWarnings);
  }
  if (checkOnly && drift.length > 0) {
    console.error('Out-of-date compiled map outputs:', drift);
    process.exit(1);
  }
}

main();
