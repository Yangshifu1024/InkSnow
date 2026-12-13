import {
  Animation,
  AnimationGroup,
  Quaternion,
  Vector3,
  type Scene,
  type Skeleton,
  type TransformNode,
} from '@babylonjs/core';
import { ASSET_PATHS } from '@inksnow/shared';

export type BladeClipName = 'slash_01' | 'slash_02' | 'slash_03';

interface RawClipTrack {
  name: string;
  times: number[];
  values: number[];
  type: 'quaternion' | 'vector';
}

interface RawAnimationClip {
  name: string;
  duration: number;
  tracks: RawClipTrack[];
}

let cachedClipsPromise: Promise<Record<BladeClipName, RawAnimationClip | null>> | null = null;

async function fetchJsonSafe(url: string): Promise<RawAnimationClip | null> {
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
    cachedClipsPromise = Promise.all([
      fetchJsonSafe(ASSET_PATHS.anims.blade.slash01),
      fetchJsonSafe(ASSET_PATHS.anims.blade.slash02),
      fetchJsonSafe(ASSET_PATHS.anims.blade.slash03),
    ]).then(([s1, s2, s3]) => ({
      slash_01: s1,
      slash_02: s2,
      slash_03: s3,
    }));
  }
  return cachedClipsPromise;
}

export function buildBladeSlashGroups(params: {
  scene: Scene;
  root: TransformNode;
  skeleton: Skeleton | null;
  clips: Record<BladeClipName, RawAnimationClip | null>;
  namePrefix?: string;
}): Partial<Record<BladeClipName, AnimationGroup>> {
  const { scene, root, skeleton, clips, namePrefix } = params;
  const nodeByName = new Map<string, TransformNode>();

  for (const tn of root.getChildTransformNodes(false)) {
    let clean = tn.name.replace(/^clone_/, '');
    if (namePrefix && clean.startsWith(namePrefix)) {
      clean = clean.slice(namePrefix.length);
    }
    nodeByName.set(clean, tn);
    nodeByName.set(tn.name, tn);
  }
  if (skeleton) {
    for (const bone of skeleton.bones) {
      const linked = bone.getTransformNode();
      if (linked) {
        nodeByName.set(bone.name, linked);
      }
    }
  }

  const result: Partial<Record<BladeClipName, AnimationGroup>> = {};
  const fps = 30;

  (Object.keys(clips) as BladeClipName[]).forEach((clipKey) => {
    const raw = clips[clipKey];
    if (!raw || !Array.isArray(raw.tracks)) return;

    const group = new AnimationGroup(`blade_${clipKey}_${root.uniqueId}`, scene);

    for (const track of raw.tracks) {
      const dotIdx = track.name.lastIndexOf('.');
      if (dotIdx === -1) continue;
      const boneName = track.name.slice(0, dotIdx);
      const prop = track.name.slice(dotIdx + 1);
      const targetNode = nodeByName.get(boneName);
      if (!targetNode) continue;

      if (prop === 'quaternion' && track.type === 'quaternion') {
        const anim = new Animation(
          `${clipKey}_${boneName}_quat`,
          'rotationQuaternion',
          fps,
          Animation.ANIMATIONTYPE_QUATERNION,
          Animation.ANIMATIONLOOPMODE_CONSTANT,
        );
        const keys = track.times.map((t, i) => ({
          frame: t * fps,
          value: new Quaternion(
            track.values[i * 4] ?? 0,
            track.values[i * 4 + 1] ?? 0,
            track.values[i * 4 + 2] ?? 0,
            track.values[i * 4 + 3] ?? 1,
          ),
        }));
        if (keys.length > 0) {
          anim.setKeys(keys);
          group.addTargetedAnimation(anim, targetNode);
        }
      } else if (prop === 'position' && track.type === 'vector') {
        const anim = new Animation(
          `${clipKey}_${boneName}_pos`,
          'position',
          fps,
          Animation.ANIMATIONTYPE_VECTOR3,
          Animation.ANIMATIONLOOPMODE_CONSTANT,
        );
        const keys = track.times.map((t, i) => ({
          frame: t * fps,
          value: new Vector3(
            track.values[i * 3] ?? 0,
            track.values[i * 3 + 1] ?? 0,
            track.values[i * 3 + 2] ?? 0,
          ),
        }));
        if (keys.length > 0) {
          anim.setKeys(keys);
          group.addTargetedAnimation(anim, targetNode);
        }
      }
    }

    if (group.targetedAnimations.length > 0) {
      group.speedRatio = 1.65;
      result[clipKey] = group;
    } else {
      group.dispose();
    }
  });

  return result;
}
