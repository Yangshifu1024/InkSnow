import {
  Color3,
  Color4,
  Constants,
  CubeMapToSphericalPolynomialTools,
  DirectionalLight,
  DynamicTexture,
  GlowLayer,
  HemisphericLight,
  ImageProcessingConfiguration,
  LoadAssetContainerAsync,
  Matrix,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  PointLight,
  Quaternion,
  RawCubeTexture,
  RenderTargetTexture,
  Scene,
  ShadowGenerator,
  StandardMaterial,
  Texture,
  TransformNode,
  Vector3,
  VertexBuffer,
  type AssetContainer,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF';
import {
  WORLD_MAPS,
  WORLD_NPCS,
  getStarterVillageCreekCenterX,
  getTerrainHeight,
  resolveSceneAssetUrl,
  type MapId,
} from '@inksnow/shared';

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

interface ThinInstancePoint {
  x: number;
  y: number;
  z: number;
  scale?: number;
  scaleY?: number;
  rotY?: number;
}

function setThinInstancePositions(proto: Mesh, positions: ThinInstancePoint[]): void {
  if (positions.length === 0) {
    proto.isVisible = false;
    return;
  }
  const buf = new Float32Array(positions.length * 16);
  const tmp = Matrix.Identity();
  const scaleVec = new Vector3();
  const rotQuat = new Quaternion();
  const transVec = new Vector3();
  for (let i = 0; i < positions.length; i++) {
    const p = positions[i];
    const s = p.scale ?? 1;
    const sy = p.scaleY ?? s;
    scaleVec.set(s, sy, s);
    Quaternion.RotationYawPitchRollToRef(p.rotY ?? 0, 0, 0, rotQuat);
    transVec.set(p.x, p.y, p.z);
    Matrix.ComposeToRef(scaleVec, rotQuat, transVec, tmp);
    tmp.copyToArray(buf, i * 16);
  }
  proto.isVisible = true;
  proto.thinInstanceSetBuffer('matrix', buf, 16, true);
}

interface OptionalSceneGlbContext {
  scene: Scene;
  isDisposed: () => boolean;
  ownedContainers: AssetContainer[];
  containerPromises: Map<string, Promise<AssetContainer>>;
  configuredContainers: WeakSet<AssetContainer>;
  cleanupCallbacks: Array<() => void>;
  shadowGenerator?: ShadowGenerator;
}

function lerpChannel(a: number, b: number, t: number): number {
  return a + (b - a) * Math.max(0, Math.min(1, t));
}

/**
 * 构建青墨镇晴日程序化 IBL 立方体环境贴图（无需外部 HDR/DDS 文件），
 * 为 PBR 材质提供蓝天漫反射天光、暖阳高光瓣与明亮户外地面反射。
 */
function createSunnySkyEnvTexture(scene: Scene, sunDirToSun: Vector3): RawCubeTexture {
  const size = 32;
  const facesSpec: Array<{ normal: Vector3; axisX: Vector3; axisY: Vector3 }> = [
    { normal: new Vector3(1, 0, 0), axisX: new Vector3(0, 0, -1), axisY: new Vector3(0, -1, 0) },
    { normal: new Vector3(-1, 0, 0), axisX: new Vector3(0, 0, 1), axisY: new Vector3(0, -1, 0) },
    { normal: new Vector3(0, 1, 0), axisX: new Vector3(1, 0, 0), axisY: new Vector3(0, 0, 1) },
    { normal: new Vector3(0, -1, 0), axisX: new Vector3(1, 0, 0), axisY: new Vector3(0, 0, -1) },
    { normal: new Vector3(0, 0, 1), axisX: new Vector3(1, 0, 0), axisY: new Vector3(0, -1, 0) },
    { normal: new Vector3(0, 0, -1), axisX: new Vector3(-1, 0, 0), axisY: new Vector3(0, -1, 0) },
  ];

  const faceBuffers: Uint8Array[] = [];
  for (const face of facesSpec) {
    const buf = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
      const v = (2 * (y + 0.5)) / size - 1;
      for (let x = 0; x < size; x++) {
        const u = (2 * (x + 0.5)) / size - 1;
        const dir = face.axisX.scale(u).add(face.axisY.scale(v)).add(face.normal).normalize();

        let r: number;
        let g: number;
        let b: number;

        if (dir.y >= 0) {
          if (dir.y < 0.35) {
            const k = dir.y / 0.35;
            r = lerpChannel(236, 138, k);
            g = lerpChannel(246, 202, k);
            b = lerpChannel(255, 252, k);
          } else {
            const k = (dir.y - 0.35) / 0.65;
            r = lerpChannel(138, 88, k);
            g = lerpChannel(202, 168, k);
            b = lerpChannel(252, 244, k);
          }
          const sunDot = Math.max(0, Vector3.Dot(dir, sunDirToSun));
          const sunGlow = Math.min(1, Math.pow(sunDot, 16) * 0.48 + Math.pow(sunDot, 128) * 0.55);
          r = lerpChannel(r, 255, sunGlow);
          g = lerpChannel(g, 248, sunGlow);
          b = lerpChannel(b, 218, sunGlow);
        } else {
          const k = Math.min(1, -dir.y);
          r = lerpChannel(204, 138, k);
          g = lerpChannel(214, 156, k);
          b = lerpChannel(186, 118, k);
        }

        const idx = (y * size + x) * 4;
        buf[idx] = Math.max(0, Math.min(255, Math.round(r)));
        buf[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
        buf[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
        buf[idx + 3] = 255;
      }
    }
    faceBuffers.push(buf);
  }

  const envTex = new RawCubeTexture(
    scene,
    faceBuffers,
    size,
    Constants.TEXTUREFORMAT_RGBA,
    Constants.TEXTURETYPE_UNSIGNED_BYTE,
    true,
    false,
  );
  envTex.name = 'sv_sunny_ibl';
  envTex.gammaSpace = true;
  envTex.sphericalPolynomial = CubeMapToSphericalPolynomialTools.ConvertCubeMapToSphericalPolynomial({
    size,
    right: faceBuffers[0],
    left: faceBuffers[1],
    up: faceBuffers[2],
    down: faceBuffers[3],
    front: faceBuffers[4],
    back: faceBuffers[5],
    format: Constants.TEXTUREFORMAT_RGBA,
    type: Constants.TEXTURETYPE_UNSIGNED_BYTE,
    gammaSpace: true,
  });
  return envTex;
}

/**
 * 创建青墨镇晴空渐变穹顶与暖阳微光（同步 Canvas DynamicTexture，严禁使用 SVG）。
 */
function createSunnySkyDome(
  scene: Scene,
  parent: TransformNode,
  disposables: Array<{ dispose: () => void }>,
): void {
  const tex = new DynamicTexture('sv_sunny_sky_tex', { width: 512, height: 256 }, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;

  const skyGrad = ctx.createLinearGradient(0, 0, 0, 256);
  skyGrad.addColorStop(0.0, '#56a8f5');
  skyGrad.addColorStop(0.32, '#8ed0fc');
  skyGrad.addColorStop(0.50, '#e4f3ff');
  skyGrad.addColorStop(0.58, '#d9ecd8');
  skyGrad.addColorStop(1.0, '#b8d4b2');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, 512, 256);

  const sunX = 348;
  const sunY = 64;
  const sunGrad = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, 76);
  sunGrad.addColorStop(0.0, 'rgba(255, 252, 232, 0.95)');
  sunGrad.addColorStop(0.22, 'rgba(255, 244, 198, 0.55)');
  sunGrad.addColorStop(0.55, 'rgba(255, 236, 178, 0.18)');
  sunGrad.addColorStop(1.0, 'rgba(255, 236, 178, 0)');
  ctx.fillStyle = sunGrad;
  ctx.fillRect(sunX - 80, Math.max(0, sunY - 80), 160, 160);
  tex.update();
  disposables.push(tex);

  const mat = new StandardMaterial('sv_sunny_sky_mat', scene);
  mat.diffuseTexture = tex;
  mat.emissiveTexture = tex;
  mat.emissiveColor = Color3.White();
  mat.disableLighting = true;
  mat.fogEnabled = false;
  mat.backFaceCulling = false;
  disposables.push(mat);

  const dome = MeshBuilder.CreateSphere(
    'sv_sunny_skydome',
    { diameter: 1120, segments: 24, sideOrientation: Mesh.BACKSIDE },
    scene,
  );
  dome.infiniteDistance = true;
  dome.isPickable = false;
  dome.material = mat;
  dome.metadata = { suppressGlow: true };
  dome.parent = parent;
  disposables.push(dome);
}

/**
 * 创建高清鎏金中文门牌匾额（同步 Canvas DynamicTexture，严禁使用 SVG），
 * 正反双面贴图保证正反视角均显示正向汉字而不镜像。
 */
function createCalligraphyPlaque(
  scene: Scene,
  name: string,
  label: string,
  width: number,
  height: number,
  frameMat: StandardMaterial,
  disposables: Array<{ dispose: () => void }>,
): TransformNode {
  const root = new TransformNode(name, scene);
  const frame = MeshBuilder.CreateBox(
    `${name}_frame`,
    { width, height, depth: 0.22 },
    scene,
  );
  frame.material = frameMat;
  frame.isPickable = false;
  frame.parent = root;

  const tex = new DynamicTexture(`${name}_tex`, { width: 512, height: 160 }, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.fillStyle = '#3a1b12';
  ctx.fillRect(0, 0, 512, 160);
  ctx.strokeStyle = '#e5b84b';
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, 492, 140);
  ctx.strokeStyle = '#9c7122';
  ctx.lineWidth = 3;
  ctx.strokeRect(22, 22, 468, 116);

  ctx.font = 'bold 74px "KaiTi", "STKaiti", "FangSong", "Microsoft YaHei", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#1d0c08';
  ctx.fillText(label, 259, 85);
  ctx.fillStyle = '#ffd978';
  ctx.fillText(label, 256, 82);
  tex.update();
  // CreatePlane 在右手系下正面朝 -Z；翻转 U 轴使正反双面从外侧观看皆为正向汉字
  tex.uScale = -1;
  tex.uOffset = 1;
  disposables.push(tex);

  const faceMat = new StandardMaterial(`${name}_face_mat`, scene);
  faceMat.diffuseTexture = tex;
  faceMat.emissiveColor = Color3.White();
  faceMat.disableLighting = true;
  disposables.push(faceMat);

  const front = MeshBuilder.CreatePlane(
    `${name}_front`,
    { width: width * 0.94, height: height * 0.88 },
    scene,
  );
  front.position.z = 0.125;
  front.rotation.y = Math.PI;
  front.material = faceMat;
  front.isPickable = false;
  front.parent = root;

  const back = MeshBuilder.CreatePlane(
    `${name}_back`,
    { width: width * 0.94, height: height * 0.88 },
    scene,
  );
  back.position.z = -0.125;
  back.material = faceMat;
  back.isPickable = false;
  back.parent = root;

  for (const m of [frame, front, back]) {
    m.metadata = { ...((m.metadata as Record<string, unknown> | null) ?? {}), suppressGlow: true };
  }

  return root;
}

/**
 * 透明底高清中文书法贴片（同步 Canvas DynamicTexture + hasAlpha，严禁使用 SVG），
 * 直接贴合于建筑模型自带的立体空白金匾表面，无多余外挂木框。
 */
function createPlaqueTextOverlay(
  scene: Scene,
  name: string,
  label: string,
  width: number,
  height: number,
  disposables: Array<{ dispose: () => void }>,
): TransformNode {
  const root = new TransformNode(name, scene);

  const tex = new DynamicTexture(`${name}_tex`, { width: 512, height: 160 }, scene, true);
  tex.hasAlpha = true;
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, 512, 160);

  ctx.font = 'bold 94px "KaiTi", "STKaiti", "FangSong", "Microsoft YaHei", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // 轻微暖金浮雕受光边缘 + 厚重深朱墨阴刻字，融于模型自带鎏金匾额
  ctx.lineJoin = 'round';
  ctx.lineWidth = 7;
  ctx.strokeStyle = 'rgba(255, 236, 168, 0.72)';
  ctx.strokeText(label, 256, 84);
  ctx.fillStyle = 'rgba(255, 236, 168, 0.55)';
  ctx.fillText(label, 258, 86);
  ctx.fillStyle = '#2a1208';
  ctx.fillText(label, 256, 82);
  tex.update();
  // CreatePlane 在右手系下旋转 Math.PI 朝 +Z 时，翻转 U 轴保证正向汉字不镜像
  tex.uScale = -1;
  tex.uOffset = 1;
  disposables.push(tex);

  const faceMat = new StandardMaterial(`${name}_mat`, scene);
  faceMat.diffuseTexture = tex;
  faceMat.useAlphaFromDiffuseTexture = true;
  faceMat.emissiveColor = Color3.White();
  faceMat.disableLighting = true;
  faceMat.backFaceCulling = true;
  faceMat.zOffset = -1;
  disposables.push(faceMat);

  const front = MeshBuilder.CreatePlane(`${name}_front`, { width, height }, scene);
  front.rotation.y = Math.PI;
  front.material = faceMat;
  front.isPickable = false;
  front.metadata = { suppressGlow: true };
  front.parent = root;
  const glow = scene.getGlowLayerByName('inksnowGlow');
  if (glow instanceof GlowLayer) {
    glow.addExcludedMesh(front);
  }

  return root;
}

/**
 * Tripo 网页版导出的部分 GLB 会携带全 0 或非标准 VEC3 的 TANGENT 顶点属性，
 * 导致 Babylon PBR 法线贴图计算切线空间失败、模型通体发黑；检测到异常即剥离，
 * 让渲染管线自动回退至屏幕空间 dFdx/dFdy 切线计算。
 */
function stripDegenerateTangents(mesh: Mesh): void {
  if (!mesh.isVerticesDataPresent(VertexBuffer.TangentKind)) return;
  const tangents = mesh.getVerticesData(VertexBuffer.TangentKind);
  const vCount = mesh.getTotalVertices();
  if (!tangents || tangents.length === 0 || (vCount > 0 && tangents.length !== vCount * 4)) {
    mesh.removeVerticesData(VertexBuffer.TangentKind);
    return;
  }
  const step = Math.max(1, Math.floor(tangents.length / 600));
  let maxAbs = 0;
  for (let i = 0; i < tangents.length; i += step) {
    const abs = Math.abs(tangents[i]);
    if (abs > maxAbs) maxAbs = abs;
  }
  if (maxAbs <= 1e-4) {
    mesh.removeVerticesData(VertexBuffer.TangentKind);
  }
}

/**
 * 阶段 A3 挂载钩子：若 SCENE_ASSET_MANIFEST 中已登记对应 GLB，则异步加载并等比贴地替换白盒；
 * 严格遵循销毁铁律（instantiate 根用 dispose(false, false) 保留共享材质，避免白模）。
 * 先在世界原点计算旋转后的局部包围盒，再挂载至 parent，确保平铺与高度 100% 精准贴地。
 */
function attachOptionalSceneGlb(
  ctx: OptionalSceneGlbContext,
  opts: {
    assetKey: string;
    parent: TransformNode;
    fallbackNode: TransformNode;
    targetWidth: number;
    targetDepth: number;
    targetHeight?: number;
    yawOffset?: number;
    onMounted?: (bounds: { width: number; depth: number; height: number }) => void;
  },
): void {
  const url = resolveSceneAssetUrl(opts.assetKey);
  if (!url) return;

  let containerTask = ctx.containerPromises.get(url);
  if (!containerTask) {
    containerTask = LoadAssetContainerAsync(url, ctx.scene);
    ctx.containerPromises.set(url, containerTask);
  }

  void containerTask
    .then((container) => {
      if (ctx.isDisposed()) {
        if (!ctx.configuredContainers.has(container)) {
          ctx.configuredContainers.add(container);
          container.dispose();
        }
        return;
      }
      if (!ctx.configuredContainers.has(container)) {
        ctx.configuredContainers.add(container);
        ctx.ownedContainers.push(container);
        for (const ag of container.animationGroups) {
          ag.stop();
        }
        for (const m of container.meshes) {
          if (m instanceof Mesh) {
            stripDegenerateTangents(m);
          }
        }
        for (const mat of container.materials) {
          if (mat instanceof PBRMaterial) {
            mat.directIntensity = 1.65;
            mat.environmentIntensity = 1.15;
            mat.albedoColor = new Color3(1.06, 1.05, 1.02);
            mat.metallic = 0.05;
            mat.roughness = 0.76;
            mat.useMetallnessFromMetallicTextureBlue = false;
            if (mat.albedoTexture) {
              mat.albedoTexture.anisotropicFilteringLevel = 8;
            }
            if (mat.bumpTexture) {
              mat.bumpTexture.anisotropicFilteringLevel = 8;
            }
            mat.emissiveTexture = null;
            mat.emissiveColor = Color3.Black();
            mat.backFaceCulling = true;
            mat.specularIntensity = 0.6;
            mat.alpha = 1.0;
            mat.transparencyMode = PBRMaterial.PBRMATERIAL_OPAQUE;
            mat.forceDepthWrite = true;
            mat.subSurface.isRefractionEnabled = false;
            mat.subSurface.isTranslucencyEnabled = false;
          }
        }
      }

      const inst = container.instantiateModelsToScene(
        (name) => `${opts.assetKey}_${name}`,
        false,
      );
      const wrapper = new TransformNode(`glb_${opts.assetKey}`, ctx.scene);
      const pivot = new TransformNode(`glb_${opts.assetKey}_pivot`, ctx.scene);
      pivot.parent = wrapper;
      pivot.rotation.y = opts.yawOffset ?? 0;

      for (const rootNode of inst.rootNodes) {
        rootNode.parent = pivot;
      }
      for (const ag of inst.animationGroups) {
        ag.stop();
      }
      const glow = ctx.scene.getGlowLayerByName('inksnowGlow');
      for (const m of wrapper.getChildMeshes(false)) {
        if (m instanceof Mesh) {
          m.isPickable = false;
          m.metadata = {
            ...((m.metadata as Record<string, unknown> | null) ?? {}),
            suppressGlow: true,
          };
          if (glow instanceof GlowLayer) {
            glow.addExcludedMesh(m);
          }
          if (ctx.shadowGenerator) {
            m.receiveShadows = true;
            ctx.shadowGenerator.addShadowCaster(m, true);
          }
        }
      }

      wrapper.computeWorldMatrix(true);
      const bounds = wrapper.getHierarchyBoundingVectors(true);
      const sizeX = Math.max(0.05, bounds.max.x - bounds.min.x);
      const sizeY = Math.max(0.05, bounds.max.y - bounds.min.y);
      const sizeZ = Math.max(0.05, bounds.max.z - bounds.min.z);
      const centerX = (bounds.min.x + bounds.max.x) * 0.5;
      const centerZ = (bounds.min.z + bounds.max.z) * 0.5;

      const scaleX = opts.targetWidth / sizeX;
      const scaleZ = opts.targetDepth / sizeZ;
      const scaleY = opts.targetHeight ? opts.targetHeight / sizeY : Infinity;
      const uniformScale = Math.min(scaleX, scaleZ, scaleY);

      wrapper.parent = opts.parent;
      wrapper.scaling.set(uniformScale, uniformScale, uniformScale);
      wrapper.position.set(
        -centerX * uniformScale,
        -bounds.min.y * uniformScale,
        -centerZ * uniformScale,
      );
      wrapper.computeWorldMatrix(true);
      for (const m of wrapper.getChildMeshes(false)) {
        if (m instanceof Mesh) {
          m.computeWorldMatrix(true);
          m.freezeWorldMatrix();
          m.doNotSyncBoundingInfo = true;
        }
      }
      opts.fallbackNode.setEnabled(false);
      ctx.shadowGenerator?.getShadowMap()?.resetRefreshCounter();
      opts.onMounted?.({
        width: sizeX * uniformScale,
        depth: sizeZ * uniformScale,
        height: sizeY * uniformScale,
      });

      ctx.cleanupCallbacks.push(() => {
        for (const ag of inst.animationGroups) {
          ag.dispose();
        }
        for (const rootNode of inst.rootNodes) {
          rootNode.dispose(false, false);
        }
      });
    })
    .catch((err) => {
      console.warn(`[ZoneSceneBuilder] Failed to load optional scene asset ${opts.assetKey}:`, err);
    });
}

export function buildZoneWorld(scene: Scene, mapId: MapId): () => void {
  const worldRoot = new TransformNode(`world_${mapId}`, scene);
  const disposables: Array<{ dispose: () => void }> = [];
  const ownedContainers: AssetContainer[] = [];
  const cleanupCallbacks: Array<() => void> = [];
  let disposed = false;

  const glbCtx: OptionalSceneGlbContext = {
    scene,
    isDisposed: () => disposed,
    ownedContainers,
    containerPromises: new Map<string, Promise<AssetContainer>>(),
    configuredContainers: new WeakSet<AssetContainer>(),
    cleanupCallbacks,
  };

  const mapCfg = WORLD_MAPS[mapId];
  const skyCol = hexToColor3(mapCfg.theme.skyHex);
  scene.clearColor = new Color4(skyCol.r, skyCol.g, skyCol.b, 1.0);
  scene.fogColor = skyCol.clone();
  if (mapId === 'starter_village') {
    scene.fogMode = Scene.FOGMODE_LINEAR;
    scene.fogStart = 210;
    scene.fogEnd = 520;
  } else {
    scene.fogMode = Scene.FOGMODE_EXP2;
    scene.fogDensity = mapCfg.terrainParadigm === 'paragon' ? 0.0026 : 0.0019;
  }

  const prevContrast = scene.imageProcessingConfiguration.contrast;
  const prevExposure = scene.imageProcessingConfiguration.exposure;
  const prevToneMappingEnabled = scene.imageProcessingConfiguration.toneMappingEnabled;
  const prevToneMappingType = scene.imageProcessingConfiguration.toneMappingType;
  const prevEnvTexture = scene.environmentTexture;
  const prevEnvIntensity = scene.environmentIntensity;

  if (mapId === 'starter_village') {
    scene.imageProcessingConfiguration.toneMappingEnabled = true;
    scene.imageProcessingConfiguration.toneMappingType =
      ImageProcessingConfiguration.TONEMAPPING_ACES;
    scene.imageProcessingConfiguration.contrast = 1.12;
    scene.imageProcessingConfiguration.exposure = 1.16;

    const sunDirToSun = new Vector3(0.55, 0.72, 0.42).normalize();
    const sunnyEnv = createSunnySkyEnvTexture(scene, sunDirToSun);
    scene.environmentTexture = sunnyEnv;
    scene.environmentIntensity = 1.1;
    disposables.push(sunnyEnv);
    createSunnySkyDome(scene, worldRoot, disposables);
  }

  const hemi = new HemisphericLight('skyLight', new Vector3(0, 1, 0), scene);
  if (mapId === 'starter_village') {
    hemi.intensity = 0.62;
    hemi.diffuse = new Color3(0.84, 0.93, 1.0);
    hemi.groundColor = new Color3(0.62, 0.64, 0.50);
  } else {
    hemi.intensity = 0.5;
    hemi.diffuse = new Color3(0.98, 0.96, 0.92);
    hemi.groundColor = hexToColor3(mapCfg.theme.groundHex).scale(0.48);
  }
  disposables.push(hemi);

  const sun = new DirectionalLight(
    'sunLight',
    mapId === 'starter_village'
      ? new Vector3(-0.55, -0.72, -0.42).normalize()
      : new Vector3(-0.42, -0.85, -0.35),
    scene,
  );
  if (mapId === 'starter_village') {
    sun.position = new Vector3(95, 130, 80);
    sun.intensity = 1.05;
    sun.diffuse = new Color3(1.0, 0.95, 0.84);
    sun.specular = new Color3(0.55, 0.50, 0.40);
    sun.shadowFrustumSize = 190;
    sun.autoCalcShadowZBounds = false;
    sun.shadowMinZ = 20;
    sun.shadowMaxZ = 340;

    const shadowGenerator = new ShadowGenerator(2048, sun);
    shadowGenerator.usePercentageCloserFiltering = true;
    shadowGenerator.filteringQuality = ShadowGenerator.QUALITY_LOW;
    shadowGenerator.bias = 0.0008;
    shadowGenerator.normalBias = 0.025;
    shadowGenerator.darkness = 0.48;
    const shadowMap = shadowGenerator.getShadowMap();
    if (shadowMap) {
      shadowMap.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
    }
    glbCtx.shadowGenerator = shadowGenerator;
    disposables.push(shadowGenerator);
  } else {
    sun.intensity = 0.58;
    sun.diffuse = new Color3(1.0, 0.94, 0.84);
    sun.specular = new Color3(0.3, 0.28, 0.24);
  }
  disposables.push(sun);

  // 地形网格，严格采样 shared getTerrainHeight
  const groundSize = mapCfg.halfExtent * 2;
  const ground = MeshBuilder.CreateGround(
    'worldTerrain',
    { width: groundSize, height: groundSize, subdivisions: 96, updatable: true },
    scene,
  );
  ground.parent = worldRoot;
  ground.receiveShadows = mapId === 'starter_village';
  applyTerrainHeights(ground, mapId);
  if (mapId === 'starter_village') {
    applyStarterVillageBiomeColors(ground);
  }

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
      buildStarterVillageProps(scene, worldRoot, disposables, glbCtx);
      glbCtx.shadowGenerator?.getShadowMap()?.resetRefreshCounter();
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

  worldRoot.computeWorldMatrix(true);
  const glow = scene.getGlowLayerByName('inksnowGlow');
  for (const m of worldRoot.getChildMeshes(false)) {
    if (m instanceof Mesh) {
      if (m.name !== 'worldTerrain') {
        m.isPickable = false;
      }
      if (
        glow instanceof GlowLayer &&
        m.name !== 'sv_teleport_ring' &&
        m.name !== 'sv_teleport_disc'
      ) {
        glow.addExcludedMesh(m);
      }
      m.computeWorldMatrix(true);
      m.freezeWorldMatrix();
      if (m.name !== 'worldTerrain') {
        m.doNotSyncBoundingInfo = true;
      }
    }
  }

  return () => {
    disposed = true;
    scene.fogMode = Scene.FOGMODE_NONE;
    scene.imageProcessingConfiguration.contrast = prevContrast;
    scene.imageProcessingConfiguration.exposure = prevExposure;
    scene.imageProcessingConfiguration.toneMappingEnabled = prevToneMappingEnabled;
    scene.imageProcessingConfiguration.toneMappingType = prevToneMappingType;
    scene.environmentTexture = prevEnvTexture;
    scene.environmentIntensity = prevEnvIntensity;
    for (const cb of cleanupCallbacks) {
      cb();
    }
    worldRoot.dispose(false, true);
    for (const container of ownedContainers) {
      container.dispose();
    }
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

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function rectSoftMask(
  x: number,
  z: number,
  xMin: number,
  xMax: number,
  zMin: number,
  zMax: number,
  feather = 18,
): number {
  const dx = x < xMin ? xMin - x : x > xMax ? x - xMax : 0;
  const dz = z < zMin ? zMin - z : z > zMax ? z - zMax : 0;
  const d = Math.hypot(dx, dz);
  return clamp01(1 - d / feather);
}

/**
 * 为青墨镇地形网格写入明快柔和的世界坐标顶点色（零额外 Draw Call），
 * 清晰划分城外 6 大生态微地貌与村东清溪卵石滩。
 */
function applyStarterVillageBiomeColors(ground: Mesh): void {
  const positions = ground.getVerticesData(VertexBuffer.PositionKind);
  if (!positions) return;
  const count = positions.length / 3;
  const colors = new Float32Array(count * 4);

  for (let i = 0; i < count; i++) {
    const x = positions[i * 3];
    const z = positions[i * 3 + 2];
    let r = 1.0;
    let g = 1.0;
    let b = 1.0;

    const blendInto = (tr: number, tg: number, tb: number, w: number) => {
      const k = clamp01(w);
      r = r * (1 - k) + tr * k;
      g = g * (1 - k) + tg * k;
      b = b * (1 - k) + tb * k;
    };

    const dist = Math.hypot(x, z);
    if (dist > 108) {
      const outer = clamp01((dist - 108) / 14);

      // 1) 南门/东岸/西门湿地：嫩绿水草调
      const wetW = Math.max(
        rectSoftMask(x, z, -70, 70, 120, 188, 22),
        rectSoftMask(x, z, 138, 202, -74, 74, 20),
        rectSoftMask(x, z, -202, -126, -74, 74, 20),
      );
      blendInto(0.86, 1.03, 0.85, wetW * outer * 0.82);

      // 2) 东南桃花坡与南郊草坪：向阳暖绿
      const peachW = Math.max(
        rectSoftMask(x, z, 36, 118, 130, 212, 22),
        rectSoftMask(x, z, -118, -32, 130, 212, 22),
      );
      blendInto(0.98, 1.03, 0.88, peachW * outer * 0.72);

      // 3) 北郊红枫坡与东桥北岸赤狐林：金橙秋叶林地
      const mapleW = Math.max(
        rectSoftMask(x, z, -95, 95, -212, -125, 24),
        rectSoftMask(x, z, 142, 244, -182, -24, 24),
      );
      blendInto(1.06, 0.92, 0.76, mapleW * outer * 0.85);

      // 4) 西南橡木坡与东桥南坡：暖褐林下沃土
      const oakW = Math.max(
        rectSoftMask(x, z, -232, -120, 105, 230, 24),
        rectSoftMask(x, z, 142, 248, 30, 192, 24),
      );
      blendInto(0.95, 0.88, 0.75, oakW * outer * 0.78);

      // 5) 远郊苍松林：深苍翠林地
      const pineW = Math.max(
        rectSoftMask(x, z, -295, -180, -125, 102, 26),
        rectSoftMask(x, z, -135, 115, -295, -208, 26),
      );
      blendInto(0.84, 0.94, 0.86, pineW * outer * 0.82);

      // 6) 西北荒坡与东北乱石坪：灰白石坪质感
      const boulderW = Math.max(
        rectSoftMask(x, z, -290, -160, -290, -160, 26),
        rectSoftMask(x, z, 168, 292, -292, -178, 26),
      );
      blendInto(0.94, 0.95, 0.97, boulderW * outer * 0.86);

      // 城外四向夯土驿道（在地形上柔顺铺展，避免平板切进河道/坡地）
      const onNsHighway = Math.abs(x) < 8.5 && Math.abs(z) > 102 && Math.abs(z) < 285;
      const onEwHighway = Math.abs(z) < 8.5 && Math.abs(x) > 102 && Math.abs(x) < 285;
      if (onNsHighway || onEwHighway) {
        const roadAxis = onNsHighway ? Math.abs(x) : Math.abs(z);
        const roadFade = clamp01((8.5 - roadAxis) / 3.5);
        blendInto(1.04, 0.93, 0.78, roadFade * outer * 0.82);
      }

      // 村东清溪两侧鹅卵石浅滩带
      const creekDx = Math.abs(x - getStarterVillageCreekCenterX(z));
      if (creekDx < 11.5) {
        const bankW = clamp01(1 - creekDx / 11.5);
        blendInto(1.03, 0.96, 0.82, bankW * 0.88);
      }
    }

    colors[i * 4] = r;
    colors[i * 4 + 1] = g;
    colors[i * 4 + 2] = b;
    colors[i * 4 + 3] = 1.0;
  }

  ground.setVerticesData(VertexBuffer.ColorKind, colors);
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

interface TownBuildingSpec {
  assetKey: string;
  label?: string;
  x: number;
  z: number;
  w: number;
  h: number;
  d: number;
  faceX: number;
  faceZ: number;
  glbYawOffset?: number;
  builtInPlaque?: {
    xRatio?: number;
    yRatio: number;
    zRatio: number;
    widthRatio: number;
    heightRatio: number;
    tiltX: number;
  };
  isOpenPavilion?: boolean;
  isForgeWorkshop?: boolean;
  isTwoStory?: boolean;
}

function buildStarterVillageProps(
  scene: Scene,
  root: TransformNode,
  disposables: Array<{ dispose: () => void }>,
  glbCtx: OptionalSceneGlbContext,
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
    2.5,
    36,
    disposables,
  );

  const roadEwMat = makeMat(scene, 'sv_road_ew_mat', new Color3(0.9, 0.88, 0.84), undefined, disposables);
  roadEwMat.diffuseTexture = createFlagstoneDynamicTexture(
    scene,
    'sv_road_ew_tex',
    '#a8a397',
    '#706c62',
    36,
    2.5,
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
  const wallMat = makeMat(scene, 'sv_wall', new Color3(0.9, 0.87, 0.81), undefined, disposables);
  const plinthMat = makeMat(scene, 'sv_plinth', new Color3(0.66, 0.64, 0.6), undefined, disposables);
  const marbleMat = makeMat(scene, 'sv_marble', new Color3(0.92, 0.93, 0.94), undefined, disposables);
  const waterMat = makeMat(
    scene,
    'sv_water',
    new Color3(0.26, 0.68, 0.88),
    new Color3(0.06, 0.18, 0.28),
    disposables,
  );
  waterMat.alpha = 0.88;
  const lanternMat = makeMat(
    scene,
    'sv_lantern',
    new Color3(1.0, 0.48, 0.2),
    new Color3(0.95, 0.38, 0.12),
    disposables,
  );
  const qingyunMat = makeMat(
    scene,
    'sv_qingyun_banner',
    new Color3(0.32, 0.72, 0.96),
    new Color3(0.08, 0.24, 0.38),
    disposables,
  );
  const chixiaoMat = makeMat(
    scene,
    'sv_chixiao_banner',
    new Color3(0.88, 0.22, 0.18),
    new Color3(0.26, 0.05, 0.04),
    disposables,
  );
  const teleportGlowMat = makeMat(
    scene,
    'sv_teleport_glow',
    new Color3(0.45, 0.82, 1.0),
    new Color3(0.25, 0.56, 0.88),
    disposables,
  );
  const pineLeafMat = makeMat(scene, 'sv_pine', new Color3(0.18, 0.44, 0.3), undefined, disposables);
  const oakLeafMat = makeMat(scene, 'sv_oak', new Color3(0.28, 0.52, 0.26), undefined, disposables);
  const mapleRedMat = makeMat(
    scene,
    'sv_maple_red',
    new Color3(0.86, 0.26, 0.2),
    new Color3(0.1, 0.02, 0.02),
    disposables,
  );
  const mapleAmberMat = makeMat(
    scene,
    'sv_maple_amber',
    new Color3(0.94, 0.58, 0.2),
    new Color3(0.08, 0.04, 0.01),
    disposables,
  );
  const reedMat = makeMat(scene, 'sv_reed', new Color3(0.56, 0.7, 0.32), undefined, disposables);
  const lilyMat = makeMat(scene, 'sv_lily', new Color3(0.24, 0.58, 0.34), undefined, disposables);
  const rockMat = makeMat(scene, 'sv_rock', new Color3(0.56, 0.58, 0.6), undefined, disposables);
  const peachFlowerMat = makeMat(
    scene,
    'sv_peach',
    new Color3(0.96, 0.64, 0.74),
    new Color3(0.12, 0.04, 0.06),
    disposables,
  );
  const petalCarpetMat = makeMat(
    scene,
    'sv_petal_carpet',
    new Color3(0.96, 0.72, 0.8),
    new Color3(0.08, 0.03, 0.04),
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

  // 1) 110m 圆形石板安全区广场 + 14m 宽四向青石主干道（仅限城内 -104..104）
  const plaza = MeshBuilder.CreateDisc('sv_plaza', { radius: 110, tessellation: 64 }, scene);
  plaza.rotation.x = Math.PI / 2;
  plaza.position.y = 0.03;
  plaza.material = stoneMat;
  plaza.receiveShadows = true;
  plaza.parent = root;

  const border = MeshBuilder.CreateTorus(
    'sv_plaza_ring',
    { diameter: 220, thickness: 1.4, tessellation: 64 },
    scene,
  );
  border.position.y = 0.22;
  border.material = rimMat;
  border.isPickable = false;
  border.parent = root;

  const nsRoad = MeshBuilder.CreateBox('sv_road_ns', { width: 14, height: 0.05, depth: 208 }, scene);
  nsRoad.position.y = 0.04;
  nsRoad.material = roadNsMat;
  nsRoad.receiveShadows = true;
  nsRoad.parent = root;

  const ewRoad = MeshBuilder.CreateBox('sv_road_ew', { width: 208, height: 0.05, depth: 14 }, scene);
  ewRoad.position.y = 0.044;
  ewRoad.material = roadEwMat;
  ewRoad.receiveShadows = true;
  ewRoad.parent = root;

  // 2) 中央晴雪印纹广场（直径 28m）
  const centerMedallion = MeshBuilder.CreateDisc(
    'sv_center_medallion',
    { radius: 14, tessellation: 48 },
    scene,
  );
  centerMedallion.rotation.x = Math.PI / 2;
  centerMedallion.position.y = 0.075;
  centerMedallion.material = medallionMat;
  centerMedallion.receiveShadows = true;
  centerMedallion.parent = root;

  const centerGoldRing = MeshBuilder.CreateTorus(
    'sv_center_gold_ring',
    { diameter: 28, thickness: 0.45, tessellation: 48 },
    scene,
  );
  centerGoldRing.position.y = 0.13;
  centerGoldRing.material = goldMat;
  centerGoldRing.isPickable = false;
  centerGoldRing.parent = root;

  const centerInnerRing = MeshBuilder.CreateTorus(
    'sv_center_inner_ring',
    { diameter: 14, thickness: 0.35, tessellation: 40 },
    scene,
  );
  centerInnerRing.position.y = 0.13;
  centerInnerRing.material = rimMat;
  centerInnerRing.isPickable = false;
  centerInnerRing.parent = root;

  // 3) 四方重檐牌坊城门 (总宽 18m / 门洞净宽 14m，对齐 (0,±96), (±96,0))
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

    const gateFallback = new TransformNode(`sv_gate_${idx}_fallback`, scene);
    gateFallback.parent = gate;

    [-7.6, 7.6].forEach((offsetX, pIdx) => {
      const base = MeshBuilder.CreateBox(
        `sv_gate_${idx}_base_${pIdx}`,
        { width: 1.9, height: 1.0, depth: 1.9 },
        scene,
      );
      base.position.set(offsetX, 0.5, 0);
      base.material = plinthMat;
      base.parent = gateFallback;

      const pillar = MeshBuilder.CreateCylinder(
        `sv_gate_${idx}_p_${pIdx}`,
        { diameter: 1.0, height: 7.8 },
        scene,
      );
      pillar.position.set(offsetX, 4.4, 0);
      pillar.material = lacquerMat;
      pillar.parent = gateFallback;

      const lantern = MeshBuilder.CreateSphere(`sv_gate_${idx}_l_${pIdx}`, { diameter: 0.95 }, scene);
      lantern.position.set(offsetX, 6.4, 1.15);
      lantern.material = lanternMat;
      lantern.parent = gateFallback;
    });

    const beamLower = MeshBuilder.CreateBox(
      `sv_gate_${idx}_roof_low`,
      { width: 18.6, height: 0.95, depth: 3.3 },
      scene,
    );
    beamLower.position.set(0, 8.0, 0);
    beamLower.material = roofMat;
    beamLower.parent = gateFallback;

    const plaque = createCalligraphyPlaque(
      scene,
      `sv_gate_${idx}_plaque`,
      '青墨镇',
      5.4,
      1.25,
      goldMat,
      disposables,
    );
    plaque.position.set(0, 6.9, 0.36);
    plaque.parent = gate;

    const beamTop = MeshBuilder.CreateBox(
      `sv_gate_${idx}_roof_top`,
      { width: 13.6, height: 1.0, depth: 2.5 },
      scene,
    );
    beamTop.position.set(0, 9.2, 0);
    beamTop.material = roofMat;
    beamTop.parent = gateFallback;

    attachOptionalSceneGlb(glbCtx, {
      assetKey: 'sv_town_gate',
      parent: gate,
      fallbackNode: gateFallback,
      targetWidth: 26,
      targetDepth: 16,
      targetHeight: 23.5,
      yawOffset: -Math.PI / 2,
      onMounted: ({ width, depth, height }) => {
        plaque.setEnabled(false);
        const frontOverlay = createPlaqueTextOverlay(
          scene,
          `sv_gate_${idx}_plaque_front`,
          '青墨镇',
          width * 0.21,
          height * 0.08,
          disposables,
        );
        frontOverlay.position.set(width * 0.01, height * 0.578, depth * 0.305);
        frontOverlay.rotation.x = 0.14;
        frontOverlay.parent = gate;

        const backOverlay = createPlaqueTextOverlay(
          scene,
          `sv_gate_${idx}_plaque_back`,
          '青墨镇',
          width * 0.21,
          height * 0.08,
          disposables,
        );
        backOverlay.position.set(-width * 0.01, height * 0.578, -depth * 0.228);
        backOverlay.rotation.y = Math.PI;
        backOverlay.parent = gate;
      },
    });
  });

  // 安全区低矮青砖竹篱围墙（r = 108m，高度 ≤ 1.45m 不遮挡俯视镜头，四向门道留空）
  const wallPostProto = MeshBuilder.CreateBox(
    'sv_perimeter_wall_proto',
    { width: 4.4, height: 1.35, depth: 0.7 },
    scene,
  );
  wallPostProto.material = plinthMat;
  wallPostProto.isPickable = false;
  wallPostProto.parent = root;

  const wallRailProto = MeshBuilder.CreateBox(
    'sv_perimeter_rail_proto',
    { width: 4.5, height: 0.25, depth: 0.85 },
    scene,
  );
  wallRailProto.material = roofMat;
  wallRailProto.isPickable = false;
  wallRailProto.parent = root;

  const wallPts: ThinInstancePoint[] = [];
  const railPts: ThinInstancePoint[] = [];
  const wallSegments = 128;
  for (let i = 0; i < wallSegments; i++) {
    const a = (i / wallSegments) * Math.PI * 2;
    const wx = Math.cos(a) * 108;
    const wz = Math.sin(a) * 108;
    if (Math.abs(wx) < 10.5 || Math.abs(wz) < 10.5) continue;
    const rotY = Math.atan2(-wx, -wz);
    wallPts.push({ x: wx, y: 0.68, z: wz, rotY });
    railPts.push({ x: wx, y: 1.4, z: wz, rotY });
  }
  setThinInstancePositions(wallPostProto, wallPts);
  setThinInstancePositions(wallRailProto, railPts);

  // 4) 村东清溪（x ∈ [122, 134] 缓曲线分段河道）+ 3 座弧形木拱桥 (z = -140 / 0 / 140)
  const creekSegments = 48;
  const creekStartZ = -295;
  const creekEndZ = 295;
  const segStep = (creekEndZ - creekStartZ) / creekSegments;
  for (let i = 0; i < creekSegments; i++) {
    const z0 = creekStartZ + i * segStep;
    const z1 = z0 + segStep;
    const zm = (z0 + z1) * 0.5;
    const x0 = getStarterVillageCreekCenterX(z0);
    const x1 = getStarterVillageCreekCenterX(z1);
    const xm = (x0 + x1) * 0.5;
    const segLen = Math.hypot(x1 - x0, z1 - z0) + 1.2;
    const waterSeg = MeshBuilder.CreateBox(
      `sv_creek_seg_${i}`,
      { width: 10.6, height: 0.14, depth: segLen },
      scene,
    );
    waterSeg.position.set(xm, -0.14, zm);
    waterSeg.rotation.y = Math.atan2(x1 - x0, z1 - z0);
    waterSeg.material = waterMat;
    waterSeg.isPickable = false;
    waterSeg.parent = root;
  }

  // 三座宽 16m（跨度 18.5m）朱栏木拱桥
  [-140, 0, 140].forEach((bz, idx) => {
    const cx = getStarterVillageCreekCenterX(bz);
    const bridgeRoot = new TransformNode(`sv_bridge_${idx}`, scene);
    bridgeRoot.position.set(cx, 0, bz);
    bridgeRoot.parent = root;

    const bridgeFallback = new TransformNode(`sv_bridge_${idx}_fallback`, scene);
    bridgeFallback.parent = bridgeRoot;

    const spanWidth = 18.4;
    const archSteps = 7;
    const plankW = spanWidth / archSteps + 0.25;
    for (let s = 0; s < archSteps; s++) {
      const t = (s + 0.5) / archSteps - 0.5; // -0.43..0.43
      const px = t * spanWidth;
      const archY = 0.36 * Math.cos(t * Math.PI);
      const slopeAngle = Math.atan2(-0.36 * Math.PI * Math.sin(t * Math.PI), spanWidth);
      const deck = MeshBuilder.CreateBox(
        `sv_bridge_${idx}_deck_${s}`,
        { width: plankW, height: 0.32, depth: 8.6 },
        scene,
      );
      deck.position.set(px, archY - 0.14, 0);
      deck.rotation.z = slopeAngle;
      deck.material = woodMat;
      deck.parent = bridgeFallback;

      [-4.05, 4.05].forEach((rz, ri) => {
        const rail = MeshBuilder.CreateBox(
          `sv_bridge_${idx}_rail_${s}_${ri}`,
          { width: plankW, height: 0.72, depth: 0.24 },
          scene,
        );
        rail.position.set(px, archY + 0.38, rz);
        rail.rotation.z = slopeAngle;
        rail.material = lacquerMat;
        rail.isPickable = false;
        rail.parent = bridgeFallback;
      });
    }

    [-8.6, 8.6].forEach((px, pi) => {
      [-4.05, 4.05].forEach((rz, ri) => {
        const post = MeshBuilder.CreateCylinder(
          `sv_bridge_${idx}_post_${pi}_${ri}`,
          { diameter: 0.42, height: 1.35 },
          scene,
        );
        post.position.set(px, 0.58, rz);
        post.material = lacquerMat;
        post.isPickable = false;
        post.parent = bridgeFallback;

        const cap = MeshBuilder.CreateSphere(`sv_bridge_${idx}_cap_${pi}_${ri}`, { diameter: 0.48 }, scene);
        cap.position.set(px, 1.32, rz);
        cap.material = lanternMat;
        cap.isPickable = false;
        cap.parent = bridgeFallback;
      });
    });

    attachOptionalSceneGlb(glbCtx, {
      assetKey: 'sv_wood_bridge',
      parent: bridgeRoot,
      fallbackNode: bridgeFallback,
      targetWidth: 18.5,
      targetDepth: 9.0,
      targetHeight: 2.5,
    });
  });

  // 东清溪畔老木水车（避开主桥与刷怪区）
  const wheelZ = 36;
  const wheelRoot = new TransformNode('sv_waterwheel_root', scene);
  wheelRoot.position.set(getStarterVillageCreekCenterX(wheelZ) - 5.6, -0.1, wheelZ);
  wheelRoot.parent = root;
  const wheelFallback = new TransformNode('sv_waterwheel_fallback', scene);
  wheelFallback.parent = wheelRoot;
  const wheelStand = MeshBuilder.CreateBox('sv_wheel_stand', { width: 1.4, height: 3.4, depth: 0.8 }, scene);
  wheelStand.position.set(-0.9, 1.7, 0);
  wheelStand.material = woodMat;
  wheelStand.isPickable = false;
  wheelStand.parent = wheelFallback;
  const wheelRim = MeshBuilder.CreateTorus(
    'sv_wheel_rim',
    { diameter: 4.4, thickness: 0.35, tessellation: 18 },
    scene,
  );
  wheelRim.rotation.z = Math.PI / 2;
  wheelRim.position.set(0.2, 2.2, 0);
  wheelRim.material = woodMat;
  wheelRim.isPickable = false;
  wheelRim.parent = wheelFallback;
  attachOptionalSceneGlb(glbCtx, {
    assetKey: 'prop_waterwheel',
    parent: wheelRoot,
    fallbackNode: wheelFallback,
    targetWidth: 3.2,
    targetDepth: 4.8,
    targetHeight: 4.8,
  });

  // 5) 城内六大核心街区 + 东南憩亭（严格对齐 docs/starter-village-level-design.md 坐标与朝向）
  const buildings: TownBuildingSpec[] = [
    {
      assetKey: 'sv_moxue_hall',
      label: '墨雪堂',
      x: 0,
      z: -54,
      w: 26,
      h: 7.8,
      d: 14,
      faceX: 0,
      faceZ: -36,
      glbYawOffset: 0,
      builtInPlaque: {
        yRatio: 0.596,
        zRatio: 0.238,
        widthRatio: 0.21,
        heightRatio: 0.072,
        tiltX: 0.15,
      },
    },
    {
      assetKey: 'sv_bailian_forge',
      label: '百炼坊',
      x: -54,
      z: -2,
      w: 24,
      h: 6.2,
      d: 14,
      faceX: -38,
      faceZ: -2,
      glbYawOffset: -Math.PI / 2,
      builtInPlaque: {
        xRatio: 0,
        yRatio: 0.558,
        zRatio: 0.388,
        widthRatio: 0.25,
        heightRatio: 0.085,
        tiltX: 0.12,
      },
      isForgeWorkshop: true,
    },
    {
      assetKey: 'sv_jubao_shop',
      label: '聚宝斋',
      x: 54,
      z: -2,
      w: 24,
      h: 6.6,
      d: 14,
      faceX: 38,
      faceZ: -2,
      glbYawOffset: -Math.PI / 2,
      builtInPlaque: {
        xRatio: 0.03,
        yRatio: 0.445,
        zRatio: 0.405,
        widthRatio: 0.24,
        heightRatio: 0.085,
        tiltX: 0.08,
      },
      isTwoStory: true,
    },
    {
      assetKey: 'sv_chunfeng_inn',
      label: '春风楼',
      x: -46,
      z: 44,
      w: 18,
      h: 6.8,
      d: 14,
      faceX: -30,
      faceZ: 42,
      glbYawOffset: -Math.PI / 2,
      builtInPlaque: {
        xRatio: -0.04,
        yRatio: 0.352,
        zRatio: 0.295,
        widthRatio: 0.16,
        heightRatio: 0.055,
        tiltX: 0.18,
      },
      isTwoStory: true,
    },
    {
      assetKey: 'sv_jinxiu_dye',
      label: '霓裳染坊',
      x: -46,
      z: -42,
      w: 14,
      h: 5.6,
      d: 12,
      faceX: -30,
      faceZ: -34,
      glbYawOffset: -Math.PI / 2,
      builtInPlaque: {
        xRatio: 0.015,
        yRatio: 0.442,
        zRatio: 0.395,
        widthRatio: 0.22,
        heightRatio: 0.068,
        tiltX: 0.12,
      },
    },
    {
      assetKey: 'sv_yizhan_pavilion',
      label: '江湖驿站',
      x: 48,
      z: -44,
      w: 14,
      h: 6.4,
      d: 12,
      faceX: 36,
      faceZ: -34,
      glbYawOffset: -Math.PI / 2,
      builtInPlaque: {
        xRatio: 0.01,
        yRatio: 0.558,
        zRatio: 0.318,
        widthRatio: 0.2,
        heightRatio: 0.065,
        tiltX: 0.18,
      },
    },
    {
      assetKey: 'sv_gaze_pavilion',
      label: '晴雪亭',
      x: 44,
      z: 44,
      w: 10,
      h: 4.8,
      d: 10,
      faceX: 0,
      faceZ: 0,
      glbYawOffset: -Math.PI / 2,
      builtInPlaque: {
        xRatio: -0.01,
        yRatio: 0.472,
        zRatio: 0.358,
        widthRatio: 0.175,
        heightRatio: 0.055,
        tiltX: 0.18,
      },
      isOpenPavilion: true,
    },
  ];

  buildings.forEach((b) => {
    const bRoot = new TransformNode(`building_${b.assetKey}`, scene);
    bRoot.position.set(b.x, 0, b.z);
    bRoot.rotation.y = Math.atan2(b.faceX - b.x, b.faceZ - b.z);
    bRoot.parent = root;

    const fallback = new TransformNode(`fallback_${b.assetKey}`, scene);
    fallback.parent = bRoot;

    const plinth = MeshBuilder.CreateBox(
      `plinth_${b.assetKey}`,
      { width: b.w + 1.8, height: 0.75, depth: b.d + 1.8 },
      scene,
    );
    plinth.position.set(0, 0.375, 0);
    plinth.material = plinthMat;
    plinth.parent = fallback;

    if (b.isOpenPavilion) {
      // 八角赏花凉亭：8 根朱漆细柱 + 开放通透内部 + 石桌石凳
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const col = MeshBuilder.CreateCylinder(
          `col_${b.assetKey}_${i}`,
          { diameter: 0.44, height: b.h },
          scene,
        );
        col.position.set(Math.cos(a) * (b.w * 0.42), 0.75 + b.h / 2, Math.sin(a) * (b.d * 0.42));
        col.material = lacquerMat;
        col.parent = fallback;
      }

      const table = MeshBuilder.CreateCylinder(
        `table_${b.assetKey}`,
        { diameter: 1.6, height: 0.85 },
        scene,
      );
      table.position.set(0, 1.18, 0);
      table.material = marbleMat;
      table.parent = fallback;

      const pavilionRoof = MeshBuilder.CreateCylinder(
        `roof_${b.assetKey}`,
        { diameterTop: 0.8, diameterBottom: b.w * 1.32, height: 3.1, tessellation: 8 },
        scene,
      );
      pavilionRoof.position.set(0, 0.75 + b.h + 1.35, 0);
      pavilionRoof.material = roofMat;
      pavilionRoof.parent = fallback;

      const finial = MeshBuilder.CreateSphere(`finial_${b.assetKey}`, { diameter: 0.65 }, scene);
      finial.position.set(0, 0.75 + b.h + 3.0, 0);
      finial.material = goldMat;
      finial.parent = fallback;
    } else {
      const body = MeshBuilder.CreateBox(
        `body_${b.assetKey}`,
        { width: b.w, height: b.h, depth: b.d },
        scene,
      );
      body.position.set(0, 0.75 + b.h / 2, 0);
      body.material = wallMat;
      body.parent = fallback;

      // 朱漆立柱
      [-b.w / 2 + 0.35, b.w / 2 - 0.35].forEach((cx, ci) => {
        [-b.d / 2 + 0.35, b.d / 2 - 0.35].forEach((cz, ri) => {
          const col = MeshBuilder.CreateCylinder(
            `col_${b.assetKey}_${ci}_${ri}`,
            { diameter: 0.62, height: b.h },
            scene,
          );
          col.position.set(cx, 0.75 + b.h / 2, cz);
          col.material = lacquerMat;
          col.parent = fallback;
        });
      });

      // 正面台阶、门楼框与灯笼（局部 +Z 朝向对应 NPC）
      const door = MeshBuilder.CreateBox(
        `door_${b.assetKey}`,
        { width: Math.min(4.8, b.w * 0.28), height: Math.min(4.0, b.h * 0.62), depth: 0.32 },
        scene,
      );
      door.position.set(0, 0.75 + Math.min(4.0, b.h * 0.62) / 2, b.d / 2 + 0.12);
      door.material = woodMat;
      door.parent = fallback;

      [-2.8, 2.8].forEach((lx, li) => {
        const l = MeshBuilder.CreateSphere(`blantern_${b.assetKey}_${li}`, { diameter: 0.82 }, scene);
        l.position.set(lx, 0.75 + b.h - 1.35, b.d / 2 + 0.65);
        l.material = lanternMat;
        l.parent = fallback;
      });

      const roofSpan = Math.max(b.w, b.d);
      const lowerRoof = MeshBuilder.CreateCylinder(
        `rl_${b.assetKey}`,
        {
          diameterTop: roofSpan * 0.84,
          diameterBottom: roofSpan * 1.34,
          height: 2.3,
          tessellation: b.assetKey === 'sv_yizhan_pavilion' ? 8 : 4,
        },
        scene,
      );
      if (b.assetKey !== 'sv_yizhan_pavilion') lowerRoof.rotation.y = Math.PI / 4;
      lowerRoof.position.set(0, 0.75 + b.h + 1.05, 0);
      lowerRoof.material = roofMat;
      lowerRoof.parent = fallback;

      const upperBody = MeshBuilder.CreateBox(
        `ub_${b.assetKey}`,
        { width: b.w * 0.64, height: b.isTwoStory ? 2.4 : 1.6, depth: b.d * 0.64 },
        scene,
      );
      upperBody.position.set(0, 0.75 + b.h + (b.isTwoStory ? 2.6 : 2.2), 0);
      upperBody.material = wallMat;
      upperBody.parent = fallback;

      const upperRoof = MeshBuilder.CreateCylinder(
        `ru_${b.assetKey}`,
        {
          diameterTop: 1.4,
          diameterBottom: roofSpan * 0.94,
          height: 2.5,
          tessellation: b.assetKey === 'sv_yizhan_pavilion' ? 8 : 4,
        },
        scene,
      );
      if (b.assetKey !== 'sv_yizhan_pavilion') upperRoof.rotation.y = Math.PI / 4;
      upperRoof.position.set(0, 0.75 + b.h + (b.isTwoStory ? 4.4 : 3.9), 0);
      upperRoof.material = roofMat;
      upperRoof.parent = fallback;

      const finial = MeshBuilder.CreateSphere(`finial_${b.assetKey}`, { diameter: 0.82 }, scene);
      finial.position.set(0, 0.75 + b.h + (b.isTwoStory ? 5.75 : 5.25), 0);
      finial.material = goldMat;
      finial.parent = fallback;

      // 墨雪堂三层汉白玉台阶
      if (b.assetKey === 'sv_moxue_hall') {
        for (let step = 0; step < 3; step++) {
          const st = MeshBuilder.CreateBox(
            `moxue_step_${step}`,
            { width: 9.2 - step * 1.1, height: 0.26, depth: 1.4 },
            scene,
          );
          st.position.set(0, 0.13 + step * 0.25, b.d / 2 + 2.6 - step * 0.9);
          st.material = marbleMat;
          st.parent = fallback;
        }
      }

      // 百炼坊青砖高耸烟囱
      if (b.isForgeWorkshop) {
        const chimney = MeshBuilder.CreateBox(
          `chimney_${b.assetKey}`,
          { width: 2.2, height: 9.8, depth: 2.2 },
          scene,
        );
        chimney.position.set(-b.w * 0.34, 4.9, -b.d * 0.24);
        chimney.material = plinthMat;
        chimney.parent = fallback;
      }
    }

    let mountedPlaque: TransformNode | null = null;
    if (b.label) {
      mountedPlaque = createCalligraphyPlaque(
        scene,
        `plaque_${b.assetKey}`,
        b.label,
        Math.min(5.2, b.w * 0.34),
        1.15,
        goldMat,
        disposables,
      );
      mountedPlaque.position.set(0, b.isOpenPavilion ? b.h + 0.3 : 0.75 + b.h - 1.15, b.d / 2 + 0.24);
      mountedPlaque.rotation.x = -0.14;
      mountedPlaque.parent = bRoot;
    }

    attachOptionalSceneGlb(glbCtx, {
      assetKey: b.assetKey,
      parent: bRoot,
      fallbackNode: fallback,
      targetWidth: b.w,
      targetDepth: b.d,
      targetHeight: b.h + 6.5,
      yawOffset: b.glbYawOffset,
      onMounted: ({ width, depth, height }) => {
        if (b.builtInPlaque && b.label) {
          mountedPlaque?.setEnabled(false);
          const overlay = createPlaqueTextOverlay(
            scene,
            `plaque_overlay_${b.assetKey}`,
            b.label,
            width * b.builtInPlaque.widthRatio,
            height * b.builtInPlaque.heightRatio,
            disposables,
          );
          overlay.position.set(
            width * (b.builtInPlaque.xRatio ?? 0),
            height * b.builtInPlaque.yRatio,
            depth * b.builtInPlaque.zRatio,
          );
          overlay.rotation.x = b.builtInPlaque.tiltX;
          overlay.parent = bRoot;
        } else if (mountedPlaque) {
          mountedPlaque.position.set(0, height * 0.38, depth * 0.48 + 0.35);
        }
      },
    });
  });

  // 墨雪堂前双盟旗幡（顾清川旁青云晴雪蓝 vs 烈千山旁赤霄墨焰红）
  [
    { name: 'qingyun', x: -18, z: -39, mat: qingyunMat },
    { name: 'chixiao', x: 18, z: -39, mat: chixiaoMat },
  ].forEach((bn) => {
    const bNode = new TransformNode(`sv_banner_${bn.name}`, scene);
    bNode.position.set(bn.x, 0, bn.z);
    bNode.parent = root;

    const bFallback = new TransformNode(`sv_banner_${bn.name}_fb`, scene);
    bFallback.parent = bNode;

    const pole = MeshBuilder.CreateCylinder(`sv_bpole_${bn.name}`, { diameter: 0.24, height: 6.2 }, scene);
    pole.position.y = 3.1;
    pole.material = woodMat;
    pole.isPickable = false;
    pole.parent = bFallback;

    const cloth = MeshBuilder.CreateBox(`sv_bcloth_${bn.name}`, { width: 1.4, height: 3.2, depth: 0.12 }, scene);
    cloth.position.set(0.8, 4.3, 0);
    cloth.material = bn.mat;
    cloth.isPickable = false;
    cloth.parent = bFallback;

    attachOptionalSceneGlb(glbCtx, {
      assetKey: 'prop_faction_banner',
      parent: bNode,
      fallbackNode: bFallback,
      targetWidth: 2.2,
      targetDepth: 1.0,
      targetHeight: 6.4,
    });
  });

  // 百炼坊前 3 座大型青铜淬火锻造炉 (-44, -8 / -2 / 4)
  [-8, -2, 4].forEach((fz, idx) => {
    const fRoot = new TransformNode(`sv_furnace_root_${idx}`, scene);
    fRoot.position.set(-44, 0, fz);
    fRoot.parent = root;

    const fFallback = new TransformNode(`sv_furnace_fb_${idx}`, scene);
    fFallback.parent = fRoot;

    const furnace = MeshBuilder.CreateCylinder(`sv_furnace_${idx}`, { diameter: 2.3, height: 2.5 }, scene);
    furnace.position.y = 1.25;
    furnace.material = plinthMat;
    furnace.parent = fFallback;

    const ember = MeshBuilder.CreateSphere(`sv_ember_${idx}`, { diameter: 1.15 }, scene);
    ember.position.y = 2.4;
    ember.material = forgeEmberMat;
    ember.parent = fFallback;

    attachOptionalSceneGlb(glbCtx, {
      assetKey: 'sv_forge_furnace',
      parent: fRoot,
      fallbackNode: fFallback,
      targetWidth: 2.6,
      targetDepth: 2.6,
      targetHeight: 3.2,
    });
  });
  const forgeLight = new PointLight('sv_forge_light', new Vector3(-44, 4.2, -2), scene);
  forgeLight.diffuse = new Color3(1, 0.55, 0.2);
  forgeLight.intensity = 1.6;
  forgeLight.range = 24;
  disposables.push(forgeLight);

  // 聚宝斋南北两翼开放式木质摆摊长廊 (45, -15) & (45, 11)
  [-15, 11].forEach((sz, idx) => {
    const stallRoot = new TransformNode(`sv_market_stall_${idx}`, scene);
    stallRoot.position.set(45, 0, sz);
    stallRoot.rotation.y = -Math.PI / 2;
    stallRoot.parent = root;

    const stallFb = new TransformNode(`sv_market_stall_fb_${idx}`, scene);
    stallFb.parent = stallRoot;

    [-1.8, 1.8].forEach((sx, si) => {
      [-1.1, 1.1].forEach((sd, di) => {
        const post = MeshBuilder.CreateCylinder(
          `sv_stall_p_${idx}_${si}_${di}`,
          { diameter: 0.22, height: 2.8 },
          scene,
        );
        post.position.set(sx, 1.4, sd);
        post.material = woodMat;
        post.isPickable = false;
        post.parent = stallFb;
      });
    });
    const counter = MeshBuilder.CreateBox(`sv_stall_cnt_${idx}`, { width: 3.4, height: 0.9, depth: 1.2 }, scene);
    counter.position.set(0, 0.45, 0);
    counter.material = woodMat;
    counter.parent = stallFb;

    const awning = MeshBuilder.CreateCylinder(
      `sv_stall_roof_${idx}`,
      { diameterTop: 0.4, diameterBottom: 4.8, height: 1.1, tessellation: 4 },
      scene,
    );
    awning.rotation.y = Math.PI / 4;
    awning.position.set(0, 3.2, 0);
    awning.material = lacquerMat;
    awning.isPickable = false;
    awning.parent = stallFb;

    attachOptionalSceneGlb(glbCtx, {
      assetKey: 'sv_market_stall',
      parent: stallRoot,
      fallbackNode: stallFb,
      targetWidth: 4.4,
      targetDepth: 3.0,
      targetHeight: 3.8,
    });
  });

  // 霓裳染坊院前竹木晾布架 + 四色染绸 + 青瓷染缸 (-37, -30)
  const dyeRackRoot = new TransformNode('sv_dye_rack_root', scene);
  dyeRackRoot.position.set(-37, 0, -29);
  dyeRackRoot.rotation.y = Math.PI * 0.22;
  dyeRackRoot.parent = root;
  const dyeRackFb = new TransformNode('sv_dye_rack_fb', scene);
  dyeRackFb.parent = dyeRackRoot;
  [-2.2, 2.2].forEach((rx, ri) => {
    const post = MeshBuilder.CreateCylinder(`sv_dye_post_${ri}`, { diameter: 0.18, height: 3.6 }, scene);
    post.position.set(rx, 1.8, 0);
    post.material = woodMat;
    post.isPickable = false;
    post.parent = dyeRackFb;
  });
  const dyeBar = MeshBuilder.CreateCylinder('sv_dye_bar', { diameter: 0.14, height: 4.8 }, scene);
  dyeBar.rotation.z = Math.PI / 2;
  dyeBar.position.set(0, 3.4, 0);
  dyeBar.material = woodMat;
  dyeBar.isPickable = false;
  dyeBar.parent = dyeRackFb;
  [qingyunMat, chixiaoMat, marbleMat, goldMat].forEach((silkMat, si) => {
    const silk = MeshBuilder.CreateBox(
      `sv_dye_silk_${si}`,
      { width: 0.85, height: 2.3, depth: 0.08 },
      scene,
    );
    silk.position.set(-1.5 + si * 1.0, 2.2, 0);
    silk.material = silkMat;
    silk.isPickable = false;
    silk.parent = dyeRackFb;
  });
  attachOptionalSceneGlb(glbCtx, {
    assetKey: 'sv_dye_rack',
    parent: dyeRackRoot,
    fallbackNode: dyeRackFb,
    targetWidth: 5.0,
    targetDepth: 1.8,
    targetHeight: 3.8,
  });

  // 东北江湖驿站殿前 8m 发光八卦传送阵 (32, -26)
  const teleportRingOuter = MeshBuilder.CreateTorus(
    'sv_teleport_ring_outer',
    { diameter: 8.0, thickness: 0.32, tessellation: 8 },
    scene,
  );
  teleportRingOuter.position.set(32, 0.14, -26);
  teleportRingOuter.material = teleportGlowMat;
  teleportRingOuter.isPickable = false;
  teleportRingOuter.parent = root;

  const teleportDisc = MeshBuilder.CreateDisc(
    'sv_teleport_disc',
    { radius: 3.6, tessellation: 8 },
    scene,
  );
  teleportDisc.rotation.x = Math.PI / 2;
  teleportDisc.position.set(32, 0.06, -26);
  teleportDisc.material = medallionMat;
  teleportDisc.isPickable = false;
  teleportDisc.parent = root;

  const starterNpcs = Object.values(WORLD_NPCS).filter((n) => n.mapId === 'starter_village');
  const isClearOfTownFeatures = (x: number, z: number, minNpcDist = 6.5): boolean => {
    if (Math.hypot(x, z) < 20 || Math.hypot(x, z) > 96) return false;
    if (Math.abs(x) < 11.5 || Math.abs(z) < 11.5) return false;
    if (Math.hypot(x - 32, z + 26) < 6.5) return false; // 避开驿站传送阵
    if (Math.hypot(x + 44, z + 2) < 9.0) return false; // 避开百炼坊3座锻炉
    if (Math.hypot(x - 45, z + 15) < 4.5 || Math.hypot(x - 45, z - 11) < 4.5) return false;
    for (const n of starterNpcs) {
      if (Math.hypot(x - n.x, z - n.z) < minNpcDist) return false;
    }
    for (const b of buildings) {
      const bound = Math.max(b.w, b.d) * 0.5 + 4.5;
      if (Math.abs(x - b.x) < bound && Math.abs(z - b.z) < bound) return false;
    }
    return true;
  };

  // 6) 镇内与城外桃花树、官道石灯笼（ThinInstance 合批，非阻挡）
  const peachTrunkProto = MeshBuilder.CreateCylinder(
    'sv_peach_trunk_proto',
    { diameterTop: 0.46, diameterBottom: 0.68, height: 3.0 },
    scene,
  );
  peachTrunkProto.material = woodMat;
  peachTrunkProto.isPickable = false;
  peachTrunkProto.parent = root;

  const peachCrownProto = MeshBuilder.CreateSphere(
    'sv_peach_crown_proto',
    { diameter: 4.4, segments: 6 },
    scene,
  );
  peachCrownProto.material = peachFlowerMat;
  peachCrownProto.isPickable = false;
  peachCrownProto.parent = root;

  const peachTrunkPts: ThinInstancePoint[] = [];
  const peachCrownPts: ThinInstancePoint[] = [];
  const candidatePeachCoords: Array<[number, number, number]> = [
    [-22, -22, 1.05],
    [22, -22, 1.08],
    [-22, 22, 1.0],
    [22, 22, 1.06],
    [-24, 56, 1.1],
    [-20, 32, 0.96], // 春风楼酒肆前桃花
    [24, 58, 1.08],
    [56, 36, 1.04], // 东南桃园憩亭周边
    [34, 56, 1.02],
    [56, 56, 1.1],
    [-64, 22, 0.96],
    [66, 22, 1.04],
    [-66, -24, 1.04],
    [66, -24, 1.0],
    [-66, -60, 1.08],
    [68, -60, 1.05],
    [-26, -74, 1.06],
    [26, -74, 1.06],
    [-78, 44, 1.08],
    [-78, -42, 1.02],
    [78, 42, 1.06],
    [78, -42, 1.04],
    [-46, 78, 1.1],
    [46, 78, 1.0],
    [-48, -78, 1.05],
    [48, -78, 1.08],
  ];
  for (let idx = 0; idx < candidatePeachCoords.length; idx++) {
    const [px, pz, scale] = candidatePeachCoords[idx];
    if (!isClearOfTownFeatures(px, pz, 6.2)) continue;
    const rotY = (idx * 1.17) % (Math.PI * 2);
    peachTrunkPts.push({ x: px, y: 1.5 * scale, z: pz, scale, rotY });
    peachCrownPts.push({ x: px, y: 3.65 * scale, z: pz, scale, rotY });
  }

  // 官道石宫灯（贴紧 14m 主干道两侧 x/z = ±9.2）
  const lanternPostProto = MeshBuilder.CreateCylinder(
    'sv_lantern_post_proto',
    { diameter: 0.42, height: 2.5 },
    scene,
  );
  lanternPostProto.material = plinthMat;
  lanternPostProto.isPickable = false;
  lanternPostProto.parent = root;

  const lanternGlowProto = MeshBuilder.CreateBox(
    'sv_lantern_glow_proto',
    { width: 0.65, height: 0.72, depth: 0.65 },
    scene,
  );
  lanternGlowProto.material = lanternMat;
  lanternGlowProto.isPickable = false;
  lanternGlowProto.parent = root;

  const lanternCapProto = MeshBuilder.CreateCylinder(
    'sv_lantern_cap_proto',
    { diameterTop: 0.15, diameterBottom: 1.05, height: 0.48, tessellation: 4 },
    scene,
  );
  lanternCapProto.material = roofMat;
  lanternCapProto.isPickable = false;
  lanternCapProto.parent = root;

  const postPts: ThinInstancePoint[] = [];
  const glowPts: ThinInstancePoint[] = [];
  const capPts: ThinInstancePoint[] = [];
  const pushLantern = (lx: number, lz: number) => {
    for (const n of starterNpcs) {
      if (Math.hypot(lx - n.x, lz - n.z) < 5.0) return;
    }
    postPts.push({ x: lx, y: 1.25, z: lz });
    glowPts.push({ x: lx, y: 2.82, z: lz });
    capPts.push({ x: lx, y: 3.38, z: lz, rotY: Math.PI / 4 });
  };
  for (const d of [-84, -64, -22, 22, 52, 82]) {
    pushLantern(-9.2, d);
    pushLantern(9.2, d);
    pushLantern(d, -9.2);
    pushLantern(d, 9.2);
  }
  setThinInstancePositions(lanternPostProto, postPts);
  setThinInstancePositions(lanternGlowProto, glowPts);
  setThinInstancePositions(lanternCapProto, capPts);

  // 7) 远景北眺映雪群峰轮廓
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

  // 8) 城外六大差异化微地貌生态 Props（ThinInstance GPU 合批）
  const isClearOuterProp = (x: number, z: number): boolean => {
    if (Math.hypot(x, z) < 116) return false;
    if (Math.abs(x) < 11.5 || Math.abs(z) < 11.5) return false;
    if (Math.abs(x - getStarterVillageCreekCenterX(z)) < 10.5) return false;
    return true;
  };

  // 8a. 东南桃花坡 & 南郊草坡：城外桃花树 + 落英花瓣贴片
  const petalPts: ThinInstancePoint[] = [];
  const peachSlopeCoords: Array<[number, number, number]> = [
    [48, 146, 1.05],
    [76, 162, 1.12],
    [98, 142, 0.98],
    [62, 192, 1.08],
    [104, 188, 1.0],
    [44, 178, 0.95],
    [-52, 152, 1.04],
    [-86, 168, 1.1],
    [-106, 145, 0.98],
    [-68, 195, 1.06],
    [-22, 205, 1.0],
    [24, 212, 1.04],
  ];
  peachSlopeCoords.forEach(([px, pz, s], idx) => {
    if (!isClearOuterProp(px, pz)) return;
    const y = getTerrainHeight('starter_village', px, pz);
    const rotY = (idx * 1.43) % (Math.PI * 2);
    peachTrunkPts.push({ x: px, y: y + 1.5 * s, z: pz, scale: s, rotY });
    peachCrownPts.push({ x: px, y: y + 3.65 * s, z: pz, scale: s, rotY });
    petalPts.push({ x: px + 1.4, y: y + 0.04, z: pz + 0.8, scale: s * 1.2, rotY });
  });
  setThinInstancePositions(peachTrunkProto, peachTrunkPts);
  setThinInstancePositions(peachCrownProto, peachCrownPts);

  const petalProto = MeshBuilder.CreateDisc('sv_petal_proto', { radius: 2.2, tessellation: 7 }, scene);
  petalProto.rotation.x = Math.PI / 2;
  petalProto.material = petalCarpetMat;
  petalProto.isPickable = false;
  petalProto.parent = root;
  setThinInstancePositions(petalProto, petalPts);

  // 8b. 湿地片区（南门大湿地 / 东门浅滩 / 西门芦苇塘）：芦苇簇 + 睡莲荷叶
  const reedProto = MeshBuilder.CreateCylinder(
    'sv_reed_proto',
    { diameterTop: 0.08, diameterBottom: 0.24, height: 2.2, tessellation: 5 },
    scene,
  );
  reedProto.material = reedMat;
  reedProto.isPickable = false;
  reedProto.parent = root;

  const lilyProto = MeshBuilder.CreateDisc('sv_lily_proto', { radius: 0.85, tessellation: 8 }, scene);
  lilyProto.rotation.x = Math.PI / 2;
  lilyProto.material = lilyMat;
  lilyProto.isPickable = false;
  lilyProto.parent = root;

  const reedPts: ThinInstancePoint[] = [];
  const lilyPts: ThinInstancePoint[] = [];
  const pushWetlandCluster = (cx: number, cz: number, count: number, seed: number) => {
    const rand = makePrng(seed);
    for (let i = 0; i < count; i++) {
      const rx = cx + (rand() - 0.5) * 84;
      const rz = cz + (rand() - 0.5) * 52;
      if (!isClearOuterProp(rx, rz)) continue;
      const ry = getTerrainHeight('starter_village', rx, rz);
      for (let s = 0; s < 3; s++) {
        reedPts.push({
          x: rx + (rand() - 0.5) * 1.3,
          y: ry + 1.0,
          z: rz + (rand() - 0.5) * 1.3,
          scale: 0.85 + rand() * 0.4,
          rotY: rand() * Math.PI * 2,
        });
      }
      if (i % 3 === 0) {
        lilyPts.push({ x: rx + 1.6, y: ry + 0.05, z: rz - 1.2, scale: 0.7 + rand() * 0.5 });
      }
    }
  };
  pushWetlandCluster(0, 152, 22, 101); // 南门大湿地
  pushWetlandCluster(168, 0, 18, 202); // 东门溪畔浅滩
  pushWetlandCluster(-162, 0, 18, 303); // 西门芦苇塘

  // 顺着东清溪岸边额外点缀睡莲与芦苇
  for (let z = -250; z <= 250; z += 36) {
    if (Math.abs(z) < 18 || Math.abs(Math.abs(z) - 140) < 18) continue;
    const cx = getStarterVillageCreekCenterX(z);
    lilyPts.push({ x: cx + (z % 72 === 0 ? 2.2 : -2.2), y: -0.04, z, scale: 0.9 });
    reedPts.push({ x: cx - 6.2, y: 0.75, z: z + 5, scale: 1.05 });
    reedPts.push({ x: cx + 6.2, y: 0.75, z: z - 5, scale: 0.95 });
  }
  setThinInstancePositions(reedProto, reedPts);
  setThinInstancePositions(lilyProto, lilyPts);

  // 8c. 北郊红枫坡 & 东桥北岸赤狐林：丹红与金橙枫树
  const mapleTrunkProto = MeshBuilder.CreateCylinder(
    'sv_maple_trunk_proto',
    { diameterTop: 0.48, diameterBottom: 0.72, height: 3.1 },
    scene,
  );
  mapleTrunkProto.material = woodMat;
  mapleTrunkProto.isPickable = false;
  mapleTrunkProto.parent = root;

  const mapleRedProto = MeshBuilder.CreateSphere(
    'sv_maple_red_proto',
    { diameter: 4.5, segments: 6 },
    scene,
  );
  mapleRedProto.material = mapleRedMat;
  mapleRedProto.isPickable = false;
  mapleRedProto.parent = root;

  const mapleAmberProto = MeshBuilder.CreateSphere(
    'sv_maple_amber_proto',
    { diameter: 4.2, segments: 6 },
    scene,
  );
  mapleAmberProto.material = mapleAmberMat;
  mapleAmberProto.isPickable = false;
  mapleAmberProto.parent = root;

  const mapleTrunkPts: ThinInstancePoint[] = [];
  const mapleRedPts: ThinInstancePoint[] = [];
  const mapleAmberPts: ThinInstancePoint[] = [];
  const mapleRegions = [
    { xMin: -82, xMax: 82, zMin: -202, zMax: -132, count: 22, seed: 404 }, // 北郊枫林坡
    { xMin: 148, xMax: 236, zMin: -172, zMax: -30, count: 22, seed: 505 }, // 东桥北岸赤狐林
  ];
  mapleRegions.forEach((rg) => {
    const rand = makePrng(rg.seed);
    for (let i = 0; i < rg.count; i++) {
      const x = rg.xMin + rand() * (rg.xMax - rg.xMin);
      const z = rg.zMin + rand() * (rg.zMax - rg.zMin);
      if (!isClearOuterProp(x, z)) continue;
      const y = getTerrainHeight('starter_village', x, z);
      const scale = 0.88 + rand() * 0.34;
      const rotY = rand() * Math.PI * 2;
      mapleTrunkPts.push({ x, y: y + 1.55 * scale, z, scale, rotY });
      if (i % 2 === 0) {
        mapleRedPts.push({ x, y: y + 3.85 * scale, z, scale, rotY });
      } else {
        mapleAmberPts.push({ x, y: y + 3.75 * scale, z, scale, rotY });
      }
    }
  });
  setThinInstancePositions(mapleTrunkProto, mapleTrunkPts);
  setThinInstancePositions(mapleRedProto, mapleRedPts);
  setThinInstancePositions(mapleAmberProto, mapleAmberPts);

  // 8d. 西南橡木坡 & 东桥南坡：粗壮宽冠橡树
  const oakTrunkProto = MeshBuilder.CreateCylinder(
    'sv_oak_trunk_proto',
    { diameterTop: 0.68, diameterBottom: 0.96, height: 3.4 },
    scene,
  );
  oakTrunkProto.material = woodMat;
  oakTrunkProto.isPickable = false;
  oakTrunkProto.parent = root;

  const oakCrownProto = MeshBuilder.CreateSphere(
    'sv_oak_crown_proto',
    { diameter: 5.4, segments: 6 },
    scene,
  );
  oakCrownProto.material = oakLeafMat;
  oakCrownProto.isPickable = false;
  oakCrownProto.parent = root;

  const oakTrunkPts: ThinInstancePoint[] = [];
  const oakCrownPts: ThinInstancePoint[] = [];
  const oakRegions = [
    { xMin: -222, xMax: -126, zMin: 112, zMax: 222, count: 18, seed: 606 }, // 西南橡木坡
    { xMin: 148, xMax: 242, zMin: 36, zMax: 182, count: 18, seed: 707 }, // 东桥南坡
  ];
  oakRegions.forEach((rg) => {
    const rand = makePrng(rg.seed);
    for (let i = 0; i < rg.count; i++) {
      const x = rg.xMin + rand() * (rg.xMax - rg.xMin);
      const z = rg.zMin + rand() * (rg.zMax - rg.zMin);
      if (!isClearOuterProp(x, z)) continue;
      const y = getTerrainHeight('starter_village', x, z);
      const scale = 0.92 + rand() * 0.35;
      const rotY = rand() * Math.PI * 2;
      oakTrunkPts.push({ x, y: y + 1.7 * scale, z, scale, rotY });
      oakCrownPts.push({ x, y: y + 4.35 * scale, z, scale, scaleY: scale * 0.78, rotY });
    }
  });
  setThinInstancePositions(oakTrunkProto, oakTrunkPts);
  setThinInstancePositions(oakCrownProto, oakCrownPts);

  // 8e. 西苍松林 & 北麓松谷：高耸苍松
  const pineTrunkProto = MeshBuilder.CreateCylinder('sv_pine_trunk_proto', { diameter: 0.72, height: 3.4 }, scene);
  pineTrunkProto.material = woodMat;
  pineTrunkProto.isPickable = false;
  pineTrunkProto.parent = root;

  const pineCrownProto = MeshBuilder.CreateCylinder(
    'sv_pine_crown_proto',
    { diameterTop: 0.25, diameterBottom: 3.9, height: 6.0, tessellation: 6 },
    scene,
  );
  pineCrownProto.material = pineLeafMat;
  pineCrownProto.isPickable = false;
  pineCrownProto.parent = root;

  const pineTrunkPts: ThinInstancePoint[] = [];
  const pineCrownPts: ThinInstancePoint[] = [];
  const pineRegions = [
    { xMin: -288, xMax: -185, zMin: -115, zMax: 95, count: 28, seed: 808 }, // 西苍松林
    { xMin: -125, xMax: 105, zMin: -288, zMax: -215, count: 28, seed: 909 }, // 北麓松谷
  ];
  pineRegions.forEach((rg) => {
    const rand = makePrng(rg.seed);
    for (let i = 0; i < rg.count; i++) {
      const x = rg.xMin + rand() * (rg.xMax - rg.xMin);
      const z = rg.zMin + rand() * (rg.zMax - rg.zMin);
      if (!isClearOuterProp(x, z)) continue;
      const y = getTerrainHeight('starter_village', x, z);
      const scale = 0.9 + rand() * 0.36;
      const rotY = rand() * Math.PI * 2;
      pineTrunkPts.push({ x, y: y + 1.7 * scale, z, scale, rotY });
      pineCrownPts.push({ x, y: y + 5.4 * scale, z, scale, rotY });
    }
  });
  setThinInstancePositions(pineTrunkProto, pineTrunkPts);
  setThinInstancePositions(pineCrownProto, pineCrownPts);

  // 8f. 西北荒坡 & 东北乱石坪（★ 狂牛）+ 河岸/林间圆石：层叠岩石簇
  const boulderProto = MeshBuilder.CreatePolyhedron('sv_boulder_proto', { type: 1, size: 1.5 }, scene);
  boulderProto.material = rockMat;
  boulderProto.isPickable = false;
  boulderProto.parent = root;

  const boulderPts: ThinInstancePoint[] = [];
  const boulderRegions = [
    { xMin: -284, xMax: -165, zMin: -284, zMax: -165, count: 24, seed: 1010, minScale: 1.0 },
    { xMin: 175, xMax: 286, zMin: -286, zMax: -182, count: 24, seed: 1111, minScale: 1.0 },
    { xMin: -220, xMax: -130, zMin: 115, zMax: 220, count: 10, seed: 1212, minScale: 0.65 },
  ];
  boulderRegions.forEach((rg) => {
    const rand = makePrng(rg.seed);
    for (let i = 0; i < rg.count; i++) {
      const x = rg.xMin + rand() * (rg.xMax - rg.xMin);
      const z = rg.zMin + rand() * (rg.zMax - rg.zMin);
      if (!isClearOuterProp(x, z)) continue;
      const y = getTerrainHeight('starter_village', x, z);
      const scale = rg.minScale + rand() * 0.95;
      boulderPts.push({
        x,
        y: y + scale * 0.55,
        z,
        scale,
        scaleY: scale * (0.68 + rand() * 0.4),
        rotY: rand() * Math.PI * 2,
      });
    }
  });
  setThinInstancePositions(boulderProto, boulderPts);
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
