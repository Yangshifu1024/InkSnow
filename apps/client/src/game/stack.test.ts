import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { BLADE_SKILLS, getNpcsForMap } from '@inksnow/shared';
import { describe, expect, it, vi } from 'vitest';
import {
  STATIC_AUDIO_URLS,
  audioEngine,
  encodePcm16MonoWav,
  type SfxKey,
} from '../audio/AudioEngine.js';
import {
  buildClipFromRaw,
  resolveBladeSlashPlayback,
  resolveHumanoidFacingYaw,
  resolveLocomotionAnim,
  resolveLocomotionTimeScale,
  type RawAnimationClip,
} from './BladeAnimLoader.js';
import { STARTER_VILLAGE_BUILDINGS } from './ZoneSceneBuilder.js';
import {
  MAX_CAMERA_BETA,
  MIN_CAMERA_BETA,
  applyCameraOrbitDelta,
  setSphericalCameraPosition,
} from './cameraOrbit.js';
import {
  formatCompassDirection,
  mapPointToWorld,
  worldToMapPoint,
  yawToMapHeadingDeg,
} from '../ui/components/mapProjection.js';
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
      audioEngine.playHeavyCleave();
      audioEngine.playHit(true);
      audioEngine.playHeal();
      audioEngine.dispose();
    }).not.toThrow();
  });

  it('unlocks Web Audio AudioContext and synchronously plays heavy_cleave PCM samples', () => {
    const prevWindow = (globalThis as { window?: unknown }).window;
    let startedCount = 0;
    let resumedCount = 0;
    let createdChannelData: Float32Array | null = null;
    let connectedGainValue = 0;

    class MockAudioContext {
      state: AudioContextState = 'suspended';
      destination = {} as AudioDestinationNode;
      resume() {
        resumedCount += 1;
        this.state = 'running';
        return Promise.resolve();
      }
      createBuffer(_channels: number, length: number, _sampleRate: number) {
        const data = new Float32Array(length);
        createdChannelData = data;
        return {
          getChannelData: () => data,
        } as unknown as AudioBuffer;
      }
      createBufferSource() {
        return {
          buffer: null,
          loop: false,
          connect: vi.fn(),
          disconnect: vi.fn(),
          start: () => {
            startedCount += 1;
          },
          stop: vi.fn(),
        } as unknown as AudioBufferSourceNode;
      }
      createGain() {
        const gainNode = {
          gain: { value: 0 },
          connect: vi.fn(() => {
            connectedGainValue = gainNode.gain.value;
          }),
          disconnect: vi.fn(),
        };
        return gainNode as unknown as GainNode;
      }
    }

    (globalThis as { window?: unknown }).window = {
      AudioContext: MockAudioContext,
      localStorage: {
        getItem: () => null,
        setItem: () => {},
      },
    };

    try {
      audioEngine.dispose();
      audioEngine.unlock();
      expect(resumedCount).toBe(1);
      expect(audioEngine.isRunning()).toBe(true);

      audioEngine.playHeavyCleave();
      expect(startedCount).toBe(1);
      expect(connectedGainValue).toBeGreaterThan(0);
      expect(createdChannelData).not.toBeNull();
      const peak = Math.max(...Array.from(createdChannelData ?? [], (v) => Math.abs(v)));
      expect(peak).toBeGreaterThan(0.2);
    } finally {
      audioEngine.dispose();
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  });

  it('backs every SfxKey with a non-empty static CC0 OGG file in public/assets/audio', () => {
    const requiredKeys: SfxKey[] = [
      'slash_0',
      'slash_1',
      'slash_2',
      'heavy_cleave',
      'hit',
      'crit',
      'heal',
      'loot',
      'levelup',
      'enhance_ok',
      'enhance_fail',
      'trade',
    ];
    const clientPublicDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public');

    for (const key of requiredKeys) {
      const urls = STATIC_AUDIO_URLS[key];
      expect(urls?.length).toBeGreaterThan(0);
      const rel = urls![0]!.replace(/^\//, '');
      const absPath = path.join(clientPublicDir, rel);
      expect(fs.existsSync(absPath)).toBe(true);
      const bytes = fs.readFileSync(absPath);
      expect(bytes.byteLength).toBeGreaterThan(4096);
      expect(bytes.subarray(0, 4).toString('ascii')).toBe('OggS');
    }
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

  it('projects world coordinates and player yaw consistently for minimap and world map', () => {
    // North (-Z) -> top (-my), South (+Z) -> bottom (+my), East (+X) -> right (+mx), West (-X) -> left (-mx)
    expect(worldToMapPoint(0, -150, 300, 500)).toEqual({ mx: 0, my: -125 });
    expect(worldToMapPoint(0, 150, 300, 500)).toEqual({ mx: 0, my: 125 });
    expect(worldToMapPoint(150, 0, 300, 500)).toEqual({ mx: 125, my: 0 });
    expect(worldToMapPoint(-150, 0, 300, 500)).toEqual({ mx: -125, my: 0 });

    expect(mapPointToWorld(125, -125, 300, 500)).toEqual({ x: 150, z: -150 });
    expect(mapPointToWorld(999, -999, 300, 500)).toEqual({ x: 300, z: -300 });

    // yaw = Math.atan2(dx, dz): North(0,-1)=π -> 0°, East(1,0)=π/2 -> 90°, South(0,1)=0 -> 180°, West(-1,0)=-π/2 -> 270°
    expect(yawToMapHeadingDeg(Math.PI)).toBeCloseTo(0, 5);
    expect(yawToMapHeadingDeg(Math.PI / 2)).toBeCloseTo(90, 5);
    expect(yawToMapHeadingDeg(0)).toBeCloseTo(180, 5);
    expect(yawToMapHeadingDeg(-Math.PI / 2)).toBeCloseTo(270, 5);
    expect(yawToMapHeadingDeg((3 * Math.PI) / 4)).toBeCloseTo(45, 5);
    expect(yawToMapHeadingDeg((-3 * Math.PI) / 4)).toBeCloseTo(315, 5);

    expect(formatCompassDirection(Math.PI)).toBe('正北');
    expect(formatCompassDirection((3 * Math.PI) / 4)).toBe('东北');
    expect(formatCompassDirection(Math.PI / 2)).toBe('正东');
    expect(formatCompassDirection(Math.PI / 4)).toBe('东南');
    expect(formatCompassDirection(0)).toBe('正南');
    expect(formatCompassDirection(-Math.PI / 4)).toBe('西南');
    expect(formatCompassDirection(-Math.PI / 2)).toBe('正西');
    expect(formatCompassDirection((-3 * Math.PI) / 4)).toBe('西北');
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
        '../../../../assets/processed',
      );

      const bladeCharacterFiles = ['blade_male_t0.glb', 'blade_female_t0.glb'];
      for (const tier of [1, 2, 3, 4, 5]) {
        for (const gender of ['male', 'female']) {
          for (const faction of ['righteous', 'evil']) {
            bladeCharacterFiles.push(`blade_${gender}_t${tier}_${faction}.glb`);
          }
        }
      }

      for (const fileName of bladeCharacterFiles) {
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

      const bladeWeaponFiles = ['blade_wp_lv1.glb'];
      for (let lv = 10; lv <= 100; lv += 10) {
        for (const faction of ['righteous', 'evil']) {
          bladeWeaponFiles.push(`blade_wp_lv${lv}_${faction}.glb`);
        }
      }

      for (const fileName of bladeWeaponFiles) {
        const wpBuf = fs.readFileSync(path.join(modelsDir, 'weapons/blade', fileName));
        const wpGltf = await loader.parseAsync(
          wpBuf.buffer.slice(wpBuf.byteOffset, wpBuf.byteOffset + wpBuf.byteLength),
          '',
        );
        wpGltf.scene.updateMatrixWorld(true);
        const wpBox = new THREE.Box3().setFromObject(wpGltf.scene);
        expect(wpBox.min.y, `${fileName} min.y`).toBeLessThan(0);
        expect(wpBox.max.y, `${fileName} max.y`).toBeGreaterThan(0.5);
      }

      // Regression check: Mixamo blade grip orientation on blade_male_t0.glb
      const orientBuf = fs.readFileSync(path.join(modelsDir, 'characters/blade_male_t0.glb'));
      const orientGltf = await loader.parseAsync(
        orientBuf.buffer.slice(orientBuf.byteOffset, orientBuf.byteOffset + orientBuf.byteLength),
        '',
      );
      const orientWrapper = new THREE.Group();
      orientWrapper.add(orientGltf.scene);
      orientWrapper.rotation.y = resolveHumanoidFacingYaw(orientGltf.scene);
      orientWrapper.updateMatrixWorld(true);
      const rSocket = orientGltf.scene.getObjectByName('weapon_socket_r');
      expect(rSocket).toBeDefined();

      const animsDir = path.resolve(modelsDir, 'animations/humanoid');
      const loadAnim = (relPath: string, name: string) => {
        const raw = JSON.parse(
          fs.readFileSync(path.join(animsDir, relPath), 'utf8'),
        ) as RawAnimationClip;
        return buildClipFromRaw(raw, orientGltf.scene, name)!;
      };

      const checkStance = (relPath: string, name: string, minTipZ: number) => {
        const clip = loadAnim(relPath, name);
        const mixer = new THREE.AnimationMixer(orientGltf.scene);
        const action = mixer.clipAction(clip);
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
        action.play();
        mixer.setTime(0);
        orientWrapper.updateMatrixWorld(true);
        const qW = new THREE.Quaternion();
        rSocket!.getWorldQuaternion(qW);
        const tip = new THREE.Vector3(0, 1, 0).applyQuaternion(qW);
        const edge = new THREE.Vector3(0, 0, 1).applyQuaternion(qW);
        const flat = new THREE.Vector3(1, 0, 0).applyQuaternion(qW);
        expect(tip.z, `${name} tip.z`).toBeGreaterThan(minTipZ);
        expect(edge.y, `${name} edge.y`).toBeLessThan(-0.9);
        expect(Math.abs(flat.y), `${name} flat.y`).toBeLessThan(0.25);
        mixer.stopAllAction();
      };

      checkStance('shared/idle.json', 'idle', 0.55);
      checkStance('shared/walk.json', 'walk', 0.9);

      for (const slashName of ['slash_01', 'slash_02', 'slash_03'] as const) {
        const clip = loadAnim(`blade/${slashName}.json`, slashName);
        const combat = resolveBladeSlashPlayback(slashName, clip.duration, 'combat');
        const preview = resolveBladeSlashPlayback(slashName, clip.duration, 'preview');

        if (slashName === 'slash_03') {
          expect(clip.duration, `${slashName} raw duration`).toBeGreaterThanOrEqual(1.8);
          expect(clip.duration, `${slashName} raw duration`).toBeLessThanOrEqual(2.3);
          expect(combat.durationMs, `${slashName} combat duration`).toBeGreaterThanOrEqual(1000);
          expect(combat.durationMs, `${slashName} combat duration`).toBeLessThanOrEqual(1300);
          expect(
            combat.durationMs * combat.vfxRatio,
            `${slashName} hit VFX within basic cooldown`,
          ).toBeLessThanOrEqual(BLADE_SKILLS.blade_putong_zhanji.cooldownSec * 1000);
          expect(combat.playSpeed, `${slashName} combat playSpeed`).toBeGreaterThanOrEqual(1.4);
          expect(combat.playSpeed, `${slashName} combat playSpeed`).toBeLessThanOrEqual(2.1);
          expect(preview.durationMs, `${slashName} preview duration`).toBeGreaterThanOrEqual(1350);
          expect(preview.durationMs, `${slashName} preview duration`).toBeLessThanOrEqual(1750);
        } else {
          expect(clip.duration, `${slashName} trimmed raw duration`).toBeGreaterThanOrEqual(0.8);
          expect(clip.duration, `${slashName} trimmed raw duration`).toBeLessThanOrEqual(1.15);
          expect(combat.durationMs, `${slashName} combat duration`).toBeGreaterThanOrEqual(600);
          expect(combat.durationMs, `${slashName} combat duration <= basic cooldown`).toBeLessThanOrEqual(
            BLADE_SKILLS.blade_putong_zhanji.cooldownSec * 1000,
          );
          expect(combat.playSpeed, `${slashName} combat playSpeed`).toBeGreaterThanOrEqual(1.1);
          expect(combat.playSpeed, `${slashName} combat playSpeed`).toBeLessThanOrEqual(1.8);
          expect(preview.durationMs, `${slashName} preview duration`).toBeGreaterThanOrEqual(750);
          expect(preview.durationMs, `${slashName} preview duration`).toBeLessThanOrEqual(1050);
        }

        const mixer = new THREE.AnimationMixer(orientGltf.scene);
        const action = mixer.clipAction(clip);
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
        action.play();
        let maxSpeed = 0;
        let peakDotEdge = 0;
        let prevTipPos: THREE.Vector3 | null = null;
        for (let t = 0; t <= clip.duration; t += 0.03) {
          mixer.setTime(t);
          orientWrapper.updateMatrixWorld(true);
          const sockPos = new THREE.Vector3();
          const qW = new THREE.Quaternion();
          rSocket!.getWorldPosition(sockPos);
          rSocket!.getWorldQuaternion(qW);
          const tipPos = sockPos.add(new THREE.Vector3(0, 0.85, 0).applyQuaternion(qW));
          if (prevTipPos) {
            const vel = tipPos.clone().sub(prevTipPos).divideScalar(0.03);
            const spd = vel.length();
            if (spd > maxSpeed) {
              maxSpeed = spd;
              const edge = new THREE.Vector3(0, 0, 1).applyQuaternion(qW);
              peakDotEdge = vel.normalize().dot(edge);
            }
          }
          prevTipPos = tipPos;
        }
        expect(peakDotEdge, `${slashName} peak edge dot`).toBeGreaterThan(0.85);
        mixer.stopAllAction();
      }
    } finally {
      g.window = prevWindow;
      g.document = prevDocument;
      g.self = prevSelf;
      g.createImageBitmap = prevCreateImageBitmap;
      g.Image = prevImage;
    }
  });

  it('selects run and scales locomotion timeScale with world speed to prevent foot sliding', () => {
    expect(resolveLocomotionAnim(2.0, false)).toBe('walk');
    expect(resolveLocomotionAnim(8.5, false)).toBe('run');
    expect(resolveLocomotionAnim(2.0, true)).toBe('run');

    const walkScale = resolveLocomotionTimeScale('walk', 2.0, false);
    const runBaseScale = resolveLocomotionTimeScale('run', 8.5, false);
    const runQinggongScale = resolveLocomotionTimeScale('run', 12.0, true);

    expect(walkScale).toBeCloseTo(2.0 / 1.35, 2);
    expect(runBaseScale).toBeCloseTo(2.0, 2);
    expect(runQinggongScale).toBeGreaterThan(runBaseScale);
    expect(runQinggongScale).toBeLessThanOrEqual(2.65);
  });
});
