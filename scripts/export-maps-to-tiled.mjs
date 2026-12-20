import fs from 'node:fs';
import path from 'node:path';
import {
  MAP_ORDER,
  STARTER_VILLAGE_BRIDGE_DECK_HALF_Z,
  STARTER_VILLAGE_BRIDGE_HALF_X,
  STARTER_VILLAGE_BRIDGE_RAIL_OUTER_Z,
  STARTER_VILLAGE_BRIDGE_ZS,
  STARTER_VILLAGE_WALL_GATE_HALF,
  STARTER_VILLAGE_WALL_HALF,
  STARTER_VILLAGE_WALL_STRAIGHT_END,
  TAOXI_BRIDGES,
  TAOXI_CREEK_HALF_WIDTH,
  TAOXI_STRONGHOLDS,
  WORLD_MAPS,
  buildIsoMapData,
  getMapRiverSpec,
  getMapStaticColliders,
  getNpcsForMap,
  getStarterVillageCreekCenterX,
  getTaoxiCreekPolyline,
} from '../packages/shared/dist/index.js';
import {
  COLLISION_FLAG_TO_GID,
  FORMAT_VERSION,
  MAPS_DIR,
  PUBLIC_ISO_DIR,
  PX_PER_METER,
  PX_PER_WORLD_METER_VISUAL,
  ROOT_DIR,
  TILED_VERSION,
  TILESET_FIRSTGIDS,
  TILE_HEIGHT,
  TILE_WIDTH,
  computeAutoBlockedCells,
  loadTilesetCatalog,
  makeTiledProp,
  resolvePropTile,
  round2,
  worldToTiled,
} from './tiled-shared.mjs';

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

function resolveConceptRefImage(mapId) {
  const candidates = [
    path.join(ROOT_DIR, `assets/raw/scenes/${mapId}/handpainted/${mapId}_map_2to1.png`),
    path.join(ROOT_DIR, `assets/raw/scenes/${mapId}/handpainted/${mapId}_map.png`),
    path.join(PUBLIC_ISO_DIR, `ui/${mapId}_map.png`),
    path.join(PUBLIC_ISO_DIR, `ui/${mapId}_map.webp`),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) {
      return path.relative(MAPS_DIR, c).split(path.sep).join('/');
    }
  }
  return '';
}

function exportMap(mapId, catalog) {
  const data = buildIsoMapData(mapId);
  const halfExtent = data.halfExtent;
  const cellSize = data.cellSize;
  const gridDim = data.gridDim;
  const staticColliders = getMapStaticColliders(mapId);
  const riverSpec = getMapRiverSpec(mapId);

  let nextObjId = 1;
  const allocId = () => nextObjId++;

  // 1) concept_ref (Image Layer)
  const conceptImg = resolveConceptRefImage(mapId);
  const conceptRefLayer = {
    id: 1,
    name: 'concept_ref',
    type: 'imagelayer',
    image: conceptImg,
    opacity: 0.45,
    visible: false,
    x: 0,
    y: 0,
  };

  // 2) ground_decals (Object Layer)
  const decalObjects = [];
  for (const decal of data.decals) {
    const props = [
      makeTiledProp('decalKind', decal.kind),
      makeTiledProp('colorHex', decal.colorHex),
      makeTiledProp('w', decal.w),
      makeTiledProp('d', decal.d),
    ];
    if (typeof decal.alpha === 'number') props.push(makeTiledProp('alpha', decal.alpha));

    if (Array.isArray(decal.points) && decal.points.length >= 2) {
      props.push(makeTiledProp('centerX', decal.x));
      props.push(makeTiledProp('centerZ', decal.z));
      const p0 = worldToTiled(decal.points[0].x, decal.points[0].z, halfExtent);
      const poly = decal.points.map((pt) => {
        const tp = worldToTiled(pt.x, pt.z, halfExtent);
        return { x: round2(tp.x - p0.x), y: round2(tp.y - p0.y) };
      });
      decalObjects.push({
        id: allocId(),
        name: decal.kind,
        type: 'decal_polyline',
        x: p0.x,
        y: p0.y,
        width: 0,
        height: 0,
        rotation: 0,
        visible: true,
        polyline: poly,
        properties: props,
      });
    } else {
      const topLeft = worldToTiled(decal.x - decal.w * 0.5, decal.z - decal.d * 0.5, halfExtent);
      decalObjects.push({
        id: allocId(),
        name: decal.kind,
        type: 'decal_rect',
        x: topLeft.x,
        y: topLeft.y,
        width: round2(decal.w * PX_PER_METER),
        height: round2(decal.d * PX_PER_METER),
        rotation: 0,
        visible: true,
        properties: props,
      });
    }
  }
  const groundDecalsLayer = {
    id: 2,
    name: 'ground_decals',
    type: 'objectgroup',
    draworder: 'topdown',
    opacity: 0.85,
    visible: true,
    x: 0,
    y: 0,
    objects: decalObjects,
  };

  // 3) collision_grid (Tile Layer — lossless override delta vs auto-computed cells)
  const autoMap = computeAutoBlockedCells(mapId, halfExtent, cellSize, staticColliders, riverSpec);
  const origMap = new Map();
  for (const [gx, gz, flag] of data.blockedCells) {
    origMap.set(gz * gridDim + gx, flag);
  }
  const gridData = new Array(gridDim * gridDim).fill(0);
  let overrideCount = 0;
  for (const [idx, origFlag] of origMap) {
    const autoFlag = autoMap.get(idx);
    if (autoFlag !== origFlag) {
      const gid = COLLISION_FLAG_TO_GID.get(origFlag);
      if (gid) {
        gridData[idx] = gid;
        overrideCount++;
      }
    }
  }
  for (const [idx] of autoMap) {
    if (!origMap.has(idx)) {
      gridData[idx] = 1; // walkable_override
      overrideCount++;
    }
  }
  const collisionGridLayer = {
    id: 3,
    name: 'collision_grid',
    type: 'tilelayer',
    width: gridDim,
    height: gridDim,
    data: gridData,
    opacity: 0.35,
    visible: false,
    x: 0,
    y: 0,
  };

  // 4) colliders (Object Layer — static colliders + riverSpec + formulaManaged reference shapes)
  const colliderObjects = [];
  for (const col of staticColliders) {
    if (col.kind === 'box') {
      const tl = worldToTiled(col.minX, col.minZ, halfExtent);
      colliderObjects.push({
        id: allocId(),
        name: col.id,
        type: 'collider_box',
        x: tl.x,
        y: tl.y,
        width: round2((col.maxX - col.minX) * PX_PER_METER),
        height: round2((col.maxZ - col.minZ) * PX_PER_METER),
        rotation: 0,
        visible: true,
        properties: [makeTiledProp('colliderId', col.id)],
      });
    } else {
      const tl = worldToTiled(col.x - col.radius, col.z - col.radius, halfExtent);
      const diam = round2(col.radius * 2 * PX_PER_METER);
      colliderObjects.push({
        id: allocId(),
        name: col.id,
        type: 'collider_circle',
        ellipse: true,
        x: tl.x,
        y: tl.y,
        width: diam,
        height: diam,
        rotation: 0,
        visible: true,
        properties: [makeTiledProp('colliderId', col.id)],
      });
    }
  }

  if (riverSpec) {
    const p0 = worldToTiled(riverSpec.controlPoints[0].x, riverSpec.controlPoints[0].z, halfExtent);
    const poly = riverSpec.controlPoints.map((pt) => {
      const tp = worldToTiled(pt.x, pt.z, halfExtent);
      return { x: round2(tp.x - p0.x), y: round2(tp.y - p0.y) };
    });
    const riverProps = [makeTiledProp('halfWidth', riverSpec.halfWidth)];
    if (riverSpec.colorHex) riverProps.push(makeTiledProp('colorHex', riverSpec.colorHex));
    colliderObjects.push({
      id: allocId(),
      name: `${mapId}_river`,
      type: 'river_channel',
      x: p0.x,
      y: p0.y,
      width: 0,
      height: 0,
      rotation: 0,
      visible: true,
      polyline: poly,
      properties: riverProps,
    });
    for (const br of riverSpec.bridges) {
      const w = br.axis === 'ew' ? br.halfAlong * 2 : br.deckHalfAcross * 2;
      const d = br.axis === 'ew' ? br.deckHalfAcross * 2 : br.halfAlong * 2;
      const tl = worldToTiled(br.x - w * 0.5, br.z - d * 0.5, halfExtent);
      colliderObjects.push({
        id: allocId(),
        name: br.id,
        type: 'river_bridge',
        x: tl.x,
        y: tl.y,
        width: round2(w * PX_PER_METER),
        height: round2(d * PX_PER_METER),
        rotation: 0,
        visible: true,
        properties: [
          makeTiledProp('bridgeId', br.id),
          makeTiledProp('axis', br.axis),
          makeTiledProp('halfAlong', br.halfAlong),
          makeTiledProp('deckHalfAcross', br.deckHalfAcross),
          makeTiledProp('railOuterAcross', br.railOuterAcross),
          makeTiledProp('assetKey', br.assetKey),
        ],
      });
    }
  } else if (mapId === 'starter_village') {
    const H = STARTER_VILLAGE_WALL_HALF;
    const E = STARTER_VILLAGE_WALL_STRAIGHT_END;
    const G = STARTER_VILLAGE_WALL_GATE_HALF;
    const wallRuns = [
      ['sv_wall_n_w', -E, -H, -G, -H],
      ['sv_wall_n_e', G, -H, E, -H],
      ['sv_wall_s_w', -E, H, -G, H],
      ['sv_wall_s_e', G, H, E, H],
      ['sv_wall_w_n', -H, -E, -H, -G],
      ['sv_wall_w_s', -H, G, -H, E],
      ['sv_wall_e_n', H, -E, H, -G],
      ['sv_wall_e_s', H, G, H, E],
      ['sv_wall_nw', -H, -E, -E, -H],
      ['sv_wall_ne', E, -H, H, -E],
      ['sv_wall_se', H, E, E, H],
      ['sv_wall_sw', -E, H, -H, E],
    ];
    for (const [id, x0, z0, x1, z1] of wallRuns) {
      const p0 = worldToTiled(x0, z0, halfExtent);
      const p1 = worldToTiled(x1, z1, halfExtent);
      colliderObjects.push({
        id: allocId(),
        name: id,
        type: 'formula_ref',
        x: p0.x,
        y: p0.y,
        width: 0,
        height: 0,
        rotation: 0,
        visible: true,
        polyline: [{ x: 0, y: 0 }, { x: round2(p1.x - p0.x), y: round2(p1.y - p0.y) }],
        properties: [makeTiledProp('formulaManaged', true), makeTiledProp('kind', 'sv_octagonal_wall')],
      });
    }
    const creekPts = [];
    for (let z = -316; z <= 316; z += 16) creekPts.push({ x: getStarterVillageCreekCenterX(z), z });
    const cp0 = worldToTiled(creekPts[0].x, creekPts[0].z, halfExtent);
    colliderObjects.push({
      id: allocId(),
      name: 'sv_east_creek',
      type: 'formula_ref',
      x: cp0.x,
      y: cp0.y,
      width: 0,
      height: 0,
      rotation: 0,
      visible: true,
      polyline: creekPts.map((pt) => {
        const tp = worldToTiled(pt.x, pt.z, halfExtent);
        return { x: round2(tp.x - cp0.x), y: round2(tp.y - cp0.y) };
      }),
      properties: [makeTiledProp('formulaManaged', true), makeTiledProp('kind', 'sv_east_creek')],
    });
    for (const bz of STARTER_VILLAGE_BRIDGE_ZS) {
      const bx = getStarterVillageCreekCenterX(bz);
      const tl = worldToTiled(bx - STARTER_VILLAGE_BRIDGE_HALF_X, bz - STARTER_VILLAGE_BRIDGE_DECK_HALF_Z, halfExtent);
      colliderObjects.push({
        id: allocId(),
        name: `sv_bridge_ref_${bz}`,
        type: 'formula_ref',
        x: tl.x,
        y: tl.y,
        width: round2(STARTER_VILLAGE_BRIDGE_HALF_X * 2 * PX_PER_METER),
        height: round2(STARTER_VILLAGE_BRIDGE_DECK_HALF_Z * 2 * PX_PER_METER),
        rotation: 0,
        visible: true,
        properties: [
          makeTiledProp('formulaManaged', true),
          makeTiledProp('kind', 'sv_bridge'),
          makeTiledProp('railOuterZ', STARTER_VILLAGE_BRIDGE_RAIL_OUTER_Z),
        ],
      });
    }
  } else if (mapId === 'taoxi_road') {
    const polyPts = getTaoxiCreekPolyline();
    const p0 = worldToTiled(polyPts[0].x, polyPts[0].z, halfExtent);
    colliderObjects.push({
      id: allocId(),
      name: 'taoxi_creek',
      type: 'formula_ref',
      x: p0.x,
      y: p0.y,
      width: 0,
      height: 0,
      rotation: 0,
      visible: true,
      polyline: polyPts.map((pt) => {
        const tp = worldToTiled(pt.x, pt.z, halfExtent);
        return { x: round2(tp.x - p0.x), y: round2(tp.y - p0.y) };
      }),
      properties: [
        makeTiledProp('formulaManaged', true),
        makeTiledProp('kind', 'taoxi_creek'),
        makeTiledProp('halfWidth', TAOXI_CREEK_HALF_WIDTH),
      ],
    });
    for (const br of TAOXI_BRIDGES) {
      const w = br.axis === 'ew' ? br.halfAlong * 2 : br.deckHalfAcross * 2;
      const d = br.axis === 'ew' ? br.deckHalfAcross * 2 : br.halfAlong * 2;
      const tl = worldToTiled(br.x - w * 0.5, br.z - d * 0.5, halfExtent);
      colliderObjects.push({
        id: allocId(),
        name: br.id,
        type: 'formula_ref',
        x: tl.x,
        y: tl.y,
        width: round2(w * PX_PER_METER),
        height: round2(d * PX_PER_METER),
        rotation: 0,
        visible: true,
        properties: [makeTiledProp('formulaManaged', true), makeTiledProp('kind', 'taoxi_bridge')],
      });
    }
    for (const sh of TAOXI_STRONGHOLDS) {
      const tl = worldToTiled(sh.cx - sh.half, sh.cz - sh.half, halfExtent);
      colliderObjects.push({
        id: allocId(),
        name: `tx_stronghold_${sh.id}`,
        type: 'formula_ref',
        x: tl.x,
        y: tl.y,
        width: round2(sh.half * 2 * PX_PER_METER),
        height: round2(sh.half * 2 * PX_PER_METER),
        rotation: 0,
        visible: true,
        properties: [makeTiledProp('formulaManaged', true), makeTiledProp('kind', 'taoxi_stronghold')],
      });
    }
  }

  const collidersLayer = {
    id: 4,
    name: 'colliders',
    type: 'objectgroup',
    draworder: 'topdown',
    opacity: 0.7,
    visible: true,
    x: 0,
    y: 0,
    objects: colliderObjects,
  };

  // 5) props_and_buildings (Object Layer)
  const propObjects = [];
  for (const prop of data.props) {
    const pt = worldToTiled(prop.x, prop.z, halfExtent);
    const tileInfo = resolvePropTile(catalog, prop);
    const props = [
      makeTiledProp('propId', prop.id),
      makeTiledProp('propKind', prop.kind),
      makeTiledProp('assetKey', prop.assetKey),
      makeTiledProp('w', prop.w),
      makeTiledProp('d', prop.d),
    ];
    if (prop.label !== undefined) props.push(makeTiledProp('label', prop.label));
    if (prop.rotationYaw !== undefined) props.push(makeTiledProp('rotationYaw', round2(prop.rotationYaw)));
    if (prop.scale !== undefined) props.push(makeTiledProp('scale', round2(prop.scale)));
    if (prop.lightHex !== undefined) props.push(makeTiledProp('lightHex', prop.lightHex));
    if (prop.isOpenPavilion !== undefined) props.push(makeTiledProp('isOpenPavilion', prop.isOpenPavilion));

    if (tileInfo) {
      const worldUnitsW =
        typeof tileInfo.props.worldUnitsWidth === 'number' ? tileInfo.props.worldUnitsWidth : prop.w;
      const targetPxW = worldUnitsW * PX_PER_WORLD_METER_VISUAL * (prop.scale ?? 1.0);
      const imgW = Math.max(1, tileInfo.tile.imagewidth || 1);
      const imgH = Math.max(1, tileInfo.tile.imageheight || 1);
      const drawW = round2(targetPxW);
      const drawH = round2((targetPxW / imgW) * imgH);
      propObjects.push({
        id: allocId(),
        gid: tileInfo.gid,
        name: prop.id,
        type: prop.kind,
        x: pt.x,
        y: pt.y,
        width: drawW,
        height: drawH,
        rotation: 0,
        visible: true,
        properties: props,
      });
    } else {
      propObjects.push({
        id: allocId(),
        point: true,
        name: prop.id,
        type: prop.kind,
        x: pt.x,
        y: pt.y,
        width: 0,
        height: 0,
        rotation: 0,
        visible: true,
        properties: props,
      });
    }
  }
  const propsLayer = {
    id: 5,
    name: 'props_and_buildings',
    type: 'objectgroup',
    draworder: 'index',
    opacity: 1,
    visible: true,
    x: 0,
    y: 0,
    objects: propObjects,
  };

  // 6) zones_and_objects (Object Layer)
  const zoneObjects = [];
  for (const zone of data.zones) {
    const tl = worldToTiled(zone.x - zone.radius, zone.z - zone.radius, halfExtent);
    const diam = round2(zone.radius * 2 * PX_PER_METER);
    zoneObjects.push({
      id: allocId(),
      name: zone.name,
      type: 'zone',
      ellipse: true,
      x: tl.x,
      y: tl.y,
      width: diam,
      height: diam,
      rotation: 0,
      visible: true,
      properties: [
        makeTiledProp('zoneId', zone.id),
        makeTiledProp('isSafe', zone.isSafe),
        makeTiledProp('tintHex', zone.tintHex),
      ],
    });
  }
  for (const obj of data.gameObjects) {
    const pt = worldToTiled(obj.x, obj.z, halfExtent);
    const objProps = [makeTiledProp('objId', obj.id), makeTiledProp('objKind', obj.kind)];
    if (obj.targetMapId) objProps.push(makeTiledProp('targetMapId', obj.targetMapId));
    zoneObjects.push({
      id: allocId(),
      name: obj.name,
      type: 'game_object',
      point: true,
      x: pt.x,
      y: pt.y,
      width: 0,
      height: 0,
      rotation: 0,
      visible: true,
      properties: objProps,
    });
  }
  const zonesLayer = {
    id: 6,
    name: 'zones_and_objects',
    type: 'objectgroup',
    draworder: 'topdown',
    opacity: 0.65,
    visible: true,
    x: 0,
    y: 0,
    objects: zoneObjects,
  };

  // 7) npc_preview (Object Layer — locked reference)
  const npcObjects = [];
  for (const npc of getNpcsForMap(mapId)) {
    const pt = worldToTiled(npc.x, npc.z, halfExtent);
    const tileInfo = catalog.byAssetKey.get(`npcs:${npc.id}`);
    const obj = {
      id: allocId(),
      name: npc.name,
      type: 'npc_preview',
      x: pt.x,
      y: pt.y,
      width: tileInfo ? round2((tileInfo.tile.imagewidth || 92) * 0.65) : 0,
      height: tileInfo ? round2((tileInfo.tile.imageheight || 200) * 0.65) : 0,
      rotation: 0,
      visible: true,
      properties: [makeTiledProp('npcId', npc.id), makeTiledProp('title', npc.title)],
    };
    if (tileInfo) obj.gid = tileInfo.gid;
    else obj.point = true;
    npcObjects.push(obj);
  }
  const npcPreviewLayer = {
    id: 7,
    name: 'npc_preview',
    type: 'objectgroup',
    draworder: 'topdown',
    locked: true,
    opacity: 1,
    visible: true,
    x: 0,
    y: 0,
    objects: npcObjects,
  };

  const tmj = {
    compressionlevel: -1,
    height: gridDim,
    infinite: false,
    layers: [
      conceptRefLayer,
      groundDecalsLayer,
      collisionGridLayer,
      collidersLayer,
      propsLayer,
      zonesLayer,
      npcPreviewLayer,
    ],
    nextlayerid: 8,
    nextobjectid: nextObjId,
    orientation: 'isometric',
    properties: [
      makeTiledProp('mapId', data.mapId),
      makeTiledProp('name', data.name),
      makeTiledProp('subtitle', data.subtitle),
      makeTiledProp('cellSize', data.cellSize),
      makeTiledProp('halfExtent', data.halfExtent),
      makeTiledProp('themeSkyHex', data.theme.skyHex),
      makeTiledProp('themeGroundHex', data.theme.groundHex),
      makeTiledProp('themeAccentHex', data.theme.accentHex),
      makeTiledProp('themeFoliageHex', data.theme.foliageHex),
      makeTiledProp('themeWaterHex', data.theme.waterHex),
      makeTiledProp('ambientTintHex', data.ambientLight.tintHex),
      makeTiledProp('ambientDarknessAlpha', data.ambientLight.darknessAlpha),
    ],
    renderorder: 'right-down',
    tiledversion: TILED_VERSION,
    tileheight: TILE_HEIGHT,
    tilesets: TILESET_FIRSTGIDS.map((t) => ({ firstgid: t.firstgid, source: t.source })),
    tilewidth: TILE_WIDTH,
    type: 'map',
    version: FORMAT_VERSION,
    width: gridDim,
  };

  fs.mkdirSync(MAPS_DIR, { recursive: true });
  const outPath = path.join(MAPS_DIR, `${mapId}.tmj`);
  fs.writeFileSync(outPath, JSON.stringify(tmj, null, 2) + '\n', 'utf8');
  return {
    mapId,
    outPath,
    gridDim,
    decals: decalObjects.length,
    colliders: staticColliders.length,
    props: propObjects.length,
    zones: data.zones.length,
    gameObjects: data.gameObjects.length,
    npcs: npcObjects.length,
    overrides: overrideCount,
  };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const targetMaps = args.map ? [String(args.map)] : MAP_ORDER;
  for (const id of targetMaps) {
    if (!WORLD_MAPS[id]) {
      throw new Error(`Unknown mapId: ${id}`);
    }
  }
  const catalog = loadTilesetCatalog();
  const reports = targetMaps.map((id) => exportMap(id, catalog));
  console.table(reports.map(({ outPath: _p, ...rest }) => rest));
}

main();
