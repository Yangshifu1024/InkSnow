import {
  Color3,
  Color4,
  DirectionalLight,
  DynamicTexture,
  HemisphericLight,
  Matrix,
  MeshBuilder,
  PointLight,
  Scene,
  StandardMaterial,
  Texture,
  TransformNode,
  Vector3,
  VertexBuffer,
  type Mesh,
} from '@babylonjs/core';
import { WORLD_MAPS, WORLD_NPCS, getTerrainHeight, type MapId } from '@inksnow/shared';

function hexToColor3(hex: string): Color3 {
  return Color3.FromHexString(hex);
}

function color3ToCss(c: Color3, scale = 1, alpha = 1): string {
  const r = Math.max(0, Math.min(255, Math.round(c.r * scale * 255)));
  const g = Math.max(0, Math.min(255, Math.round(c.g * scale * 255)));
  const b = Math.max(0, Math.min(255, Math.round(c.b * scale * 255)));
  return alpha >= 1 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${alpha})`;
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function makePrng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * 严格遵循 Babylon 8 铁律：全部程序纹理使用同步 Canvas 2D DynamicTexture 并立即 tex.update()，
 * 严禁传入 data:image/svg+xml，避免卡死 scene._pendingData 冻结全场景动画。
 */
function createTerrainDynamicTexture(
  scene: Scene,
  name: string,
  baseHex: string,
  accentHex: string,
  disposables: Array<{ dispose: () => void }>,
): DynamicTexture {
  const size = 256;
  const tex = new DynamicTexture(name, { width: size, height: size }, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  const base = hexToColor3(baseHex);
  const accent = hexToColor3(accentHex);
  const rand = makePrng(hashSeed(name));

  ctx.fillStyle = color3ToCss(base, 0.94);
  ctx.fillRect(0, 0, size, size);

  // 有机斑块（草丛 / 泥径 / 霜斑起伏）
  for (let i = 0; i < 48; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rx = 12 + rand() * 26;
    const ry = 10 + rand() * 20;
    const useAccent = i % 3 === 0;
    const shade = 0.8 + rand() * 0.28;
    ctx.fillStyle = useAccent
      ? color3ToCss(accent, shade, 0.16)
      : color3ToCss(base, shade, 0.24);
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        if (x + ox + rx < 0 || x + ox - rx > size || y + oy + ry < 0 || y + oy - ry > size) continue;
        ctx.beginPath();
        ctx.ellipse(x + ox, y + oy, rx, ry, rand() * Math.PI, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // 细碎植被笔触与小砾石点缀
  for (let i = 0; i < 180; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 3 + rand() * 6;
    ctx.strokeStyle = i % 2 === 0 ? color3ToCss(base, 0.68, 0.35) : color3ToCss(base, 1.15, 0.28);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rand() - 0.5) * 4, y - len);
    ctx.stroke();
  }

  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = 24;
  tex.vScale = 24;
  tex.anisotropicFilteringLevel = 4;
  tex.update();
  disposables.push(tex);
  return tex;
}

function createFlagstoneDynamicTexture(
  scene: Scene,
  name: string,
  baseHex: string,
  mortarHex: string,
  uScale: number,
  vScale: number,
  disposables: Array<{ dispose: () => void }>,
): DynamicTexture {
  const size = 256;
  const tex = new DynamicTexture(name, { width: size, height: size }, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  const base = hexToColor3(baseHex);
  const mortar = hexToColor3(mortarHex);
  const rand = makePrng(hashSeed(name));

  ctx.fillStyle = color3ToCss(mortar, 0.92);
  ctx.fillRect(0, 0, size, size);

  const rows = 4;
  const cols = 4;
  const cellW = size / cols;
  const cellH = size / rows;
  const gap = 3;

  for (let r = 0; r < rows; r++) {
    const stagger = r % 2 === 1 ? cellW * 0.5 : 0;
    for (let c = -1; c <= cols; c++) {
      const x = c * cellW + stagger + gap;
      const y = r * cellH + gap;
      const w = cellW - gap * 2;
      const h = cellH - gap * 2;
      const tone = 0.88 + rand() * 0.18;

      ctx.fillStyle = color3ToCss(base, tone);
      ctx.fillRect(x, y, w, h);

      // 石板顶缘微高光 & 底缘阴刻线
      ctx.fillStyle = 'rgba(255,250,238,0.18)';
      ctx.fillRect(x, y, w, 2);
      ctx.fillStyle = 'rgba(25,20,15,0.18)';
      ctx.fillRect(x, y + h - 2, w, 2);
    }
  }

  // 微量风化砂点
  for (let i = 0; i < 160; i++) {
    const px = rand() * size;
    const py = rand() * size;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(40,35,30,0.12)' : 'rgba(255,250,240,0.12)';
    ctx.fillRect(px, py, 2, 2);
  }

  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = uScale;
  tex.vScale = vScale;
  tex.anisotropicFilteringLevel = 4;
  tex.update();
  disposables.push(tex);
  return tex;
}

function createWoodPlankDynamicTexture(
  scene: Scene,
  name: string,
  baseHex: string,
  grainHex: string,
  uScale: number,
  vScale: number,
  disposables: Array<{ dispose: () => void }>,
): DynamicTexture {
  const size = 128;
  const tex = new DynamicTexture(name, { width: size, height: size }, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  const base = hexToColor3(baseHex);
  const grain = hexToColor3(grainHex);
  const rand = makePrng(hashSeed(name));

  ctx.fillStyle = color3ToCss(base);
  ctx.fillRect(0, 0, size, size);

  const plankH = size / 4;
  for (let p = 0; p < 4; p++) {
    const tone = 0.9 + rand() * 0.2;
    ctx.fillStyle = color3ToCss(base, tone);
    ctx.fillRect(0, p * plankH, size, plankH - 2);
    ctx.fillStyle = color3ToCss(grain, 0.72);
    ctx.fillRect(0, (p + 1) * plankH - 2, size, 2);

    ctx.strokeStyle = color3ToCss(grain, 0.95, 0.45);
    ctx.lineWidth = 1;
    for (let g = 0; g < 5; g++) {
      const gy = p * plankH + 4 + g * 5 + rand() * 2;
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.quadraticCurveTo(size * 0.5, gy + (rand() - 0.5) * 3, size, gy);
      ctx.stroke();
    }
  }

  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = uScale;
  tex.vScale = vScale;
  tex.anisotropicFilteringLevel = 4;
  tex.update();
  disposables.push(tex);
  return tex;
}

function setThinInstancePositions(
  proto: Mesh,
  positions: Array<{ x: number; y: number; z: number; scale?: number }>,
): void {
  if (positions.length === 0) {
    proto.isVisible = false;
    return;
  }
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
  scene.fogMode = Scene.FOGMODE_EXP2;
  scene.fogColor = skyCol.clone();
  scene.fogDensity = mapCfg.terrainParadigm === 'paragon' ? 0.0026 : 0.0019;

  const hemi = new HemisphericLight('skyLight', new Vector3(0, 1, 0), scene);
  hemi.intensity = 0.5;
  hemi.diffuse = new Color3(0.98, 0.96, 0.92);
  hemi.groundColor = hexToColor3(mapCfg.theme.groundHex).scale(0.48);
  disposables.push(hemi);

  const sun = new DirectionalLight('sunLight', new Vector3(-0.42, -0.85, -0.35), scene);
  sun.intensity = 0.58;
  sun.diffuse = new Color3(1.0, 0.94, 0.84);
  sun.specular = new Color3(0.3, 0.28, 0.24);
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
  groundMat.diffuseTexture = createTerrainDynamicTexture(
    scene,
    `${mapId}_terrain_tex`,
    mapCfg.theme.groundHex,
    mapCfg.theme.accentHex,
    disposables,
  );
  groundMat.diffuseColor = Color3.White();
  groundMat.specularColor = new Color3(0.04, 0.04, 0.04);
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
    scene.fogMode = Scene.FOGMODE_NONE;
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
  m.specularColor = new Color3(0.08, 0.08, 0.08);
  if (emissive) m.emissiveColor = emissive;
  disposables?.push(m);
  return m;
}

function buildStarterVillageProps(
  scene: Scene,
  root: TransformNode,
  disposables: Array<{ dispose: () => void }>,
): void {
  const stoneMat = makeMat(scene, 'sv_stone', new Color3(0.92, 0.9, 0.86), undefined, disposables);
  stoneMat.diffuseTexture = createFlagstoneDynamicTexture(
    scene,
    'sv_flagstone_plaza_tex',
    '#b5b1a6',
    '#7b776d',
    36,
    36,
    disposables,
  );
  stoneMat.specularColor = new Color3(0.06, 0.06, 0.06);

  const roadNsMat = makeMat(scene, 'sv_road_ns_mat', new Color3(0.9, 0.88, 0.84), undefined, disposables);
  roadNsMat.diffuseTexture = createFlagstoneDynamicTexture(
    scene,
    'sv_road_ns_tex',
    '#a8a397',
    '#706c62',
    2,
    92,
    disposables,
  );

  const roadEwMat = makeMat(scene, 'sv_road_ew_mat', new Color3(0.9, 0.88, 0.84), undefined, disposables);
  roadEwMat.diffuseTexture = createFlagstoneDynamicTexture(
    scene,
    'sv_road_ew_tex',
    '#a8a397',
    '#706c62',
    92,
    2,
    disposables,
  );

  const medallionMat = makeMat(
    scene,
    'sv_medallion',
    new Color3(0.84, 0.88, 0.9),
    undefined,
    disposables,
  );
  medallionMat.diffuseTexture = createFlagstoneDynamicTexture(
    scene,
    'sv_medallion_tex',
    '#5c6b73',
    '#3e4b52',
    6,
    6,
    disposables,
  );

  const rimMat = makeMat(scene, 'sv_rim', new Color3(0.42, 0.56, 0.68), undefined, disposables);
  const goldMat = makeMat(
    scene,
    'sv_gold',
    new Color3(0.84, 0.66, 0.26),
    new Color3(0.12, 0.08, 0.02),
    disposables,
  );
  const woodMat = makeMat(scene, 'sv_wood', new Color3(0.95, 0.92, 0.88), undefined, disposables);
  woodMat.diffuseTexture = createWoodPlankDynamicTexture(
    scene,
    'sv_wood_tex',
    '#734a2d',
    '#4c2f1b',
    2,
    2,
    disposables,
  );
  const lacquerMat = makeMat(
    scene,
    'sv_lacquer',
    new Color3(0.64, 0.18, 0.14),
    new Color3(0.05, 0.01, 0.01),
    disposables,
  );
  const roofMat = makeMat(scene, 'sv_roof', new Color3(0.2, 0.3, 0.42), undefined, disposables);
  const wallMat = makeMat(scene, 'sv_wall', new Color3(0.85, 0.81, 0.73), undefined, disposables);
  const plinthMat = makeMat(scene, 'sv_plinth', new Color3(0.62, 0.6, 0.56), undefined, disposables);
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
    new Color3(1.0, 0.48, 0.2),
    new Color3(0.95, 0.38, 0.12),
    disposables,
  );
  const pineLeafMat = makeMat(scene, 'sv_pine', new Color3(0.19, 0.46, 0.32), undefined, disposables);
  const peachFlowerMat = makeMat(
    scene,
    'sv_peach',
    new Color3(0.94, 0.62, 0.72),
    new Color3(0.12, 0.04, 0.06),
    disposables,
  );
  const forgeEmberMat = makeMat(
    scene,
    'sv_ember',
    new Color3(1.0, 0.52, 0.15),
    new Color3(0.95, 0.42, 0.08),
    disposables,
  );
  const mountainMat = makeMat(scene, 'sv_mountain', new Color3(0.46, 0.54, 0.62), undefined, disposables);
  const snowCapMat = makeMat(
    scene,
    'sv_snowcap',
    new Color3(0.9, 0.94, 0.98),
    new Color3(0.12, 0.14, 0.18),
    disposables,
  );

  // 110m 圆形石板安全区广场（分错 Z-fighting 高程）
  const plaza = MeshBuilder.CreateDisc('sv_plaza', { radius: 110, tessellation: 64 }, scene);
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
  nsRoad.material = roadNsMat;
  nsRoad.parent = root;

  const ewRoad = MeshBuilder.CreateBox('sv_road_ew', { width: 560, height: 0.05, depth: 10 }, scene);
  ewRoad.position.y = 0.044;
  ewRoad.material = roadEwMat;
  ewRoad.parent = root;

  // 中央青石镶金印纹庭院（打破纯白视感并明确中心方圆参考系）
  const centerMedallion = MeshBuilder.CreateDisc(
    'sv_center_medallion',
    { radius: 13.5, tessellation: 48 },
    scene,
  );
  centerMedallion.rotation.x = Math.PI / 2;
  centerMedallion.position.y = 0.075;
  centerMedallion.material = medallionMat;
  centerMedallion.parent = root;

  const centerGoldRing = MeshBuilder.CreateTorus(
    'sv_center_gold_ring',
    { diameter: 27.4, thickness: 0.45, tessellation: 48 },
    scene,
  );
  centerGoldRing.position.y = 0.13;
  centerGoldRing.material = goldMat;
  centerGoldRing.parent = root;

  const centerInnerRing = MeshBuilder.CreateTorus(
    'sv_center_inner_ring',
    { diameter: 14, thickness: 0.35, tessellation: 40 },
    scene,
  );
  centerInnerRing.position.y = 0.13;
  centerInnerRing.material = rimMat;
  centerInnerRing.parent = root;

  // 四方重檐镇门牌坊 (0,±96), (±96,0)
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
      const base = MeshBuilder.CreateBox(
        `sv_gate_${idx}_base_${pIdx}`,
        { width: 1.6, height: 0.9, depth: 1.6 },
        scene,
      );
      base.position.set(offsetX, 0.45, 0);
      base.material = plinthMat;
      base.parent = gate;

      const pillar = MeshBuilder.CreateCylinder(
        `sv_gate_${idx}_p_${pIdx}`,
        { diameter: 0.9, height: 7.4 },
        scene,
      );
      pillar.position.set(offsetX, 4.15, 0);
      pillar.material = lacquerMat;
      pillar.parent = gate;

      const lantern = MeshBuilder.CreateSphere(
        `sv_gate_${idx}_l_${pIdx}`,
        { diameter: 0.9 },
        scene,
      );
      lantern.position.set(offsetX, 6.2, 1.0);
      lantern.material = lanternMat;
      lantern.parent = gate;
    });

    const beamLower = MeshBuilder.CreateBox(
      `sv_gate_${idx}_roof_low`,
      { width: 15.6, height: 0.9, depth: 3.1 },
      scene,
    );
    beamLower.position.set(0, 7.6, 0);
    beamLower.material = roofMat;
    beamLower.parent = gate;

    const plaque = MeshBuilder.CreateBox(
      `sv_gate_${idx}_plaque`,
      { width: 4.8, height: 1.15, depth: 0.35 },
      scene,
    );
    plaque.position.set(0, 6.6, 0.35);
    plaque.material = goldMat;
    plaque.parent = gate;

    const beamTop = MeshBuilder.CreateBox(
      `sv_gate_${idx}_roof_top`,
      { width: 11.4, height: 0.95, depth: 2.3 },
      scene,
    );
    beamTop.position.set(0, 8.75, 0);
    beamTop.material = roofMat;
    beamTop.parent = gate;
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

  // 五座重檐国风屋宇（墨雪堂、聚宝斋、百炼坊、春风楼、锦绣坊）
  const buildings = [
    { name: 'moxue_hall', x: 0, z: -48, w: 16, h: 7, d: 11 },
    { name: 'jubao_shop', x: 46, z: -18, w: 11, h: 5.5, d: 9 },
    { name: 'bailian_forge', x: -48, z: -16, w: 13, h: 5.8, d: 10 },
    { name: 'chunfeng_inn', x: 42, z: 46, w: 12, h: 6.5, d: 10 },
    { name: 'jinxiu_dye', x: -40, z: 42, w: 10, h: 5.2, d: 9 },
  ];
  buildings.forEach((b) => {
    const plinth = MeshBuilder.CreateBox(
      `plinth_${b.name}`,
      { width: b.w + 1.6, height: 0.7, depth: b.d + 1.6 },
      scene,
    );
    plinth.position.set(b.x, 0.35, b.z);
    plinth.material = plinthMat;
    plinth.parent = root;

    const body = MeshBuilder.CreateBox(`b_${b.name}`, { width: b.w, height: b.h, depth: b.d }, scene);
    body.position.set(b.x, 0.7 + b.h / 2, b.z);
    body.material = wallMat;
    body.parent = root;

    // 朱漆四角柱
    [-b.w / 2 + 0.3, b.w / 2 - 0.3].forEach((cx, ci) => {
      [-b.d / 2 + 0.3, b.d / 2 - 0.3].forEach((cz, ri) => {
        const col = MeshBuilder.CreateCylinder(
          `col_${b.name}_${ci}_${ri}`,
          { diameter: 0.56, height: b.h },
          scene,
        );
        col.position.set(b.x + cx, 0.7 + b.h / 2, b.z + cz);
        col.material = lacquerMat;
        col.parent = root;
      });
    });

    // 南向门楼框、鎏金匾额与成对红灯笼
    const door = MeshBuilder.CreateBox(
      `door_${b.name}`,
      { width: 3.4, height: Math.min(3.8, b.h * 0.62), depth: 0.28 },
      scene,
    );
    door.position.set(b.x, 0.7 + Math.min(3.8, b.h * 0.62) / 2, b.z + b.d / 2 + 0.08);
    door.material = woodMat;
    door.parent = root;

    const plaque = MeshBuilder.CreateBox(
      `plaque_${b.name}`,
      { width: 4.0, height: 0.95, depth: 0.25 },
      scene,
    );
    plaque.position.set(b.x, 0.7 + b.h - 1.15, b.z + b.d / 2 + 0.14);
    plaque.material = goldMat;
    plaque.parent = root;

    [-2.4, 2.4].forEach((lx, li) => {
      const l = MeshBuilder.CreateSphere(`blantern_${b.name}_${li}`, { diameter: 0.75 }, scene);
      l.position.set(b.x + lx, 0.7 + b.h - 1.35, b.z + b.d / 2 + 0.55);
      l.material = lanternMat;
      l.parent = root;
    });

    // 下层飞檐与上层重檐攒尖屋顶
    const lowerRoof = MeshBuilder.CreateCylinder(
      `rl_${b.name}`,
      {
        diameterTop: Math.max(b.w, b.d) * 0.85,
        diameterBottom: Math.max(b.w, b.d) * 1.46,
        height: 2.2,
        tessellation: 4,
      },
      scene,
    );
    lowerRoof.rotation.y = Math.PI / 4;
    lowerRoof.position.set(b.x, 0.7 + b.h + 1.0, b.z);
    lowerRoof.material = roofMat;
    lowerRoof.parent = root;

    const upperBody = MeshBuilder.CreateBox(
      `ub_${b.name}`,
      { width: b.w * 0.62, height: 1.5, depth: b.d * 0.62 },
      scene,
    );
    upperBody.position.set(b.x, 0.7 + b.h + 2.2, b.z);
    upperBody.material = wallMat;
    upperBody.parent = root;

    const upperRoof = MeshBuilder.CreateCylinder(
      `ru_${b.name}`,
      {
        diameterTop: 1.2,
        diameterBottom: Math.max(b.w, b.d) * 1.02,
        height: 2.4,
        tessellation: 4,
      },
      scene,
    );
    upperRoof.rotation.y = Math.PI / 4;
    upperRoof.position.set(b.x, 0.7 + b.h + 3.8, b.z);
    upperRoof.material = roofMat;
    upperRoof.parent = root;

    const finial = MeshBuilder.CreateSphere(`finial_${b.name}`, { diameter: 0.75 }, scene);
    finial.position.set(b.x, 0.7 + b.h + 5.05, b.z);
    finial.material = goldMat;
    finial.parent = root;
  });

  // 百炼坊 3 座炽热淬锋锻炉
  [-23, -16, -9].forEach((fz, idx) => {
    const furnace = MeshBuilder.CreateCylinder(`sv_furnace_${idx}`, { diameter: 2.2, height: 2.4 }, scene);
    furnace.position.set(-37, 1.2, fz);
    furnace.material = plinthMat;
    furnace.parent = root;

    const ember = MeshBuilder.CreateSphere(`sv_ember_${idx}`, { diameter: 1.1 }, scene);
    ember.position.set(-37, 2.3, fz);
    ember.material = forgeEmberMat;
    ember.parent = root;
  });
  const forgeLight = new PointLight('sv_forge_light', new Vector3(-37, 4, -16), scene);
  forgeLight.diffuse = new Color3(1, 0.55, 0.2);
  forgeLight.intensity = 1.6;
  forgeLight.range = 24;
  disposables.push(forgeLight);

  const starterNpcs = Object.values(WORLD_NPCS).filter((n) => n.mapId === 'starter_village');
  const isClearOfTownFeatures = (x: number, z: number, minNpcDist = 6.5): boolean => {
    if (Math.hypot(x, z) < 20) return false;
    if (Math.abs(x) < 12 || Math.abs(z) < 12) return false;
    for (const n of starterNpcs) {
      if (Math.hypot(x - n.x, z - n.z) < minNpcDist) return false;
    }
    for (const b of buildings) {
      if (Math.abs(x - b.x) < b.w / 2 + 4.5 && Math.abs(z - b.z) < b.d / 2 + 4.5) return false;
    }
    return true;
  };

  // 镇内桃花林簇（ThinInstances GPU 批处理）
  const peachTrunkProto = MeshBuilder.CreateCylinder(
    'sv_peach_trunk_proto',
    { diameterTop: 0.48, diameterBottom: 0.68, height: 3.0 },
    scene,
  );
  peachTrunkProto.material = woodMat;
  peachTrunkProto.parent = root;

  const peachCrownProto = MeshBuilder.CreateSphere(
    'sv_peach_crown_proto',
    { diameter: 4.4, segments: 6 },
    scene,
  );
  peachCrownProto.material = peachFlowerMat;
  peachCrownProto.parent = root;

  const peachTrunkPts: Array<{ x: number; y: number; z: number; scale?: number }> = [];
  const peachCrownPts: Array<{ x: number; y: number; z: number; scale?: number }> = [];
  const candidatePeachCoords: Array<[number, number, number]> = [
    [-22, -22, 1.05],
    [22, -22, 1.1],
    [-22, 22, 1.0],
    [22, 22, 1.08],
    [-24, -64, 1.12],
    [24, -64, 1.04],
    [-24, 64, 1.06],
    [24, 64, 1.12],
    [-64, 20, 0.96],
    [64, 20, 1.05],
    [-64, -44, 1.1],
    [64, -44, 1.0],
    [-62, 62, 1.08],
    [62, 62, 1.1],
    [-76, -18, 0.98],
    [76, 18, 1.04],
    [-18, 76, 0.95],
    [18, 76, 1.02],
    [-78, 42, 1.08],
    [78, -42, 1.06],
    [-46, 78, 1.1],
    [46, 78, 0.98],
    [-48, -76, 1.05],
    [48, -76, 1.08],
    [-82, -62, 1.12],
    [82, -62, 1.02],
    [-82, 74, 1.04],
    [82, 74, 1.08],
    [-20, -48, 0.95],
    [20, -48, 0.95],
    [-58, -68, 1.06],
    [58, -68, 1.04],
  ];
  for (const [px, pz, scale] of candidatePeachCoords) {
    if (!isClearOfTownFeatures(px, pz, 6.2)) continue;
    peachTrunkPts.push({ x: px, y: 1.5 * scale, z: pz, scale });
    peachCrownPts.push({ x: px, y: 3.65 * scale, z: pz, scale });
  }
  setThinInstancePositions(peachTrunkProto, peachTrunkPts);
  setThinInstancePositions(peachCrownProto, peachCrownPts);

  // 官道石宫灯（ThinInstances 批处理）
  const lanternPostProto = MeshBuilder.CreateCylinder(
    'sv_lantern_post_proto',
    { diameter: 0.42, height: 2.5 },
    scene,
  );
  lanternPostProto.material = plinthMat;
  lanternPostProto.parent = root;

  const lanternGlowProto = MeshBuilder.CreateBox(
    'sv_lantern_glow_proto',
    { width: 0.65, height: 0.72, depth: 0.65 },
    scene,
  );
  lanternGlowProto.material = lanternMat;
  lanternGlowProto.parent = root;

  const lanternCapProto = MeshBuilder.CreateCylinder(
    'sv_lantern_cap_proto',
    { diameterTop: 0.15, diameterBottom: 1.05, height: 0.48, tessellation: 4 },
    scene,
  );
  lanternCapProto.rotation.y = Math.PI / 4;
  lanternCapProto.material = roofMat;
  lanternCapProto.parent = root;

  const postPts: Array<{ x: number; y: number; z: number; scale?: number }> = [];
  const glowPts: Array<{ x: number; y: number; z: number; scale?: number }> = [];
  const capPts: Array<{ x: number; y: number; z: number; scale?: number }> = [];
  const pushLantern = (lx: number, lz: number) => {
    for (const n of starterNpcs) {
      if (Math.hypot(lx - n.x, lz - n.z) < 4.8) return;
    }
    postPts.push({ x: lx, y: 1.25, z: lz });
    glowPts.push({ x: lx, y: 2.82, z: lz });
    capPts.push({ x: lx, y: 3.38, z: lz });
  };
  for (const d of [-84, -66, -24, 24, 52, 82]) {
    pushLantern(-7.2, d);
    pushLantern(7.2, d);
    pushLantern(d, -7.2);
    pushLantern(d, 7.2);
  }
  setThinInstancePositions(lanternPostProto, postPts);
  setThinInstancePositions(lanternGlowProto, glowPts);
  setThinInstancePositions(lanternCapProto, capPts);

  // 远景北眺映雪群峰轮廓（不阻挡寻路与拾取）
  const mountainPeaks = [
    { x: -230, z: -365, h: 98, d: 135 },
    { x: -115, z: -380, h: 124, d: 150 },
    { x: 0, z: -395, h: 148, d: 168 },
    { x: 118, z: -378, h: 120, d: 145 },
    { x: 232, z: -362, h: 94, d: 130 },
  ];
  mountainPeaks.forEach((pk, idx) => {
    const body = MeshBuilder.CreateCylinder(
      `sv_peak_${idx}`,
      { diameterTop: 6, diameterBottom: pk.d, height: pk.h, tessellation: 7 },
      scene,
    );
    body.position.set(pk.x, pk.h * 0.42, pk.z);
    body.material = mountainMat;
    body.isPickable = false;
    body.parent = root;

    const cap = MeshBuilder.CreateCylinder(
      `sv_peak_snow_${idx}`,
      { diameterTop: 2.5, diameterBottom: pk.d * 0.42, height: pk.h * 0.42, tessellation: 7 },
      scene,
    );
    cap.position.set(pk.x, pk.h * 0.72, pk.z);
    cap.material = snowCapMat;
    cap.isPickable = false;
    cap.parent = root;
  });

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
  const stoneMat = makeMat(scene, `${mapId}_stone`, new Color3(0.84, 0.85, 0.84), undefined, disposables);
  stoneMat.diffuseTexture = createFlagstoneDynamicTexture(
    scene,
    `${mapId}_stone_tex`,
    '#878c8f',
    '#575c5f',
    10,
    10,
    disposables,
  );
  const roadMat = makeMat(scene, `${mapId}_road`, accent.scale(0.85), undefined, disposables);
  const woodMat = makeMat(scene, `${mapId}_wood`, new Color3(0.92, 0.88, 0.84), undefined, disposables);
  woodMat.diffuseTexture = createWoodPlankDynamicTexture(
    scene,
    `${mapId}_wood_tex`,
    '#6b4c30',
    '#45301d',
    2,
    2,
    disposables,
  );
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
  nsRoad.position.y = 0.044;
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
  const stoneMat = makeMat(scene, `${mapId}_stone`, new Color3(0.86, 0.84, 0.82), undefined, disposables);
  stoneMat.diffuseTexture = createFlagstoneDynamicTexture(
    scene,
    `${mapId}_stone_tex`,
    '#8b8782',
    '#595550',
    10,
    10,
    disposables,
  );
  const roadMat = makeMat(scene, `${mapId}_road`, accent.scale(0.85), undefined, disposables);
  const woodMat = makeMat(scene, `${mapId}_wood`, new Color3(0.92, 0.88, 0.84), undefined, disposables);
  woodMat.diffuseTexture = createWoodPlankDynamicTexture(
    scene,
    `${mapId}_wood_tex`,
    '#734a2e',
    '#4a2e1b',
    2,
    2,
    disposables,
  );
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
  midCross.position.set(0, 0.044, 5);
  midCross.material = roadMat;
  midCross.parent = root;

  const northLink = MeshBuilder.CreateBox(`${mapId}_north_link`, { width: 320, height: 0.05, depth: 10 }, scene);
  northLink.position.set(0, 0.044, -195);
  northLink.material = roadMat;
  northLink.parent = root;

  // 域特色中枢地标（飞瀑银练）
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
  const stoneMat = makeMat(scene, 'ss_stone', new Color3(0.86, 0.9, 0.94), undefined, disposables);
  stoneMat.diffuseTexture = createFlagstoneDynamicTexture(
    scene,
    'ss_stone_tex',
    '#9bb0c4',
    '#63788c',
    10,
    10,
    disposables,
  );
  const rimMat = makeMat(scene, 'ss_rim', hexToColor3(cfg.theme.accentHex), new Color3(0.08, 0.15, 0.25), disposables);
  const snowPineMat = makeMat(scene, 'ss_pine', hexToColor3(cfg.theme.foliageHex), undefined, disposables);
  const woodMat = makeMat(scene, 'ss_wood', new Color3(0.9, 0.86, 0.82), undefined, disposables);
  woodMat.diffuseTexture = createWoodPlankDynamicTexture(
    scene,
    'ss_wood_tex',
    '#614d40',
    '#3d2f27',
    2,
    2,
    disposables,
  );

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
  const marbleMat = makeMat(scene, 'pr_marble', new Color3(0.86, 0.92, 0.97), undefined, disposables);
  marbleMat.diffuseTexture = createFlagstoneDynamicTexture(
    scene,
    'pr_marble_tex',
    '#a3c0d9',
    '#668bad',
    10,
    10,
    disposables,
  );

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
