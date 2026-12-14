import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';

globalThis.window = { URL: { createObjectURL: () => '' } };
globalThis.document = {
  createElementNS: () => ({ addEventListener: () => {}, setAttribute: () => {}, style: {} }),
};
globalThis.self = globalThis;
globalThis.createImageBitmap = async () => ({ width: 1, height: 1, close() {} });
globalThis.Image = class {
  height = 1;
  onload = null;
  onerror = null;
  set src(_v) {
    queueMicrotask(() => {
      this.onload?.();
    });
  }
};

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DEFAULT_TARGET_GLB_PATH = path.join(ROOT_DIR, 'apps/client/public/assets/models/characters/blade_male_t0.glb');
const DEFAULT_MIXAMO_RIG_PATH = path.join(ROOT_DIR, 'assets/animations/mixamo/mixamo_ref_tpose.fbx');

function parseArgs(argv) {
  const positional = [];
  const opts = {
    name: 'slash',
    fps: 30,
    start: 0,
    end: null,
    target: DEFAULT_TARGET_GLB_PATH,
    ref: DEFAULT_MIXAMO_RIG_PATH,
    stripRootMotion: true,
    groundMode: 'foot',
    yOffset: 0,
    alignLegs: false,
    uprightDeg: 0,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--name' && i + 1 < argv.length) {
      opts.name = argv[++i];
    } else if (a === '--fps' && i + 1 < argv.length) {
      opts.fps = Number(argv[++i]);
    } else if (a === '--start' && i + 1 < argv.length) {
      opts.start = Number(argv[++i]);
    } else if (a === '--end' && i + 1 < argv.length) {
      opts.end = Number(argv[++i]);
    } else if (a === '--target' && i + 1 < argv.length) {
      opts.target = path.resolve(process.cwd(), argv[++i]);
    } else if (a === '--ref' && i + 1 < argv.length) {
      opts.ref = path.resolve(process.cwd(), argv[++i]);
    } else if (a === '--keep-root-motion') {
      opts.stripRootMotion = false;
    } else if (a === '--align-legs') {
      opts.alignLegs = true;
    } else if (a === '--upright-deg' && i + 1 < argv.length) {
      opts.uprightDeg = Number(argv[++i]);
    } else if (a === '--ground-mode' && i + 1 < argv.length) {
      const mode = argv[++i];
      if (!['foot', 'hip', 'none'].includes(mode)) {
        throw new Error(`Invalid --ground-mode: ${mode}`);
      }
      opts.groundMode = mode;
    } else if (a === '--y-offset' && i + 1 < argv.length) {
      opts.yOffset = Number(argv[++i]);
    } else {
      positional.push(a);
    }
  }
  if (positional.length < 2) {
    console.error(
      'Usage: node scripts/import-mixamo-anim.mjs <input.fbx> <output.json> [--name slash] [--fps 30] [--start 0.30] [--end 1.75] [--target <character.glb>] [--ref <mixamo_rig.fbx>]',
    );
    process.exit(1);
  }
  return {
    inputPath: path.resolve(process.cwd(), positional[0]),
    outputPath: path.resolve(process.cwd(), positional[1]),
    ...opts,
  };
}

function buildBoneMap() {
  const map = [
    ['Hip', 'mixamorigHips'],
    ['Waist', 'mixamorigSpine'],
    ['Spine01', 'mixamorigSpine1'],
    ['Spine02', 'mixamorigSpine2'],
    ['NeckTwist01', 'mixamorigNeck'],
    ['Head', 'mixamorigHead'],
    ['L_Clavicle', 'mixamorigLeftShoulder'],
    ['L_Upperarm', 'mixamorigLeftArm'],
    ['L_Forearm', 'mixamorigLeftForeArm'],
    ['L_Hand', 'mixamorigLeftHand'],
    ['R_Clavicle', 'mixamorigRightShoulder'],
    ['R_Upperarm', 'mixamorigRightArm'],
    ['R_Forearm', 'mixamorigRightForeArm'],
    ['R_Hand', 'mixamorigRightHand'],
    ['L_Thigh', 'mixamorigLeftUpLeg'],
    ['L_Calf', 'mixamorigLeftLeg'],
    ['L_Foot', 'mixamorigLeftFoot'],
    ['L_ToeBase', 'mixamorigLeftToeBase'],
    ['R_Thigh', 'mixamorigRightUpLeg'],
    ['R_Calf', 'mixamorigRightLeg'],
    ['R_Foot', 'mixamorigRightFoot'],
    ['R_ToeBase', 'mixamorigRightToeBase'],
  ];
  for (const [sideT, sideS] of [
    ['L', 'Left'],
    ['R', 'Right'],
  ]) {
    for (const [fT, fS] of [
      ['Thumb', 'Thumb'],
      ['Index', 'Index'],
      ['Mid', 'Middle'],
      ['Ring', 'Ring'],
      ['Pinky', 'Pinky'],
    ]) {
      for (const i of [1, 2, 3]) {
        map.push([`${sideT}_${fT}${i}`, `mixamorig${sideS}Hand${fS}${i}`]);
      }
    }
  }
  return map;
}

function hasSkinnedMesh(obj) {
  let found = false;
  obj.traverse((child) => {
    if (child.isSkinnedMesh) found = true;
  });
  return found;
}

function detectWrapperYawToPlusZ(scene, isMixamoTarget) {
  scene.updateMatrixWorld(true);
  const lFoot = scene.getObjectByName(isMixamoTarget ? 'mixamorigLeftFoot' : 'L_Foot');
  const lToe = scene.getObjectByName(isMixamoTarget ? 'mixamorigLeftToeBase' : 'L_ToeBase');
  if (lFoot && lToe) {
    const pFoot = new THREE.Vector3();
    const pToe = new THREE.Vector3();
    lFoot.getWorldPosition(pFoot);
    lToe.getWorldPosition(pToe);
    const dx = pToe.x - pFoot.x;
    const dz = pToe.z - pFoot.z;
    if (Math.abs(dx) > Math.abs(dz)) {
      return dx > 0 ? -Math.PI / 2 : Math.PI / 2;
    }
    return dz >= 0 ? 0 : Math.PI;
  }
  return isMixamoTarget ? 0 : -Math.PI / 2;
}

function measureIdleGroundFootY(scene, animations, isMixamoTarget, wrapperYaw) {
  const clone = SkeletonUtils.clone(scene);
  const wrapper = new THREE.Group();
  wrapper.rotation.y = wrapperYaw;
  wrapper.add(clone);

  const idleClip = animations.find((a) => a.name.toLowerCase() === 'idle') ?? animations[0];
  const lFoot = wrapper.getObjectByName(isMixamoTarget ? 'mixamorigLeftFoot' : 'L_Foot');
  const rFoot = wrapper.getObjectByName(isMixamoTarget ? 'mixamorigRightFoot' : 'R_Foot');
  if (!lFoot || !rFoot) return 0.04;
  if (!idleClip) {
    wrapper.updateMatrixWorld(true);
    const vRest = new THREE.Vector3();
    const restMinY = Math.min(lFoot.getWorldPosition(vRest).y, rFoot.getWorldPosition(vRest).y);
    return Number.isFinite(restMinY) ? restMinY : 0.04;
  }

  const mixer = new THREE.AnimationMixer(wrapper);
  mixer.clipAction(idleClip).play();
  const v = new THREE.Vector3();
  let minY = Infinity;
  const sampleEnd = Math.min(2.0, idleClip.duration);
  for (let t = 0; t <= sampleEnd; t += 0.2) {
    mixer.setTime(t);
    wrapper.updateMatrixWorld(true);
    minY = Math.min(minY, lFoot.getWorldPosition(v).y, rFoot.getWorldPosition(v).y);
  }
  return Number.isFinite(minY) ? minY : 0.04;
}

function roundArray(arr, decimals = 4) {
  const factor = 10 ** decimals;
  return Array.from(arr, (v) => {
    const r = Math.round(v * factor) / factor;
    return Object.is(r, -0) ? 0 : r;
  });
}

function computeAlignedTargetWorldQuat({ tBone, sBone, tName, sName, glbWrapper, srcRoot, isMixamoTarget }) {
  const qT = new THREE.Quaternion();
  tBone.getWorldQuaternion(qT);

  const legChildMap = isMixamoTarget
    ? {
        mixamorigLeftUpLeg: { tChild: 'mixamorigLeftLeg', sChild: 'mixamorigLeftLeg', xzOnly: false },
        mixamorigLeftLeg: { tChild: 'mixamorigLeftFoot', sChild: 'mixamorigLeftFoot', xzOnly: false },
        mixamorigLeftFoot: { tChild: 'mixamorigLeftToeBase', sChild: 'mixamorigLeftToeBase', xzOnly: true },
        mixamorigRightUpLeg: { tChild: 'mixamorigRightLeg', sChild: 'mixamorigRightLeg', xzOnly: false },
        mixamorigRightLeg: { tChild: 'mixamorigRightFoot', sChild: 'mixamorigRightFoot', xzOnly: false },
        mixamorigRightFoot: { tChild: 'mixamorigRightToeBase', sChild: 'mixamorigRightToeBase', xzOnly: true },
      }
    : {
        L_Thigh: { tChild: 'L_Calf', sChild: 'mixamorigLeftLeg', xzOnly: false },
        L_Calf: { tChild: 'L_Foot', sChild: 'mixamorigLeftFoot', xzOnly: false },
        L_Foot: { tChild: 'L_ToeBase', sChild: 'mixamorigLeftToeBase', xzOnly: true },
        R_Thigh: { tChild: 'R_Calf', sChild: 'mixamorigRightLeg', xzOnly: false },
        R_Calf: { tChild: 'R_Foot', sChild: 'mixamorigRightFoot', xzOnly: false },
        R_Foot: { tChild: 'R_ToeBase', sChild: 'mixamorigRightToeBase', xzOnly: true },
      };

  const spec = legChildMap[tName];
  if (!spec) return qT;

  const tChild = glbWrapper.getObjectByName(spec.tChild);
  const sChild = srcRoot.getObjectByName(spec.sChild);
  if (!tChild || !sChild) return qT;

  const pT0 = new THREE.Vector3();
  const pT1 = new THREE.Vector3();
  const pS0 = new THREE.Vector3();
  const pS1 = new THREE.Vector3();
  tBone.getWorldPosition(pT0);
  tChild.getWorldPosition(pT1);
  sBone.getWorldPosition(pS0);
  sChild.getWorldPosition(pS1);

  const dT = pT1.sub(pT0);
  const dS = pS1.sub(pS0);
  if (spec.xzOnly) {
    dT.y = 0;
    dS.y = 0;
  }
  if (dT.lengthSq() < 1e-8 || dS.lengthSq() < 1e-8) return qT;
  dT.normalize();
  dS.normalize();

  const qAlign = new THREE.Quaternion().setFromUnitVectors(dT, dS);
  return qAlign.multiply(qT);
}

const UPRIGHT_BONE_WEIGHTS = {
  mixamorigSpine1: 0.55,
  mixamorigSpine2: 1.0,
  mixamorigNeck: 0.95,
  mixamorigHead: 0.8,
  Spine01: 0.55,
  Spine02: 1.0,
  NeckTwist01: 0.95,
  Head: 0.8,
};

async function main() {
  const {
    inputPath,
    outputPath,
    name,
    fps,
    start,
    end,
    target,
    ref,
    stripRootMotion,
    groundMode,
    yOffset,
    alignLegs,
    uprightDeg,
  } = parseArgs(process.argv.slice(2));
  await MeshoptDecoder.ready;

  // Load target GLB
  const glbBuf = fs.readFileSync(target);
  const gltfLoader = new GLTFLoader();
  gltfLoader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await gltfLoader.parseAsync(
    glbBuf.buffer.slice(glbBuf.byteOffset, glbBuf.byteOffset + glbBuf.byteLength),
    '',
  );

  const isMixamoTarget = Boolean(gltf.scene.getObjectByName('mixamorigHips'));
  const wrapperYaw = detectWrapperYawToPlusZ(gltf.scene, isMixamoTarget);

  // Measure target ground foot Y on a clone so gltf.scene rest pose stays untouched
  const targetGroundFootY = measureIdleGroundFootY(
    gltf.scene,
    gltf.animations,
    isMixamoTarget,
    wrapperYaw,
  );

  const glbWrapper = new THREE.Group();
  glbWrapper.rotation.y = wrapperYaw;
  glbWrapper.add(gltf.scene);
  glbWrapper.updateMatrixWorld(true);

  // Load source FBX
  const fbxBuf = fs.readFileSync(inputPath);
  const fbxLoader = new FBXLoader();
  const fbx = fbxLoader.parse(
    fbxBuf.buffer.slice(fbxBuf.byteOffset, fbxBuf.byteOffset + fbxBuf.byteLength),
    '',
  );
  const fbxClip = fbx.animations[0];
  if (!fbxClip) {
    throw new Error(`No animation clip found in ${inputPath}`);
  }

  let srcRoot = fbx;
  if (!hasSkinnedMesh(fbx)) {
    const restBuf = fs.readFileSync(ref);
    srcRoot = fbxLoader.parse(
      restBuf.buffer.slice(restBuf.byteOffset, restBuf.byteOffset + restBuf.byteLength),
      '',
    );
  }
  srcRoot.updateMatrixWorld(true);

  // Map 52 bones and capture world-space rest offsets
  const pairs = [];
  const qS = new THREE.Quaternion();
  const boneMap = isMixamoTarget ? buildBoneMap().map(([, sName]) => [sName, sName]) : buildBoneMap();
  for (const [tName, sName] of boneMap) {
    const tBone = glbWrapper.getObjectByName(tName);
    const sBone = srcRoot.getObjectByName(sName);
    if (!tBone || !sBone) continue;
    const qT = alignLegs
      ? computeAlignedTargetWorldQuat({ tBone, sBone, tName, sName, glbWrapper, srcRoot, isMixamoTarget })
      : tBone.getWorldQuaternion(new THREE.Quaternion());
    if (uprightDeg !== 0 && UPRIGHT_BONE_WEIGHTS[tName]) {
      const qLift = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(1, 0, 0),
        (-uprightDeg * UPRIGHT_BONE_WEIGHTS[tName] * Math.PI) / 180,
      );
      qT.premultiply(qLift);
    }
    sBone.getWorldQuaternion(qS);
    const qOff = qS.clone().invert().multiply(qT);
    pairs.push({ tName, sName, tBone, sBone, qOff });
  }

  const glbBoneRoot = isMixamoTarget ? null : glbWrapper.getObjectByName('BoneRoot');
  const glbHip = glbWrapper.getObjectByName(isMixamoTarget ? 'mixamorigHips' : 'Hip');
  const glbHead = glbWrapper.getObjectByName(isMixamoTarget ? 'mixamorigHead' : 'Head');
  const glbLFoot = glbWrapper.getObjectByName(isMixamoTarget ? 'mixamorigLeftFoot' : 'L_Foot');
  const glbRFoot = glbWrapper.getObjectByName(isMixamoTarget ? 'mixamorigRightFoot' : 'R_Foot');
  const glbRHand = glbWrapper.getObjectByName(isMixamoTarget ? 'mixamorigRightHand' : 'R_Hand');

  const srcHips = srcRoot.getObjectByName('mixamorigHips');
  const srcHead = srcRoot.getObjectByName('mixamorigHead');
  const srcRHand = srcRoot.getObjectByName('mixamorigRightHand');

  const pTHipRest = new THREE.Vector3();
  const pTHeadRest = new THREE.Vector3();
  const pSHipRest = new THREE.Vector3();
  const pSHeadRest = new THREE.Vector3();
  glbHip.getWorldPosition(pTHipRest);
  glbHead.getWorldPosition(pTHeadRest);
  srcHips.getWorldPosition(pSHipRest);
  srcHead.getWorldPosition(pSHeadRest);
  const scaleRatio = (pTHeadRest.y - pTHipRest.y) / (pSHeadRest.y - pSHipRest.y);

  const startSec = Math.max(0, Math.min(start, fbxClip.duration));
  const endSec = Math.max(startSec, Math.min(end ?? fbxClip.duration, fbxClip.duration));
  const duration = endSec - startSec;
  const numFrames = Math.max(2, Math.round(duration * fps) + 1);

  const times = new Float32Array(numFrames);
  const boneRootQuatVals = new Float32Array(numFrames * 4);
  const hipPosVals = new Float32Array(numFrames * 3);
  const quatVals = new Map();
  for (const p of pairs) {
    quatVals.set(p.tName, new Float32Array(numFrames * 4));
  }

  const boneRootRestQ = glbBoneRoot ? glbBoneRoot.quaternion.clone() : null;
  const srcMixer = new THREE.AnimationMixer(srcRoot);
  srcMixer.clipAction(fbxClip).play();

  const qSAnim = new THREE.Quaternion();
  const qTDesired = new THREE.Quaternion();
  const qParentW = new THREE.Quaternion();
  const qLocal = new THREE.Quaternion();
  const pSHip = new THREE.Vector3();
  const pTHipWorld = new THREE.Vector3();
  const pTHipLocal = new THREE.Vector3();
  const vSrc = new THREE.Vector3();
  const vTgt = new THREE.Vector3();
  const vFoot = new THREE.Vector3();

  const provisionalHipWorlds = [];
  let minAnimFootY = Infinity;
  let maxRHandErr = 0;

  // Pass 1: Sample rotations and provisional hip positions; find min animated foot Y
  for (let f = 0; f < numFrames; f++) {
    const localTime = f === numFrames - 1 ? duration : Math.min(f / fps, duration);
    const srcTime = Math.min(startSec + localTime, fbxClip.duration);
    times[f] = localTime;

    srcMixer.setTime(srcTime);
    srcRoot.updateMatrixWorld(true);

    if (glbBoneRoot && boneRootRestQ) {
      boneRootRestQ.toArray(boneRootQuatVals, f * 4);
      glbBoneRoot.quaternion.copy(boneRootRestQ);
      glbBoneRoot.updateMatrixWorld(true);
    }

    srcHips.getWorldPosition(pSHip);
    pTHipWorld.copy(pSHip).sub(pSHipRest).multiplyScalar(scaleRatio).add(pTHipRest);
    provisionalHipWorlds.push(pTHipWorld.clone());

    pTHipLocal.copy(pTHipWorld);
    glbHip.parent.worldToLocal(pTHipLocal);
    glbHip.position.copy(pTHipLocal);
    glbHip.updateMatrixWorld(true);

    for (const p of pairs) {
      p.sBone.getWorldQuaternion(qSAnim);
      qTDesired.copy(qSAnim).multiply(p.qOff);
      p.tBone.parent.getWorldQuaternion(qParentW);
      qLocal.copy(qParentW).invert().multiply(qTDesired).normalize();
      const arr = quatVals.get(p.tName);
      if (f > 0) {
        const dot =
          arr[(f - 1) * 4] * qLocal.x +
          arr[(f - 1) * 4 + 1] * qLocal.y +
          arr[(f - 1) * 4 + 2] * qLocal.z +
          arr[(f - 1) * 4 + 3] * qLocal.w;
        if (dot < 0) qLocal.set(-qLocal.x, -qLocal.y, -qLocal.z, -qLocal.w);
      }
      p.tBone.quaternion.copy(qLocal);
      p.tBone.updateMatrixWorld(true);
      qLocal.toArray(arr, f * 4);
    }

    const fyL = glbLFoot.getWorldPosition(vFoot).y;
    const fyR = glbRFoot.getWorldPosition(vFoot).y;
    minAnimFootY = Math.min(minAnimFootY, fyL, fyR);

    srcRHand.getWorldPosition(vSrc).sub(pSHip).multiplyScalar(scaleRatio);
    glbRHand.getWorldPosition(vTgt).sub(pTHipWorld);
    maxRHandErr = Math.max(maxRHandErr, vSrc.distanceTo(vTgt));
  }

  // Pass 2: Apply vertical ground alignment to Hip.position
  const groundDeltaY =
    groundMode === 'foot' ? targetGroundFootY - minAnimFootY + yOffset : yOffset;
  if (glbBoneRoot && boneRootRestQ) {
    glbBoneRoot.quaternion.copy(boneRootRestQ);
    glbBoneRoot.updateMatrixWorld(true);
  }

  for (let f = 0; f < numFrames; f++) {
    const adjustedHipWorld = provisionalHipWorlds[f].clone();
    if (stripRootMotion) {
      adjustedHipWorld.x = pTHipRest.x;
      adjustedHipWorld.z = pTHipRest.z;
    }
    adjustedHipWorld.y += groundDeltaY;
    pTHipLocal.copy(adjustedHipWorld);
    glbHip.parent.worldToLocal(pTHipLocal);
    pTHipLocal.toArray(hipPosVals, f * 3);
  }

  // Verify final aligned foot Y at first frame
  const tracks = [];
  if (glbBoneRoot) {
    tracks.push(new THREE.QuaternionKeyframeTrack('BoneRoot.quaternion', times, boneRootQuatVals));
  }
  tracks.push(new THREE.VectorKeyframeTrack(`${glbHip.name}.position`, times, hipPosVals));
  for (const p of pairs) {
    tracks.push(new THREE.QuaternionKeyframeTrack(`${p.tName}.quaternion`, times, quatVals.get(p.tName)));
  }

  const outClip = new THREE.AnimationClip(name, duration, tracks);

  // Measure final aligned minFootY using the generated clip
  const verifyMixer = new THREE.AnimationMixer(glbWrapper);
  verifyMixer.clipAction(outClip).play();
  let alignedMinFootY = Infinity;
  for (let f = 0; f < numFrames; f++) {
    verifyMixer.setTime(times[f]);
    glbWrapper.updateMatrixWorld(true);
    alignedMinFootY = Math.min(
      alignedMinFootY,
      glbLFoot.getWorldPosition(vFoot).y,
      glbRFoot.getWorldPosition(vFoot).y,
    );
  }

  const clipJson = THREE.AnimationClip.toJSON(outClip);
  for (const t of clipJson.tracks) {
    t.times = roundArray(t.times, 4);
    t.values = roundArray(t.values, 4);
  }
  clipJson.duration = Math.round(clipJson.duration * 10000) / 10000;

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  const serialized = JSON.stringify(clipJson);
  fs.writeFileSync(outputPath, serialized, 'utf8');

  const sizeKb = (Buffer.byteLength(serialized, 'utf8') / 1024).toFixed(1);
  console.log(
    JSON.stringify(
      {
        clipName: outClip.name,
        mappedBones: pairs.length,
        tracks: outClip.tracks.length,
        frames: numFrames,
        durationSec: Number(outClip.duration.toFixed(4)),
        maxRHandErrMeters: Number(maxRHandErr.toFixed(5)),
        targetGroundFootY: Number(targetGroundFootY.toFixed(4)),
        alignedMinFootY: Number(alignedMinFootY.toFixed(4)),
        groundMode,
        yOffset,
        alignLegs,
        uprightDeg,
        outputSizeKB: Number(sizeKb),
      },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
