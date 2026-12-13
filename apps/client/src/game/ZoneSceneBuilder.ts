import {
  Color3,
  Color4,
  DirectionalLight,
  HemisphericLight,
  Matrix,
  MeshBuilder,
  PointLight,
  StandardMaterial,
  TransformNode,
  Vector3,
  VertexBuffer,
  type Mesh,
  type Scene,
} from '@babylonjs/core';
import { WORLD_MAPS, getTerrainHeight, type MapId } from '@inksnow/shared';

function hexToColor3(hex: string): Color3 {
  return Color3.FromHexString(hex);
}

function setThinInstancePositions(
  proto: Mesh,
  positions: Array<{ x: number; y: number; z: number; scale?: number }>,
): void {
  if (positions.length === 0) return;
  const buf = new Float32Array(positions.length * 16);
  const tmp = Matrix.Identity();
  for (let i = 0; i < positions.length; i++) {
    const p = positions[i];
    const s = p.scale ?? 1;
    Matrix.ScalingToRef(s, s, s, tmp);
    tmp.setTranslationFromFloats(p.x, p.y, p.z);
    tmp.copyToArray(buf, i * 16);
  }
  proto.isVisible = true;
  proto.thinInstanceSetBuffer('matrix', buf, 16, true);
}

export function buildZoneWorld(scene: Scene, mapId: MapId): () => void {
  const worldRoot = new TransformNode(`world_${mapId}`, scene);
  const disposables: Array<{ dispose: () => void }> = [];

  const mapCfg = WORLD_MAPS[mapId];
  const skyCol = hexToColor3(mapCfg.theme.skyHex);
  scene.clearColor = new Color4(skyCol.r, skyCol.g, skyCol.b, 1.0);

  const hemi = new HemisphericLight('skyLight', new Vector3(0, 1, 0), scene);
  hemi.intensity = 0.65;
  hemi.diffuse = new Color3(1, 0.98, 0.95);
  hemi.groundColor = hexToColor3(mapCfg.theme.groundHex).scale(0.58);
  disposables.push(hemi);

  const sun = new DirectionalLight('sunLight', new Vector3(-0.42, -0.85, -0.35), scene);
  sun.intensity = 0.72;
  sun.diffuse = new Color3(1.0, 0.95, 0.88);
  disposables.push(sun);

  // 地形网格，严格采样 shared getTerrainHeight
  const groundSize = mapCfg.halfExtent * 2;
  const ground = MeshBuilder.CreateGround(
    'worldTerrain',
    { width: groundSize, height: groundSize, subdivisions: 96, updatable: true },
    scene,
  );
  ground.parent = worldRoot;
  applyTerrainHeights(ground, mapId);

  const groundMat = new StandardMaterial('groundMat', scene);
  groundMat.diffuseColor = hexToColor3(mapCfg.theme.groundHex);
  groundMat.specularColor = new Color3(0.05, 0.05, 0.05);
  ground.material = groundMat;
  disposables.push(groundMat);

  switch (mapCfg.terrainParadigm) {
    case 'city':
      buildStarterVillageProps(scene, worldRoot, disposables);
      break;
    case 'A':
      buildFieldParadigmA(scene, mapId, worldRoot, disposables);
      break;
    case 'B':
      buildFieldParadigmB(scene, mapId, worldRoot, disposables);
      break;
    case 'C':
      buildMountainSummitParadigmC(scene, mapId, worldRoot, disposables);
      break;
    case 'paragon':
      buildParagonRealmProps(scene, mapId, worldRoot, disposables);
      break;
  }

  return () => {
    worldRoot.dispose(false, true);
    for (const d of disposables) {
      d.dispose();
    }
  };
}

function applyTerrainHeights(mesh: Mesh, mapId: MapId): void {
  const positions = mesh.getVerticesData(VertexBuffer.PositionKind);
  if (!positions) return;
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i];
    const z = positions[i + 2];
    positions[i + 1] = getTerrainHeight(mapId, x, z);
  }
  mesh.updateVerticesData(VertexBuffer.PositionKind, positions);
  mesh.createNormals(true);
}

function makeMat(
  scene: Scene,
  name: string,
  color: Color3,
  emissive?: Color3,
  disposables?: Array<{ dispose: () => void }>,
): StandardMaterial {
  const m = new StandardMaterial(name, scene);
  m.diffuseColor = color;
  m.specularColor = new Color3(0.1, 0.1, 0.1);
  if (emissive) m.emissiveColor = emissive;
  disposables?.push(m);
  return m;
}

function buildStarterVillageProps(
  scene: Scene,
  root: TransformNode,
  disposables: Array<{ dispose: () => void }>,
): void {
  const stoneMat = makeMat(scene, 'sv_stone', new Color3(0.76, 0.78, 0.8), undefined, disposables);
  const rimMat = makeMat(scene, 'sv_rim', new Color3(0.42, 0.56, 0.68), undefined, disposables);
  const woodMat = makeMat(scene, 'sv_wood', new Color3(0.45, 0.28, 0.17), undefined, disposables);
  const roofMat = makeMat(scene, 'sv_roof', new Color3(0.24, 0.34, 0.45), undefined, disposables);
  const wallMat = makeMat(scene, 'sv_wall', new Color3(0.93, 0.9, 0.84), undefined, disposables);
  const waterMat = makeMat(
    scene,
    'sv_water',
    new Color3(0.28, 0.68, 0.86),
    new Color3(0.06, 0.18, 0.28),
    disposables,
  );
  const lanternMat = makeMat(
    scene,
    'sv_lantern',
    new Color3(1.0, 0.45, 0.2),
    new Color3(0.95, 0.38, 0.12),
    disposables,
  );
  const pineLeafMat = makeMat(scene, 'sv_pine', new Color3(0.19, 0.46, 0.32), undefined, disposables);
  const forgeEmberMat = makeMat(
    scene,
    'sv_ember',
    new Color3(1.0, 0.52, 0.15),
    new Color3(0.95, 0.42, 0.08),
    disposables,
  );

  // 110m 圆形石板安全区广场
  const plaza = MeshBuilder.CreateDisc(
    'sv_plaza',
    { radius: 110, tessellation: 64 },
    scene,
  );
  plaza.rotation.x = Math.PI / 2;
  plaza.position.y = 0.03;
  plaza.material = stoneMat;
  plaza.parent = root;

  const border = MeshBuilder.CreateTorus(
    'sv_plaza_ring',
    { diameter: 220, thickness: 1.4, tessellation: 64 },
    scene,
  );
  border.position.y = 0.25;
  border.material = rimMat;
  border.parent = root;

  // 四方青石大道
  const nsRoad = MeshBuilder.CreateBox('sv_road_ns', { width: 10, height: 0.05, depth: 560 }, scene);
  nsRoad.position.y = 0.04;
  nsRoad.material = stoneMat;
  nsRoad.parent = root;

  const ewRoad = MeshBuilder.CreateBox('sv_road_ew', { width: 560, height: 0.05, depth: 10 }, scene);
  ewRoad.position.y = 0.04;
  ewRoad.material = stoneMat;
  ewRoad.parent = root;

  // 四方镇门牌坊 (0,±96), (±96,0)
  const gatePositions = [
    { x: 0, z: -96, rotY: 0 },
    { x: 0, z: 96, rotY: 0 },
    { x: -96, z: 0, rotY: Math.PI / 2 },
    { x: 96, z: 0, rotY: Math.PI / 2 },
  ];
  gatePositions.forEach((gp, idx) => {
    const gate = new TransformNode(`sv_gate_${idx}`, scene);
    gate.position.set(gp.x, 0, gp.z);
    gate.rotation.y = gp.rotY;
    gate.parent = root;

    [-5.5, 5.5].forEach((offsetX, pIdx) => {
      const pillar = MeshBuilder.CreateCylinder(
        `sv_gate_${idx}_p_${pIdx}`,
        { diameter: 0.9, height: 7.5 },
        scene,
      );
      pillar.position.set(offsetX, 3.75, 0);
      pillar.material = woodMat;
      pillar.parent = gate;

      const lantern = MeshBuilder.CreateSphere(
        `sv_gate_${idx}_l_${pIdx}`,
        { diameter: 0.8 },
        scene,
      );
      lantern.position.set(offsetX, 6.2, 0);
      lantern.material = lanternMat;
      lantern.parent = gate;
    });

    const beam = MeshBuilder.CreateBox(`sv_gate_${idx}_roof`, { width: 14.5, height: 1.4, depth: 2.6 }, scene);
    beam.position.set(0, 7.6, 0);
    beam.material = roofMat;
    beam.parent = gate;
  });

  // 村东桃溪支流 + 3 座木拱桥 (z=-140, 0, 140)
  const creek = MeshBuilder.CreateBox('sv_creek', { width: 12, height: 0.14, depth: 580 }, scene);
  creek.position.set(140, -0.05, 0);
  creek.material = waterMat;
  creek.parent = root;

  [-140, 0, 140].forEach((bz, idx) => {
    const bridge = MeshBuilder.CreateBox(`sv_bridge_${idx}`, { width: 16, height: 0.6, depth: 8 }, scene);
    bridge.position.set(140, 0.35, bz);
    bridge.material = woodMat;
    bridge.parent = root;
  });

  // 五座国风屋宇（墨雪堂、聚宝斋、百炼坊、春风楼、锦绣坊）
  const buildings = [
    { name: 'moxue_hall', x: 0, z: -48, w: 16, h: 7, d: 11 },
    { name: 'jubao_shop', x: 46, z: -18, w: 11, h: 5.5, d: 9 },
    { name: 'bailian_forge', x: -48, z: -16, w: 13, h: 5.8, d: 10 },
    { name: 'chunfeng_inn', x: 42, z: 46, w: 12, h: 6.5, d: 10 },
    { name: 'jinxiu_dye', x: -40, z: 42, w: 10, h: 5.2, d: 9 },
  ];
  buildings.forEach((b) => {
    const body = MeshBuilder.CreateBox(`b_${b.name}`, { width: b.w, height: b.h, depth: b.d }, scene);
    body.position.set(b.x, b.h / 2, b.z);
    body.material = wallMat;
    body.parent = root;

    const roof = MeshBuilder.CreateCylinder(
      `r_${b.name}`,
      { diameterTop: 2, diameterBottom: Math.max(b.w, b.d) * 1.4, height: 3.4, tessellation: 4 },
      scene,
    );
    roof.rotation.y = Math.PI / 4;
    roof.position.set(b.x, b.h + 1.6, b.z);
    roof.material = roofMat;
    roof.parent = root;
  });

  // 百炼坊 3 座炽热淬锋锻炉
  [-23, -16, -9].forEach((fz, idx) => {
    const furnace = MeshBuilder.CreateCylinder(`sv_furnace_${idx}`, { diameter: 2.2, height: 2.4 }, scene);
    furnace.position.set(-37, 1.2, fz);
    furnace.material = stoneMat;
    furnace.parent = root;

    const ember = MeshBuilder.CreateSphere(`sv_ember_${idx}`, { diameter: 1.1 }, scene);
    ember.position.set(-37, 2.3, fz);
    ember.material = forgeEmberMat;
    ember.parent = root;
  });
  const forgeLight = new PointLight('sv_forge_light', new Vector3(-37, 4, -16), scene);
  forgeLight.diffuse = new Color3(1, 0.55, 0.2);
  forgeLight.intensity = 1.8;
  forgeLight.range = 24;
  disposables.push(forgeLight);

  // 松林 ThinInstances GPU 批处理
  const pineTrunkProto = MeshBuilder.CreateCylinder('sv_pine_trunk_proto', { diameter: 0.7, height: 3.2 }, scene);
  pineTrunkProto.material = woodMat;
  pineTrunkProto.parent = root;

  const pineCrownProto = MeshBuilder.CreateCylinder(
    'sv_pine_crown_proto',
    { diameterTop: 0.2, diameterBottom: 3.6, height: 5.5, tessellation: 6 },
    scene,
  );
  pineCrownProto.material = pineLeafMat;
  pineCrownProto.parent = root;

  const trunkPts: Array<{ x: number; y: number; z: number; scale?: number }> = [];
  const crownPts: Array<{ x: number; y: number; z: number; scale?: number }> = [];
  for (let i = 0; i < 96; i++) {
    const angle = i * 2.39996;
    const rad = 128 + (i % 9) * 20;
    const x = Math.cos(angle) * rad;
    const z = Math.sin(angle) * rad;
    if (Math.abs(x) < 12 || Math.abs(z) < 12 || Math.abs(x - 140) < 14) continue;
    const y = getTerrainHeight('starter_village', x, z);
    trunkPts.push({ x, y: y + 1.6, z });
    crownPts.push({ x, y: y + 5.2, z });
  }
  setThinInstancePositions(pineTrunkProto, trunkPts);
  setThinInstancePositions(pineCrownProto, crownPts);
}

/**
 * 野外地形范式 A：中心 (0, 0) 32m 安全营地 + 四向主道 + 同心植被/山石环带
 * （适用于桃溪古道、翠松林海、烟雨竹海、百草灵泽）
 */
function buildFieldParadigmA(
  scene: Scene,
  mapId: MapId,
  root: TransformNode,
  disposables: Array<{ dispose: () => void }>,
): void {
  const cfg = WORLD_MAPS[mapId];
  const accent = hexToColor3(cfg.theme.accentHex);
  const foliage = hexToColor3(cfg.theme.foliageHex);
  const stoneMat = makeMat(scene, `${mapId}_stone`, new Color3(0.45, 0.47, 0.48), undefined, disposables);
  const roadMat = makeMat(scene, `${mapId}_road`, accent.scale(0.75), undefined, disposables);
  const woodMat = makeMat(scene, `${mapId}_wood`, new Color3(0.42, 0.3, 0.19), undefined, disposables);
  const foliageMat = makeMat(
    scene,
    `${mapId}_foliage`,
    foliage,
    mapId === 'taoxi_road' ? new Color3(0.14, 0.04, 0.07) : undefined,
    disposables,
  );
  const bannerMat = makeMat(scene, `${mapId}_banner`, accent, accent.scale(0.22), disposables);

  const safeDisc = MeshBuilder.CreateDisc(`${mapId}_safe_disc`, { radius: cfg.safeZone.radius, tessellation: 48 }, scene);
  safeDisc.rotation.x = Math.PI / 2;
  safeDisc.position.set(cfg.safeZone.x, 0.02, cfg.safeZone.z);
  safeDisc.material = stoneMat;
  safeDisc.parent = root;

  const safeRing = MeshBuilder.CreateTorus(
    `${mapId}_safe_ring`,
    { diameter: cfg.safeZone.radius * 2, thickness: 0.75, tessellation: 48 },
    scene,
  );
  safeRing.position.set(cfg.safeZone.x, 0.18, cfg.safeZone.z);
  safeRing.material = bannerMat;
  safeRing.parent = root;

  const span = cfg.halfExtent * 1.88;
  const ewRoad = MeshBuilder.CreateBox(`${mapId}_road_ew`, { width: span, height: 0.05, depth: 10 }, scene);
  ewRoad.position.y = 0.04;
  ewRoad.material = roadMat;
  ewRoad.parent = root;

  const nsRoad = MeshBuilder.CreateBox(`${mapId}_road_ns`, { width: 10, height: 0.05, depth: span }, scene);
  nsRoad.position.y = 0.04;
  nsRoad.material = roadMat;
  nsRoad.parent = root;

  if (cfg.theme.waterHex && (mapId === 'herb_marsh' || mapId === 'taoxi_road')) {
    const waterMat = makeMat(
      scene,
      `${mapId}_water`,
      hexToColor3(cfg.theme.waterHex),
      hexToColor3(cfg.theme.waterHex).scale(0.18),
      disposables,
    );
    const lake = MeshBuilder.CreateDisc(`${mapId}_lake`, { radius: 26, tessellation: 32 }, scene);
    lake.rotation.x = Math.PI / 2;
    lake.position.set(115, 0.02, -105);
    lake.material = waterMat;
    lake.parent = root;
  }

  // 四方分域营哨/竹坛/阵柱
  [
    { x: -135, z: -135 },
    { x: 135, z: -135 },
    { x: -135, z: 135 },
    { x: 135, z: 135 },
  ].forEach((fort, idx) => {
    const fy = getTerrainHeight(mapId, fort.x, fort.z);
    const palisade = MeshBuilder.CreateBox(`${mapId}_fort_${idx}`, { width: 28, height: 4.0, depth: 2.0 }, scene);
    palisade.position.set(fort.x, fy + 2.0, fort.z);
    palisade.material = woodMat;
    palisade.parent = root;

    const flag = MeshBuilder.CreateBox(`${mapId}_flag_${idx}`, { width: 1.8, height: 3.4, depth: 0.25 }, scene);
    flag.position.set(fort.x, fy + 5.8, fort.z);
    flag.material = bannerMat;
    flag.parent = root;
  });

  // ThinInstances 批处理同心环带林木（桃树/苍松/翠竹/灵木）
  const isBamboo = mapId === 'bamboo_mist';
  const trunkProto = MeshBuilder.CreateCylinder(
    `${mapId}_trunk_proto`,
    { diameter: isBamboo ? 0.38 : 0.65, height: isBamboo ? 5.8 : 3.1 },
    scene,
  );
  trunkProto.material = isBamboo ? foliageMat : woodMat;
  trunkProto.parent = root;

  const crownProto = isBamboo
    ? MeshBuilder.CreateCylinder(`${mapId}_crown_proto`, { diameterTop: 0.4, diameterBottom: 2.2, height: 2.4, tessellation: 5 }, scene)
    : mapId === 'cuisong_forest'
      ? MeshBuilder.CreateCylinder(`${mapId}_crown_proto`, { diameterTop: 0.2, diameterBottom: 3.8, height: 5.4, tessellation: 6 }, scene)
      : MeshBuilder.CreateSphere(`${mapId}_crown_proto`, { diameter: 4.1, segments: 6 }, scene);
  crownProto.material = foliageMat;
  crownProto.parent = root;

  const trunkPts: Array<{ x: number; y: number; z: number; scale?: number }> = [];
  const crownPts: Array<{ x: number; y: number; z: number; scale?: number }> = [];
  for (let i = 0; i < 115; i++) {
    const angle = i * 2.39996;
    const rad = 36 + (i % 12) * 16;
    const x = Math.cos(angle) * rad;
    const z = Math.sin(angle) * rad;
    if (Math.abs(x) < 12 || Math.abs(z) < 12) continue;
    const y = getTerrainHeight(mapId, x, z);
    const scale = 0.85 + (i % 4) * 0.14;
    trunkPts.push({ x, y: y + (isBamboo ? 2.9 : 1.55) * scale, z, scale });
    crownPts.push({ x, y: y + (isBamboo ? 6.2 : 4.2) * scale, z, scale });
  }
  setThinInstancePositions(trunkProto, trunkPts);
  setThinInstancePositions(crownProto, crownPts);
}

/**
 * 野外地形范式 B：南端 (0, 195) 32m 安全大营 + 由南向北递进通道 + 北巅东西双首领擂台
 * （适用于红枫剑谷、飞瀑栈道、赤金熔炉谷、听雪雄关）
 */
function buildFieldParadigmB(
  scene: Scene,
  mapId: MapId,
  root: TransformNode,
  disposables: Array<{ dispose: () => void }>,
): void {
  const cfg = WORLD_MAPS[mapId];
  const accent = hexToColor3(cfg.theme.accentHex);
  const foliage = hexToColor3(cfg.theme.foliageHex);
  const stoneMat = makeMat(scene, `${mapId}_stone`, new Color3(0.46, 0.45, 0.44), undefined, disposables);
  const roadMat = makeMat(scene, `${mapId}_road`, accent.scale(0.75), undefined, disposables);
  const woodMat = makeMat(scene, `${mapId}_wood`, new Color3(0.45, 0.29, 0.18), undefined, disposables);
  const foliageMat = makeMat(scene, `${mapId}_foliage`, foliage, undefined, disposables);
  const highlightMat = makeMat(scene, `${mapId}_accent`, accent, accent.scale(0.22), disposables);

  // 南端安全大营石盘 (0, 195)
  const campDisc = MeshBuilder.CreateDisc(`${mapId}_camp_disc`, { radius: cfg.safeZone.radius, tessellation: 48 }, scene);
  campDisc.rotation.x = Math.PI / 2;
  campDisc.position.set(cfg.safeZone.x, 0.02, cfg.safeZone.z);
  campDisc.material = stoneMat;
  campDisc.parent = root;

  const campRing = MeshBuilder.CreateTorus(
    `${mapId}_camp_ring`,
    { diameter: cfg.safeZone.radius * 2, thickness: 0.75, tessellation: 48 },
    scene,
  );
  campRing.position.set(cfg.safeZone.x, 0.18, cfg.safeZone.z);
  campRing.material = highlightMat;
  campRing.parent = root;

  // 南北纵贯主力驿道 (z = -180..215) + 中横栈道 (z = 5) + 北翼擂台分岔道 (z = -195)
  const mainRoad = MeshBuilder.CreateBox(`${mapId}_main_road`, { width: 12, height: 0.06, depth: 395 }, scene);
  mainRoad.position.set(0, 0.04, 18);
  mainRoad.material = roadMat;
  mainRoad.parent = root;

  const midCross = MeshBuilder.CreateBox(`${mapId}_mid_cross`, { width: 340, height: 0.05, depth: 10 }, scene);
  midCross.position.set(0, 0.04, 5);
  midCross.material = roadMat;
  midCross.parent = root;

  const northLink = MeshBuilder.CreateBox(`${mapId}_north_link`, { width: 320, height: 0.05, depth: 10 }, scene);
  northLink.position.set(0, 0.04, -195);
  northLink.material = roadMat;
  northLink.parent = root;

  // 域特色中枢地标（飞瀑银练 / 熔炉天火柱 / 雄关城门楼）
  if (mapId === 'waterfall_plank' && cfg.theme.waterHex) {
    const waterMat = makeMat(
      scene,
      `${mapId}_water`,
      hexToColor3(cfg.theme.waterHex),
      hexToColor3(cfg.theme.waterHex).scale(0.32),
      disposables,
    );
    const pool = MeshBuilder.CreateDisc(`${mapId}_pool`, { radius: 34, tessellation: 32 }, scene);
    pool.rotation.x = Math.PI / 2;
    pool.position.set(0, 0.03, -210);
    pool.material = waterMat;
    pool.parent = root;
  }

  // 西北 / 东北双首领擂台基座（贴地平铺 + 外环界线，不遮挡角色双足）
  [-155, 155].forEach((bx, idx) => {
    const by = getTerrainHeight(mapId, bx, -195);
    const arena = MeshBuilder.CreateDisc(`${mapId}_arena_${idx}`, { radius: 26, tessellation: 40 }, scene);
    arena.rotation.x = Math.PI / 2;
    arena.position.set(bx, by + 0.03, -195);
    arena.material = stoneMat;
    arena.parent = root;

    const arenaRing = MeshBuilder.CreateTorus(`${mapId}_arena_ring_${idx}`, { diameter: 52, thickness: 0.85, tessellation: 40 }, scene);
    arenaRing.position.set(bx, by + 0.2, -195);
    arenaRing.material = highlightMat;
    arenaRing.parent = root;

    const beacon = MeshBuilder.CreateCylinder(`${mapId}_beacon_${idx}`, { diameter: 1.6, height: 7.5 }, scene);
    beacon.position.set(bx, by + 3.8, -222);
    beacon.material = highlightMat;
    beacon.parent = root;
  });

  // 营地左右近景环带树林（在出生点视角即可见到谷内标志性红枫/林木）
  const trunkPts: Array<{ x: number; y: number; z: number; scale?: number }> = [];
  const crownPts: Array<{ x: number; y: number; z: number; scale?: number }> = [];
  for (let i = 0; i < 16; i++) {
    const a = -Math.PI + (i / 15) * Math.PI;
    const r = 38 + (i % 3) * 8;
    const x = Math.cos(a) * r;
    const z = cfg.safeZone.z + Math.sin(a) * r;
    if (Math.abs(x) < 12) continue;
    const y = getTerrainHeight(mapId, x, z);
    trunkPts.push({ x, y: y + 1.5, z, scale: 1 });
    crownPts.push({ x, y: y + 4.0, z, scale: 1 });
  }

  // ThinInstances 批处理纵深谷地林木与山石
  const trunkProto = MeshBuilder.CreateCylinder(`${mapId}_b_trunk`, { diameter: 0.7, height: 3.2 }, scene);
  trunkProto.material = woodMat;
  trunkProto.parent = root;

  const crownProto = MeshBuilder.CreateSphere(`${mapId}_b_crown`, { diameter: 4.3, segments: 6 }, scene);
  crownProto.material = foliageMat;
  crownProto.parent = root;
  for (let i = 0; i < 98; i++) {
    const row = Math.floor(i / 7);
    const col = i % 7;
    const side = col % 2 === 0 ? -1 : 1;
    const x = side * (26 + ((col * 37 + row * 23) % 185));
    const z = 165 - row * 27 + ((col * 13) % 14);
    if (Math.hypot(x - cfg.safeZone.x, z - cfg.safeZone.z) < 40) continue;
    if (Math.abs(x) < 14 || Math.abs(z - 5) < 10 || z < -172) continue;
    const y = getTerrainHeight(mapId, x, z);
    const scale = 0.85 + (i % 4) * 0.15;
    trunkPts.push({ x, y: y + 1.5 * scale, z, scale });
    crownPts.push({ x, y: y + 4.0 * scale, z, scale });
  }
  setThinInstancePositions(trunkProto, trunkPts);
  setThinInstancePositions(crownProto, crownPts);
}

/**
 * 野外地形范式 C：映雪绝巅 · 南麓起步盘山阶梯登顶 + 北巅东西双墨雪论剑台
 */
function buildMountainSummitParadigmC(
  scene: Scene,
  mapId: MapId,
  root: TransformNode,
  disposables: Array<{ dispose: () => void }>,
): void {
  const cfg = WORLD_MAPS[mapId];
  const stoneMat = makeMat(scene, 'ss_stone', new Color3(0.58, 0.65, 0.73), undefined, disposables);
  const rimMat = makeMat(scene, 'ss_rim', hexToColor3(cfg.theme.accentHex), new Color3(0.08, 0.15, 0.25), disposables);
  const snowPineMat = makeMat(scene, 'ss_pine', hexToColor3(cfg.theme.foliageHex), undefined, disposables);
  const woodMat = makeMat(scene, 'ss_wood', new Color3(0.38, 0.3, 0.25), undefined, disposables);

  // 南麓起步广场 (0, 195)
  const campDisc = MeshBuilder.CreateDisc('ss_camp_disc', { radius: cfg.safeZone.radius, tessellation: 48 }, scene);
  campDisc.rotation.x = Math.PI / 2;
  campDisc.position.set(cfg.safeZone.x, 0.02, cfg.safeZone.z);
  campDisc.material = stoneMat;
  campDisc.parent = root;

  const campRing = MeshBuilder.CreateTorus('ss_camp_ring', { diameter: cfg.safeZone.radius * 2, thickness: 0.75, tessellation: 48 }, scene);
  campRing.position.set(cfg.safeZone.x, 0.18, cfg.safeZone.z);
  campRing.material = rimMat;
  campRing.parent = root;

  // 东西盘山雪阶（用 ThinInstances 沿着 getTerrainHeight(snow_summit, x, z) 逐级铺设石阶与山门柱灯）
  const stepProto = MeshBuilder.CreateBox('ss_step_proto', { width: 12, height: 0.45, depth: 8 }, scene);
  stepProto.material = stoneMat;
  stepProto.parent = root;

  const pillarProto = MeshBuilder.CreateCylinder('ss_pillar_proto', { diameter: 0.9, height: 5.0 }, scene);
  pillarProto.material = rimMat;
  pillarProto.parent = root;

  const stepPts: Array<{ x: number; y: number; z: number; scale?: number }> = [];
  const pillarPts: Array<{ x: number; y: number; z: number; scale?: number }> = [];
  for (let z = 152; z >= -168; z -= 16) {
    [-115, 115].forEach((sideX, idx) => {
      const x = sideX + Math.sin(z * 0.025) * 14 * (idx === 0 ? 1 : -1);
      const y = getTerrainHeight(mapId, x, z);
      stepPts.push({ x, y: y + 0.15, z });
      if (Math.abs(z) % 32 === 8) {
        pillarPts.push({ x: x + (idx === 0 ? -9 : 9), y: y + 2.5, z });
      }
    });
  }
  setThinInstancePositions(stepProto, stepPts);
  setThinInstancePositions(pillarProto, pillarPts);

  // 山巅西/东墨雪论剑台 (z = -195, x = ±155, 贴合山顶平面 y ≈ 11.5m，不遮挡角色)
  [-155, 155].forEach((ax, idx) => {
    const ay = getTerrainHeight(mapId, ax, -195);
    const dais = MeshBuilder.CreateDisc(`ss_dais_${idx}`, { radius: 29, tessellation: 44 }, scene);
    dais.rotation.x = Math.PI / 2;
    dais.position.set(ax, ay + 0.04, -195);
    dais.material = stoneMat;
    dais.parent = root;

    const ring = MeshBuilder.CreateTorus(`ss_ring_${idx}`, { diameter: 58, thickness: 1.0, tessellation: 48 }, scene);
    ring.position.set(ax, ay + 0.24, -195);
    ring.material = rimMat;
    ring.parent = root;
  });

  // ThinInstances 覆雪青松
  const pineTrunk = MeshBuilder.CreateCylinder('ss_pine_t', { diameter: 0.65, height: 3.0 }, scene);
  pineTrunk.material = woodMat;
  pineTrunk.parent = root;
  const pineCrown = MeshBuilder.CreateCylinder(
    'ss_pine_c',
    { diameterTop: 0.2, diameterBottom: 3.4, height: 5.0, tessellation: 6 },
    scene,
  );
  pineCrown.material = snowPineMat;
  pineCrown.parent = root;

  const tPts: Array<{ x: number; y: number; z: number; scale?: number }> = [];
  const cPts: Array<{ x: number; y: number; z: number; scale?: number }> = [];
  for (let i = 0; i < 84; i++) {
    const x = -210 + ((i * 53) % 420);
    const z = -150 + ((i * 37) % 290);
    if (Math.hypot(x - cfg.safeZone.x, z - cfg.safeZone.z) < 42) continue;
    if (Math.abs(Math.abs(x) - 115) < 16) continue;
    const y = getTerrainHeight(mapId, x, z);
    tPts.push({ x, y: y + 1.5, z });
    cPts.push({ x, y: y + 4.8, z });
  }
  setThinInstancePositions(pineTrunk, tPts);
  setThinInstancePositions(pineCrown, cPts);
}

/**
 * 巅峰公共秘境：无极雪境 · 28m 水晶玉台 + 正北无极雪坛 + 四象寒晶柱
 */
function buildParagonRealmProps(
  scene: Scene,
  mapId: MapId,
  root: TransformNode,
  disposables: Array<{ dispose: () => void }>,
): void {
  const cfg = WORLD_MAPS[mapId];
  const crystalMat = makeMat(
    scene,
    'pr_crystal',
    hexToColor3(cfg.theme.accentHex),
    hexToColor3(cfg.theme.accentHex).scale(0.35),
    disposables,
  );
  const marbleMat = makeMat(scene, 'pr_marble', new Color3(0.56, 0.67, 0.79), undefined, disposables);

  const safeDisc = MeshBuilder.CreateDisc('pr_safe_disc', { radius: cfg.safeZone.radius, tessellation: 48 }, scene);
  safeDisc.rotation.x = Math.PI / 2;
  safeDisc.position.y = 0.02;
  safeDisc.material = marbleMat;
  safeDisc.parent = root;

  // 正北无极雪坛 (0, -88) — 贴地冰玉纹盘 + 界环，保证站立双足全显
  const northY = getTerrainHeight(mapId, 0, -88);
  const altar = MeshBuilder.CreateDisc('pr_north_altar', { radius: 32, tessellation: 48 }, scene);
  altar.rotation.x = Math.PI / 2;
  altar.position.set(0, northY + 0.03, -88);
  altar.material = marbleMat;
  altar.parent = root;

  const altarRing = MeshBuilder.CreateTorus('pr_altar_ring', { diameter: 64, thickness: 1.1, tessellation: 48 }, scene);
  altarRing.position.set(0, northY + 0.22, -88);
  altarRing.material = crystalMat;
  altarRing.parent = root;

  // ThinInstances 四象晶柱
  const spireProto = MeshBuilder.CreateCylinder(
    'pr_spire_proto',
    { diameterTop: 0.3, diameterBottom: 2.4, height: 8.5, tessellation: 6 },
    scene,
  );
  spireProto.material = crystalMat;
  spireProto.parent = root;

  const spirePts: Array<{ x: number; y: number; z: number; scale?: number }> = [];
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const r = i % 2 === 0 ? 116 : 62;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (Math.hypot(x, z) < 34) continue;
    const y = getTerrainHeight(mapId, x, z);
    spirePts.push({ x, y: y + 3.8, z, scale: i % 2 === 0 ? 1.25 : 0.9 });
  }
  setThinInstancePositions(spireProto, spirePts);
}
