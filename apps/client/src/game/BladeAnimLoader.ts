import * as THREE from 'three';
import {
  SECT_SLASH_ANIM_MANIFEST,
  SHARED_ANIM_MANIFEST,
  type SharedBaseAnimName,
} from '@inksnow/shared';

export type BladeClipName = 'slash_01' | 'slash_02' | 'slash_03';

export interface RawClipTrack {
  name: string;
  times: number[];
  values: number[];
  type: 'quaternion' | 'vector';
}

export interface RawAnimationClip {
  name: string;
  duration: number;
  tracks: RawClipTrack[];
}

let cachedClipsPromise: Promise<Record<BladeClipName, RawAnimationClip | null>> | null = null;
let cachedSharedClipsPromise: Promise<Partial<Record<SharedBaseAnimName, RawAnimationClip>>> | null =
  null;

async function fetchJsonSafe(url: string | undefined): Promise<RawAnimationClip | null> {
  if (!url) return null;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return (await res.json()) as RawAnimationClip;
  } catch {
    return null;
  }
}

export function loadBladeSlashClips(): Promise<Record<BladeClipName, RawAnimationClip | null>> {
  if (!cachedClipsPromise) {
    const bladeUrls = SECT_SLASH_ANIM_MANIFEST.blade;
    cachedClipsPromise = Promise.all([
      fetchJsonSafe(bladeUrls?.slash_01),
      fetchJsonSafe(bladeUrls?.slash_02),
      fetchJsonSafe(bladeUrls?.slash_03),
    ]).then(([s1, s2, s3]) => ({
      slash_01: s1,
      slash_02: s2,
      slash_03: s3,
    }));
  }
  return cachedClipsPromise;
}

export function loadSharedBaseClips(): Promise<
  Partial<Record<SharedBaseAnimName, RawAnimationClip>>
> {
  if (!cachedSharedClipsPromise) {
    const entries = Object.entries(SHARED_ANIM_MANIFEST) as [SharedBaseAnimName, string][];
    cachedSharedClipsPromise = Promise.all(
      entries.map(async ([key, url]) => [key, await fetchJsonSafe(url)] as const),
    ).then((pairs) => {
      const result: Partial<Record<SharedBaseAnimName, RawAnimationClip>> = {};
      for (const [key, clip] of pairs) {
        if (clip) result[key] = clip;
      }
      return result;
    });
  }
  return cachedSharedClipsPromise;
}

function collectNodeNameMap(root: THREE.Object3D): Map<string, string> {
  const map = new Map<string, string>();
  root.traverse((obj) => {
    if (!obj.name) return;
    const bare = obj.name.replace(/:/g, '');
    map.set(obj.name, obj.name);
    if (!map.has(bare)) {
      map.set(bare, obj.name);
    }
  });
  return map;
}

export function buildClipFromRaw(
  raw: RawAnimationClip,
  root: THREE.Object3D,
  clipName = raw.name,
): THREE.AnimationClip | null {
  if (!Array.isArray(raw.tracks)) return null;
  const nodeNameMap = collectNodeNameMap(root);
  const tracks: THREE.KeyframeTrack[] = [];

  for (const track of raw.tracks) {
    const dotIdx = track.name.lastIndexOf('.');
    if (dotIdx === -1) continue;
    const rawBone = track.name.slice(0, dotIdx);
    const prop = track.name.slice(dotIdx + 1);
    const matchedName = nodeNameMap.get(rawBone) ?? nodeNameMap.get(rawBone.replace(/:/g, ''));
    if (!matchedName || track.times.length === 0) continue;

    if (prop === 'quaternion' && track.type === 'quaternion') {
      tracks.push(
        new THREE.QuaternionKeyframeTrack(
          `${matchedName}.quaternion`,
          track.times,
          track.values,
        ),
      );
    } else if (prop === 'position' && track.type === 'vector') {
      tracks.push(
        new THREE.VectorKeyframeTrack(
          `${matchedName}.position`,
          track.times,
          track.values,
        ),
      );
    }
  }

  if (tracks.length === 0) return null;
  return new THREE.AnimationClip(clipName, raw.duration, tracks);
}

export function buildBladeSlashClips(
  root: THREE.Object3D,
  clips: Record<BladeClipName, RawAnimationClip | null>,
): Partial<Record<BladeClipName, THREE.AnimationClip>> {
  const result: Partial<Record<BladeClipName, THREE.AnimationClip>> = {};
  (Object.keys(clips) as BladeClipName[]).forEach((key) => {
    const raw = clips[key];
    if (!raw) return;
    const built = buildClipFromRaw(raw, root, key);
    if (built) result[key] = built;
  });
  return result;
}

export function buildSharedBaseClips(
  root: THREE.Object3D,
  clips: Partial<Record<SharedBaseAnimName, RawAnimationClip>>,
): Partial<Record<SharedBaseAnimName, THREE.AnimationClip>> {
  const result: Partial<Record<SharedBaseAnimName, THREE.AnimationClip>> = {};
  (Object.keys(clips) as SharedBaseAnimName[]).forEach((key) => {
    const raw = clips[key];
    if (!raw) return;
    const built = buildClipFromRaw(raw, root, key);
    if (built) result[key] = built;
  });
  return result;
}

/**
 * 依据左右手骨节点连线方向自动校准模型局部偏航角至朝向 +Z。
 */
export function resolveHumanoidFacingYaw(modelRoot: THREE.Object3D): number {
  const candidatesLeft = ['mixamorigLeftHand', 'L_Hand'];
  const candidatesRight = ['mixamorigRightHand', 'R_Hand'];
  let lHand: THREE.Object3D | null = null;
  let rHand: THREE.Object3D | null = null;
  let hasMixamo = false;

  modelRoot.traverse((obj) => {
    if (!obj.name) return;
    const bare = obj.name.replace(/:/g, '');
    if (bare.includes('mixamorig')) hasMixamo = true;
    if (!lHand && (candidatesLeft.includes(obj.name) || candidatesLeft.includes(bare))) {
      lHand = obj;
    }
    if (!rHand && (candidatesRight.includes(obj.name) || candidatesRight.includes(bare))) {
      rHand = obj;
    }
  });

  if (lHand && rHand) {
    modelRoot.updateMatrixWorld(true);
    const lPos = new THREE.Vector3();
    const rPos = new THREE.Vector3();
    (lHand as THREE.Object3D).getWorldPosition(lPos);
    (rHand as THREE.Object3D).getWorldPosition(rPos);
    const spanX = lPos.x - rPos.x;
    const spanZ = lPos.z - rPos.z;
    if (Math.abs(spanZ) > Math.abs(spanX)) {
      return spanZ < 0 ? -Math.PI / 2 : Math.PI / 2;
    }
    return spanX >= 0 ? 0 : Math.PI;
  }

  return hasMixamo ? 0 : -Math.PI / 2;
}
