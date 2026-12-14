import {
  AnimationGroup,
  ArcRotateCamera,
  Color3,
  Color4,
  DirectionalLight,
  Engine,
  GlowLayer,
  HemisphericLight,
  LoadAssetContainerAsync,
  Material,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  PointLight,
  PointerEventTypes,
  Quaternion,
  Scene,
  StandardMaterial,
  TransformNode,
  Vector3,
  type AssetContainer,
  type PointerInfo,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF';
import {
  CHARACTER_ASSET_MANIFEST,
  CLOAK_DYE_PALETTE,
  HUMANOID_MOUNT_CALIBRATION,
  SECT_CONFIGS,
  getEnhanceVfxSpec,
  resolveCharacterModelUrl,
  resolveCloakVisual,
  resolveWeaponVisual,
  type CloakDye,
  type Faction,
  type Gender,
  type ResolvedCharacterModel,
  type SectId,
} from '@inksnow/shared';
import {
  buildBladeSlashGroups,
  buildSharedBaseAnimGroups,
  loadBladeSlashClips,
  loadSharedBaseClips,
  type BladeClipName,
} from './BladeAnimLoader.js';

export interface CharacterPreviewState {
  sect: SectId;
  gender: Gender;
  jobTier: number;
  faction: Faction;
  weaponItemId?: string;
  weaponEnhance?: number;
  cloakId?: string;
  cloakDye?: CloakDye;
  hideCloak?: boolean;
}

export class CharacterPreviewHost {
  private readonly canvas: HTMLCanvasElement;
  private readonly engine: Engine;
  private readonly scene: Scene;
  private readonly camera: ArcRotateCamera;
  private readonly glow: GlowLayer;
  private readonly stageRoot: TransformNode;
  private readonly charRoot: TransformNode;
  private readonly onResolvedChange?: (resolved: ResolvedCharacterModel) => void;

  private containers = new Map<string, AssetContainer | null>();
  private pendingLoads = new Map<string, Promise<AssetContainer | null>>();
  private baseAnimatedUrl: string | null = null;
  private slashClips: Awaited<ReturnType<typeof loadBladeSlashClips>> | null = null;
  private sharedBaseClips: Awaited<ReturnType<typeof loadSharedBaseClips>> | null = null;

  private modelRoot: TransformNode | null = null;
  private currentUrl = '';
  private modelGen = 0;
  private syncToken = 0;
  private equipToken = 0;

  private animGroups: AnimationGroup[] = [];
  private idleAnim: AnimationGroup | null = null;
  private builtinSlashAnims: AnimationGroup[] = [];
  private slashGroups: Partial<Record<BladeClipName, AnimationGroup>> = {};
  private slashIndex = 0;
  private slashUntil = 0;
  private isPlayingSlash = false;

  private weaponMountNode: TransformNode | null = null;
  private offhandWeaponMountNode: TransformNode | null = null;
  private cloakMountNode: TransformNode | null = null;
  private attachedWeaponNode: TransformNode | null = null;
  private attachedOffhandWeaponNode: TransformNode | null = null;
  private attachedCloakNode: TransformNode | null = null;
  private clonedMaterials: Material[] = [];

  private pedestalRingMat: StandardMaterial;
  private state: CharacterPreviewState;
  private userDragging = false;
  private autoRotatePauseUntil = 0;
  private disposed = false;

  constructor(params: {
    canvas: HTMLCanvasElement;
    initialState: CharacterPreviewState;
    onResolvedChange?: (resolved: ResolvedCharacterModel) => void;
  }) {
    this.canvas = params.canvas;
    this.state = { ...params.initialState };
    this.onResolvedChange = params.onResolvedChange;

    this.engine = new Engine(this.canvas, true, {
      preserveDrawingBuffer: false,
      stencil: true,
      alpha: true,
    });

    this.scene = new Scene(this.engine);
    this.scene.useRightHandedSystem = true;
    this.scene.clearColor = new Color4(0.08, 0.11, 0.14, 0);

    this.camera = new ArcRotateCamera(
      'previewCam',
      Math.PI / 2,
      Math.PI / 2.35,
      4.3,
      new Vector3(0, 1.0, 0),
      this.scene,
    );
    this.camera.lowerRadiusLimit = 2.7;
    this.camera.upperRadiusLimit = 7.2;
    this.camera.lowerBetaLimit = 0.45;
    this.camera.upperBetaLimit = Math.PI / 2 - 0.04;
    this.camera.inertia = 0.2;
    this.camera.panningSensibility = 0;
    this.camera.wheelDeltaPercentage = 0.08;
    this.camera.attachControl(this.canvas, true);
    this.camera.inputs.removeByType('ArcRotateCameraKeyboardMoveInput');

    const hemi = new HemisphericLight('previewHemi', new Vector3(0, 1, 0), this.scene);
    hemi.intensity = 0.85;
    hemi.diffuse = new Color3(1.0, 0.98, 0.94);
    hemi.groundColor = new Color3(0.32, 0.36, 0.42);

    const keyLight = new DirectionalLight('previewKey', new Vector3(-0.4, -0.75, -0.5), this.scene);
    keyLight.intensity = 0.92;
    keyLight.diffuse = new Color3(1.0, 0.95, 0.86);

    const rimLight = new PointLight('previewRim', new Vector3(1.6, 2.2, -1.8), this.scene);
    rimLight.intensity = 0.7;
    rimLight.diffuse = new Color3(0.6, 0.85, 1.0);

    this.glow = new GlowLayer('inksnowPreviewGlow', this.scene);
    this.glow.intensity = 0.4;

    this.stageRoot = new TransformNode('previewStage', this.scene);
    this.charRoot = new TransformNode('previewCharRoot', this.scene);

    // 暖阳青石圆台
    const pedestal = MeshBuilder.CreateCylinder(
      'previewPedestal',
      { diameterTop: 2.05, diameterBottom: 2.32, height: 0.16, tessellation: 40 },
      this.scene,
    );
    pedestal.position.y = -0.08;
    pedestal.parent = this.stageRoot;
    pedestal.isPickable = false;
    const pedMat = new StandardMaterial('previewPedMat', this.scene);
    pedMat.diffuseColor = new Color3(0.18, 0.24, 0.28);
    pedMat.specularColor = new Color3(0.15, 0.15, 0.15);
    pedestal.material = pedMat;
    this.glow.addExcludedMesh(pedestal);

    const ring = MeshBuilder.CreateTorus(
      'previewRing',
      { diameter: 1.98, thickness: 0.038, tessellation: 40 },
      this.scene,
    );
    ring.position.y = 0.01;
    ring.parent = this.stageRoot;
    ring.isPickable = false;
    this.pedestalRingMat = new StandardMaterial('previewRingMat', this.scene);
    this.pedestalRingMat.disableLighting = true;
    this.pedestalRingMat.emissiveColor = new Color3(0.85, 0.65, 0.3);
    ring.material = this.pedestalRingMat;

    this.scene.onPointerObservable.add(this.handlePointer);
    window.addEventListener('resize', this.handleResize);

    void this.initAssets();

    this.engine.runRenderLoop(() => {
      if (this.disposed) return;
      const dt = Math.min(0.05, this.engine.getDeltaTime() / 1000);
      const now = performance.now();

      if (!this.userDragging && now > this.autoRotatePauseUntil) {
        this.charRoot.rotation.y += dt * 0.42;
      }
      if (this.isPlayingSlash && now >= this.slashUntil) {
        this.isPlayingSlash = false;
        this.stopAllAnims(this.idleAnim);
        this.idleAnim?.start(true);
      }

      this.scene.render();
    });
  }

  private handlePointer = (info: PointerInfo): void => {
    if (info.type === PointerEventTypes.POINTERDOWN) {
      this.userDragging = true;
    } else if (info.type === PointerEventTypes.POINTERUP) {
      this.userDragging = false;
      this.autoRotatePauseUntil = performance.now() + 2000;
    }
  };

  private handleResize = (): void => {
    this.engine.resize();
  };

  private async initAssets(): Promise<void> {
    const [baseContainer, clips, sharedClips] = await Promise.all([
      this.ensureContainer(CHARACTER_ASSET_MANIFEST.blade_male_t0),
      loadBladeSlashClips(),
      loadSharedBaseClips(),
    ]);
    if (this.disposed) return;
    if (baseContainer) {
      this.baseAnimatedUrl = CHARACTER_ASSET_MANIFEST.blade_male_t0;
    }
    this.slashClips = clips;
    this.sharedBaseClips = sharedClips;
    await this.refreshModel();
  }

  private async ensureContainer(url: string): Promise<AssetContainer | null> {
    if (this.containers.has(url)) {
      return this.containers.get(url) ?? null;
    }
    const inflight = this.pendingLoads.get(url);
    if (inflight) return inflight;

    const task = LoadAssetContainerAsync(url, this.scene)
      .then((container) => {
        for (const ag of container.animationGroups) {
          ag.stop();
        }
        this.stripHorizontalRootMotion(container);
        this.containers.set(url, container);
        return container;
      })
      .catch(() => {
        this.containers.set(url, null);
        return null;
      })
      .finally(() => {
        this.pendingLoads.delete(url);
      });
    this.pendingLoads.set(url, task);
    return task;
  }

  setPreviewState(next: CharacterPreviewState): void {
    this.state = { ...next };
    this.updatePedestalColor();
    void this.refreshModel();
  }

  playSlashShowcase(): void {
    if (this.disposed || !this.modelRoot) return;
    let chosen: AnimationGroup | undefined;
    if (this.builtinSlashAnims.length > 0) {
      chosen = this.builtinSlashAnims[this.slashIndex % this.builtinSlashAnims.length];
    } else {
      const keys: BladeClipName[] = ['slash_01', 'slash_02', 'slash_03'];
      chosen = this.slashGroups[keys[this.slashIndex % keys.length]];
    }
    this.slashIndex++;
    if (!chosen) return;
    const playSpeed = this.builtinSlashAnims.length > 0 ? 1.3 : 1.45;
    const clipFps = chosen.targetedAnimations[0]?.animation.framePerSecond || 30;
    const rawDurationSec = Math.max(0.4, (chosen.to - chosen.from) / clipFps);
    const durationMs = Math.round((rawDurationSec / playSpeed) * 1000);
    this.stopAllAnims(chosen);
    chosen.stop();
    chosen.start(false, playSpeed);
    this.isPlayingSlash = true;
    this.slashUntil = performance.now() + durationMs;
  }

  private updatePedestalColor(): void {
    if (this.state.faction === 'righteous') {
      this.pedestalRingMat.emissiveColor = new Color3(0.32, 0.78, 0.98);
    } else if (this.state.faction === 'evil') {
      this.pedestalRingMat.emissiveColor = new Color3(0.96, 0.36, 0.26);
    } else {
      this.pedestalRingMat.emissiveColor = new Color3(0.85, 0.65, 0.3);
    }
  }

  private stopAllAnims(except?: AnimationGroup | null): void {
    for (const ag of this.animGroups) {
      if (ag !== except) ag.stop();
    }
    for (const sg of Object.values(this.slashGroups)) {
      if (sg && sg !== except) sg.stop();
    }
  }

  private clearClonedMaterials(): void {
    for (const mat of this.clonedMaterials) {
      mat.dispose(false, false);
    }
    this.clonedMaterials = [];
  }

  private clearEquipment(): void {
    this.attachedWeaponNode?.dispose(false, false);
    this.attachedWeaponNode = null;
    this.attachedOffhandWeaponNode?.dispose(false, false);
    this.attachedOffhandWeaponNode = null;
    this.attachedCloakNode?.dispose(false, false);
    this.attachedCloakNode = null;
    this.clearClonedMaterials();
  }

  private clearCurrentModel(): void {
    this.stopAllAnims(null);
    for (const ag of this.animGroups) ag.dispose();
    this.animGroups = [];
    for (const sg of Object.values(this.slashGroups)) sg?.dispose();
    this.slashGroups = {};
    this.idleAnim = null;
    this.builtinSlashAnims = [];
    this.clearEquipment();
    this.weaponMountNode?.dispose(false, false);
    this.weaponMountNode = null;
    this.offhandWeaponMountNode?.dispose(false, false);
    this.offhandWeaponMountNode = null;
    this.cloakMountNode?.dispose(false, false);
    this.cloakMountNode = null;
    this.modelRoot?.dispose(false, false);
    this.modelRoot = null;
  }

  private async refreshModel(): Promise<void> {
    if (this.disposed) return;
    const resolved = resolveCharacterModelUrl({
      sect: this.state.sect,
      gender: this.state.gender,
      jobTier: this.state.jobTier,
      faction: this.state.faction,
    });
    this.onResolvedChange?.(resolved);

    if (
      resolved.url !== this.currentUrl ||
      !this.modelRoot ||
      (!this.idleAnim && this.sharedBaseClips?.idle)
    ) {
      const token = ++this.syncToken;
      const [container, clips, sharedClips] = await Promise.all([
        this.ensureContainer(resolved.url),
        loadBladeSlashClips(),
        loadSharedBaseClips(),
      ]);
      if (this.disposed || this.syncToken !== token || !container) return;
      this.slashClips = clips;
      this.sharedBaseClips = sharedClips;

      this.clearCurrentModel();
      const gen = ++this.modelGen;
      const prefix = `preview_g${gen}_`;
      const inst = container.instantiateModelsToScene((name) => `${prefix}${name}`);
      const modelRoot = new TransformNode(`previewModel_${gen}`, this.scene);
      modelRoot.parent = this.charRoot;
      for (const n of inst.rootNodes) n.parent = modelRoot;
      const isMixamoRig = modelRoot
        .getChildTransformNodes(false)
        .some((n) => n.name.includes('mixamorig'));
      modelRoot.rotation.y = isMixamoRig ? 0 : -Math.PI / 2;
      modelRoot.scaling.setAll(1.75);

      this.modelRoot = modelRoot;
      this.currentUrl = resolved.url;
      this.animGroups = inst.animationGroups;

      for (const ag of this.animGroups) {
        ag.stop();
        const clean = (ag.name.startsWith(prefix) ? ag.name.slice(prefix.length) : ag.name)
          .trim()
          .toLowerCase();
        if (clean === 'idle' || (!this.idleAnim && clean.includes('idle'))) {
          this.idleAnim = ag;
        } else if (clean.includes('chinese martial arts') || clean.includes('slash')) {
          this.builtinSlashAnims.push(ag);
        }
      }

      if (!this.idleAnim && this.baseAnimatedUrl) {
        const base = this.containers.get(this.baseAnimatedUrl);
        if (base) {
          const nodeMap = new Map<string, TransformNode>();
          for (const tn of modelRoot.getChildTransformNodes(false)) {
            const c = tn.name.startsWith(prefix) ? tn.name.slice(prefix.length) : tn.name;
            nodeMap.set(c, tn);
          }
          const srcIdle = base.animationGroups.find((g) => g.name.toLowerCase().includes('idle'));
          if (srcIdle) {
            const retarget = new AnimationGroup(`${prefix}retarget_idle`, this.scene);
            for (const ta of srcIdle.targetedAnimations) {
              const bName = (ta.target as { name?: string } | null)?.name;
              const dest = bName ? nodeMap.get(bName) : undefined;
              if (dest) retarget.addTargetedAnimation(ta.animation.clone(), dest);
            }
            if (retarget.targetedAnimations.length > 0) {
              this.animGroups.push(retarget);
              this.idleAnim = retarget;
            } else {
              retarget.dispose();
            }
          }
        }
      }

      if (this.sharedBaseClips?.idle) {
        const sharedGroups = buildSharedBaseAnimGroups({
          scene: this.scene,
          root: modelRoot,
          skeleton: inst.skeletons[0] ?? null,
          clips: { idle: this.sharedBaseClips.idle },
          namePrefix: prefix,
        });
        if (sharedGroups.idle) {
          this.animGroups.push(sharedGroups.idle);
          this.idleAnim = sharedGroups.idle;
        }
      }

      if (this.slashClips) {
        this.slashGroups = buildBladeSlashGroups({
          scene: this.scene,
          root: modelRoot,
          skeleton: inst.skeletons[0] ?? null,
          clips: this.slashClips,
          namePrefix: prefix,
        });
      }

      for (const m of modelRoot.getChildMeshes()) {
        if (m instanceof Mesh) {
          m.isPickable = false;
          this.glow.addExcludedMesh(m);
        }
      }

      this.buildMounts(modelRoot, prefix);
      this.idleAnim?.start(true);
    } else {
      this.rebuildMountTransforms();
    }

    await this.syncEquipment();
  }

  private buildMounts(modelRoot: TransformNode, prefix: string): void {
    const cal = HUMANOID_MOUNT_CALIBRATION[this.state.sect] ?? HUMANOID_MOUNT_CALIBRATION.blade;
    const nodes = modelRoot.getChildTransformNodes(false);
    const isMixamoRig = nodes.some((n) => n.name.includes('mixamorig'));
    const aliases: Record<string, string[]> = {
      R_Hand: ['R_Hand', 'mixamorigRightHand'],
      L_Hand: ['L_Hand', 'mixamorigLeftHand'],
      Spine02: ['Spine02', 'mixamorigSpine2'],
      Hip: ['Hip', 'mixamorigHips'],
    };
    const findBone = (b: string) => {
      const names = aliases[b] ?? [b];
      for (const candidate of names) {
        const hit = nodes.find((n) => {
          const clean = n.name.startsWith(prefix) ? n.name.slice(prefix.length) : n.name;
          return (
            clean === candidate ||
            clean.replace(/:/g, '') === candidate ||
            n.name === candidate
          );
        });
        if (hit) return hit;
      }
      return null;
    };

    const mainBone = findBone(cal.weapon.boneName);
    if (mainBone) {
      const m = new TransformNode(`p_wmount_${this.modelGen}`, this.scene);
      m.parent = mainBone;
      if (isMixamoRig && cal.weapon.boneName === 'R_Hand' && !cal.offhandWeapon) {
        m.position.set(0, 0.045, 0.015);
        m.rotation.set(0, (35 * Math.PI) / 180, -Math.PI / 2);
        m.scaling.setAll(0.72);
      } else {
        m.position.set(...cal.weapon.position);
        m.rotation.set(...cal.weapon.rotation);
        m.scaling.setAll(cal.weapon.scale);
      }
      this.weaponMountNode = m;
    }
    if (cal.offhandWeapon) {
      const offBone = findBone(cal.offhandWeapon.boneName);
      if (offBone) {
        const m = new TransformNode(`p_offmount_${this.modelGen}`, this.scene);
        m.parent = offBone;
        m.position.set(...cal.offhandWeapon.position);
        m.rotation.set(...cal.offhandWeapon.rotation);
        m.scaling.setAll(cal.offhandWeapon.scale);
        this.offhandWeaponMountNode = m;
      }
    }
    const spine = findBone(cal.cloak.boneName);
    if (spine) {
      const m = new TransformNode(`p_cmount_${this.modelGen}`, this.scene);
      m.parent = spine;
      m.position.set(...cal.cloak.position);
      m.rotation.set(...cal.cloak.rotation);
      m.scaling.setAll(cal.cloak.scale);
      this.cloakMountNode = m;
    }
  }

  private rebuildMountTransforms(): void {
    if (!this.modelRoot) return;
    this.clearEquipment();
    this.weaponMountNode?.dispose(false, false);
    this.weaponMountNode = null;
    this.offhandWeaponMountNode?.dispose(false, false);
    this.offhandWeaponMountNode = null;
    this.cloakMountNode?.dispose(false, false);
    this.cloakMountNode = null;
    this.buildMounts(this.modelRoot, `preview_g${this.modelGen}_`);
  }

  private async syncEquipment(): Promise<void> {
    if (this.disposed || !this.modelRoot) return;
    const token = ++this.equipToken;
    this.clearEquipment();

    const weaponId =
      this.state.weaponItemId || SECT_CONFIGS[this.state.sect].starterWeaponId;
    const wpSpec = resolveWeaponVisual(weaponId, this.state.sect);
    const enhSpec = getEnhanceVfxSpec(this.state.weaponEnhance ?? 0, this.state.faction);

    if (wpSpec.url && (this.weaponMountNode || this.offhandWeaponMountNode)) {
      const c = await this.ensureContainer(wpSpec.url);
      if (this.disposed || this.equipToken !== token || !c) return;
      const tint = Color3.FromHexString(wpSpec.tintHex);
      const em = Color3.FromHexString(enhSpec.primaryHex).scale(
        (this.state.weaponEnhance ?? 0) > 0 ? enhSpec.emissiveIntensity * 0.55 : 0,
      );

      const attach = (parent: TransformNode, tag: string) => {
        const inst = c.instantiateModelsToScene((n) => `${tag}_${n}`);
        const wNode = new TransformNode(tag, this.scene);
        wNode.parent = parent;
        for (const r of inst.rootNodes) r.parent = wNode;
        for (const m of wNode.getChildMeshes()) {
          if (m instanceof Mesh) m.isPickable = false;
          if (m.material) {
            const cl = m.material.clone(`${tag}_m_${this.clonedMaterials.length}`);
            if (cl) {
              if (cl instanceof PBRMaterial) {
                cl.albedoColor = cl.albedoColor ? cl.albedoColor.multiply(tint) : tint;
                cl.emissiveColor = em;
              } else if (cl instanceof StandardMaterial) {
                cl.diffuseColor = cl.diffuseColor.multiply(tint);
                cl.emissiveColor = em;
              }
              m.material = cl;
              this.clonedMaterials.push(cl);
            }
          }
        }
        return wNode;
      };

      if (this.weaponMountNode && !this.weaponMountNode.isDisposed()) {
        this.attachedWeaponNode = attach(this.weaponMountNode, `pw_${token}`);
      }
      if (this.offhandWeaponMountNode && !this.offhandWeaponMountNode.isDisposed()) {
        this.attachedOffhandWeaponNode = attach(this.offhandWeaponMountNode, `pwo_${token}`);
      }
    }

    if (!this.state.hideCloak && this.state.cloakId && this.cloakMountNode) {
      const ckSpec = resolveCloakVisual(this.state.cloakId);
      if (ckSpec.url) {
        const c = await this.ensureContainer(ckSpec.url);
        if (this.disposed || this.equipToken !== token || !c || !this.cloakMountNode) return;
        const dye = CLOAK_DYE_PALETTE[this.state.cloakDye ?? 'default'] ?? CLOAK_DYE_PALETTE.default;
        const dyeCol = Color3.FromHexString(dye.hex);
        const inst = c.instantiateModelsToScene((n) => `pck_${token}_${n}`);
        const cNode = new TransformNode(`pck_${token}`, this.scene);
        cNode.parent = this.cloakMountNode;
        for (const r of inst.rootNodes) r.parent = cNode;
        for (const m of cNode.getChildMeshes()) {
          if (m instanceof Mesh) {
            m.isPickable = false;
            this.glow.addExcludedMesh(m);
          }
          if (m.material) {
            const cl = m.material.clone(`pck_m_${this.clonedMaterials.length}`);
            if (cl) {
              if (cl instanceof PBRMaterial) {
                cl.albedoColor = cl.albedoColor ? cl.albedoColor.multiply(dyeCol) : dyeCol;
              } else if (cl instanceof StandardMaterial) {
                cl.diffuseColor = cl.diffuseColor.multiply(dyeCol);
              }
              m.material = cl;
              this.clonedMaterials.push(cl);
            }
          }
        }
        this.attachedCloakNode = cNode;
      }
    }
  }

  private stripHorizontalRootMotion(container: AssetContainer): void {
    const boneRoot = container.transformNodes.find((n) => n.name === 'BoneRoot');
    const hip = container.transformNodes.find((n) => n.name === 'Hip');
    const qRoot = boneRoot?.rotationQuaternion;
    if (!boneRoot || !hip || !qRoot) return;

    const qRootClone = qRoot.clone();
    const qRootInv = Quaternion.Inverse(qRootClone);
    const hipBindLocal = hip.position.clone();
    const deltaLocal = new Vector3();
    const deltaArmature = new Vector3();
    const restoredLocal = new Vector3();

    for (const ag of container.animationGroups) {
      for (const ta of ag.targetedAnimations) {
        if (ta.target !== hip || ta.animation.targetProperty !== 'position') continue;
        const keys = ta.animation.getKeys();
        if (keys.length === 0) continue;
        const cleaned = keys.map((key) => {
          const val = key.value as Vector3;
          val.subtractToRef(hipBindLocal, deltaLocal);
          deltaLocal.rotateByQuaternionToRef(qRootClone, deltaArmature);
          deltaArmature.x = 0;
          deltaArmature.z = 0;
          deltaArmature.rotateByQuaternionToRef(qRootInv, restoredLocal);
          return {
            ...key,
            value: hipBindLocal.add(restoredLocal),
          };
        });
        ta.animation.setKeys(cleaned);
      }
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.scene.onPointerObservable.removeCallback(this.handlePointer);
    window.removeEventListener('resize', this.handleResize);
    this.clearCurrentModel();
    this.stageRoot.dispose(false, true);
    this.charRoot.dispose(false, false);
    for (const c of this.containers.values()) {
      c?.dispose();
    }
    this.containers.clear();
    this.pendingLoads.clear();
    this.glow.dispose();
    this.scene.dispose();
    this.engine.dispose();
  }
}
