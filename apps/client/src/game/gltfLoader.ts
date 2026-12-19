import * as THREE from 'three';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

const gltfCache = new Map<string, GLTF | null>();
const pendingLoads = new Map<string, Promise<GLTF | null>>();

let sharedLoaderPromise: Promise<GLTFLoader> | null = null;

async function getSharedGltfLoader(): Promise<GLTFLoader> {
  if (!sharedLoaderPromise) {
    sharedLoaderPromise = MeshoptDecoder.ready.then(() => {
      const loader = new GLTFLoader();
      loader.setMeshoptDecoder(MeshoptDecoder);
      const dracoLoader = new DRACOLoader();
      dracoLoader.setDecoderPath('./draco/');
      loader.setDRACOLoader(dracoLoader);
      return loader;
    });
  }
  return sharedLoaderPromise;
}

export async function loadGltfCached(url: string): Promise<GLTF | null> {
  if (gltfCache.has(url)) {
    return gltfCache.get(url) ?? null;
  }
  const inflight = pendingLoads.get(url);
  if (inflight) return inflight;

  const task = getSharedGltfLoader()
    .then((loader) => loader.loadAsync(url))
    .then((gltf) => {
      stripDegenerateTangents(gltf.scene);
      stripHorizontalRootMotionFromClips(gltf.scene, gltf.animations);
      gltfCache.set(url, gltf);
      return gltf;
    })
    .catch((err) => {
      console.warn(`[gltfLoader] Failed to load GLTF (${url}):`, err);
      gltfCache.set(url, null);
      return null;
    })
    .finally(() => {
      pendingLoads.delete(url);
    });

  pendingLoads.set(url, task);
  return task;
}

export function cloneGltfScene(gltf: GLTF, skinned: boolean): THREE.Object3D {
  return skinned ? SkeletonUtils.clone(gltf.scene) : gltf.scene.clone(true);
}

/**
 * 剥离全 0 或非 4 分量异常 TANGENT 顶点属性，避免 PBR 法线贴图切线空间失效导致发黑。
 */
export function stripDegenerateTangents(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const tangent = mesh.geometry.getAttribute('tangent');
    if (!tangent) return;
    const pos = mesh.geometry.getAttribute('position');
    const arr = tangent.array as ArrayLike<number>;
    if (
      tangent.itemSize !== 4 ||
      !pos ||
      tangent.count !== pos.count ||
      arr.length === 0
    ) {
      mesh.geometry.deleteAttribute('tangent');
      return;
    }
    const step = Math.max(1, Math.floor(arr.length / 600));
    let maxAbs = 0;
    for (let i = 0; i < arr.length; i += step) {
      const abs = Math.abs(arr[i]);
      if (abs > maxAbs) maxAbs = abs;
    }
    if (maxAbs <= 1e-4) {
      mesh.geometry.deleteAttribute('tangent');
    }
  });
}

/**
 * 清理嵌入式动画中 BoneRoot 骨架空间下 Hip 的水平 X/Z 根位移，保留 Y 轴自然起伏。
 */
export function stripHorizontalRootMotionFromClips(
  root: THREE.Object3D,
  clips: THREE.AnimationClip[],
): void {
  if (!clips || clips.length === 0) return;
  const boneRoot = root.getObjectByName('BoneRoot');
  const hip = root.getObjectByName('Hip');
  if (!boneRoot || !hip) return;

  const qRoot = boneRoot.quaternion.clone();
  const qRootInv = qRoot.clone().invert();
  const hipBindLocal = hip.position.clone();
  const keyVec = new THREE.Vector3();
  const deltaLocal = new THREE.Vector3();
  const deltaArmature = new THREE.Vector3();
  const restoredLocal = new THREE.Vector3();

  for (const clip of clips) {
    for (const track of clip.tracks) {
      if (track.name !== 'Hip.position' || track.values.length < 3) continue;
      for (let i = 0; i < track.values.length; i += 3) {
        keyVec.set(track.values[i], track.values[i + 1], track.values[i + 2]);
        deltaLocal.copy(keyVec).sub(hipBindLocal);
        deltaArmature.copy(deltaLocal).applyQuaternion(qRoot);
        deltaArmature.x = 0;
        deltaArmature.z = 0;
        restoredLocal.copy(deltaArmature).applyQuaternion(qRootInv).add(hipBindLocal);
        track.values[i] = restoredLocal.x;
        track.values[i + 1] = restoredLocal.y;
        track.values[i + 2] = restoredLocal.z;
      }
    }
  }
}

export function disposeObject3D(
  root: THREE.Object3D | null | undefined,
  options?: {
    disposeGeometries?: boolean;
    disposeMaterials?: boolean;
    disposeTextures?: boolean;
  },
): void {
  if (!root) return;
  const disposeGeometries = options?.disposeGeometries ?? false;
  const disposeMaterials = options?.disposeMaterials ?? false;
  const disposeTextures = options?.disposeTextures ?? false;

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (disposeGeometries && mesh.geometry) {
      mesh.geometry.dispose();
    }
    if (disposeMaterials && mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        if (disposeTextures) {
          for (const val of Object.values(mat)) {
            if (val && typeof val === 'object' && 'isTexture' in val && (val as THREE.Texture).isTexture) {
              (val as THREE.Texture).dispose();
            }
          }
        }
        mat.dispose();
      }
    }
  });
}
