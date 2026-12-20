import * as THREE from 'three';
import {
  WORLD_MAPS,
  WORLD_NPCS,
  getStarterVillageCreekCenterX,
  getTerrainHeight,
  resolveSceneAssetUrl,
  type MapId,
} from '@inksnow/shared';
import { cloneGltfScene, disposeObject3D, loadGltfCached } from './gltfLoader.js';
import { isWebGPURendererInstance } from './rendererFactory.js';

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

function colorToCss(c: THREE.Color, scale = 1, alpha = 1): string {
  const r = Math.max(0, Math.min(255, Math.round(c.r * scale * 255)));
  const g = Math.max(0, Math.min(255, Math.round(c.g * scale * 255)));
  const b = Math.max(0, Math.min(255, Math.round(c.b * scale * 255)));
  return alpha >= 1 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${alpha})`;
}

function makeCanvasTexture(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D) => void,
  disposables: Array<{ dispose: () => void }>,
  options?: { repeatX?: number; repeatY?: number; anisotropy?: number },
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    draw(ctx);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  if (options?.repeatX !== undefined || options?.repeatY !== undefined) {
    tex.repeat.set(options.repeatX ?? 1, options.repeatY ?? 1);
  }
  tex.anisotropy = options?.anisotropy ?? 4;
  tex.needsUpdate = true;
  disposables.push(tex);
  return tex;
}

function createTerrainDynamicTexture(
  name: string,
  baseHex: string,
  accentHex: string,
  disposables: Array<{ dispose: () => void }>,
): THREE.CanvasTexture {
  const size = 256;
  const base = new THREE.Color(baseHex);
  const accent = new THREE.Color(accentHex);
  const rand = makePrng(hashSeed(name));

  return makeCanvasTexture(
    size,
    size,
    (ctx) => {
      ctx.fillStyle = colorToCss(base, 0.94);
      ctx.fillRect(0, 0, size, size);

      for (let i = 0; i < 48; i++) {
        const x = rand() * size;
        const y = rand() * size;
        const rx = 12 + rand() * 26;
        const ry = 10 + rand() * 20;
        const useAccent = i % 3 === 0;
        const shade = 0.8 + rand() * 0.28;
        ctx.fillStyle = useAccent
          ? colorToCss(accent, shade, 0.16)
          : colorToCss(base, shade, 0.24);
        for (const ox of [-size, 0, size]) {
          for (const oy of [-size, 0, size]) {
            if (x + ox + rx < 0 || x + ox - rx > size || y + oy + ry < 0 || y + oy - ry > size) {
              continue;
            }
            ctx.beginPath();
            ctx.ellipse(x + ox, y + oy, rx, ry, rand() * Math.PI, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      for (let i = 0; i < 180; i++) {
        const x = rand() * size;
        const y = rand() * size;
        const len = 3 + rand() * 6;
        ctx.strokeStyle =
          i % 2 === 0 ? colorToCss(base, 0.68, 0.35) : colorToCss(base, 1.15, 0.28);
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + (rand() - 0.5) * 4, y - len);
        ctx.stroke();
      }
    },
    disposables,
    { repeatX: 24, repeatY: 24, anisotropy: 4 },
  );
}

function createFlagstoneDynamicTexture(
  name: string,
  baseHex: string,
  mortarHex: string,
  repeatX: number,
  repeatY: number,
  disposables: Array<{ dispose: () => void }>,
): THREE.CanvasTexture {
  const size = 256;
  const base = new THREE.Color(baseHex);
  const mortar = new THREE.Color(mortarHex);
  const rand = makePrng(hashSeed(name));

  return makeCanvasTexture(
    size,
    size,
    (ctx) => {
      ctx.fillStyle = colorToCss(mortar, 0.92);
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

          ctx.fillStyle = colorToCss(base, tone);
          ctx.fillRect(x, y, w, h);

          ctx.fillStyle = 'rgba(255,250,238,0.18)';
          ctx.fillRect(x, y, w, 2);
          ctx.fillStyle = 'rgba(25,20,15,0.18)';
          ctx.fillRect(x, y + h - 2, w, 2);
        }
      }

      for (let i = 0; i < 160; i++) {
        const px = rand() * size;
        const py = rand() * size;
        ctx.fillStyle = rand() > 0.5 ? 'rgba(40,35,30,0.12)' : 'rgba(255,250,240,0.12)';
        ctx.fillRect(px, py, 2, 2);
      }
    },
    disposables,
    { repeatX, repeatY, anisotropy: 4 },
  );
}

function createWoodPlankDynamicTexture(
  name: string,
  baseHex: string,
  grainHex: string,
  repeatX: number,
  repeatY: number,
  disposables: Array<{ dispose: () => void }>,
): THREE.CanvasTexture {
  const size = 128;
  const base = new THREE.Color(baseHex);
  const grain = new THREE.Color(grainHex);
  const rand = makePrng(hashSeed(name));

  return makeCanvasTexture(
    size,
    size,
    (ctx) => {
      ctx.fillStyle = colorToCss(base);
      ctx.fillRect(0, 0, size, size);

      const plankH = size / 4;
      for (let p = 0; p < 4; p++) {
        const tone = 0.9 + rand() * 0.2;
        ctx.fillStyle = colorToCss(base, tone);
        ctx.fillRect(0, p * plankH, size, plankH - 2);
        ctx.fillStyle = colorToCss(grain, 0.72);
        ctx.fillRect(0, (p + 1) * plankH - 2, size, 2);

        ctx.strokeStyle = colorToCss(grain, 0.95, 0.45);
        ctx.lineWidth = 1;
        for (let g = 0; g < 5; g++) {
          const gy = p * plankH + 4 + g * 5 + rand() * 2;
          ctx.beginPath();
          ctx.moveTo(0, gy);
          ctx.quadraticCurveTo(size * 0.5, gy + (rand() - 0.5) * 3, size, gy);
          ctx.stroke();
        }
      }
    },
    disposables,
    { repeatX, repeatY, anisotropy: 4 },
  );
}

interface InstancedPoint {
  x: number;
  y: number;
  z: number;
  scale?: number;
  scaleY?: number;
  scaleZ?: number;
  rotY?: number;
}

function createInstancedBatch(
  name: string,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  points: InstancedPoint[],
  parent: THREE.Object3D,
  disposables: Array<{ dispose: () => void }>,
): THREE.InstancedMesh | null {
  disposables.push(geometry);
  if (points.length === 0) return null;

  const mesh = new THREE.InstancedMesh(geometry, material, points.length);
  mesh.name = name;
  mesh.frustumCulled = false;

  const matrix = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const scaleVec = new THREE.Vector3();

  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const s = p.scale ?? 1;
    const sy = p.scaleY ?? s;
    const sz = p.scaleZ ?? s;
    pos.set(p.x, p.y, p.z);
    euler.set(0, p.rotY ?? 0, 0);
    quat.setFromEuler(euler);
    scaleVec.set(s, sy, sz);
    matrix.compose(pos, quat, scaleVec);
    mesh.setMatrixAt(i, matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
  parent.add(mesh);
  return mesh;
}

function createSunnySkyTexture(disposables: Array<{ dispose: () => void }>): THREE.CanvasTexture {
  const tex = makeCanvasTexture(
    512,
    256,
    (ctx) => {
      const skyGrad = ctx.createLinearGradient(0, 0, 0, 256);
      skyGrad.addColorStop(0.0, '#56a8f5');
      skyGrad.addColorStop(0.32, '#8ed0fc');
      skyGrad.addColorStop(0.5, '#e4f3ff');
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
    },
    disposables,
    { repeatX: 1, repeatY: 1, anisotropy: 1 },
  );
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.mapping = THREE.EquirectangularReflectionMapping;
  return tex;
}

function createSunnySkyDome(
  parent: THREE.Object3D,
  skyTex: THREE.CanvasTexture,
  disposables: Array<{ dispose: () => void }>,
): void {
  const geo = new THREE.SphereGeometry(560, 24, 16);
  const mat = new THREE.MeshBasicMaterial({
    map: skyTex,
    side: THREE.BackSide,
    fog: false,
    depthWrite: false,
  });
  disposables.push(geo, mat);
  const dome = new THREE.Mesh(geo, mat);
  dome.name = 'sv_sunny_skydome';
  dome.renderOrder = -1;
  dome.frustumCulled = false;
  parent.add(dome);
}

function createCalligraphyPlaque(
  name: string,
  label: string,
  width: number,
  height: number,
  frameMat: THREE.Material,
  disposables: Array<{ dispose: () => void }>,
): THREE.Group {
  const root = new THREE.Group();
  root.name = name;

  const frameGeo = new THREE.BoxGeometry(width, height, 0.22);
  disposables.push(frameGeo);
  const frame = new THREE.Mesh(frameGeo, frameMat);
  frame.name = `${name}_frame`;
  root.add(frame);

  const tex = makeCanvasTexture(
    512,
    160,
    (ctx) => {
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
    },
    disposables,
  );
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;

  const faceMat = new THREE.MeshBasicMaterial({
    map: tex,
  });
  const faceGeo = new THREE.PlaneGeometry(width * 0.94, height * 0.88);
  disposables.push(faceMat, faceGeo);

  const front = new THREE.Mesh(faceGeo, faceMat);
  front.name = `${name}_front`;
  front.position.z = 0.125;
  root.add(front);

  const back = new THREE.Mesh(faceGeo, faceMat);
  back.name = `${name}_back`;
  back.position.z = -0.125;
  back.rotation.y = Math.PI;
  root.add(back);

  return root;
}

function createPlaqueTextOverlay(
  name: string,
  label: string,
  width: number,
  height: number,
  disposables: Array<{ dispose: () => void }>,
): THREE.Group {
  const root = new THREE.Group();
  root.name = name;

  const tex = makeCanvasTexture(
    512,
    160,
    (ctx) => {
      ctx.clearRect(0, 0, 512, 160);
      ctx.font = 'bold 94px "KaiTi", "STKaiti", "FangSong", "Microsoft YaHei", serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 7;
      ctx.strokeStyle = 'rgba(255, 236, 168, 0.72)';
      ctx.strokeText(label, 256, 84);
      ctx.fillStyle = 'rgba(255, 236, 168, 0.55)';
      ctx.fillText(label, 258, 86);
      ctx.fillStyle = '#2a1208';
      ctx.fillText(label, 256, 82);
    },
    disposables,
  );
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;

  const faceMat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    alphaTest: 0.05,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const faceGeo = new THREE.PlaneGeometry(width, height);
  disposables.push(faceMat, faceGeo);

  const front = new THREE.Mesh(faceGeo, faceMat);
  front.name = `${name}_front`;
  root.add(front);

  return root;
}

interface OptionalSceneGlbContext {
  isDisposed: () => boolean;
  configuredAssets: WeakSet<object>;
  cleanupCallbacks: Array<() => void>;
  refreshShadows: () => void;
  castShadows: boolean;
}

function attachOptionalSceneGlb(
  ctx: OptionalSceneGlbContext,
  opts: {
    assetKey: string;
    parent: THREE.Object3D;
    fallbackNode: THREE.Object3D;
    targetWidth: number;
    targetDepth: number;
    targetHeight?: number;
    yawOffset?: number;
    onMounted?: (bounds: { width: number; depth: number; height: number }) => void;
  },
): void {
  const url = resolveSceneAssetUrl(opts.assetKey);
  if (!url) return;

  void loadGltfCached(url).then((gltf) => {
    if (!gltf || ctx.isDisposed()) return;

    if (!ctx.configuredAssets.has(gltf)) {
      ctx.configuredAssets.add(gltf);
      gltf.scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh || !mesh.material) return;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const rawMat of mats) {
          if (rawMat instanceof THREE.MeshStandardMaterial) {
            rawMat.color.setRGB(1.06, 1.05, 1.02);
            rawMat.metalness = 0.05;
            rawMat.roughness = 0.76;
            rawMat.envMapIntensity = 1.15;
            rawMat.emissiveMap = null;
            rawMat.emissive.setHex(0x000000);
            rawMat.side = THREE.FrontSide;
            rawMat.transparent = false;
            rawMat.opacity = 1.0;
            rawMat.depthWrite = true;
            if (rawMat.map) rawMat.map.anisotropy = 4;
            if (rawMat.normalMap) rawMat.normalMap.anisotropy = 4;
            rawMat.needsUpdate = true;
          }
        }
      });
    }

    const cloned = cloneGltfScene(gltf, false);
    const wrapper = new THREE.Group();
    wrapper.name = `glb_${opts.assetKey}`;
    const pivot = new THREE.Group();
    pivot.name = `glb_${opts.assetKey}_pivot`;
    pivot.rotation.y = opts.yawOffset ?? 0;
    pivot.add(cloned);
    wrapper.add(pivot);

    wrapper.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = ctx.castShadows;
        mesh.receiveShadow = ctx.castShadows;
      }
    });

    wrapper.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(wrapper);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    bounds.getSize(size);
    bounds.getCenter(center);

    const sizeX = Math.max(0.05, size.x);
    const sizeY = Math.max(0.05, size.y);
    const sizeZ = Math.max(0.05, size.z);
    const scaleX = opts.targetWidth / sizeX;
    const scaleZ = opts.targetDepth / sizeZ;
    const scaleY = opts.targetHeight ? opts.targetHeight / sizeY : Infinity;
    const uniformScale = Math.min(scaleX, scaleZ, scaleY);

    wrapper.scale.setScalar(uniformScale);
    wrapper.position.set(
      -center.x * uniformScale,
      -bounds.min.y * uniformScale,
      -center.z * uniformScale,
    );
    opts.parent.add(wrapper);
    wrapper.updateMatrixWorld(true);

    wrapper.traverse((obj) => {
      obj.matrixAutoUpdate = false;
      obj.updateMatrix();
    });

    opts.parent.remove(opts.fallbackNode);
    disposeObject3D(opts.fallbackNode, {
      disposeGeometries: true,
      disposeMaterials: false,
      disposeTextures: false,
    });
    ctx.refreshShadows();
    opts.onMounted?.({
      width: sizeX * uniformScale,
      depth: sizeZ * uniformScale,
      height: sizeY * uniformScale,
    });

    ctx.cleanupCallbacks.push(() => {
      opts.parent.remove(wrapper);
      disposeObject3D(wrapper, {
        disposeGeometries: false,
        disposeMaterials: false,
        disposeTextures: false,
      });
    });
  });
}

export interface TownBuildingSpec {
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

export const STARTER_VILLAGE_GATES = [
  { x: 0, z: -174, rotY: 0 },
  { x: 0, z: 174, rotY: 0 },
  { x: -174, z: 0, rotY: Math.PI / 2 },
  { x: 174, z: 0, rotY: Math.PI / 2 },
] as const;

export const STARTER_VILLAGE_BUILDINGS: readonly TownBuildingSpec[] = [
  {
    assetKey: 'sv_moxue_hall',
    label: '墨雪堂',
    x: -64,
    z: -110,
    w: 28,
    h: 7.8,
    d: 18,
    faceX: -64,
    faceZ: -88,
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
    x: -106,
    z: 68,
    w: 22,
    h: 6.2,
    d: 16,
    faceX: -70,
    faceZ: 68,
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
    z: -56,
    w: 22,
    h: 6.6,
    d: 16,
    faceX: 54,
    faceZ: -30,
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
    x: 28,
    z: 96,
    w: 22,
    h: 6.8,
    d: 16,
    faceX: 52,
    faceZ: 96,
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
    x: -118,
    z: -58,
    w: 18,
    h: 5.6,
    d: 15,
    faceX: -76,
    faceZ: -58,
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
    x: 76,
    z: -140,
    w: 16,
    h: 6.4,
    d: 16,
    faceX: 76,
    faceZ: -106,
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

export interface ZoneWorldBuildResult {
  worldRoot: THREE.Group;
  terrainMesh: THREE.Mesh;
  dispose: () => void;
}

export function buildZoneWorld(
  scene: THREE.Scene,
  renderer: unknown,
  mapId: MapId,
): ZoneWorldBuildResult {
  const worldRoot = new THREE.Group();
  worldRoot.name = `world_${mapId}`;
  scene.add(worldRoot);

  const disposables: Array<{ dispose: () => void }> = [];
  const cleanupCallbacks: Array<() => void> = [];
  let disposed = false;

  const mapCfg = WORLD_MAPS[mapId];
  const skyCol = new THREE.Color(mapCfg.theme.skyHex);

  const prevBackground = scene.background;
  const prevFog = scene.fog;
  const prevEnv = scene.environment;
  const prevEnvIntensity = scene.environmentIntensity;

  scene.background = skyCol.clone();
  if (mapId === 'starter_village') {
    scene.fog = new THREE.Fog(skyCol, 210, 520);
  } else {
    scene.fog = new THREE.FogExp2(
      skyCol,
      mapCfg.terrainParadigm === 'paragon' ? 0.0026 : 0.0019,
    );
  }

  let webglPmremTarget: THREE.WebGLRenderTarget | null = null;
  if (mapId === 'starter_village') {
    const sunnySkyTex = createSunnySkyTexture(disposables);
    createSunnySkyDome(worldRoot, sunnySkyTex, disposables);
    if (!isWebGPURendererInstance(renderer) && renderer && typeof renderer === 'object') {
      try {
        const pmrem = new THREE.PMREMGenerator(renderer as THREE.WebGLRenderer);
        webglPmremTarget = pmrem.fromEquirectangular(sunnySkyTex);
        scene.environment = webglPmremTarget.texture;
        pmrem.dispose();
        disposables.push(webglPmremTarget);
      } catch {
        scene.environment = sunnySkyTex;
      }
    } else {
      scene.environment = sunnySkyTex;
    }
    scene.environmentIntensity = 1.08;
  }

  const hemi =
    mapId === 'starter_village'
      ? new THREE.HemisphereLight(0xd6edff, 0x9ea380, 0.72)
      : new THREE.HemisphereLight(
          0xfaf5eb,
          new THREE.Color(mapCfg.theme.groundHex).multiplyScalar(0.48),
          0.6,
        );
  hemi.name = 'skyLight';
  worldRoot.add(hemi);
  disposables.push(hemi);

  const sun = new THREE.DirectionalLight(
    0xfff2d6,
    mapId === 'starter_village' ? 1.32 : 0.78,
  );
  sun.name = 'sunLight';
  if (mapId === 'starter_village') {
    sun.position.set(95, 130, 80);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.left = -95;
    sun.shadow.camera.right = 95;
    sun.shadow.camera.top = 95;
    sun.shadow.camera.bottom = -95;
    sun.shadow.camera.near = 20;
    sun.shadow.camera.far = 340;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.03;
  } else {
    sun.position.set(42, 85, 35);
  }
  worldRoot.add(sun);
  worldRoot.add(sun.target);
  disposables.push(sun);

  const isWebGpu = isWebGPURendererInstance(renderer);
  const webglRenderer = !isWebGpu && renderer && typeof renderer === 'object'
    ? (renderer as THREE.WebGLRenderer)
    : null;
  const prevShadowAutoUpdate = webglRenderer ? webglRenderer.shadowMap.autoUpdate : true;
  if (mapId === 'starter_village') {
    if (webglRenderer) {
      webglRenderer.shadowMap.autoUpdate = false;
      webglRenderer.shadowMap.needsUpdate = true;
    } else {
      sun.shadow.autoUpdate = false;
      sun.shadow.needsUpdate = true;
    }
  }

  let shadowRafId: number | null = null;
  const refreshShadows = () => {
    if (mapId !== 'starter_village' || disposed) return;
    if (shadowRafId !== null) return;
    const schedule =
      typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame
        : (fn: () => void) => setTimeout(fn, 16) as unknown as number;
    shadowRafId = schedule(() => {
      shadowRafId = null;
      if (disposed) return;
      if (webglRenderer) {
        webglRenderer.shadowMap.needsUpdate = true;
      } else {
        sun.shadow.needsUpdate = true;
      }
    });
  };
  cleanupCallbacks.push(() => {
    if (shadowRafId !== null) {
      if (typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(shadowRafId);
      } else {
        clearTimeout(shadowRafId);
      }
      shadowRafId = null;
    }
  });

  const glbCtx: OptionalSceneGlbContext = {
    isDisposed: () => disposed,
    configuredAssets: new WeakSet<object>(),
    cleanupCallbacks,
    refreshShadows,
    castShadows: mapId === 'starter_village',
  };

  const groundSize = mapCfg.halfExtent * 2;
  const groundGeo = new THREE.PlaneGeometry(groundSize, groundSize, 96, 96);
  groundGeo.rotateX(-Math.PI / 2);
  applyTerrainHeights(groundGeo, mapId);
  if (mapId === 'starter_village') {
    applyStarterVillageBiomeColors(groundGeo);
  }
  disposables.push(groundGeo);

  const groundTex = createTerrainDynamicTexture(
    `${mapId}_terrain_tex`,
    mapCfg.theme.groundHex,
    mapCfg.theme.accentHex,
    disposables,
  );
  const groundMat = new THREE.MeshStandardMaterial({
    map: groundTex,
    color: 0xffffff,
    roughness: 0.92,
    metalness: 0.02,
    vertexColors: mapId === 'starter_village',
  });
  disposables.push(groundMat);

  const terrainMesh = new THREE.Mesh(groundGeo, groundMat);
  terrainMesh.name = 'worldTerrain';
  terrainMesh.receiveShadow = mapId === 'starter_village';
  worldRoot.add(terrainMesh);

  switch (mapCfg.terrainParadigm) {
    case 'city':
      buildStarterVillageProps(worldRoot, disposables, glbCtx);
      refreshShadows();
      break;
    case 'A':
      buildFieldParadigmA(mapId, worldRoot, disposables);
      break;
    case 'B':
      buildFieldParadigmB(mapId, worldRoot, disposables);
      break;
    case 'C':
      buildMountainSummitParadigmC(mapId, worldRoot, disposables);
      break;
    case 'paragon':
      buildParagonRealmProps(mapId, worldRoot, disposables);
      break;
  }

  worldRoot.updateMatrixWorld(true);
  worldRoot.traverse((obj) => {
    if (obj !== sun && obj !== sun.target) {
      obj.matrixAutoUpdate = false;
      obj.updateMatrix();
    }
  });

  return {
    worldRoot,
    terrainMesh,
    dispose: () => {
      disposed = true;
      if (webglRenderer) {
        webglRenderer.shadowMap.autoUpdate = prevShadowAutoUpdate;
      }
      scene.background = prevBackground;
      scene.fog = prevFog;
      scene.environment = prevEnv;
      scene.environmentIntensity = prevEnvIntensity;
      for (const cb of cleanupCallbacks) {
        cb();
      }
      scene.remove(worldRoot);
      for (const d of disposables) {
        d.dispose();
      }
    },
  };
}

function applyTerrainHeights(geo: THREE.BufferGeometry, mapId: MapId): void {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, getTerrainHeight(mapId, x, z));
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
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

function applyStarterVillageBiomeColors(geo: THREE.BufferGeometry): void {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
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
      const wetW = Math.max(
        rectSoftMask(x, z, -70, 70, 120, 188, 22),
        rectSoftMask(x, z, 138, 202, -74, 74, 20),
        rectSoftMask(x, z, -202, -126, -74, 74, 20),
      );
      blendInto(0.86, 1.03, 0.85, wetW * outer * 0.82);

      const peachW = Math.max(
        rectSoftMask(x, z, 36, 118, 130, 212, 22),
        rectSoftMask(x, z, -118, -32, 130, 212, 22),
      );
      blendInto(0.98, 1.03, 0.88, peachW * outer * 0.72);

      const mapleW = Math.max(
        rectSoftMask(x, z, -95, 95, -212, -125, 24),
        rectSoftMask(x, z, 142, 244, -182, -24, 24),
      );
      blendInto(1.06, 0.92, 0.76, mapleW * outer * 0.85);

      const oakW = Math.max(
        rectSoftMask(x, z, -232, -120, 105, 230, 24),
        rectSoftMask(x, z, 142, 248, 30, 192, 24),
      );
      blendInto(0.95, 0.88, 0.75, oakW * outer * 0.78);

      const pineW = Math.max(
        rectSoftMask(x, z, -295, -180, -125, 102, 26),
        rectSoftMask(x, z, -135, 115, -295, -208, 26),
      );
      blendInto(0.84, 0.94, 0.86, pineW * outer * 0.82);

      const boulderW = Math.max(
        rectSoftMask(x, z, -290, -160, -290, -160, 26),
        rectSoftMask(x, z, 168, 292, -292, -178, 26),
      );
      blendInto(0.94, 0.95, 0.97, boulderW * outer * 0.86);

      const onNsHighway = Math.abs(x) < 8.5 && Math.abs(z) > 102 && Math.abs(z) < 285;
      const onEwHighway = Math.abs(z) < 8.5 && Math.abs(x) > 102 && Math.abs(x) < 285;
      if (onNsHighway || onEwHighway) {
        const roadAxis = onNsHighway ? Math.abs(x) : Math.abs(z);
        const roadFade = clamp01((8.5 - roadAxis) / 3.5);
        blendInto(1.04, 0.93, 0.78, roadFade * outer * 0.82);
      }

      const creekDx = Math.abs(x - getStarterVillageCreekCenterX(z));
      if (creekDx < 11.5) {
        const bankW = clamp01(1 - creekDx / 11.5);
        blendInto(1.03, 0.96, 0.82, bankW * 0.88);
      }
    }

    colors[i * 3] = r;
    colors[i * 3 + 1] = g;
    colors[i * 3 + 2] = b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

function makeMat(
  color: THREE.ColorRepresentation,
  emissive?: THREE.ColorRepresentation,
  disposables?: Array<{ dispose: () => void }>,
  options?: {
    map?: THREE.Texture;
    alpha?: number;
    emissiveIntensity?: number;
    toneMapped?: boolean;
  },
): THREE.MeshStandardMaterial {
  const params: THREE.MeshStandardMaterialParameters = {
    color,
    roughness: 0.86,
    metalness: 0.05,
    transparent: options?.alpha !== undefined && options.alpha < 1,
    opacity: options?.alpha ?? 1,
    toneMapped: options?.toneMapped ?? true,
  };
  if (options?.map) {
    params.map = options.map;
  }
  const mat = new THREE.MeshStandardMaterial(params);
  if (emissive !== undefined) {
    mat.emissive = new THREE.Color(emissive);
    mat.emissiveIntensity = options?.emissiveIntensity ?? 1.0;
  }
  disposables?.push(mat);
  return mat;
}

function makeDiscMesh(
  name: string,
  radius: number,
  segments: number,
  mat: THREE.Material,
  disposables: Array<{ dispose: () => void }>,
): THREE.Mesh {
  const geo = new THREE.CircleGeometry(radius, segments);
  geo.rotateX(-Math.PI / 2);
  disposables.push(geo);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = name;
  return mesh;
}

function makeTorusMesh(
  name: string,
  diameter: number,
  thickness: number,
  tubularSegments: number,
  mat: THREE.Material,
  disposables: Array<{ dispose: () => void }>,
): THREE.Mesh {
  const geo = new THREE.TorusGeometry(diameter * 0.5, thickness * 0.5, 8, tubularSegments);
  geo.rotateX(Math.PI / 2);
  disposables.push(geo);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = name;
  return mesh;
}

function makeBoxMesh(
  name: string,
  width: number,
  height: number,
  depth: number,
  mat: THREE.Material,
  disposables: Array<{ dispose: () => void }>,
): THREE.Mesh {
  const geo = new THREE.BoxGeometry(width, height, depth);
  disposables.push(geo);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = name;
  return mesh;
}

function makeCylinderMesh(
  name: string,
  diameterTop: number,
  diameterBottom: number,
  height: number,
  radialSegments: number,
  mat: THREE.Material,
  disposables: Array<{ dispose: () => void }>,
): THREE.Mesh {
  const geo = new THREE.CylinderGeometry(
    diameterTop * 0.5,
    diameterBottom * 0.5,
    height,
    radialSegments,
  );
  disposables.push(geo);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = name;
  return mesh;
}

function makeSphereMesh(
  name: string,
  diameter: number,
  segments: number,
  mat: THREE.Material,
  disposables: Array<{ dispose: () => void }>,
): THREE.Mesh {
  const geo = new THREE.SphereGeometry(diameter * 0.5, segments * 2, segments);
  disposables.push(geo);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = name;
  return mesh;
}

function buildStarterVillageProps(
  root: THREE.Group,
  disposables: Array<{ dispose: () => void }>,
  glbCtx: OptionalSceneGlbContext,
): void {
  const stoneTex = createFlagstoneDynamicTexture(
    'sv_flagstone_plaza_tex',
    '#b5b1a6',
    '#7b776d',
    36,
    36,
    disposables,
  );
  const stoneMat = makeMat(0xebe6db, undefined, disposables, { map: stoneTex });

  const roadNsTex = createFlagstoneDynamicTexture(
    'sv_road_ns_tex',
    '#a8a397',
    '#706c62',
    2.5,
    36,
    disposables,
  );
  const roadNsMat = makeMat(0xe6e0d6, undefined, disposables, { map: roadNsTex });

  const roadEwTex = createFlagstoneDynamicTexture(
    'sv_road_ew_tex',
    '#a8a397',
    '#706c62',
    36,
    2.5,
    disposables,
  );
  const roadEwMat = makeMat(0xe6e0d6, undefined, disposables, { map: roadEwTex });

  const medallionTex = createFlagstoneDynamicTexture(
    'sv_medallion_tex',
    '#5c6b73',
    '#3e4b52',
    6,
    6,
    disposables,
  );
  const medallionMat = makeMat(0xd6e0e6, undefined, disposables, { map: medallionTex });

  const rimMat = makeMat(0x6b8fad, undefined, disposables);
  const goldMat = makeMat(0xd6a842, 0x1f1405, disposables);
  const woodTex = createWoodPlankDynamicTexture(
    'sv_wood_tex',
    '#734a2d',
    '#4c2f1b',
    2,
    2,
    disposables,
  );
  const woodMat = makeMat(0xf2ebe0, undefined, disposables, { map: woodTex });
  const lacquerMat = makeMat(0xa32e24, 0x0d0303, disposables);
  const roofMat = makeMat(0x334d6b, undefined, disposables);
  const wallMat = makeMat(0xe6decf, undefined, disposables);
  const plinthMat = makeMat(0xa8a399, undefined, disposables);
  const marbleMat = makeMat(0xebedf0, undefined, disposables);
  const waterMat = makeMat(0x42ade0, 0x0f2e47, disposables, { alpha: 0.88 });
  const lanternMat = makeMat(0xff7a33, 0xff6b26, disposables, {
    emissiveIntensity: 1.5,
    toneMapped: false,
  });
  const qingyunMat = makeMat(0x52b8f5, 0x143d61, disposables);
  const chixiaoMat = makeMat(0xe0382e, 0x420d0a, disposables);
  const teleportGlowMat = makeMat(0x73d1ff, 0x4594e6, disposables, {
    emissiveIntensity: 1.45,
    toneMapped: false,
  });
  const pineLeafMat = makeMat(0x2e704d, undefined, disposables);
  const oakLeafMat = makeMat(0x478542, undefined, disposables);
  const mapleRedMat = makeMat(0xdb4233, 0x1a0505, disposables);
  const mapleAmberMat = makeMat(0xf09433, 0x140a03, disposables);
  const reedMat = makeMat(0x8fb352, undefined, disposables);
  const lilyMat = makeMat(0x3d9457, undefined, disposables);
  const rockMat = makeMat(0x8f9499, undefined, disposables);
  const peachFlowerMat = makeMat(0xf5a3bd, 0x1f0a0f, disposables);
  const petalCarpetMat = makeMat(0xf5b8cc, 0x14080a, disposables);
  const forgeEmberMat = makeMat(0xff8526, 0xf26b14, disposables, {
    emissiveIntensity: 1.6,
    toneMapped: false,
  });
  const mountainMat = makeMat(0x758a9e, undefined, disposables);
  const snowCapMat = makeMat(0xe6f0fa, 0x1f242e, disposables);

  // 1) 110m 广场 + 四向主干道
  const plaza = makeDiscMesh('sv_plaza', 110, 64, stoneMat, disposables);
  plaza.position.y = 0.03;
  plaza.receiveShadow = true;
  root.add(plaza);

  const border = makeTorusMesh('sv_plaza_ring', 220, 1.4, 64, rimMat, disposables);
  border.position.y = 0.22;
  root.add(border);

  const nsRoad = makeBoxMesh('sv_road_ns', 14, 0.05, 208, roadNsMat, disposables);
  nsRoad.position.y = 0.04;
  nsRoad.receiveShadow = true;
  root.add(nsRoad);

  const ewRoad = makeBoxMesh('sv_road_ew', 208, 0.05, 14, roadEwMat, disposables);
  ewRoad.position.y = 0.044;
  ewRoad.receiveShadow = true;
  root.add(ewRoad);

  // 2) 中央晴雪印纹广场
  const centerMedallion = makeDiscMesh('sv_center_medallion', 14, 48, medallionMat, disposables);
  centerMedallion.position.y = 0.075;
  centerMedallion.receiveShadow = true;
  root.add(centerMedallion);

  const centerGoldRing = makeTorusMesh('sv_center_gold_ring', 28, 0.45, 48, goldMat, disposables);
  centerGoldRing.position.y = 0.13;
  root.add(centerGoldRing);

  const centerInnerRing = makeTorusMesh('sv_center_inner_ring', 14, 0.35, 40, rimMat, disposables);
  centerInnerRing.position.y = 0.13;
  root.add(centerInnerRing);

  // 3) 四方重檐牌坊城门
  STARTER_VILLAGE_GATES.forEach((gp, idx) => {
    const gate = new THREE.Group();
    gate.name = `sv_gate_${idx}`;
    gate.position.set(gp.x, 0, gp.z);
    gate.rotation.y = gp.rotY;
    root.add(gate);

    const gateFallback = new THREE.Group();
    gateFallback.name = `sv_gate_${idx}_fallback`;
    gate.add(gateFallback);

    [-7.6, 7.6].forEach((offsetX, pIdx) => {
      const base = makeBoxMesh(`sv_gate_${idx}_base_${pIdx}`, 1.9, 1.0, 1.9, plinthMat, disposables);
      base.position.set(offsetX, 0.5, 0);
      gateFallback.add(base);

      const pillar = makeCylinderMesh(
        `sv_gate_${idx}_p_${pIdx}`,
        1.0,
        1.0,
        7.8,
        12,
        lacquerMat,
        disposables,
      );
      pillar.position.set(offsetX, 4.4, 0);
      gateFallback.add(pillar);

      const lantern = makeSphereMesh(`sv_gate_${idx}_l_${pIdx}`, 0.95, 10, lanternMat, disposables);
      lantern.position.set(offsetX, 6.4, 1.15);
      gateFallback.add(lantern);
    });

    const beamLower = makeBoxMesh(`sv_gate_${idx}_roof_low`, 18.6, 0.95, 3.3, roofMat, disposables);
    beamLower.position.set(0, 8.0, 0);
    gateFallback.add(beamLower);

    const plaque = createCalligraphyPlaque(
      `sv_gate_${idx}_plaque`,
      '青墨镇',
      5.4,
      1.25,
      goldMat,
      disposables,
    );
    plaque.position.set(0, 6.9, 0.36);
    gate.add(plaque);

    const beamTop = makeBoxMesh(`sv_gate_${idx}_roof_top`, 13.6, 1.0, 2.5, roofMat, disposables);
    beamTop.position.set(0, 9.2, 0);
    gateFallback.add(beamTop);

    attachOptionalSceneGlb(glbCtx, {
      assetKey: 'sv_town_gate',
      parent: gate,
      fallbackNode: gateFallback,
      targetWidth: 26,
      targetDepth: 16,
      targetHeight: 23.5,
      yawOffset: -Math.PI / 2,
      onMounted: ({ width, depth, height }) => {
        gate.remove(plaque);
        disposeObject3D(plaque, {
          disposeGeometries: true,
          disposeMaterials: true,
          disposeTextures: true,
        });
        const frontOverlay = createPlaqueTextOverlay(
          `sv_gate_${idx}_plaque_front`,
          '青墨镇',
          width * 0.21,
          height * 0.08,
          disposables,
        );
        frontOverlay.position.set(width * 0.01, height * 0.578, depth * 0.305);
        frontOverlay.rotation.x = -0.14;
        gate.add(frontOverlay);

        const backOverlay = createPlaqueTextOverlay(
          `sv_gate_${idx}_plaque_back`,
          '青墨镇',
          width * 0.21,
          height * 0.08,
          disposables,
        );
        backOverlay.position.set(-width * 0.01, height * 0.578, -depth * 0.228);
        backOverlay.rotation.y = Math.PI;
        gate.add(backOverlay);
      },
    });
  });

  // 安全区低矮青砖围墙
  const wallPts: InstancedPoint[] = [];
  const railPts: InstancedPoint[] = [];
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
  createInstancedBatch(
    'sv_perimeter_wall_proto',
    new THREE.BoxGeometry(4.4, 1.35, 0.7),
    plinthMat,
    wallPts,
    root,
    disposables,
  );
  createInstancedBatch(
    'sv_perimeter_rail_proto',
    new THREE.BoxGeometry(4.5, 0.25, 0.85),
    roofMat,
    railPts,
    root,
    disposables,
  );

  // 4) 村东清溪 + 3 座木拱桥
  const creekSegments = 48;
  const creekStartZ = -295;
  const creekEndZ = 295;
  const segStep = (creekEndZ - creekStartZ) / creekSegments;
  const creekPts: InstancedPoint[] = [];
  for (let i = 0; i < creekSegments; i++) {
    const z0 = creekStartZ + i * segStep;
    const z1 = z0 + segStep;
    const zm = (z0 + z1) * 0.5;
    const x0 = getStarterVillageCreekCenterX(z0);
    const x1 = getStarterVillageCreekCenterX(z1);
    const xm = (x0 + x1) * 0.5;
    const segLen = Math.hypot(x1 - x0, z1 - z0) + 1.2;
    creekPts.push({
      x: xm,
      y: -0.14,
      z: zm,
      scale: 1,
      scaleY: 1,
      scaleZ: segLen,
      rotY: Math.atan2(x1 - x0, z1 - z0),
    });
  }
  createInstancedBatch(
    'sv_creek_water',
    new THREE.BoxGeometry(10.6, 0.14, 1),
    waterMat,
    creekPts,
    root,
    disposables,
  );

  [-140, 0, 140].forEach((bz, idx) => {
    const cx = getStarterVillageCreekCenterX(bz);
    const bridgeRoot = new THREE.Group();
    bridgeRoot.name = `sv_bridge_${idx}`;
    bridgeRoot.position.set(cx, 0, bz);
    root.add(bridgeRoot);

    const bridgeFallback = new THREE.Group();
    bridgeFallback.name = `sv_bridge_${idx}_fallback`;
    bridgeRoot.add(bridgeFallback);

    const spanWidth = 18.4;
    const archSteps = 7;
    const plankW = spanWidth / archSteps + 0.25;
    for (let s = 0; s < archSteps; s++) {
      const t = (s + 0.5) / archSteps - 0.5;
      const px = t * spanWidth;
      const archY = 0.36 * Math.cos(t * Math.PI);
      const slopeAngle = Math.atan2(-0.36 * Math.PI * Math.sin(t * Math.PI), spanWidth);
      const deck = makeBoxMesh(`sv_bridge_${idx}_deck_${s}`, plankW, 0.32, 8.6, woodMat, disposables);
      deck.position.set(px, archY - 0.14, 0);
      deck.rotation.z = slopeAngle;
      bridgeFallback.add(deck);

      [-4.05, 4.05].forEach((rz, ri) => {
        const rail = makeBoxMesh(
          `sv_bridge_${idx}_rail_${s}_${ri}`,
          plankW,
          0.72,
          0.24,
          lacquerMat,
          disposables,
        );
        rail.position.set(px, archY + 0.38, rz);
        rail.rotation.z = slopeAngle;
        bridgeFallback.add(rail);
      });
    }

    [-8.6, 8.6].forEach((px, pi) => {
      [-4.05, 4.05].forEach((rz, ri) => {
        const post = makeCylinderMesh(
          `sv_bridge_${idx}_post_${pi}_${ri}`,
          0.42,
          0.42,
          1.35,
          10,
          lacquerMat,
          disposables,
        );
        post.position.set(px, 0.58, rz);
        bridgeFallback.add(post);

        const cap = makeSphereMesh(
          `sv_bridge_${idx}_cap_${pi}_${ri}`,
          0.48,
          8,
          lanternMat,
          disposables,
        );
        cap.position.set(px, 1.32, rz);
        bridgeFallback.add(cap);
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

  // 东清溪畔老木水车
  const wheelZ = 36;
  const wheelRoot = new THREE.Group();
  wheelRoot.name = 'sv_waterwheel_root';
  wheelRoot.position.set(getStarterVillageCreekCenterX(wheelZ) - 5.6, -0.1, wheelZ);
  root.add(wheelRoot);
  const wheelFallback = new THREE.Group();
  wheelFallback.name = 'sv_waterwheel_fallback';
  wheelRoot.add(wheelFallback);
  const wheelStand = makeBoxMesh('sv_wheel_stand', 1.4, 3.4, 0.8, woodMat, disposables);
  wheelStand.position.set(-0.9, 1.7, 0);
  wheelFallback.add(wheelStand);
  const wheelRim = makeTorusMesh('sv_wheel_rim', 4.4, 0.35, 18, woodMat, disposables);
  wheelRim.rotation.z = Math.PI / 2;
  wheelRim.position.set(0.2, 2.2, 0);
  wheelFallback.add(wheelRim);
  attachOptionalSceneGlb(glbCtx, {
    assetKey: 'prop_waterwheel',
    parent: wheelRoot,
    fallbackNode: wheelFallback,
    targetWidth: 3.2,
    targetDepth: 4.8,
    targetHeight: 4.8,
  });

  // 5) 城内核心建筑
  STARTER_VILLAGE_BUILDINGS.forEach((b) => {
    const bRoot = new THREE.Group();
    bRoot.name = `building_${b.assetKey}`;
    bRoot.position.set(b.x, 0, b.z);
    bRoot.rotation.y = Math.atan2(b.faceX - b.x, b.faceZ - b.z);
    root.add(bRoot);

    const fallback = new THREE.Group();
    fallback.name = `fallback_${b.assetKey}`;
    bRoot.add(fallback);

    const plinth = makeBoxMesh(`plinth_${b.assetKey}`, b.w + 1.8, 0.75, b.d + 1.8, plinthMat, disposables);
    plinth.position.set(0, 0.375, 0);
    fallback.add(plinth);

    if (b.isOpenPavilion) {
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const col = makeCylinderMesh(
          `col_${b.assetKey}_${i}`,
          0.44,
          0.44,
          b.h,
          10,
          lacquerMat,
          disposables,
        );
        col.position.set(Math.cos(a) * (b.w * 0.42), 0.75 + b.h / 2, Math.sin(a) * (b.d * 0.42));
        fallback.add(col);
      }

      const table = makeCylinderMesh(`table_${b.assetKey}`, 1.6, 1.6, 0.85, 16, marbleMat, disposables);
      table.position.set(0, 1.18, 0);
      fallback.add(table);

      const pavilionRoof = makeCylinderMesh(
        `roof_${b.assetKey}`,
        0.8,
        b.w * 1.32,
        3.1,
        8,
        roofMat,
        disposables,
      );
      pavilionRoof.position.set(0, 0.75 + b.h + 1.35, 0);
      fallback.add(pavilionRoof);

      const finial = makeSphereMesh(`finial_${b.assetKey}`, 0.65, 8, goldMat, disposables);
      finial.position.set(0, 0.75 + b.h + 3.0, 0);
      fallback.add(finial);
    } else {
      const body = makeBoxMesh(`body_${b.assetKey}`, b.w, b.h, b.d, wallMat, disposables);
      body.position.set(0, 0.75 + b.h / 2, 0);
      fallback.add(body);

      [-b.w / 2 + 0.35, b.w / 2 - 0.35].forEach((cx, ci) => {
        [-b.d / 2 + 0.35, b.d / 2 - 0.35].forEach((cz, ri) => {
          const col = makeCylinderMesh(
            `col_${b.assetKey}_${ci}_${ri}`,
            0.62,
            0.62,
            b.h,
            10,
            lacquerMat,
            disposables,
          );
          col.position.set(cx, 0.75 + b.h / 2, cz);
          fallback.add(col);
        });
      });

      const door = makeBoxMesh(
        `door_${b.assetKey}`,
        Math.min(4.8, b.w * 0.28),
        Math.min(4.0, b.h * 0.62),
        0.32,
        woodMat,
        disposables,
      );
      door.position.set(0, 0.75 + Math.min(4.0, b.h * 0.62) / 2, b.d / 2 + 0.12);
      fallback.add(door);

      [-2.8, 2.8].forEach((lx, li) => {
        const l = makeSphereMesh(`blantern_${b.assetKey}_${li}`, 0.82, 8, lanternMat, disposables);
        l.position.set(lx, 0.75 + b.h - 1.35, b.d / 2 + 0.65);
        fallback.add(l);
      });

      const roofSpan = Math.max(b.w, b.d);
      const roofTess = b.assetKey === 'sv_yizhan_pavilion' ? 8 : 4;
      const lowerRoof = makeCylinderMesh(
        `rl_${b.assetKey}`,
        roofSpan * 0.84,
        roofSpan * 1.34,
        2.3,
        roofTess,
        roofMat,
        disposables,
      );
      if (b.assetKey !== 'sv_yizhan_pavilion') lowerRoof.rotation.y = Math.PI / 4;
      lowerRoof.position.set(0, 0.75 + b.h + 1.05, 0);
      fallback.add(lowerRoof);

      const upperBody = makeBoxMesh(
        `ub_${b.assetKey}`,
        b.w * 0.64,
        b.isTwoStory ? 2.4 : 1.6,
        b.d * 0.64,
        wallMat,
        disposables,
      );
      upperBody.position.set(0, 0.75 + b.h + (b.isTwoStory ? 2.6 : 2.2), 0);
      fallback.add(upperBody);

      const upperRoof = makeCylinderMesh(
        `ru_${b.assetKey}`,
        1.4,
        roofSpan * 0.94,
        2.5,
        roofTess,
        roofMat,
        disposables,
      );
      if (b.assetKey !== 'sv_yizhan_pavilion') upperRoof.rotation.y = Math.PI / 4;
      upperRoof.position.set(0, 0.75 + b.h + (b.isTwoStory ? 4.4 : 3.9), 0);
      fallback.add(upperRoof);

      const finial = makeSphereMesh(`finial_${b.assetKey}`, 0.82, 8, goldMat, disposables);
      finial.position.set(0, 0.75 + b.h + (b.isTwoStory ? 5.75 : 5.25), 0);
      fallback.add(finial);

      if (b.assetKey === 'sv_moxue_hall') {
        for (let step = 0; step < 3; step++) {
          const st = makeBoxMesh(
            `moxue_step_${step}`,
            9.2 - step * 1.1,
            0.26,
            1.4,
            marbleMat,
            disposables,
          );
          st.position.set(0, 0.13 + step * 0.25, b.d / 2 + 2.6 - step * 0.9);
          fallback.add(st);
        }
      }

      if (b.isForgeWorkshop) {
        const chimney = makeBoxMesh(`chimney_${b.assetKey}`, 2.2, 9.8, 2.2, plinthMat, disposables);
        chimney.position.set(-b.w * 0.34, 4.9, -b.d * 0.24);
        fallback.add(chimney);
      }
    }

    let mountedPlaque: THREE.Group | null = null;
    if (b.label) {
      mountedPlaque = createCalligraphyPlaque(
        `plaque_${b.assetKey}`,
        b.label,
        Math.min(5.2, b.w * 0.34),
        1.15,
        goldMat,
        disposables,
      );
      mountedPlaque.position.set(0, b.isOpenPavilion ? b.h + 0.3 : 0.75 + b.h - 1.15, b.d / 2 + 0.24);
      mountedPlaque.rotation.x = -0.14;
      bRoot.add(mountedPlaque);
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
          if (mountedPlaque) {
            bRoot.remove(mountedPlaque);
            disposeObject3D(mountedPlaque, {
              disposeGeometries: true,
              disposeMaterials: true,
              disposeTextures: true,
            });
          }
          const overlay = createPlaqueTextOverlay(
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
          overlay.rotation.x = -b.builtInPlaque.tiltX;
          bRoot.add(overlay);
        } else if (mountedPlaque) {
          mountedPlaque.position.set(0, height * 0.38, depth * 0.48 + 0.35);
        }
      },
    });
  });

  // 墨雪堂前双盟旗幡
  [
    { name: 'qingyun', x: -18, z: -39, mat: qingyunMat },
    { name: 'chixiao', x: 18, z: -39, mat: chixiaoMat },
  ].forEach((bn) => {
    const bNode = new THREE.Group();
    bNode.name = `sv_banner_${bn.name}`;
    bNode.position.set(bn.x, 0, bn.z);
    root.add(bNode);

    const bFallback = new THREE.Group();
    bFallback.name = `sv_banner_${bn.name}_fb`;
    bNode.add(bFallback);

    const pole = makeCylinderMesh(`sv_bpole_${bn.name}`, 0.24, 0.24, 6.2, 8, woodMat, disposables);
    pole.position.y = 3.1;
    bFallback.add(pole);

    const cloth = makeBoxMesh(`sv_bcloth_${bn.name}`, 1.4, 3.2, 0.12, bn.mat, disposables);
    cloth.position.set(0.8, 4.3, 0);
    bFallback.add(cloth);

    attachOptionalSceneGlb(glbCtx, {
      assetKey: 'prop_faction_banner',
      parent: bNode,
      fallbackNode: bFallback,
      targetWidth: 2.2,
      targetDepth: 1.0,
      targetHeight: 6.4,
    });
  });

  // 百炼坊前 3 座锻造炉
  [-8, -2, 4].forEach((fz, idx) => {
    const fRoot = new THREE.Group();
    fRoot.name = `sv_furnace_root_${idx}`;
    fRoot.position.set(-44, 0, fz);
    root.add(fRoot);

    const fFallback = new THREE.Group();
    fFallback.name = `sv_furnace_fb_${idx}`;
    fRoot.add(fFallback);

    const furnace = makeCylinderMesh(`sv_furnace_${idx}`, 2.3, 2.3, 2.5, 14, plinthMat, disposables);
    furnace.position.y = 1.25;
    fFallback.add(furnace);

    const ember = makeSphereMesh(`sv_ember_${idx}`, 1.15, 10, forgeEmberMat, disposables);
    ember.position.y = 2.4;
    fFallback.add(ember);

    attachOptionalSceneGlb(glbCtx, {
      assetKey: 'sv_forge_furnace',
      parent: fRoot,
      fallbackNode: fFallback,
      targetWidth: 2.6,
      targetDepth: 2.6,
      targetHeight: 3.2,
    });
  });
  const forgeLight = new THREE.PointLight(0xff8c33, 4.5, 24);
  forgeLight.name = 'sv_forge_light';
  forgeLight.position.set(-44, 4.2, -2);
  root.add(forgeLight);
  disposables.push(forgeLight);

  // 聚宝斋两翼木质摆摊长廊
  [-15, 11].forEach((sz, idx) => {
    const stallRoot = new THREE.Group();
    stallRoot.name = `sv_market_stall_${idx}`;
    stallRoot.position.set(45, 0, sz);
    stallRoot.rotation.y = -Math.PI / 2;
    root.add(stallRoot);

    const stallFb = new THREE.Group();
    stallFb.name = `sv_market_stall_fb_${idx}`;
    stallRoot.add(stallFb);

    [-1.8, 1.8].forEach((sx, si) => {
      [-1.1, 1.1].forEach((sd, di) => {
        const post = makeCylinderMesh(
          `sv_stall_p_${idx}_${si}_${di}`,
          0.22,
          0.22,
          2.8,
          8,
          woodMat,
          disposables,
        );
        post.position.set(sx, 1.4, sd);
        stallFb.add(post);
      });
    });
    const counter = makeBoxMesh(`sv_stall_cnt_${idx}`, 3.4, 0.9, 1.2, woodMat, disposables);
    counter.position.set(0, 0.45, 0);
    stallFb.add(counter);

    const awning = makeCylinderMesh(`sv_stall_roof_${idx}`, 0.4, 4.8, 1.1, 4, lacquerMat, disposables);
    awning.rotation.y = Math.PI / 4;
    awning.position.set(0, 3.2, 0);
    stallFb.add(awning);

    attachOptionalSceneGlb(glbCtx, {
      assetKey: 'sv_market_stall',
      parent: stallRoot,
      fallbackNode: stallFb,
      targetWidth: 4.4,
      targetDepth: 3.0,
      targetHeight: 3.8,
    });
  });

  // 霓裳染坊晾布架
  const dyeRackRoot = new THREE.Group();
  dyeRackRoot.name = 'sv_dye_rack_root';
  dyeRackRoot.position.set(-37, 0, -29);
  dyeRackRoot.rotation.y = Math.PI * 0.22;
  root.add(dyeRackRoot);

  const dyeRackFb = new THREE.Group();
  dyeRackFb.name = 'sv_dye_rack_fb';
  dyeRackRoot.add(dyeRackFb);

  [-2.2, 2.2].forEach((rx, ri) => {
    const post = makeCylinderMesh(`sv_dye_post_${ri}`, 0.18, 0.18, 3.6, 8, woodMat, disposables);
    post.position.set(rx, 1.8, 0);
    dyeRackFb.add(post);
  });
  const dyeBar = makeCylinderMesh('sv_dye_bar', 0.14, 0.14, 4.8, 8, woodMat, disposables);
  dyeBar.rotation.z = Math.PI / 2;
  dyeBar.position.set(0, 3.4, 0);
  dyeRackFb.add(dyeBar);
  [qingyunMat, chixiaoMat, marbleMat, goldMat].forEach((silkMat, si) => {
    const silk = makeBoxMesh(`sv_dye_silk_${si}`, 0.85, 2.3, 0.08, silkMat, disposables);
    silk.position.set(-1.5 + si * 1.0, 2.2, 0);
    dyeRackFb.add(silk);
  });
  attachOptionalSceneGlb(glbCtx, {
    assetKey: 'sv_dye_rack',
    parent: dyeRackRoot,
    fallbackNode: dyeRackFb,
    targetWidth: 5.0,
    targetDepth: 1.8,
    targetHeight: 3.8,
  });

  // 东北江湖驿站发光八卦传送阵
  const teleportRingOuter = makeTorusMesh(
    'sv_teleport_ring_outer',
    8.0,
    0.32,
    8,
    teleportGlowMat,
    disposables,
  );
  teleportRingOuter.position.set(32, 0.14, -26);
  root.add(teleportRingOuter);

  const teleportDisc = makeDiscMesh('sv_teleport_disc', 3.6, 8, medallionMat, disposables);
  teleportDisc.position.set(32, 0.06, -26);
  root.add(teleportDisc);

  const starterNpcs = Object.values(WORLD_NPCS).filter((n) => n.mapId === 'starter_village');
  const isClearOfTownFeatures = (x: number, z: number, minNpcDist = 6.5): boolean => {
    if (Math.hypot(x, z) < 20 || Math.hypot(x, z) > 96) return false;
    if (Math.abs(x) < 11.5 || Math.abs(z) < 11.5) return false;
    if (Math.hypot(x - 32, z + 26) < 6.5) return false;
    if (Math.hypot(x + 44, z + 2) < 9.0) return false;
    if (Math.hypot(x - 45, z + 15) < 4.5 || Math.hypot(x - 45, z - 11) < 4.5) return false;
    for (const n of starterNpcs) {
      if (Math.hypot(x - n.x, z - n.z) < minNpcDist) return false;
    }
    for (const b of STARTER_VILLAGE_BUILDINGS) {
      const bound = Math.max(b.w, b.d) * 0.5 + 4.5;
      if (Math.abs(x - b.x) < bound && Math.abs(z - b.z) < bound) return false;
    }
    return true;
  };

  // 6) 镇内与城外桃花树 + 官道石宫灯
  const peachTrunkPts: InstancedPoint[] = [];
  const peachCrownPts: InstancedPoint[] = [];
  const candidatePeachCoords: Array<[number, number, number]> = [
    [-22, -22, 1.05],
    [22, -22, 1.08],
    [-22, 22, 1.0],
    [22, 22, 1.06],
    [-24, 56, 1.1],
    [-20, 32, 0.96],
    [24, 58, 1.08],
    [56, 36, 1.04],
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

  const postPts: InstancedPoint[] = [];
  const glowPts: InstancedPoint[] = [];
  const capPts: InstancedPoint[] = [];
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
  createInstancedBatch(
    'sv_lantern_post_proto',
    new THREE.CylinderGeometry(0.21, 0.21, 2.5, 8),
    plinthMat,
    postPts,
    root,
    disposables,
  );
  createInstancedBatch(
    'sv_lantern_glow_proto',
    new THREE.BoxGeometry(0.65, 0.72, 0.65),
    lanternMat,
    glowPts,
    root,
    disposables,
  );
  createInstancedBatch(
    'sv_lantern_cap_proto',
    new THREE.CylinderGeometry(0.075, 0.525, 0.48, 4),
    roofMat,
    capPts,
    root,
    disposables,
  );

  // 7) 北眺映雪群峰
  const mountainPeaks = [
    { x: -230, z: -365, h: 98, d: 135 },
    { x: -115, z: -380, h: 124, d: 150 },
    { x: 0, z: -395, h: 148, d: 168 },
    { x: 118, z: -378, h: 120, d: 145 },
    { x: 232, z: -362, h: 94, d: 130 },
  ];
  mountainPeaks.forEach((pk, idx) => {
    const body = makeCylinderMesh(`sv_peak_${idx}`, 6, pk.d, pk.h, 7, mountainMat, disposables);
    body.position.set(pk.x, pk.h * 0.42, pk.z);
    root.add(body);

    const cap = makeCylinderMesh(
      `sv_peak_snow_${idx}`,
      2.5,
      pk.d * 0.42,
      pk.h * 0.42,
      7,
      snowCapMat,
      disposables,
    );
    cap.position.set(pk.x, pk.h * 0.72, pk.z);
    root.add(cap);
  });

  // 8) 城外六大差异化微地貌生态 Props
  const isClearOuterProp = (x: number, z: number): boolean => {
    if (Math.hypot(x, z) < 116) return false;
    if (Math.abs(x) < 11.5 || Math.abs(z) < 11.5) return false;
    if (Math.abs(x - getStarterVillageCreekCenterX(z)) < 10.5) return false;
    return true;
  };

  const petalPts: InstancedPoint[] = [];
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
  createInstancedBatch(
    'sv_peach_trunk_proto',
    new THREE.CylinderGeometry(0.23, 0.34, 3.0, 8),
    woodMat,
    peachTrunkPts,
    root,
    disposables,
  );
  createInstancedBatch(
    'sv_peach_crown_proto',
    new THREE.SphereGeometry(2.2, 10, 6),
    peachFlowerMat,
    peachCrownPts,
    root,
    disposables,
  );
  const petalGeo = new THREE.CircleGeometry(2.2, 7);
  petalGeo.rotateX(-Math.PI / 2);
  createInstancedBatch('sv_petal_proto', petalGeo, petalCarpetMat, petalPts, root, disposables);

  // 8b. 湿地芦苇与睡莲
  const reedPts: InstancedPoint[] = [];
  const lilyPts: InstancedPoint[] = [];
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
  pushWetlandCluster(0, 152, 22, 101);
  pushWetlandCluster(168, 0, 18, 202);
  pushWetlandCluster(-162, 0, 18, 303);

  for (let z = -250; z <= 250; z += 36) {
    if (Math.abs(z) < 18 || Math.abs(Math.abs(z) - 140) < 18) continue;
    const cx = getStarterVillageCreekCenterX(z);
    lilyPts.push({ x: cx + (z % 72 === 0 ? 2.2 : -2.2), y: -0.04, z, scale: 0.9 });
    reedPts.push({ x: cx - 6.2, y: 0.75, z: z + 5, scale: 1.05 });
    reedPts.push({ x: cx + 6.2, y: 0.75, z: z - 5, scale: 0.95 });
  }
  createInstancedBatch(
    'sv_reed_proto',
    new THREE.CylinderGeometry(0.04, 0.12, 2.2, 5),
    reedMat,
    reedPts,
    root,
    disposables,
  );
  const lilyGeo = new THREE.CircleGeometry(0.85, 8);
  lilyGeo.rotateX(-Math.PI / 2);
  createInstancedBatch('sv_lily_proto', lilyGeo, lilyMat, lilyPts, root, disposables);

  // 8c. 北郊红枫坡
  const mapleTrunkPts: InstancedPoint[] = [];
  const mapleRedPts: InstancedPoint[] = [];
  const mapleAmberPts: InstancedPoint[] = [];
  [
    { xMin: -82, xMax: 82, zMin: -202, zMax: -132, count: 22, seed: 404 },
    { xMin: 148, xMax: 236, zMin: -172, zMax: -30, count: 22, seed: 505 },
  ].forEach((rg) => {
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
  createInstancedBatch(
    'sv_maple_trunk_proto',
    new THREE.CylinderGeometry(0.24, 0.36, 3.1, 8),
    woodMat,
    mapleTrunkPts,
    root,
    disposables,
  );
  createInstancedBatch(
    'sv_maple_red_proto',
    new THREE.SphereGeometry(2.25, 10, 6),
    mapleRedMat,
    mapleRedPts,
    root,
    disposables,
  );
  createInstancedBatch(
    'sv_maple_amber_proto',
    new THREE.SphereGeometry(2.1, 10, 6),
    mapleAmberMat,
    mapleAmberPts,
    root,
    disposables,
  );

  // 8d. 西南橡木坡
  const oakTrunkPts: InstancedPoint[] = [];
  const oakCrownPts: InstancedPoint[] = [];
  [
    { xMin: -222, xMax: -126, zMin: 112, zMax: 222, count: 18, seed: 606 },
    { xMin: 148, xMax: 242, zMin: 36, zMax: 182, count: 18, seed: 707 },
  ].forEach((rg) => {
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
  createInstancedBatch(
    'sv_oak_trunk_proto',
    new THREE.CylinderGeometry(0.34, 0.48, 3.4, 8),
    woodMat,
    oakTrunkPts,
    root,
    disposables,
  );
  createInstancedBatch(
    'sv_oak_crown_proto',
    new THREE.SphereGeometry(2.7, 10, 6),
    oakLeafMat,
    oakCrownPts,
    root,
    disposables,
  );

  // 8e. 苍松林
  const pineTrunkPts: InstancedPoint[] = [];
  const pineCrownPts: InstancedPoint[] = [];
  [
    { xMin: -288, xMax: -185, zMin: -115, zMax: 95, count: 28, seed: 808 },
    { xMin: -125, xMax: 105, zMin: -288, zMax: -215, count: 28, seed: 909 },
  ].forEach((rg) => {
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
  createInstancedBatch(
    'sv_pine_trunk_proto',
    new THREE.CylinderGeometry(0.36, 0.36, 3.4, 8),
    woodMat,
    pineTrunkPts,
    root,
    disposables,
  );
  createInstancedBatch(
    'sv_pine_crown_proto',
    new THREE.CylinderGeometry(0.125, 1.95, 6.0, 6),
    pineLeafMat,
    pineCrownPts,
    root,
    disposables,
  );

  // 8f. 层叠岩石簇
  const boulderPts: InstancedPoint[] = [];
  [
    { xMin: -284, xMax: -165, zMin: -284, zMax: -165, count: 24, seed: 1010, minScale: 1.0 },
    { xMin: 175, xMax: 286, zMin: -286, zMax: -182, count: 24, seed: 1111, minScale: 1.0 },
    { xMin: -220, xMax: -130, zMin: 115, zMax: 220, count: 10, seed: 1212, minScale: 0.65 },
  ].forEach((rg) => {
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
  createInstancedBatch(
    'sv_boulder_proto',
    new THREE.IcosahedronGeometry(1.5, 0),
    rockMat,
    boulderPts,
    root,
    disposables,
  );
}

function buildFieldParadigmA(
  mapId: MapId,
  root: THREE.Group,
  disposables: Array<{ dispose: () => void }>,
): void {
  const cfg = WORLD_MAPS[mapId];
  const accent = new THREE.Color(cfg.theme.accentHex);
  const foliage = new THREE.Color(cfg.theme.foliageHex);
  const stoneTex = createFlagstoneDynamicTexture(
    `${mapId}_stone_tex`,
    '#878c8f',
    '#575c5f',
    10,
    10,
    disposables,
  );
  const stoneMat = makeMat(0xd6d9d6, undefined, disposables, { map: stoneTex });
  const roadMat = makeMat(accent.clone().multiplyScalar(0.85), undefined, disposables);
  const woodTex = createWoodPlankDynamicTexture(
    `${mapId}_wood_tex`,
    '#6b4c30',
    '#45301d',
    2,
    2,
    disposables,
  );
  const woodMat = makeMat(0xebe0d6, undefined, disposables, { map: woodTex });
  const foliageMat = makeMat(
    foliage,
    mapId === 'taoxi_road' ? 0x240a12 : undefined,
    disposables,
  );
  const bannerMat = makeMat(accent, accent.clone().multiplyScalar(0.22), disposables);

  const safeDisc = makeDiscMesh(`${mapId}_safe_disc`, cfg.safeZone.radius, 48, stoneMat, disposables);
  safeDisc.position.set(cfg.safeZone.x, 0.02, cfg.safeZone.z);
  root.add(safeDisc);

  const safeRing = makeTorusMesh(
    `${mapId}_safe_ring`,
    cfg.safeZone.radius * 2,
    0.75,
    48,
    bannerMat,
    disposables,
  );
  safeRing.position.set(cfg.safeZone.x, 0.18, cfg.safeZone.z);
  root.add(safeRing);

  const span = cfg.halfExtent * 1.88;
  const ewRoad = makeBoxMesh(`${mapId}_road_ew`, span, 0.05, 10, roadMat, disposables);
  ewRoad.position.y = 0.04;
  root.add(ewRoad);

  const nsRoad = makeBoxMesh(`${mapId}_road_ns`, 10, 0.05, span, roadMat, disposables);
  nsRoad.position.y = 0.044;
  root.add(nsRoad);

  if (cfg.theme.waterHex && (mapId === 'herb_marsh' || mapId === 'taoxi_road')) {
    const wc = new THREE.Color(cfg.theme.waterHex);
    const waterMat = makeMat(wc, wc.clone().multiplyScalar(0.18), disposables);
    const lake = makeDiscMesh(`${mapId}_lake`, 26, 32, waterMat, disposables);
    lake.position.set(115, 0.02, -105);
    root.add(lake);
  }

  [
    { x: -135, z: -135 },
    { x: 135, z: -135 },
    { x: -135, z: 135 },
    { x: 135, z: 135 },
  ].forEach((fort, idx) => {
    const fy = getTerrainHeight(mapId, fort.x, fort.z);
    const palisade = makeBoxMesh(`${mapId}_fort_${idx}`, 28, 4.0, 2.0, woodMat, disposables);
    palisade.position.set(fort.x, fy + 2.0, fort.z);
    root.add(palisade);

    const flag = makeBoxMesh(`${mapId}_flag_${idx}`, 1.8, 3.4, 0.25, bannerMat, disposables);
    flag.position.set(fort.x, fy + 5.8, fort.z);
    root.add(flag);
  });

  const isBamboo = mapId === 'bamboo_mist';
  const trunkGeo = new THREE.CylinderGeometry(
    isBamboo ? 0.19 : 0.325,
    isBamboo ? 0.19 : 0.325,
    isBamboo ? 5.8 : 3.1,
    8,
  );
  const crownGeo = isBamboo
    ? new THREE.CylinderGeometry(0.2, 1.1, 2.4, 5)
    : mapId === 'cuisong_forest'
      ? new THREE.CylinderGeometry(0.1, 1.9, 5.4, 6)
      : new THREE.SphereGeometry(2.05, 10, 6);

  const trunkPts: InstancedPoint[] = [];
  const crownPts: InstancedPoint[] = [];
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
  createInstancedBatch(
    `${mapId}_trunk_proto`,
    trunkGeo,
    isBamboo ? foliageMat : woodMat,
    trunkPts,
    root,
    disposables,
  );
  createInstancedBatch(`${mapId}_crown_proto`, crownGeo, foliageMat, crownPts, root, disposables);
}

function buildFieldParadigmB(
  mapId: MapId,
  root: THREE.Group,
  disposables: Array<{ dispose: () => void }>,
): void {
  const cfg = WORLD_MAPS[mapId];
  const accent = new THREE.Color(cfg.theme.accentHex);
  const foliage = new THREE.Color(cfg.theme.foliageHex);
  const stoneTex = createFlagstoneDynamicTexture(
    `${mapId}_stone_tex`,
    '#8b8782',
    '#595550',
    10,
    10,
    disposables,
  );
  const stoneMat = makeMat(0xdbd6d1, undefined, disposables, { map: stoneTex });
  const roadMat = makeMat(accent.clone().multiplyScalar(0.85), undefined, disposables);
  const woodTex = createWoodPlankDynamicTexture(
    `${mapId}_wood_tex`,
    '#734a2e',
    '#4a2e1b',
    2,
    2,
    disposables,
  );
  const woodMat = makeMat(0xebe0d6, undefined, disposables, { map: woodTex });
  const foliageMat = makeMat(foliage, undefined, disposables);
  const highlightMat = makeMat(accent, accent.clone().multiplyScalar(0.22), disposables);

  const campDisc = makeDiscMesh(`${mapId}_camp_disc`, cfg.safeZone.radius, 48, stoneMat, disposables);
  campDisc.position.set(cfg.safeZone.x, 0.02, cfg.safeZone.z);
  root.add(campDisc);

  const campRing = makeTorusMesh(
    `${mapId}_camp_ring`,
    cfg.safeZone.radius * 2,
    0.75,
    48,
    highlightMat,
    disposables,
  );
  campRing.position.set(cfg.safeZone.x, 0.18, cfg.safeZone.z);
  root.add(campRing);

  const mainRoad = makeBoxMesh(`${mapId}_main_road`, 12, 0.06, 395, roadMat, disposables);
  mainRoad.position.set(0, 0.04, 18);
  root.add(mainRoad);

  const midCross = makeBoxMesh(`${mapId}_mid_cross`, 340, 0.05, 10, roadMat, disposables);
  midCross.position.set(0, 0.044, 5);
  root.add(midCross);

  const northLink = makeBoxMesh(`${mapId}_north_link`, 320, 0.05, 10, roadMat, disposables);
  northLink.position.set(0, 0.044, -195);
  root.add(northLink);

  if (mapId === 'waterfall_plank' && cfg.theme.waterHex) {
    const wc = new THREE.Color(cfg.theme.waterHex);
    const waterMat = makeMat(wc, wc.clone().multiplyScalar(0.32), disposables);
    const pool = makeDiscMesh(`${mapId}_pool`, 34, 32, waterMat, disposables);
    pool.position.set(0, 0.03, -210);
    root.add(pool);
  }

  [-155, 155].forEach((bx, idx) => {
    const by = getTerrainHeight(mapId, bx, -195);
    const arena = makeDiscMesh(`${mapId}_arena_${idx}`, 26, 40, stoneMat, disposables);
    arena.position.set(bx, by + 0.03, -195);
    root.add(arena);

    const arenaRing = makeTorusMesh(
      `${mapId}_arena_ring_${idx}`,
      52,
      0.85,
      40,
      highlightMat,
      disposables,
    );
    arenaRing.position.set(bx, by + 0.2, -195);
    root.add(arenaRing);

    const beacon = makeCylinderMesh(
      `${mapId}_beacon_${idx}`,
      1.6,
      1.6,
      7.5,
      10,
      highlightMat,
      disposables,
    );
    beacon.position.set(bx, by + 3.8, -222);
    root.add(beacon);
  });

  const trunkPts: InstancedPoint[] = [];
  const crownPts: InstancedPoint[] = [];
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
  createInstancedBatch(
    `${mapId}_b_trunk`,
    new THREE.CylinderGeometry(0.35, 0.35, 3.2, 8),
    woodMat,
    trunkPts,
    root,
    disposables,
  );
  createInstancedBatch(
    `${mapId}_b_crown`,
    new THREE.SphereGeometry(2.15, 10, 6),
    foliageMat,
    crownPts,
    root,
    disposables,
  );
}

function buildMountainSummitParadigmC(
  mapId: MapId,
  root: THREE.Group,
  disposables: Array<{ dispose: () => void }>,
): void {
  const cfg = WORLD_MAPS[mapId];
  const stoneTex = createFlagstoneDynamicTexture(
    'ss_stone_tex',
    '#9bb0c4',
    '#63788c',
    10,
    10,
    disposables,
  );
  const stoneMat = makeMat(0xdbe6f0, undefined, disposables, { map: stoneTex });
  const rimMat = makeMat(cfg.theme.accentHex, 0x142640, disposables);
  const snowPineMat = makeMat(cfg.theme.foliageHex, undefined, disposables);
  const woodTex = createWoodPlankDynamicTexture(
    'ss_wood_tex',
    '#614d40',
    '#3d2f27',
    2,
    2,
    disposables,
  );
  const woodMat = makeMat(0xe6dbd1, undefined, disposables, { map: woodTex });

  const campDisc = makeDiscMesh('ss_camp_disc', cfg.safeZone.radius, 48, stoneMat, disposables);
  campDisc.position.set(cfg.safeZone.x, 0.02, cfg.safeZone.z);
  root.add(campDisc);

  const campRing = makeTorusMesh(
    'ss_camp_ring',
    cfg.safeZone.radius * 2,
    0.75,
    48,
    rimMat,
    disposables,
  );
  campRing.position.set(cfg.safeZone.x, 0.18, cfg.safeZone.z);
  root.add(campRing);

  const stepPts: InstancedPoint[] = [];
  const pillarPts: InstancedPoint[] = [];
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
  createInstancedBatch(
    'ss_step_proto',
    new THREE.BoxGeometry(12, 0.45, 8),
    stoneMat,
    stepPts,
    root,
    disposables,
  );
  createInstancedBatch(
    'ss_pillar_proto',
    new THREE.CylinderGeometry(0.45, 0.45, 5.0, 10),
    rimMat,
    pillarPts,
    root,
    disposables,
  );

  [-155, 155].forEach((ax, idx) => {
    const ay = getTerrainHeight(mapId, ax, -195);
    const dais = makeDiscMesh(`ss_dais_${idx}`, 29, 44, stoneMat, disposables);
    dais.position.set(ax, ay + 0.04, -195);
    root.add(dais);

    const ring = makeTorusMesh(`ss_ring_${idx}`, 58, 1.0, 48, rimMat, disposables);
    ring.position.set(ax, ay + 0.24, -195);
    root.add(ring);
  });

  const tPts: InstancedPoint[] = [];
  const cPts: InstancedPoint[] = [];
  for (let i = 0; i < 84; i++) {
    const x = -210 + ((i * 53) % 420);
    const z = -150 + ((i * 37) % 290);
    if (Math.hypot(x - cfg.safeZone.x, z - cfg.safeZone.z) < 42) continue;
    if (Math.abs(Math.abs(x) - 115) < 16) continue;
    const y = getTerrainHeight(mapId, x, z);
    tPts.push({ x, y: y + 1.5, z });
    cPts.push({ x, y: y + 4.8, z });
  }
  createInstancedBatch(
    'ss_pine_t',
    new THREE.CylinderGeometry(0.325, 0.325, 3.0, 8),
    woodMat,
    tPts,
    root,
    disposables,
  );
  createInstancedBatch(
    'ss_pine_c',
    new THREE.CylinderGeometry(0.1, 1.7, 5.0, 6),
    snowPineMat,
    cPts,
    root,
    disposables,
  );
}

function buildParagonRealmProps(
  mapId: MapId,
  root: THREE.Group,
  disposables: Array<{ dispose: () => void }>,
): void {
  const cfg = WORLD_MAPS[mapId];
  const crystalCol = new THREE.Color(cfg.theme.accentHex);
  const crystalMat = makeMat(crystalCol, crystalCol.clone().multiplyScalar(0.35), disposables, {
    emissiveIntensity: 1.35,
    toneMapped: false,
  });
  const marbleTex = createFlagstoneDynamicTexture(
    'pr_marble_tex',
    '#a3c0d9',
    '#668bad',
    10,
    10,
    disposables,
  );
  const marbleMat = makeMat(0xdbeaf7, undefined, disposables, { map: marbleTex });

  const safeDisc = makeDiscMesh('pr_safe_disc', cfg.safeZone.radius, 48, marbleMat, disposables);
  safeDisc.position.y = 0.02;
  root.add(safeDisc);

  const northY = getTerrainHeight(mapId, 0, -88);
  const altar = makeDiscMesh('pr_north_altar', 32, 48, marbleMat, disposables);
  altar.position.set(0, northY + 0.03, -88);
  root.add(altar);

  const altarRing = makeTorusMesh('pr_altar_ring', 64, 1.1, 48, crystalMat, disposables);
  altarRing.position.set(0, northY + 0.22, -88);
  root.add(altarRing);

  const spirePts: InstancedPoint[] = [];
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const r = i % 2 === 0 ? 116 : 62;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (Math.hypot(x, z) < 34) continue;
    const y = getTerrainHeight(mapId, x, z);
    spirePts.push({ x, y: y + 3.8, z, scale: i % 2 === 0 ? 1.25 : 0.9 });
  }
  createInstancedBatch(
    'pr_spire_proto',
    new THREE.CylinderGeometry(0.15, 1.2, 8.5, 6),
    crystalMat,
    spirePts,
    root,
    disposables,
  );
}
