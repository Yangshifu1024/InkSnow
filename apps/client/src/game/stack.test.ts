import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { getNpcsForMap } from '@inksnow/shared';
import { describe, expect, it, vi } from 'vitest';
import { audioEngine, encodePcm16MonoWav } from '../audio/AudioEngine.js';
import {
  buildClipFromRaw,
  resolveHumanoidFacingYaw,
  type RawAnimationClip,
} from './BladeAnimLoader.js';
import { STARTER_VILLAGE_BUILDINGS } from './ZoneSceneBuilder.js';
import {
  MAX_CAMERA_BETA,
  MIN_CAMERA_BETA,
  applyCameraOrbitDelta,
  setSphericalCameraPosition,
} from './cameraOrbit.js';
import { disposeObject3D } from './gltfLoader.js';

describe('@inksnow/client Three.js + Audio + Scene stack', () => {
  it('resolves humanoid facing yaw to +Z across +X, -X, +Z, -Z hand spans and colon variants', () => {
    const buildRig = (leftName: string, lPos: [number, number, number], rightName: string, rPos: [number, number, number]) => {
      const root = new THREE.Group();
      const lHand = new THREE.Object3D();
      lHand.name = leftName;
      lHand.position.set(...lPos);
      const rHand = new THREE.Object3D();
      rHand.name = rightName;
      rHand.position.set(...rPos);
      root.add(lHand, rHand);
      return root;
    };

    // Tripo/Mixamo default (+X facing): LeftHand is at -Z, RightHand is at +Z
    expect(resolveHumanoidFacingYaw(buildRig('mixamorig:LeftHand', [0, 1, -0.5], 'mixamorig:RightHand', [0, 1, 0.5]))).toBeCloseTo(
      -Math.PI / 2,
    );
    // -X facing: LeftHand is at +Z, RightHand is at -Z
    expect(resolveHumanoidFacingYaw(buildRig('mixamorigLeftHand', [0, 1, 0.5], 'mixamorigRightHand', [0, 1, -0.5]))).toBeCloseTo(
      Math.PI / 2,
    );
    // +Z facing: LeftHand is at +X, RightHand is at -X
    expect(resolveHumanoidFacingYaw(buildRig('L_Hand', [0.5, 1, 0], 'R_Hand', [-0.5, 1, 0]))).toBeCloseTo(0);
    // -Z facing: LeftHand is at -X, RightHand is at +X
    expect(resolveHumanoidFacingYaw(buildRig('L_Hand', [-0.5, 1, 0], 'R_Hand', [0.5, 1, 0]))).toBeCloseTo(
      Math.PI,
    );
  });

  it('binds colon-prefixed Mixamo tracks onto Three.js sanitized bone names', () => {
    const root = new THREE.Group();
    const hips = new THREE.Bone();
    hips.name = 'mixamorigHips';
    root.add(hips);

    const raw: RawAnimationClip = {
      name: 'slash_test',
      duration: 0.5,
      tracks: [
        {
          name: 'mixamorig:Hips.quaternion',
          type: 'quaternion',
          times: [0, 0.5],
          values: [0, 0, 0, 1, 0, 0.7071, 0, 0.7071],
        },
        {
          name: 'mixamorig:Hips.position',
          type: 'vector',
          times: [0, 0.5],
          values: [0, 0.9, 0, 0, 0.95, 0],
        },
        {
          name: 'mixamorig:NonExistentBone.quaternion',
          type: 'quaternion',
          times: [0, 0.5],
          values: [0, 0, 0, 1, 0, 0, 0, 1],
        },
      ],
    };

    const clip = buildClipFromRaw(raw, root, 'slash_custom');
    expect(clip).not.toBeNull();
    expect(clip?.name).toBe('slash_custom');
    expect(clip?.duration).toBe(0.5);
    expect(clip?.tracks).toHaveLength(2);
    expect(clip?.tracks[0]).toBeInstanceOf(THREE.QuaternionKeyframeTrack);
    expect(clip?.tracks[0]?.name).toBe('mixamorigHips.quaternion');
    expect(clip?.tracks[1]).toBeInstanceOf(THREE.VectorKeyframeTrack);
    expect(clip?.tracks[1]?.name).toBe('mixamorigHips.position');
  });

  it('keeps starter_village NPCs outside enclosed building Rapier collider footprints', () => {
    const npcs = getNpcsForMap('starter_village');
    const enclosed = STARTER_VILLAGE_BUILDINGS.filter((b) => !b.isOpenPavilion);
    expect(enclosed.length).toBeGreaterThan(0);

    for (const npc of npcs) {
      for (const b of enclosed) {
        const yaw = Math.atan2(b.faceX - b.x, b.faceZ - b.z);
        const dx = npc.x - b.x;
        const dz = npc.z - b.z;
        const localX = dx * Math.cos(yaw) - dz * Math.sin(yaw);
        const localZ = dx * Math.sin(yaw) + dz * Math.cos(yaw);
        const halfW = Math.max(1.5, (b.w - 1.5) * 0.5);
        const halfD = Math.max(1.5, (b.d - 1.5) * 0.5);
        const inside = Math.abs(localX) < halfW && Math.abs(localZ) < halfD;
        expect(inside, `NPC ${npc.id} should not overlap ${b.assetKey}`).toBe(false);
      }
    }
  });

  it('preserves shared GLTF materials/geometries unless explicit disposal flags are enabled', () => {
    const root = new THREE.Group();
    const geom = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshStandardMaterial({ color: '#ffffff' });
    const tex = new THREE.Texture();
    mat.map = tex;

    const geomDispose = vi.spyOn(geom, 'dispose');
    const matDispose = vi.spyOn(mat, 'dispose');
    const texDispose = vi.spyOn(tex, 'dispose');

    root.add(new THREE.Mesh(geom, mat));

    disposeObject3D(root, {
      disposeGeometries: false,
      disposeMaterials: false,
      disposeTextures: false,
    });
    expect(geomDispose).not.toHaveBeenCalled();
    expect(matDispose).not.toHaveBeenCalled();
    expect(texDispose).not.toHaveBeenCalled();

    disposeObject3D(root, {
      disposeGeometries: true,
      disposeMaterials: true,
      disposeTextures: true,
    });
    expect(geomDispose).toHaveBeenCalledTimes(1);
    expect(matDispose).toHaveBeenCalledTimes(1);
    expect(texDispose).toHaveBeenCalledTimes(1);
  });

  it('encodes valid PCM16 mono WAV headers and supports Node-safe Howler AudioEngine controls', () => {
    const samples = new Float32Array([0, 1.5, -1.5, 0.5]);
    const wav = encodePcm16MonoWav(samples, 22050);
    expect(wav.byteLength).toBe(44 + samples.length * 2);

    const ascii = (start: number, len: number) =>
      String.fromCharCode(...wav.slice(start, start + len));
    expect(ascii(0, 4)).toBe('RIFF');
    expect(ascii(8, 4)).toBe('WAVE');
    expect(ascii(12, 4)).toBe('fmt ');
    expect(ascii(36, 4)).toBe('data');

    const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
    expect(view.getUint32(4, true)).toBe(36 + samples.length * 2);
    expect(view.getUint32(24, true)).toBe(22050);
    expect(view.getInt16(44, true)).toBe(0);
    expect(view.getInt16(46, true)).toBe(32767);
    expect(view.getInt16(48, true)).toBe(-32767);

    const initial = audioEngine.getSettings();
    const afterMute = audioEngine.toggleMute();
    expect(afterMute.muted).toBe(!initial.muted);
    const restoredMute = audioEngine.toggleMute();
    expect(restoredMute.muted).toBe(initial.muted);

    const afterBgm = audioEngine.toggleBgm();
    expect(afterBgm.bgmEnabled).toBe(!initial.bgmEnabled);
    const restoredBgm = audioEngine.toggleBgm();
    expect(restoredBgm.bgmEnabled).toBe(initial.bgmEnabled);

    expect(() => {
      audioEngine.unlock();
      audioEngine.playSlash(1);
      audioEngine.playHit(true);
      audioEngine.playHeal();
      audioEngine.dispose();
    }).not.toThrow();
  });

  it('orbits camera right when dragging right and tilts pitch cleanly with clamping', () => {
    const target = new THREE.Vector3(10, 2, -5);
    const radius = 21;
    const worldUp = new THREE.Vector3(0, 1, 0);

    for (const initialAlpha of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      const camState = { alpha: initialAlpha, beta: Math.PI / 3.1 };
      const camera = new THREE.PerspectiveCamera();
      setSphericalCameraPosition(
        camera.position,
        target.x,
        target.y,
        target.z,
        camState.alpha,
        camState.beta,
        radius,
      );
      camera.lookAt(target);

      const oldPos = camera.position.clone();
      const oldForward = new THREE.Vector3();
      camera.getWorldDirection(oldForward);
      const oldRight = new THREE.Vector3().crossVectors(oldForward, worldUp).normalize();

      // Right drag (dx > 0) should orbit camera left around target so forward turns right
      applyCameraOrbitDelta(camState, 24, 0, 165, 185);
      setSphericalCameraPosition(
        camera.position,
        target.x,
        target.y,
        target.z,
        camState.alpha,
        camState.beta,
        radius,
      );
      camera.lookAt(target);

      const deltaPos = camera.position.clone().sub(oldPos);
      const newForward = new THREE.Vector3();
      camera.getWorldDirection(newForward);
      expect(deltaPos.dot(oldRight)).toBeLessThan(0);
      expect(newForward.dot(oldRight)).toBeGreaterThan(0);

      // Down drag (dy > 0) lowers beta, raising camera and tilting view downward
      const beforePitchPos = camera.position.clone();
      const beforePitchForward = newForward.clone();
      applyCameraOrbitDelta(camState, 0, 24, 165, 185);
      setSphericalCameraPosition(
        camera.position,
        target.x,
        target.y,
        target.z,
        camState.alpha,
        camState.beta,
        radius,
      );
      camera.lookAt(target);

      const afterPitchForward = new THREE.Vector3();
      camera.getWorldDirection(afterPitchForward);
      expect(camera.position.y).toBeGreaterThan(beforePitchPos.y);
      expect(afterPitchForward.y).toBeLessThan(beforePitchForward.y);
    }

    const clampedUp = { alpha: 0, beta: Math.PI / 3 };
    applyCameraOrbitDelta(clampedUp, 0, 10000, 165, 185);
    expect(clampedUp.beta).toBe(MIN_CAMERA_BETA);

    const clampedDown = { alpha: 0, beta: Math.PI / 3 };
    applyCameraOrbitDelta(clampedDown, 0, -10000, 165, 185);
    expect(clampedDown.beta).toBe(MAX_CAMERA_BETA);
  });

  it('ships T0 blade characters with hand sockets and calibrated T0 blade weapon GLB', async () => {
    const g = globalThis as Record<string, unknown>;
    const prevWindow = g.window;
    const prevDocument = g.document;
    const prevSelf = g.self;
    const prevCreateImageBitmap = g.createImageBitmap;
    const prevImage = g.Image;

    g.window = { URL: { createObjectURL: () => '' } };
    g.document = {
      createElementNS: () => ({ addEventListener: () => {}, setAttribute: () => {}, style: {} }),
    };
    g.self = g;
    g.createImageBitmap = async () => ({ width: 1, height: 1, close() {} });
    g.Image = class {
      height = 1;
      onload: (() => void) | null = null;
      onerror = null;
      set src(_v: string) {
        queueMicrotask(() => {
          this.onload?.();
        });
      }
    };

    try {
      await MeshoptDecoder.ready;
      const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
      const modelsDir = path.resolve(
        path.dirname(fileURLToPath(import.meta.url)),
        '../../public/assets/models',
      );

      for (const fileName of ['blade_male_t0.glb', 'blade_female_t0.glb']) {
        const buf = fs.readFileSync(path.join(modelsDir, 'characters', fileName));
        const gltf = await loader.parseAsync(
          buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
          '',
        );
        expect(gltf.animations, `${fileName} should have 0 embedded animations`).toHaveLength(0);
        const rightSocket = gltf.scene.getObjectByName('weapon_socket_r');
        const leftSocket = gltf.scene.getObjectByName('weapon_socket_l');
        expect(rightSocket, `${fileName} missing weapon_socket_r`).toBeDefined();
        expect(leftSocket, `${fileName} missing weapon_socket_l`).toBeDefined();
        expect(rightSocket?.parent?.name).toBe('mixamorigRightHand');
        expect(leftSocket?.parent?.name).toBe('mixamorigLeftHand');
      }

      const wpBuf = fs.readFileSync(path.join(modelsDir, 'weapons/blade/blade_wp_t0.glb'));
      const wpGltf = await loader.parseAsync(
        wpBuf.buffer.slice(wpBuf.byteOffset, wpBuf.byteOffset + wpBuf.byteLength),
        '',
      );
      wpGltf.scene.updateMatrixWorld(true);
      const wpBox = new THREE.Box3().setFromObject(wpGltf.scene);
      expect(wpBox.min.y).toBeLessThan(0);
      expect(wpBox.max.y).toBeGreaterThan(0.5);
    } finally {
      g.window = prevWindow;
      g.document = prevDocument;
      g.self = prevSelf;
      g.createImageBitmap = prevCreateImageBitmap;
      g.Image = prevImage;
    }
  });
});
