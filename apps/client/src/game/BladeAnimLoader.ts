import {
  Animation,
  AnimationGroup,
  Quaternion,
  Vector3,
  type Scene,
  type Skeleton,
  type TransformNode,
} from '@babylonjs/core';
import {
  SECT_SLASH_ANIM_MANIFEST,
  SHARED_ANIM_MANIFEST,
  type SharedBaseAnimName,
} from '@inksnow/shared';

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

function collectBoneNodeMap(
  root: TransformNode,
  skeleton: Skeleton | null,
  namePrefix?: string,
): Map<string, TransformNode> {
  const nodeByName = new Map<string, TransformNode>();

  for (const tn of root.getChildTransformNodes(false)) {
    let clean = tn.name.replace(/^clone_/, '');
    if (namePrefix && clean.startsWith(namePrefix)) {
      clean = clean.slice(namePrefix.length);
    }
    nodeByName.set(clean, tn);
    nodeByName.set(clean.replace(/:/g, ''), tn);
    nodeByName.set(tn.name, tn);
  }
  if (skeleton) {
    for (const bone of skeleton.bones) {
      const linked = bone.getTransformNode();
      if (linked) {
        nodeByName.set(bone.name, linked);
        nodeByName.set(bone.name.replace(/:/g, ''), linked);
      }
    }
  }
  return nodeByName;
}

function buildAnimationGroupFromClip(params: {
  scene: Scene;
  nodeByName: Map<string, TransformNode>;
  raw: RawAnimationClip;
  groupName: string;
  keyPrefix: string;
  loopMode: number;
  speedRatio: number;
}): AnimationGroup | null {
  const { scene, nodeByName, raw, groupName, keyPrefix, loopMode, speedRatio } = params;
  if (!Array.isArray(raw.tracks)) return null;

  const group = new AnimationGroup(groupName, scene);
  const fps = 30;

  for (const track of raw.tracks) {
    const dotIdx = track.name.lastIndexOf('.');
    if (dotIdx === -1) continue;
    const boneName = track.name.slice(0, dotIdx);
    const prop = track.name.slice(dotIdx + 1);
    const targetNode = nodeByName.get(boneName);
    if (!targetNode) continue;

    if (prop === 'quaternion' && track.type === 'quaternion') {
      const anim = new Animation(
        `${keyPrefix}_${boneName}_quat`,
        'rotationQuaternion',
        fps,
        Animation.ANIMATIONTYPE_QUATERNION,
        loopMode,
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
        if (!targetNode.rotationQuaternion) {
          targetNode.rotationQuaternion = Quaternion.Identity();
        }
        anim.setKeys(keys);
        group.addTargetedAnimation(anim, targetNode);
      }
    } else if (prop === 'position' && track.type === 'vector') {
      const anim = new Animation(
        `${keyPrefix}_${boneName}_pos`,
        'position',
        fps,
        Animation.ANIMATIONTYPE_VECTOR3,
        loopMode,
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
        if (!targetNode.rotationQuaternion) {
          targetNode.rotationQuaternion = Quaternion.Identity();
        }
        anim.setKeys(keys);
        group.addTargetedAnimation(anim, targetNode);
      }
    }
  }

  if (group.targetedAnimations.length > 0) {
    group.speedRatio = speedRatio;
    return group;
  }

  group.dispose();
  return null;
}

export function buildBladeSlashGroups(params: {
  scene: Scene;
  root: TransformNode;
  skeleton: Skeleton | null;
  clips: Record<BladeClipName, RawAnimationClip | null>;
  namePrefix?: string;
}): Partial<Record<BladeClipName, AnimationGroup>> {
  const { scene, root, skeleton, clips, namePrefix } = params;
  const nodeByName = collectBoneNodeMap(root, skeleton, namePrefix);
  const result: Partial<Record<BladeClipName, AnimationGroup>> = {};

  (Object.keys(clips) as BladeClipName[]).forEach((clipKey) => {
    const raw = clips[clipKey];
    if (!raw) return;
    const group = buildAnimationGroupFromClip({
      scene,
      nodeByName,
      raw,
      groupName: `blade_${clipKey}_${root.uniqueId}`,
      keyPrefix: clipKey,
      loopMode: Animation.ANIMATIONLOOPMODE_CONSTANT,
      speedRatio: 1.65,
    });
    if (group) result[clipKey] = group;
  });

  return result;
}

export function buildSharedBaseAnimGroups(params: {
  scene: Scene;
  root: TransformNode;
  skeleton: Skeleton | null;
  clips: Partial<Record<SharedBaseAnimName, RawAnimationClip>>;
  namePrefix?: string;
}): Partial<Record<SharedBaseAnimName, AnimationGroup>> {
  const { scene, root, skeleton, clips, namePrefix } = params;
  const nodeByName = collectBoneNodeMap(root, skeleton, namePrefix);
  const result: Partial<Record<SharedBaseAnimName, AnimationGroup>> = {};

  (Object.keys(clips) as SharedBaseAnimName[]).forEach((animKey) => {
    const raw = clips[animKey];
    if (!raw) return;
    const loopMode =
      animKey === 'fall'
        ? Animation.ANIMATIONLOOPMODE_CONSTANT
        : Animation.ANIMATIONLOOPMODE_CYCLE;
    const group = buildAnimationGroupFromClip({
      scene,
      nodeByName,
      raw,
      groupName: `shared_${animKey}_${root.uniqueId}`,
      keyPrefix: `shared_${animKey}`,
      loopMode,
      speedRatio: 1.0,
    });
    if (group) result[animKey] = group;
  });

  return result;
}

/**
 * 在模型未挂载到角色旋转节点前，依据左右手骨节点连线方向自动校准局部偏航角至角色朝向 +Z。
 */
export function resolveHumanoidFacingYaw(modelRoot: TransformNode, prefix: string): number {
  const nodes = modelRoot.getChildTransformNodes(false);
  const findHand = (candidates: string[]) =>
    nodes.find((n) => {
      const clean = n.name.startsWith(prefix) ? n.name.slice(prefix.length) : n.name;
      const bare = clean.replace(/:/g, '');
      return candidates.includes(clean) || candidates.includes(bare);
    }) ?? null;

  const lHand = findHand(['mixamorigLeftHand', 'L_Hand']);
  const rHand = findHand(['mixamorigRightHand', 'R_Hand']);
  if (lHand && rHand) {
    lHand.computeWorldMatrix(true);
    rHand.computeWorldMatrix(true);
    const lPos = lHand.getAbsolutePosition();
    const rPos = rHand.getAbsolutePosition();
    const spanX = lPos.x - rPos.x;
    const spanZ = lPos.z - rPos.z;
    if (Math.abs(spanZ) > Math.abs(spanX)) {
      return spanZ < 0 ? -Math.PI / 2 : Math.PI / 2;
    }
    return spanX >= 0 ? 0 : Math.PI;
  }

  const isMixamoRig = nodes.some((n) => n.name.includes('mixamorig'));
  return isMixamoRig ? 0 : -Math.PI / 2;
}
