import {
  Color3,
  Color4,
  DirectionalLight,
  HemisphericLight,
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

export function buildZoneWorld(scene: Scene, mapId: MapId): () => void {
  const worldRoot = new TransformNode(`world_${mapId}`, scene);
  const disposables: Array<{ dispose: () => void }> = [];

  scene.clearColor =
    mapId === 'starter_village'
      ? new Color4(0.76, 0.89, 0.97, 1.0)
      : new Color4(0.86, 0.87, 0.94, 1.0);

  const hemi = new HemisphericLight('skyLight', new Vector3(0, 1, 0), scene);
  hemi.intensity = 0.88;
  hemi.diffuse = new Color3(1, 0.98, 0.94);
  hemi.groundColor = new Color3(0.42, 0.55, 0.48);
  disposables.push(hemi);

  const sun = new DirectionalLight('sunLight', new Vector3(-0.42, -0.85, -0.35), scene);
  sun.intensity = 0.92;
  sun.diffuse = new Color3(1.0, 0.95, 0.88);
  disposables.push(sun);

  // 地形网格，严格采样 shared getTerrainHeight
  const mapCfg = WORLD_MAPS[mapId];
  const groundSize = mapCfg.halfExtent * 2;
  const ground = MeshBuilder.CreateGround(
    'worldTerrain',
    { width: groundSize, height: groundSize, subdivisions: 48, updatable: true },
    scene,
  );
  ground.parent = worldRoot;
  applyTerrainHeights(ground, mapId);

  const groundMat = new StandardMaterial('groundMat', scene);
  groundMat.diffuseColor =
    mapId === 'starter_village'
      ? new Color3(0.45, 0.67, 0.47)
      : new Color3(0.51, 0.63, 0.42);
  groundMat.specularColor = new Color3(0.04, 0.05, 0.04);
  ground.material = groundMat;
  disposables.push(groundMat);

  if (mapId === 'starter_village') {
    buildStarterVillageProps(scene, worldRoot, disposables);
  } else {
    buildTaoxiRoadProps(scene, worldRoot, disposables);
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

  // 松林实例化
  const pineTrunkProto = MeshBuilder.CreateCylinder('sv_pine_trunk_proto', { diameter: 0.7, height: 3.2 }, scene);
  pineTrunkProto.material = woodMat;
  pineTrunkProto.isVisible = false;
  pineTrunkProto.parent = root;

  const pineCrownProto = MeshBuilder.CreateCylinder(
    'sv_pine_crown_proto',
    { diameterTop: 0.2, diameterBottom: 3.6, height: 5.5, tessellation: 6 },
    scene,
  );
  pineCrownProto.material = pineLeafMat;
  pineCrownProto.isVisible = false;
  pineCrownProto.parent = root;

  for (let i = 0; i < 90; i++) {
    const angle = i * 2.39996;
    const rad = 128 + (i % 9) * 20;
    const x = Math.cos(angle) * rad;
    const z = Math.sin(angle) * rad;
    if (Math.abs(x) < 12 || Math.abs(z) < 12 || Math.abs(x - 140) < 14) continue;
    const y = getTerrainHeight('starter_village', x, z);

    const tInst = pineTrunkProto.createInstance(`sv_t_${i}`);
    tInst.position.set(x, y + 1.6, z);
    tInst.parent = root;

    const cInst = pineCrownProto.createInstance(`sv_c_${i}`);
    cInst.position.set(x, y + 5.2, z);
    cInst.parent = root;
  }
}

function buildTaoxiRoadProps(
  scene: Scene,
  root: TransformNode,
  disposables: Array<{ dispose: () => void }>,
): void {
  const stoneMat = makeMat(scene, 'tr_stone', new Color3(0.75, 0.73, 0.68), undefined, disposables);
  const dirtRoadMat = makeMat(scene, 'tr_road', new Color3(0.68, 0.56, 0.42), undefined, disposables);
  const woodMat = makeMat(scene, 'tr_wood', new Color3(0.46, 0.3, 0.19), undefined, disposables);
  const peachMat = makeMat(
    scene,
    'tr_peach',
    new Color3(0.98, 0.68, 0.78),
    new Color3(0.18, 0.06, 0.09),
    disposables,
  );
  const bannerMat = makeMat(scene, 'tr_banner', new Color3(0.86, 0.22, 0.2), undefined, disposables);

  // 安全营地 32m 石台
  const safeDisc = MeshBuilder.CreateDisc('tr_safe_disc', { radius: 32, tessellation: 48 }, scene);
  safeDisc.rotation.x = Math.PI / 2;
  safeDisc.position.y = 0.03;
  safeDisc.material = stoneMat;
  safeDisc.parent = root;

  const ewRoad = MeshBuilder.CreateBox('tr_road_ew', { width: 450, height: 0.05, depth: 11 }, scene);
  ewRoad.position.y = 0.04;
  ewRoad.material = dirtRoadMat;
  ewRoad.parent = root;

  const nsRoad = MeshBuilder.CreateBox('tr_road_ns', { width: 11, height: 0.05, depth: 450 }, scene);
  nsRoad.position.y = 0.04;
  nsRoad.material = dirtRoadMat;
  nsRoad.parent = root;

  // 西北/东北青峰山寨木栅栏
  [
    { x: -130, z: -135 },
    { x: 130, z: -135 },
    { x: -120, z: 135 },
    { x: 120, z: 135 },
  ].forEach((fort, idx) => {
    const palisade = MeshBuilder.CreateBox(
      `tr_fort_${idx}`,
      { width: 34, height: 4.5, depth: 2.2 },
      scene,
    );
    const fy = getTerrainHeight('taoxi_road', fort.x, fort.z);
    palisade.position.set(fort.x, fy + 2.2, fort.z);
    palisade.material = woodMat;
    palisade.parent = root;

    const flag = MeshBuilder.CreateBox(
      `tr_fort_flag_${idx}`,
      { width: 1.8, height: 3.2, depth: 0.2 },
      scene,
    );
    flag.position.set(fort.x, fy + 6.2, fort.z);
    flag.material = bannerMat;
    flag.parent = root;
  });

  // 十里桃林桃花树实例化
  const trunkProto = MeshBuilder.CreateCylinder('tr_trunk_proto', { diameter: 0.65, height: 3.0 }, scene);
  trunkProto.material = woodMat;
  trunkProto.isVisible = false;
  trunkProto.parent = root;

  const blossomProto = MeshBuilder.CreateSphere(
    'tr_blossom_proto',
    { diameter: 4.2, segments: 6 },
    scene,
  );
  blossomProto.material = peachMat;
  blossomProto.isVisible = false;
  blossomProto.parent = root;

  for (let i = 0; i < 85; i++) {
    const angle = i * 2.39996;
    const rad = 46 + (i % 10) * 18;
    const x = Math.cos(angle) * rad;
    const z = Math.sin(angle) * rad;
    if (Math.abs(x) < 12 || Math.abs(z) < 12) continue;
    const y = getTerrainHeight('taoxi_road', x, z);

    const tInst = trunkProto.createInstance(`tr_t_${i}`);
    tInst.position.set(x, y + 1.5, z);
    tInst.parent = root;

    const bInst = blossomProto.createInstance(`tr_b_${i}`);
    bInst.position.set(x, y + 4.1, z);
    bInst.parent = root;
  }
}
