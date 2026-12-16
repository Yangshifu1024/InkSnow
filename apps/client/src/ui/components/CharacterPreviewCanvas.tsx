import {
  Component,
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { OrbitControls } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import gsap from 'gsap';
import * as THREE from 'three';
import {
  CLOAK_DYE_PALETTE,
  HUMANOID_MOUNT_CALIBRATION,
  getEnhanceVfxSpec,
  resolveCharacterModelUrl,
  resolveCloakVisual,
  resolveWeaponVisual,
  type ResolvedCharacterModel,
} from '@inksnow/shared';
import {
  buildBladeSlashClips,
  buildSharedBaseClips,
  loadBladeSlashClips,
  loadSharedBaseClips,
  resolveBladeSlashPlayback,
  resolveHumanoidFacingYaw,
  type BladeClipName,
} from '../../game/BladeAnimLoader.js';
import { FramePacer } from '../../game/FramePacer.js';
import { cloneGltfScene, disposeObject3D, loadGltfCached } from '../../game/gltfLoader.js';
import {
  createAdaptiveRenderer,
  isWebGPURendererInstance,
} from '../../game/rendererFactory.js';
import { useHudStore } from '../../state/hudStore.js';
import type { CharacterPreviewState } from '../../game/types.js';

export interface CharacterPreviewHandle {
  playSlashShowcase: () => void;
}

export interface CharacterPreviewCanvasProps {
  state: CharacterPreviewState;
  onResolvedChange?: (resolved: ResolvedCharacterModel) => void;
  className?: string;
}

class PreviewErrorBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    return this.state.hasError ? this.props.fallback : this.props.children;
  }
}

interface PreviewRigState {
  modelGroup: THREE.Group;
  mixer: THREE.AnimationMixer | null;
  idleAction: THREE.AnimationAction | null;
  slashActions: Partial<Record<BladeClipName, THREE.AnimationAction>>;
  activeAction: THREE.AnimationAction | null;
  weaponMount: THREE.Group | null;
  offhandMount: THREE.Group | null;
  cloakMount: THREE.Group | null;
  cloakBasePitch: number;
  attachedWeapon: THREE.Object3D | null;
  attachedOffhand: THREE.Object3D | null;
  attachedCloak: THREE.Object3D | null;
  weaponClonedMats: THREE.Material[];
  cloakClonedMats: THREE.Material[];
}

function getFactionRingColors(faction: CharacterPreviewState['faction']) {
  if (faction === 'righteous') {
    return { hex: '#4db6ff', emissive: '#38bdf8', rim: '#78c4f4' };
  }
  if (faction === 'evil') {
    return { hex: '#ef4444', emissive: '#e11d48', rim: '#f05e64' };
  }
  return { hex: '#d9a74a', emissive: '#b47d2a', rim: '#e9c88a' };
}

function applyMaterialTint(params: {
  root: THREE.Object3D;
  tintHex: string;
  emissiveHex?: string;
  emissiveIntensity?: number;
  metallicBoost?: number;
  outList: THREE.Material[];
}): void {
  const tintCol = new THREE.Color(params.tintHex);
  const emIntensity = params.emissiveIntensity ?? 0;
  const emCol =
    params.emissiveHex && emIntensity > 0 ? new THREE.Color(params.emissiveHex) : null;

  params.root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const clonedMats = mats.map((raw) => {
      const cloned = raw.clone();
      if (cloned instanceof THREE.MeshStandardMaterial) {
        cloned.color.multiply(tintCol);
        if (emCol) {
          cloned.emissive.copy(emCol);
          cloned.emissiveIntensity = 1.0 + emIntensity;
          cloned.toneMapped = false;
        }
        if (params.metallicBoost) {
          cloned.metalness = Math.min(1, cloned.metalness + params.metallicBoost);
        }
      } else if (cloned instanceof THREE.MeshBasicMaterial) {
        cloned.color.multiply(tintCol);
      }
      params.outList.push(cloned);
      return cloned;
    });
    mesh.material = Array.isArray(mesh.material) ? clonedMats : clonedMats[0];
  });
}

function createBoneMounts(
  sect: CharacterPreviewState['sect'],
  modelRoot: THREE.Object3D,
): {
  weaponMount: THREE.Group | null;
  offhandMount: THREE.Group | null;
  cloakMount: THREE.Group | null;
  cloakBasePitch: number;
} {
  const cal = HUMANOID_MOUNT_CALIBRATION[sect] ?? HUMANOID_MOUNT_CALIBRATION.blade;
  const nodes: THREE.Object3D[] = [];
  let isMixamoRig = false;

  modelRoot.traverse((obj) => {
    nodes.push(obj);
    if (obj.name.includes('mixamorig')) isMixamoRig = true;
  });

  const aliases: Record<string, string[]> = {
    R_Hand: ['R_Hand', 'mixamorigRightHand'],
    L_Hand: ['L_Hand', 'mixamorigLeftHand'],
    Spine02: ['Spine02', 'mixamorigSpine2'],
    Hip: ['Hip', 'mixamorigHips'],
  };
  const findBone = (boneName: string): THREE.Object3D | null => {
    const candidates = aliases[boneName] ?? [boneName];
    for (const candidate of candidates) {
      const hit = nodes.find(
        (n) => n.name === candidate || n.name.replace(/:/g, '') === candidate,
      );
      if (hit) return hit;
    }
    return null;
  };

  let weaponMount: THREE.Group | null = null;
  const mainSocketName =
    cal.weapon.boneName === 'R_Hand'
      ? 'weapon_socket_r'
      : cal.weapon.boneName === 'L_Hand'
        ? 'weapon_socket_l'
        : null;
  const mainSocket = mainSocketName ? findBone(mainSocketName) : null;
  const mainBone = mainSocket ?? findBone(cal.weapon.boneName);
  if (mainBone) {
    const mount = new THREE.Group();
    mount.name = 'preview_weapon_mount';
    mount.rotation.order = 'YXZ';
    if (mainSocket) {
      mount.position.set(0, 0, 0);
      mount.rotation.set(0, 0, 0);
      mount.scale.setScalar(1);
    } else if (isMixamoRig && cal.weapon.boneName === 'R_Hand' && !cal.offhandWeapon) {
      mount.position.set(0, 0.045, 0.015);
      mount.rotation.set((-75 * Math.PI) / 180, -Math.PI / 2, 0);
      mount.scale.setScalar(0.72);
    } else {
      mount.position.set(...cal.weapon.position);
      mount.rotation.set(...cal.weapon.rotation);
      mount.scale.setScalar(cal.weapon.scale);
    }
    mainBone.add(mount);
    weaponMount = mount;
  }

  let offhandMount: THREE.Group | null = null;
  if (cal.offhandWeapon) {
    const offSocketName =
      cal.offhandWeapon.boneName === 'R_Hand'
        ? 'weapon_socket_r'
        : cal.offhandWeapon.boneName === 'L_Hand'
          ? 'weapon_socket_l'
          : null;
    const offSocket = offSocketName ? findBone(offSocketName) : null;
    const offBone = offSocket ?? findBone(cal.offhandWeapon.boneName);
    if (offBone) {
      const mount = new THREE.Group();
      mount.name = 'preview_offhand_mount';
      mount.rotation.order = 'YXZ';
      if (offSocket) {
        mount.position.set(0, 0, 0);
        mount.rotation.set(0, 0, 0);
        mount.scale.setScalar(1);
      } else {
        mount.position.set(...cal.offhandWeapon.position);
        mount.rotation.set(...cal.offhandWeapon.rotation);
        mount.scale.setScalar(cal.offhandWeapon.scale);
      }
      offBone.add(mount);
      offhandMount = mount;
    }
  }

  let cloakMount: THREE.Group | null = null;
  const spine02 = findBone(cal.cloak.boneName);
  if (spine02) {
    const mount = new THREE.Group();
    mount.name = 'preview_cloak_mount';
    mount.rotation.order = 'YXZ';
    mount.position.set(...cal.cloak.position);
    mount.rotation.set(...cal.cloak.rotation);
    mount.scale.setScalar(cal.cloak.scale);
    spine02.add(mount);
    cloakMount = mount;
  }

  return {
    weaponMount,
    offhandMount,
    cloakMount,
    cloakBasePitch: cal.cloak.rotation[0],
  };
}

interface PreviewSceneContentProps {
  state: CharacterPreviewState;
  onResolvedChange?: (resolved: ResolvedCharacterModel) => void;
  bindShowcase: (fn: () => void) => void;
}

function createPreviewStudioEnvTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0.0, '#fff8eb');
    grad.addColorStop(0.45, '#e6f2fa');
    grad.addColorStop(0.75, '#c2c7be');
    grad.addColorStop(1.0, '#9e8d76');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 256);

    const drawSoftbox = (cx: number, cy: number, radius: number, alpha: number) => {
      const box = ctx.createRadialGradient(cx, cy, 4, cx, cy, radius);
      box.addColorStop(0.0, `rgba(255, 250, 238, ${alpha})`);
      box.addColorStop(0.45, `rgba(255, 245, 224, ${alpha * 0.45})`);
      box.addColorStop(1.0, 'rgba(255, 245, 224, 0)');
      ctx.fillStyle = box;
      ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
    };
    drawSoftbox(360, 68, 110, 0.92);
    drawSoftbox(148, 86, 95, 0.68);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.needsUpdate = true;
  return tex;
}

function createPreviewBackdropTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const bgGrad = ctx.createLinearGradient(0, 0, 0, 512);
    bgGrad.addColorStop(0.0, '#23333e');
    bgGrad.addColorStop(0.55, '#19252e');
    bgGrad.addColorStop(1.0, '#121b22');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, 512, 512);

    const glow = ctx.createRadialGradient(256, 260, 12, 256, 260, 235);
    glow.addColorStop(0.0, 'rgba(217, 167, 74, 0.16)');
    glow.addColorStop(0.5, 'rgba(120, 196, 244, 0.08)');
    glow.addColorStop(1.0, 'rgba(18, 27, 34, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 512, 512);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function PreviewSceneContent({
  state,
  onResolvedChange,
  bindShowcase,
}: PreviewSceneContentProps) {
  const { gl, scene } = useThree();
  const stageRootRef = useRef<THREE.Group>(null);
  const ringMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const rimLightRef = useRef<THREE.DirectionalLight>(null);

  useEffect(() => {
    const prevBackground = scene.background;
    const prevEnv = scene.environment;
    const prevEnvIntensity = scene.environmentIntensity;

    const backdropTex = createPreviewBackdropTexture();
    const envTex = createPreviewStudioEnvTexture();
    let pmremTarget: THREE.WebGLRenderTarget | null = null;

    scene.background = backdropTex;
    if (!isWebGPURendererInstance(gl)) {
      try {
        const pmrem = new THREE.PMREMGenerator(gl as unknown as THREE.WebGLRenderer);
        pmremTarget = pmrem.fromEquirectangular(envTex);
        scene.environment = pmremTarget.texture;
        pmrem.dispose();
      } catch {
        scene.environment = envTex;
      }
    } else {
      scene.environment = envTex;
    }
    scene.environmentIntensity = 1.25;

    return () => {
      scene.background = prevBackground;
      scene.environment = prevEnv;
      scene.environmentIntensity = prevEnvIntensity;
      backdropTex.dispose();
      envTex.dispose();
      pmremTarget?.dispose();
    };
  }, [gl, scene]);

  const rigRef = useRef<PreviewRigState | null>(null);
  const modelSeqRef = useRef(0);
  const equipSeqRef = useRef(0);
  const slashIdxRef = useRef(0);
  const enhanceRef = useRef(state.weaponEnhance ?? 0);
  enhanceRef.current = state.weaponEnhance ?? 0;

  const [torusGeo] = useState(() => {
    const geo = new THREE.TorusGeometry(1.14, 0.032, 14, 72);
    geo.rotateX(Math.PI / 2);
    return geo;
  });

  useEffect(() => {
    return () => {
      torusGeo.dispose();
    };
  }, [torusGeo]);

  const disposeClonedEquipment = useCallback((rig: PreviewRigState) => {
    if (rig.attachedWeapon) {
      rig.attachedWeapon.removeFromParent();
      rig.attachedWeapon = null;
    }
    if (rig.attachedOffhand) {
      rig.attachedOffhand.removeFromParent();
      rig.attachedOffhand = null;
    }
    if (rig.attachedCloak) {
      rig.attachedCloak.removeFromParent();
      rig.attachedCloak = null;
    }
    for (const mat of rig.weaponClonedMats) mat.dispose();
    for (const mat of rig.cloakClonedMats) mat.dispose();
    rig.weaponClonedMats = [];
    rig.cloakClonedMats = [];
  }, []);

  const disposeRig = useCallback(
    (rig: PreviewRigState | null) => {
      if (!rig) return;
      disposeClonedEquipment(rig);
      rig.mixer?.stopAllAction();
      rig.modelGroup.removeFromParent();
      disposeObject3D(rig.modelGroup, {
        disposeGeometries: false,
        disposeMaterials: false,
        disposeTextures: false,
      });
    },
    [disposeClonedEquipment],
  );

  const syncEquipment = useCallback(
    async (rig: PreviewRigState, previewState: CharacterPreviewState) => {
      const seq = ++equipSeqRef.current;
      disposeClonedEquipment(rig);

      const weaponSpec = resolveWeaponVisual(
        previewState.weaponItemId ?? '',
        previewState.sect,
        undefined,
        previewState.faction,
      );
      const weaponEnhance = previewState.weaponEnhance ?? 0;
      const enhSpec = getEnhanceVfxSpec(weaponEnhance, previewState.faction);

      if (weaponSpec.url && (rig.weaponMount || rig.offhandMount)) {
        const gltf = await loadGltfCached(weaponSpec.url);
        if (gltf && rigRef.current === rig && equipSeqRef.current === seq) {
          if (rig.weaponMount) {
            const wNode = cloneGltfScene(gltf, false);
            wNode.name = 'preview_weapon_mesh';
            rig.weaponMount.add(wNode);
            applyMaterialTint({
              root: wNode,
              tintHex: weaponSpec.tintHex,
              emissiveHex: enhSpec.primaryHex,
              emissiveIntensity: weaponEnhance > 0 ? enhSpec.emissiveIntensity * 0.55 : 0,
              metallicBoost: weaponSpec.metallicBoost,
              outList: rig.weaponClonedMats,
            });
            rig.attachedWeapon = wNode;
          }
          if (rig.offhandMount) {
            const oNode = cloneGltfScene(gltf, false);
            oNode.name = 'preview_offhand_mesh';
            rig.offhandMount.add(oNode);
            applyMaterialTint({
              root: oNode,
              tintHex: weaponSpec.tintHex,
              emissiveHex: enhSpec.primaryHex,
              emissiveIntensity: weaponEnhance > 0 ? enhSpec.emissiveIntensity * 0.55 : 0,
              metallicBoost: weaponSpec.metallicBoost,
              outList: rig.weaponClonedMats,
            });
            rig.attachedOffhand = oNode;
          }
        }
      }

      const cloakSpec =
        !previewState.hideCloak && previewState.cloakId
          ? resolveCloakVisual(previewState.cloakId, previewState.faction)
          : null;
      if (cloakSpec?.url && rig.cloakMount) {
        const gltf = await loadGltfCached(cloakSpec.url);
        if (gltf && rigRef.current === rig && equipSeqRef.current === seq) {
          const cNode = cloneGltfScene(gltf, false);
          cNode.name = 'preview_cloak_mesh';
          rig.cloakMount.add(cNode);
          const dyePalette =
            CLOAK_DYE_PALETTE[previewState.cloakDye ?? 'default'] ??
            CLOAK_DYE_PALETTE.default;
          applyMaterialTint({
            root: cNode,
            tintHex: dyePalette.hex,
            emissiveHex: dyePalette.emissiveHex,
            emissiveIntensity:
              (previewState.cloakDye ?? 'default') === 'default' ? 0.06 : 0.18,
            outList: rig.cloakClonedMats,
          });
          rig.attachedCloak = cNode;
        }
      }
    },
    [disposeClonedEquipment],
  );

  // Smooth GSAP faction ring & rim light color shift
  useEffect(() => {
    const colors = getFactionRingColors(state.faction);
    if (ringMatRef.current) {
      const targetColor = new THREE.Color(colors.hex);
      const targetEmissive = new THREE.Color(colors.emissive);
      gsap.to(ringMatRef.current.color, {
        r: targetColor.r,
        g: targetColor.g,
        b: targetColor.b,
        duration: 0.35,
        ease: 'power2.out',
      });
      gsap.to(ringMatRef.current.emissive, {
        r: targetEmissive.r,
        g: targetEmissive.g,
        b: targetEmissive.b,
        duration: 0.35,
        ease: 'power2.out',
      });
    }
    if (rimLightRef.current) {
      const targetRim = new THREE.Color(colors.rim);
      gsap.to(rimLightRef.current.color, {
        r: targetRim.r,
        g: targetRim.g,
        b: targetRim.b,
        duration: 0.35,
        ease: 'power2.out',
      });
    }
  }, [state.faction]);

  const resolvedModel = resolveCharacterModelUrl({
    sect: state.sect,
    gender: state.gender,
    jobTier: state.jobTier,
    faction: state.faction,
  });

  useEffect(() => {
    onResolvedChange?.(resolvedModel);
  }, [
    onResolvedChange,
    resolvedModel.key,
    resolvedModel.requestedKey,
    resolvedModel.url,
    resolvedModel.isFallback,
  ]);

  const stateRef = useRef(state);
  stateRef.current = state;

  // Load character base GLB when sect/gender/jobTier/faction resolved URL changes
  useEffect(() => {
    let cancelled = false;
    const seq = ++modelSeqRef.current;

    void (async () => {
      const [gltf, sharedRaw, bladeRaw] = await Promise.all([
        loadGltfCached(resolvedModel.url),
        loadSharedBaseClips(),
        loadBladeSlashClips(),
      ]);
      if (cancelled || modelSeqRef.current !== seq || !gltf || !stageRootRef.current) return;

      disposeRig(rigRef.current);
      rigRef.current = null;

      const cloned = cloneGltfScene(gltf, true);
      const facingYaw = resolveHumanoidFacingYaw(cloned);
      const modelWrapper = new THREE.Group();
      modelWrapper.name = 'preview_character_yaw';
      modelWrapper.rotation.y = facingYaw;
      modelWrapper.add(cloned);

      const modelGroup = new THREE.Group();
      modelGroup.name = 'preview_character_root';
      modelGroup.add(modelWrapper);
      modelGroup.scale.setScalar(1.88);
      stageRootRef.current.add(modelGroup);

      gsap.fromTo(
        modelGroup.scale,
        { x: 1.76, y: 1.76, z: 1.76 },
        { x: 1.88, y: 1.88, z: 1.88, duration: 0.28, ease: 'power2.out' },
      );

      const mixer = new THREE.AnimationMixer(cloned);
      let idleAction: THREE.AnimationAction | null = null;
      const slashActions: Partial<Record<BladeClipName, THREE.AnimationAction>> = {};

      const sharedClips = buildSharedBaseClips(cloned, sharedRaw);
      const slashClips = buildBladeSlashClips(cloned, bladeRaw);

      if (sharedClips.idle) {
        idleAction = mixer.clipAction(sharedClips.idle);
      } else if (gltf.animations.length > 0) {
        const fallbackIdle =
          gltf.animations.find((c) => c.name.toLowerCase().includes('idle')) ??
          gltf.animations[0];
        if (fallbackIdle) idleAction = mixer.clipAction(fallbackIdle);
      }

      (['slash_01', 'slash_02', 'slash_03'] as BladeClipName[]).forEach((name) => {
        const clip = slashClips[name];
        if (clip) {
          const action = mixer.clipAction(clip);
          action.setLoop(THREE.LoopOnce, 1);
          action.clampWhenFinished = true;
          slashActions[name] = action;
        }
      });

      if (idleAction) {
        idleAction.setLoop(THREE.LoopRepeat, Infinity);
        idleAction.play();
      }

      const mounts = createBoneMounts(stateRef.current.sect, cloned);
      const rig: PreviewRigState = {
        modelGroup,
        mixer,
        idleAction,
        slashActions,
        activeAction: idleAction,
        ...mounts,
        attachedWeapon: null,
        attachedOffhand: null,
        attachedCloak: null,
        weaponClonedMats: [],
        cloakClonedMats: [],
      };

      mixer.addEventListener('finished', (evt) => {
        if (rigRef.current !== rig) return;
        const finishedAction = evt.action;
        if (finishedAction !== rig.idleAction && rig.idleAction) {
          rig.idleAction.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
          finishedAction.crossFadeTo(rig.idleAction, 0.22, false);
          rig.activeAction = rig.idleAction;
        }
      });

      rigRef.current = rig;
      void syncEquipment(rig, stateRef.current);
    })();

    return () => {
      cancelled = true;
    };
  }, [resolvedModel.url, state.sect, disposeRig, syncEquipment]);

  // Dispose rig on full unmount
  useEffect(() => {
    return () => {
      disposeRig(rigRef.current);
      rigRef.current = null;
    };
  }, [disposeRig]);

  // Refresh equipment without reloading character GLB
  useEffect(() => {
    if (!rigRef.current) return;
    void syncEquipment(rigRef.current, state);
  }, [
    state.sect,
    state.faction,
    state.weaponItemId,
    state.weaponEnhance,
    state.cloakId,
    state.cloakDye,
    state.hideCloak,
    syncEquipment,
  ]);

  useEffect(() => {
    bindShowcase(() => {
      const rig = rigRef.current;
      if (!rig || !rig.mixer) return;
      const order: BladeClipName[] = ['slash_01', 'slash_02', 'slash_03'];
      const key = order[slashIdxRef.current % order.length];
      slashIdxRef.current += 1;
      const targetAction = rig.slashActions[key];
      if (!targetAction) return;

      const prevAction = rig.activeAction;
      const playback = resolveBladeSlashPlayback(key, targetAction.getClip().duration, 'preview');
      targetAction.reset().setEffectiveTimeScale(playback.playSpeed).setEffectiveWeight(1).play();
      if (prevAction && prevAction !== targetAction) {
        prevAction.crossFadeTo(targetAction, 0.12, false);
      }
      rig.activeAction = targetAction;
    });
  }, [bindShowcase]);

  useFrame((clockState, delta) => {
    const dt = Math.min(delta, 0.05);
    const rig = rigRef.current;
    if (!rig) return;

    rig.mixer?.update(dt);

    const t = clockState.clock.elapsedTime;
    if (rig.cloakMount) {
      rig.cloakMount.rotation.x = rig.cloakBasePitch + Math.sin(t * 2.1) * 0.05;
    }

    if (enhanceRef.current >= 13 && rig.weaponClonedMats.length > 0) {
      const rainbowHue = (t * 0.35) % 1;
      const rainbowCol = new THREE.Color().setHSL(rainbowHue, 0.92, 0.58);
      for (const mat of rig.weaponClonedMats) {
        if (mat instanceof THREE.MeshStandardMaterial) {
          mat.emissive.copy(rainbowCol);
        }
      }
    }
  });

  const initialRing = getFactionRingColors(state.faction);

  return (
    <>
      <ambientLight intensity={0.48} color="#fff9ef" />
      <hemisphereLight args={['#f4f9ff', '#8f7d64', 1.2]} />
      <directionalLight position={[3.2, 5.2, 4.8]} intensity={2.35} color="#fff6e6" />
      <directionalLight position={[-3.4, 2.8, 3.6]} intensity={1.15} color="#dceeff" />
      <directionalLight
        ref={rimLightRef}
        position={[-2.6, 3.4, -3.6]}
        intensity={1.45}
        color={initialRing.rim}
      />
      <pointLight position={[0.4, 3.2, 2.2]} intensity={1.4} distance={10} decay={2} color="#fff2d8" />

      <OrbitControls
        enablePan={false}
        minDistance={2.3}
        maxDistance={6.6}
        minPolarAngle={0.45}
        maxPolarAngle={Math.PI / 2 - 0.04}
        enableDamping
        dampingFactor={0.12}
        target={[0, 0.98, 0]}
      />

      <group ref={stageRootRef}>
        <mesh position={[0, -0.08, 0]}>
          <cylinderGeometry args={[1.12, 1.24, 0.16, 48]} />
          <meshStandardMaterial color="#42505a" roughness={0.62} metalness={0.22} />
        </mesh>

        <mesh position={[0, 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[1.1, 48]} />
          <meshStandardMaterial
            color="#2c3740"
            emissive="#25323b"
            emissiveIntensity={0.45}
            roughness={0.7}
            metalness={0.15}
          />
        </mesh>

        <mesh geometry={torusGeo} position={[0, 0.005, 0]}>
          <meshStandardMaterial
            ref={ringMatRef}
            color={initialRing.hex}
            emissive={initialRing.emissive}
            emissiveIntensity={0.65}
            roughness={0.35}
            metalness={0.35}
          />
        </mesh>
      </group>
    </>
  );
}

export const CharacterPreviewCanvas = forwardRef<
  CharacterPreviewHandle,
  CharacterPreviewCanvasProps
>(function CharacterPreviewCanvas({ state, onResolvedChange, className }, ref) {
  const fpsCap = useHudStore((s) => s.fpsCap);
  const showcaseFnRef = useRef<(() => void) | null>(null);

  const bindShowcase = useCallback((fn: () => void) => {
    showcaseFnRef.current = fn;
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      playSlashShowcase: () => showcaseFnRef.current?.(),
    }),
    [],
  );

  return (
    <div className={className ?? 'relative h-full w-full'}>
      <PreviewErrorBoundary
        fallback={
          <div className="flex h-full w-full items-center justify-center rounded-xl border border-[#8e6d36]/40 bg-[#141a1d]/80 px-4 text-center text-xs text-[#d9a74a]">
            当前浏览器暂不支持 3D 角色展示台，不影响登录与创建角色
          </div>
        }
      >
        <Canvas
          className="h-full w-full outline-none touch-none"
          frameloop={fpsCap === 0 ? 'always' : 'demand'}
          dpr={[1, 1.5]}
          camera={{ fov: 40, near: 0.1, far: 100, position: [0, 1.88, 3.85] }}
          gl={(defaults) =>
            createAdaptiveRenderer(defaults.canvas, {
              alpha: false,
              stencil: false,
              shadows: false,
            })
          }
        >
          <FramePacer maxFps={fpsCap} />
          <PreviewSceneContent
            state={state}
            onResolvedChange={onResolvedChange}
            bindShowcase={bindShowcase}
          />
        </Canvas>
      </PreviewErrorBoundary>
    </div>
  );
});
