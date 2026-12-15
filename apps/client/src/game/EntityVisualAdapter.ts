import {
  AnimationGroup,
  Color3,
  Color4,
  DynamicTexture,
  GlowLayer,
  LoadAssetContainerAsync,
  Material,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  ParticleSystem,
  Quaternion,
  StandardMaterial,
  TransformNode,
  Vector3,
  type AssetContainer,
  type Scene,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF';
import {
  CHARACTER_ASSET_MANIFEST,
  CLOAK_DYE_PALETTE,
  ENTITY_ASSET_MANIFEST,
  HUMANOID_MOUNT_CALIBRATION,
  MONSTER_TEMPLATES,
  RARITY_COLORS,
  getEnhanceVfxSpec,
  getNpcsForMap,
  getTerrainHeight,
  resolveCharacterModelUrl,
  resolveCloakVisual,
  resolveWeaponVisual,
  type CloakDye,
  type Faction,
  type Gender,
  type ItemRarity,
  type MapId,
  type SectId,
  type SharedBaseAnimName,
} from '@inksnow/shared';
import type { ZoneStateLike } from '../net/colyseusClient.js';
import {
  buildBladeSlashGroups,
  buildSharedBaseAnimGroups,
  loadBladeSlashClips,
  loadSharedBaseClips,
  resolveHumanoidFacingYaw,
  type BladeClipName,
} from './BladeAnimLoader.js';

const WORLD_ENTITY_SCALE = 1.4;
const PLAYER_MODEL_SCALE = 1.75 * WORLD_ENTITY_SCALE; // 2.45

export interface PlayerNamedAnims {
  idle: AnimationGroup | null;
  run: AnimationGroup | null;
  walk: AnimationGroup | null;
  sit: AnimationGroup | null;
  fall: AnimationGroup | null;
  dance: AnimationGroup | null;
}

export interface PlayerVisualEntity {
  sessionId: string;
  charId: string;
  isLocal: boolean;
  name: string;
  sect: SectId;
  gender: Gender;
  jobTier: number;
  faction: Faction;
  level: number;
  root: TransformNode;
  modelRoot: TransformNode | null;
  fallbackNode: TransformNode;
  nameplate: Mesh | null;
  modelAttached: boolean;
  currentModelUrl: string;
  modelGen: number;
  modelSyncToken: number;
  equipSyncToken: number;
  weaponItemId: string;
  weaponEnhance: number;
  armorEnhance: number;
  cloakId: string;
  cloakDye: CloakDye;
  hideCloak: boolean;
  auraRing: Mesh | null;
  auraRingMat: StandardMaterial | null;
  auraRingInner: Mesh | null;
  auraRingInnerMat: StandardMaterial | null;
  bodyAuraParticles: ParticleSystem | null;
  bodyAuraKey: string;
  weaponMountNode: TransformNode | null;
  offhandWeaponMountNode: TransformNode | null;
  cloakMountNode: TransformNode | null;
  cloakBasePitch: number;
  attachedWeaponNode: TransformNode | null;
  attachedOffhandWeaponNode: TransformNode | null;
  attachedCloakNode: TransformNode | null;
  weaponClonedMaterials: Material[];
  cloakClonedMaterials: Material[];
  animGroups: AnimationGroup[];
  namedAnims: PlayerNamedAnims;
  builtinSlashAnims: AnimationGroup[];
  slashGroups: Partial<Record<BladeClipName, AnimationGroup>>;
  activeAnim: 'idle' | 'walk' | 'run' | 'sit' | 'fall' | 'dance' | 'slash' | null;
  slashIndex: number;
  slashStartedAt: number;
  slashUntil: number;
  slashVfxAt: number;
  slashCancelAfter: number;
  slashClipKey: BladeClipName | 'builtin';
  x: number;
  z: number;
  yaw: number;
  lastFrameX: number;
  lastFrameZ: number;
  moveSpeedVisual: number;
  targetX: number;
  targetZ: number;
  targetYaw: number;
  hp: number;
  maxHp: number;
  isDead: boolean;
  isMeditating: boolean;
  isDancing: boolean;
  isQinggong: boolean;
  isRage: boolean;
  stallTitle: string;
  stallNode: TransformNode | null;
}

export interface MonsterVisualEntity {
  id: string;
  templateId: string;
  name: string;
  level: number;
  isBoss: boolean;
  isAggressive: boolean;
  root: TransformNode;
  fallbackNode: TransformNode;
  nameplate: Mesh | null;
  hpBgMesh: Mesh;
  hpFillMesh: Mesh;
  hpFillMat: StandardMaterial;
  pickCylMesh: Mesh;
  bossRingMesh: Mesh | null;
  attachedModelNode: TransformNode | null;
  animGroups: AnimationGroup[];
  x: number;
  z: number;
  yaw: number;
  targetX: number;
  targetZ: number;
  targetYaw: number;
  hp: number;
  maxHp: number;
  lastHpRatio: number;
  state: string;
}

export interface NpcVisualEntity {
  id: string;
  name: string;
  title: string;
  x: number;
  z: number;
  root: TransformNode;
  fallbackNode: TransformNode;
  nameplate: Mesh | null;
  attachedModelNode: TransformNode | null;
  animGroups: AnimationGroup[];
}

export interface LootVisualEntity {
  id: string;
  itemId: string;
  gold: number;
  rarity: ItemRarity;
  x: number;
  z: number;
  root: TransformNode;
}

const SONGTI_CANVAS_FONT_FAMILY =
  '"Noto Serif SC", "Source Han Serif SC", "Songti SC", "STSong", "NSimSun", "SimSun", serif';

function createNameplate(
  scene: Scene,
  id: string,
  line1: string,
  color: string,
  yOffset: number,
  parent: TransformNode,
): Mesh {
  const plane = MeshBuilder.CreatePlane(`plate_${id}`, { width: 2.8, height: 0.65 }, scene);
  plane.position.y = yOffset;
  plane.billboardMode = Mesh.BILLBOARDMODE_ALL;
  plane.parent = parent;
  plane.isPickable = false;

  const tex = new DynamicTexture(`plate_tex_${id}`, { width: 320, height: 74 }, scene, true);
  tex.hasAlpha = true;
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, 320, 74);
  ctx.fillStyle = 'rgba(10, 15, 28, 0.68)';
  ctx.fillRect(10, 12, 300, 50);
  ctx.font = `bold 24px ${SONGTI_CANVAS_FONT_FAMILY}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(line1, 160, 38);
  tex.update();

  const mat = new StandardMaterial(`plate_mat_${id}`, scene);
  mat.diffuseTexture = tex;
  mat.emissiveColor = new Color3(0.9, 0.9, 0.9);
  mat.opacityTexture = tex;
  mat.backFaceCulling = false;
  mat.disableLighting = true;
  plane.material = mat;
  const glow = scene.getGlowLayerByName('inksnowGlow');
  if (glow instanceof GlowLayer) {
    glow.addExcludedMesh(plane);
  }
  return plane;
}

function enableGroupBlending(ag: AnimationGroup, blendingSpeed = 0.16): void {
  for (const ta of ag.targetedAnimations) {
    ta.animation.enableBlending = true;
    ta.animation.blendingSpeed = blendingSpeed;
  }
}

function updateNameplateText(
  plane: Mesh | null,
  line1: string,
  color: string,
): void {
  if (!plane || !(plane.material instanceof StandardMaterial)) return;
  const tex = plane.material.diffuseTexture;
  if (!(tex instanceof DynamicTexture)) return;
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, 320, 74);
  ctx.fillStyle = 'rgba(10, 15, 28, 0.68)';
  ctx.fillRect(10, 12, 300, 50);
  ctx.font = `bold 24px ${SONGTI_CANVAS_FONT_FAMILY}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(line1, 160, 38);
  tex.update();
}

function tagPickable(root: TransformNode, metadata: { kind: string; id: string }): void {
  for (const m of root.getChildMeshes()) {
    if (m.name.startsWith('plate_') || m.name.startsWith('hp_')) continue;
    m.isPickable = true;
    m.metadata = metadata;
  }
}

function safeCloakDye(raw?: string): CloakDye {
  if (raw && raw in CLOAK_DYE_PALETTE) {
    return raw as CloakDye;
  }
  return 'default';
}

function safeSect(raw?: string): SectId {
  if (
    raw === 'blade' ||
    raw === 'sword' ||
    raw === 'spear' ||
    raw === 'medic' ||
    raw === 'bow' ||
    raw === 'twinblade'
  ) {
    return raw;
  }
  return 'blade';
}

function safeFaction(raw?: string): Faction {
  if (raw === 'righteous' || raw === 'evil') return raw;
  return 'none';
}

function safeGender(raw?: string): Gender {
  return raw === 'female' ? 'female' : 'male';
}

function hsvToColor3(h: number, s: number, v: number): Color3 {
  const i = Math.floor(h * 6);
  const f = h * 6 - i;
  const p = v * (1 - s);
  const q = v * (1 - f * s);
  const t = v * (1 - (1 - f) * s);
  switch (i % 6) {
    case 0:
      return new Color3(v, t, p);
    case 1:
      return new Color3(q, v, p);
    case 2:
      return new Color3(p, v, t);
    case 3:
      return new Color3(p, q, v);
    case 4:
      return new Color3(t, p, v);
    default:
      return new Color3(v, p, q);
  }
}

export class EntityVisualAdapter {
  private readonly scene: Scene;
  private characterContainers = new Map<string, AssetContainer | null>();
  private pendingCharacterLoads = new Map<string, Promise<AssetContainer | null>>();
  private baseAnimatedContainerUrl: string | null = null;
  private bladeClips: Awaited<ReturnType<typeof loadBladeSlashClips>> | null = null;
  private sharedBaseClips: Awaited<ReturnType<typeof loadSharedBaseClips>> | null = null;
  private optionalContainers = new Map<string, AssetContainer | null>();
  private pendingOptionalLoads = new Map<string, Promise<AssetContainer | null>>();
  private readonly sharedMonsterMaterials = new Map<
    string,
    { bodyMat: StandardMaterial; headMat: StandardMaterial }
  >();
  private readonly bodyParticleTex: DynamicTexture;

  readonly players = new Map<string, PlayerVisualEntity>();
  readonly monsters = new Map<string, MonsterVisualEntity>();
  readonly npcs = new Map<string, NpcVisualEntity>();
  readonly loots = new Map<string, LootVisualEntity>();

  constructor(scene: Scene) {
    this.scene = scene;

    // 同步 Canvas 2D 纹理，严禁使用 data:image/svg+xml 阻塞 Babylon 动画时钟
    const pTex = new DynamicTexture('body_aura_ptex', { width: 32, height: 32 }, scene, false);
    pTex.hasAlpha = true;
    const ctx = pTex.getContext() as unknown as CanvasRenderingContext2D;
    const grad = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.5, 'rgba(255,255,255,0.65)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.clearRect(0, 0, 32, 32);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 32, 32);
    pTex.update();
    this.bodyParticleTex = pTex;

    void this.preloadAssets();
  }

  private async preloadAssets(): Promise<void> {
    try {
      const baseUrl = CHARACTER_ASSET_MANIFEST.blade_male_t0;
      const [baseContainer, clips, sharedClips] = await Promise.all([
        this.ensureCharacterContainer(baseUrl),
        loadBladeSlashClips(),
        loadSharedBaseClips(),
      ]);
      if (baseContainer) {
        this.baseAnimatedContainerUrl = baseUrl;
      }
      this.bladeClips = clips;
      this.sharedBaseClips = sharedClips;

      for (const p of this.players.values()) {
        const resolved = resolveCharacterModelUrl({
          sect: p.sect,
          gender: p.gender,
          jobTier: p.jobTier,
          faction: p.faction,
        });
        if (!p.modelAttached || p.currentModelUrl !== resolved.url || !p.namedAnims.idle) {
          void this.attachCharacterModel(p, resolved.url);
        }
      }
    } catch (err) {
      console.warn('3D 角色模型或动作资源加载降级为几何替身:', err);
    }
  }

  private async ensureCharacterContainer(url: string): Promise<AssetContainer | null> {
    if (this.characterContainers.has(url)) {
      return this.characterContainers.get(url) ?? null;
    }
    const inflight = this.pendingCharacterLoads.get(url);
    if (inflight) return inflight;

    const task = LoadAssetContainerAsync(url, this.scene)
      .then((container) => {
        for (const ag of container.animationGroups) {
          ag.stop();
        }
        this.stripHorizontalRootMotion(container);
        this.characterContainers.set(url, container);
        return container;
      })
      .catch((err) => {
        console.warn(`角色模型加载失败 (${url}):`, err);
        this.characterContainers.set(url, null);
        return null;
      })
      .finally(() => {
        this.pendingCharacterLoads.delete(url);
      });

    this.pendingCharacterLoads.set(url, task);
    return task;
  }

  buildNpcs(mapId: MapId): void {
    this.clearNpcs();
    const glow = this.scene.getGlowLayerByName('inksnowGlow');

    for (const npc of getNpcsForMap(mapId)) {
      const root = new TransformNode(`npc_${npc.id}`, this.scene);
      const y = getTerrainHeight(mapId, npc.x, npc.z);
      root.position.set(npc.x, y, npc.z);

      const fallbackNode = new TransformNode(`npc_fb_${npc.id}`, this.scene);
      fallbackNode.scaling.setAll(WORLD_ENTITY_SCALE);
      fallbackNode.parent = root;

      const robeColor =
        npc.factionScope === 'righteous'
          ? new Color3(0.24, 0.58, 0.86)
          : npc.factionScope === 'evil'
            ? new Color3(0.82, 0.26, 0.2)
            : npc.services.includes('forge')
              ? new Color3(0.76, 0.44, 0.18)
              : npc.services.includes('shop')
                ? new Color3(0.84, 0.68, 0.26)
                : new Color3(0.26, 0.66, 0.56);

      const sashColor =
        npc.factionScope === 'righteous'
          ? new Color3(0.85, 0.92, 0.98)
          : npc.factionScope === 'evil'
            ? new Color3(0.95, 0.72, 0.25)
            : new Color3(0.92, 0.84, 0.58);

      const robeMat = new StandardMaterial(`npc_mat_${npc.id}`, this.scene);
      robeMat.diffuseColor = robeColor;
      robeMat.specularColor = new Color3(0.12, 0.12, 0.12);

      const sashMat = new StandardMaterial(`npc_sash_mat_${npc.id}`, this.scene);
      sashMat.diffuseColor = sashColor;
      sashMat.specularColor = new Color3(0.15, 0.15, 0.15);

      const skinMat = new StandardMaterial(`npc_head_mat_${npc.id}`, this.scene);
      skinMat.diffuseColor = new Color3(0.96, 0.83, 0.7);

      const hatMat = new StandardMaterial(`npc_hat_mat_${npc.id}`, this.scene);
      hatMat.diffuseColor =
        npc.services.includes('transfer') || npc.factionScope
          ? new Color3(0.88, 0.7, 0.26)
          : npc.services.includes('forge')
            ? new Color3(0.28, 0.26, 0.28)
            : new Color3(0.72, 0.56, 0.34);

      // 脚下温润指示环
      const baseRing = MeshBuilder.CreateTorus(
        `npc_ring_${npc.id}`,
        { diameter: 1.35, thickness: 0.06, tessellation: 24 },
        this.scene,
      );
      baseRing.position.y = 0.04;
      const ringMat = new StandardMaterial(`npc_ring_mat_${npc.id}`, this.scene);
      ringMat.emissiveColor = robeColor.scale(0.55);
      ringMat.diffuseColor = robeColor;
      ringMat.alpha = 0.75;
      baseRing.material = ringMat;
      baseRing.parent = fallbackNode;

      // 分层武侠长袍轮廓：下摆 + 上衣 + 束腰飘带 + 双袖
      const skirt = MeshBuilder.CreateCylinder(
        `npc_skirt_${npc.id}`,
        { diameterTop: 0.54, diameterBottom: 0.94, height: 0.9, tessellation: 12 },
        this.scene,
      );
      skirt.position.y = 0.45;
      skirt.material = robeMat;
      skirt.parent = fallbackNode;

      const tunic = MeshBuilder.CreateCylinder(
        `npc_tunic_${npc.id}`,
        { diameterTop: 0.5, diameterBottom: 0.54, height: 0.55, tessellation: 12 },
        this.scene,
      );
      tunic.position.y = 1.16;
      tunic.material = robeMat;
      tunic.parent = fallbackNode;

      const sash = MeshBuilder.CreateCylinder(
        `npc_sash_${npc.id}`,
        { diameter: 0.6, height: 0.16, tessellation: 12 },
        this.scene,
      );
      sash.position.y = 0.92;
      sash.material = sashMat;
      sash.parent = fallbackNode;

      [-0.36, 0.36].forEach((sx, si) => {
        const sleeve = MeshBuilder.CreateCylinder(
          `npc_sleeve_${npc.id}_${si}`,
          { diameterTop: 0.18, diameterBottom: 0.26, height: 0.52, tessellation: 8 },
          this.scene,
        );
        sleeve.position.set(sx, 1.15, 0.03);
        sleeve.rotation.z = sx < 0 ? 0.22 : -0.22;
        sleeve.material = robeMat;
        sleeve.parent = fallbackNode;
      });

      const head = MeshBuilder.CreateSphere(
        `npc_head_${npc.id}`,
        { diameter: 0.5, segments: 10 },
        this.scene,
      );
      head.position.y = 1.69;
      head.material = skinMat;
      head.parent = fallbackNode;

      // 按职责区分发冠 / 斗笠 / 铁匠额带 / 发髻
      if (npc.services.includes('transfer') || npc.factionScope) {
        const crown = MeshBuilder.CreateCylinder(
          `npc_crown_${npc.id}`,
          { diameterTop: 0.26, diameterBottom: 0.34, height: 0.26, tessellation: 8 },
          this.scene,
        );
        crown.position.y = 1.98;
        crown.material = hatMat;
        crown.parent = fallbackNode;
      } else if (npc.services.includes('teleport') || npc.services.includes('quests')) {
        const douli = MeshBuilder.CreateCylinder(
          `npc_douli_${npc.id}`,
          { diameterTop: 0.08, diameterBottom: 0.9, height: 0.24, tessellation: 12 },
          this.scene,
        );
        douli.position.y = 1.94;
        douli.material = hatMat;
        douli.parent = fallbackNode;
      } else if (npc.services.includes('forge')) {
        const band = MeshBuilder.CreateTorus(
          `npc_band_${npc.id}`,
          { diameter: 0.52, thickness: 0.07, tessellation: 16 },
          this.scene,
        );
        band.position.y = 1.76;
        band.material = hatMat;
        band.parent = fallbackNode;
      } else if (npc.services.includes('shop')) {
        const cap = MeshBuilder.CreateCylinder(
          `npc_cap_${npc.id}`,
          { diameter: 0.44, height: 0.24, tessellation: 10 },
          this.scene,
        );
        cap.position.y = 1.94;
        cap.material = hatMat;
        cap.parent = fallbackNode;
      } else {
        const bun = MeshBuilder.CreateSphere(`npc_bun_${npc.id}`, { diameter: 0.24, segments: 8 }, this.scene);
        bun.position.y = 1.96;
        bun.material = hatMat;
        bun.parent = fallbackNode;
        const pin = MeshBuilder.CreateBox(`npc_pin_${npc.id}`, { width: 0.56, height: 0.04, depth: 0.04 }, this.scene);
        pin.position.y = 1.96;
        pin.material = sashMat;
        pin.parent = fallbackNode;
      }

      if (glow instanceof GlowLayer) {
        for (const m of fallbackNode.getChildMeshes()) {
          if (m instanceof Mesh) glow.addExcludedMesh(m);
        }
      }

      const nameplate = createNameplate(
        this.scene,
        `npc_${npc.id}`,
        `${npc.name} · ${npc.title}`,
        '#fde047',
        2.62 * WORLD_ENTITY_SCALE,
        root,
      );
      tagPickable(root, { kind: 'npc', id: npc.id });

      const npcVis: NpcVisualEntity = {
        id: npc.id,
        name: npc.name,
        title: npc.title,
        x: npc.x,
        z: npc.z,
        root,
        fallbackNode,
        nameplate,
        attachedModelNode: null,
        animGroups: [],
      };
      this.npcs.set(npc.id, npcVis);

      const customNpcUrl = ENTITY_ASSET_MANIFEST.npcs[npc.id];
      if (customNpcUrl) {
        void this.attachOptionalNpcModel(npcVis, customNpcUrl);
      }
    }
  }

  syncState(state: ZoneStateLike, mapId: MapId, localSessionId: string): void {
    if (!state?.players) return;

    // 1. 玩家
    const seenPlayers = new Set<string>();
    state.players.forEach((p, sessionId) => {
      seenPlayers.add(sessionId);
      const isLocal = sessionId === localSessionId;
      let vis = this.players.get(sessionId);
      if (!vis) {
        vis = this.createPlayerVisual(sessionId, p, mapId, isLocal);
      }
      if (!isLocal) {
        vis.targetX = p.x;
        vis.targetZ = p.z;
        vis.targetYaw = p.yaw;
      }
      const nextSect = safeSect(p.sect);
      const nextGender = safeGender(p.gender);
      const nextFaction = safeFaction(p.faction);
      const nextJobTier = p.jobTier ?? 0;
      const nextWeaponId = p.weaponItemId || 'wood_blade';
      const nextCloakId = p.cloakId || '';
      const nextCloakDye = safeCloakDye(p.cloakDye);
      const nextHideCloak = Boolean(p.hideCloak);
      const nextArmorEnhance = p.armorEnhance ?? 0;
      const nextMeditating = Boolean(p.isMeditating);
      const nextDancing = Boolean(p.isDancing);
      const nextStallTitle = p.stallTitle ?? '';
      const nameplateChanged = vis.level !== p.level || vis.name !== p.name;
      vis.level = p.level;
      vis.name = p.name;
      if (nameplateChanged) {
        updateNameplateText(
          vis.nameplate,
          `Lv.${vis.level} ${vis.name}`,
          vis.isLocal ? '#67e8f9' : '#f8fafc',
        );
      }
      vis.hp = p.hp;
      vis.maxHp = p.maxHp;
      vis.isDead = p.hp <= 0;
      vis.isQinggong = Boolean(p.isQinggong);
      vis.isRage = Boolean(p.isRage);

      const identityChanged =
        vis.sect !== nextSect ||
        vis.gender !== nextGender ||
        vis.jobTier !== nextJobTier ||
        vis.faction !== nextFaction;

      vis.sect = nextSect;
      vis.gender = nextGender;
      vis.jobTier = nextJobTier;
      vis.faction = nextFaction;

      if (vis.stallTitle !== nextStallTitle) {
        this.updatePlayerStallVisual(vis, nextStallTitle);
      }

      const weaponVisChanged =
        vis.weaponEnhance !== p.weaponEnhance ||
        vis.armorEnhance !== nextArmorEnhance ||
        vis.cloakDye !== nextCloakDye ||
        vis.hideCloak !== nextHideCloak ||
        vis.weaponItemId !== nextWeaponId ||
        vis.cloakId !== nextCloakId;

      const poseHoldChanged =
        vis.isMeditating !== nextMeditating ||
        vis.isDancing !== nextDancing ||
        Boolean(vis.stallTitle) !== Boolean(nextStallTitle);

      vis.isMeditating = nextMeditating;
      vis.isDancing = nextDancing;
      vis.weaponEnhance = p.weaponEnhance;
      vis.armorEnhance = nextArmorEnhance;
      vis.cloakDye = nextCloakDye;
      vis.hideCloak = nextHideCloak;
      vis.weaponItemId = nextWeaponId;
      vis.cloakId = nextCloakId;

      if (identityChanged) {
        const resolved = resolveCharacterModelUrl({
          sect: vis.sect,
          gender: vis.gender,
          jobTier: vis.jobTier,
          faction: vis.faction,
        });
        if (resolved.url !== vis.currentModelUrl) {
          void this.attachCharacterModel(vis, resolved.url);
        } else {
          this.updatePlayerAura(vis);
          if (vis.modelAttached) {
            void this.syncPlayerEquipmentVisuals(vis);
          }
        }
      } else if (weaponVisChanged) {
        this.updatePlayerAura(vis);
        if (vis.modelAttached) {
          void this.syncPlayerEquipmentVisuals(vis);
        }
      } else if (poseHoldChanged) {
        this.updateWeaponVisibility(vis);
      }
    });

    for (const [sid, vis] of this.players.entries()) {
      if (!seenPlayers.has(sid)) {
        this.disposePlayerVisual(vis);
        this.players.delete(sid);
      }
    }

    // 2. 怪物
    const seenMonsters = new Set<string>();
    state.monsters?.forEach((m, id) => {
      seenMonsters.add(id);
      let mVis = this.monsters.get(id);
      if (!mVis) {
        mVis = this.createMonsterVisual(id, m, mapId);
      }
      mVis.targetX = m.x;
      mVis.targetZ = m.z;
      mVis.targetYaw = m.yaw;
      mVis.hp = m.hp;
      mVis.maxHp = m.maxHp;
      mVis.state = m.state;
      const alive = m.state !== 'dead' && m.hp > 0;
      if (mVis.root.isEnabled() !== alive) {
        mVis.root.setEnabled(alive);
      }
      if (alive) {
        const ratio = Math.max(0.01, Math.min(1, m.hp / Math.max(1, m.maxHp)));
        if (Math.abs(ratio - mVis.lastHpRatio) > 0.001) {
          mVis.lastHpRatio = ratio;
          mVis.hpFillMesh.scaling.x = ratio;
          mVis.hpFillMesh.position.x = -(1 - ratio) * 0.7;
        }
      }
    });

    for (const [id, mVis] of this.monsters.entries()) {
      if (!seenMonsters.has(id)) {
        this.disposeMonsterVisual(mVis);
        this.monsters.delete(id);
      }
    }

    // 3. 地面战利品
    const seenLoots = new Set<string>();
    state.loots?.forEach((l, id) => {
      seenLoots.add(id);
      if (!this.loots.has(id)) {
        this.createLootVisual(id, l, mapId);
      }
    });

    for (const [id, lVis] of this.loots.entries()) {
      if (!seenLoots.has(id)) {
        lVis.root.dispose(false, true);
        this.loots.delete(id);
      }
    }
  }

  updateFrameVisuals(dt: number, localPos: Vector3 | null): void {
    const nowSec = performance.now() * 0.001;
    const particleCandidates: Array<{ vis: PlayerVisualEntity; distSq: number }> = [];

    for (const vis of this.players.values()) {
      const dx = vis.x - vis.lastFrameX;
      const dz = vis.z - vis.lastFrameZ;
      const instSpeed = dt > 0.0001 ? Math.hypot(dx, dz) / dt : 0;
      vis.moveSpeedVisual = vis.moveSpeedVisual * 0.8 + Math.min(18, instSpeed) * 0.2;
      vis.lastFrameX = vis.x;
      vis.lastFrameZ = vis.z;

      // 披风随速度与轻功动态后扬及轻风正弦摆动
      if (vis.cloakMountNode && !vis.cloakMountNode.isDisposed()) {
        const speedNorm = Math.min(1, vis.moveSpeedVisual / 11);
        const qinggongLift = vis.isQinggong ? 0.24 : 0;
        const sway = Math.sin(nowSec * (3.2 + speedNorm * 4.5) + vis.x * 0.2) * (0.03 + speedNorm * 0.05);
        const targetPitch = vis.cloakBasePitch + speedNorm * 0.34 + qinggongLift + sway;
        vis.cloakMountNode.rotation.x += (targetPitch - vis.cloakMountNode.rotation.x) * Math.min(1, dt * 10);
      }

      // 脚下阵环缓慢水平旋转
      if (vis.auraRing && vis.auraRing.isVisible) {
        vis.auraRing.rotation.y += dt * 0.7;
      }
      if (vis.auraRingInner && vis.auraRingInner.isVisible) {
        vis.auraRingInner.rotation.y -= dt * 1.15;
      }

      // +13 ~ +15 无极七彩幻光实时色相流转
      const peakEnhance = Math.max(vis.weaponEnhance, vis.armorEnhance);
      if (peakEnhance >= 13) {
        const hue = (nowSec * 0.32) % 1;
        const rainbowCol = hsvToColor3(hue, 0.85, 1.0);
        if (vis.auraRingMat) {
          vis.auraRingMat.emissiveColor = rainbowCol.scale(0.85);
        }
        if (vis.auraRingInnerMat) {
          vis.auraRingInnerMat.emissiveColor = hsvToColor3((hue + 0.35) % 1, 0.85, 1.0).scale(0.85);
        }
        if (vis.weaponEnhance >= 13) {
          for (const mat of vis.weaponClonedMaterials) {
            if (mat instanceof PBRMaterial || mat instanceof StandardMaterial) {
              mat.emissiveColor = rainbowCol.scale(0.95);
            }
          }
        }
      }

      if (vis.bodyAuraParticles) {
        const dSq = localPos
          ? (vis.x - localPos.x) * (vis.x - localPos.x) + (vis.z - localPos.z) * (vis.z - localPos.z)
          : 0;
        particleCandidates.push({ vis, distSq: vis.isLocal ? -1 : dSq });
      }
    }

    // 百人同屏粒子 LOD：仅本地玩家及 35m 内最多 8 名近距高强角色保持粒子开启
    if (particleCandidates.length > 0) {
      particleCandidates.sort((a, b) => a.distSq - b.distSq);
      let activeCount = 0;
      for (const item of particleCandidates) {
        const ps = item.vis.bodyAuraParticles;
        if (!ps) continue;
        const withinRange = item.vis.isLocal || item.distSq <= 35 * 35;
        const shouldEmit = withinRange && activeCount < 8 && !item.vis.isDead;
        if (shouldEmit) {
          activeCount++;
          if (!ps.isStarted()) {
            ps.start();
          }
        } else if (ps.isStarted()) {
          ps.stop();
        }
      }
    }
  }

  triggerPlayerSlashAnim(
    sessionId: string,
    options?: { reuseWithinMs?: number },
  ): PlayerVisualEntity | undefined {
    const vis = this.players.get(sessionId);
    if (!vis || !vis.modelAttached) return vis;

    const now = performance.now();
    if (
      options?.reuseWithinMs &&
      vis.activeAnim === 'slash' &&
      now - vis.slashStartedAt <= options.reuseWithinMs
    ) {
      return vis;
    }

    let chosen: AnimationGroup | undefined;
    let clipKey: BladeClipName | 'builtin' = 'builtin';
    if (vis.builtinSlashAnims.length > 0) {
      chosen = vis.builtinSlashAnims[vis.slashIndex % vis.builtinSlashAnims.length];
    } else {
      const keys: BladeClipName[] = ['slash_01', 'slash_02', 'slash_03'];
      const picked = keys[vis.slashIndex % keys.length];
      chosen = vis.slashGroups[picked];
      clipKey = picked;
    }
    vis.slashIndex++;

    if (chosen) {
      for (const ag of vis.animGroups) {
        if (ag !== chosen) ag.stop();
      }
      for (const sg of Object.values(vis.slashGroups)) {
        if (sg && sg !== chosen) sg.stop();
      }
      const playSpeed = vis.builtinSlashAnims.length > 0 ? 1.35 : 1.65;
      const clipFps = chosen.targetedAnimations[0]?.animation.framePerSecond || 30;
      const rawDurationSec = Math.max(0.4, (chosen.to - chosen.from) / clipFps);
      const durationMs = Math.round((rawDurationSec / playSpeed) * 1000);
      const timing =
        clipKey === 'slash_01'
          ? { vfxRatio: 0.33, cancelRatio: 0.53 }
          : clipKey === 'slash_02'
            ? { vfxRatio: 0.435, cancelRatio: 0.61 }
            : clipKey === 'slash_03'
              ? { vfxRatio: 0.48, cancelRatio: 0.61 }
              : { vfxRatio: 0.35, cancelRatio: 0.55 };
      chosen.stop();
      chosen.start(false, playSpeed);
      vis.activeAnim = 'slash';
      vis.slashStartedAt = now;
      vis.slashUntil = now + durationMs;
      vis.slashVfxAt = now + Math.round(durationMs * timing.vfxRatio);
      vis.slashCancelAfter = now + Math.round(durationMs * timing.cancelRatio);
      vis.slashClipKey = clipKey;
    }
    return vis;
  }

  private createPlayerVisual(
    sessionId: string,
    data: {
      id: string;
      name: string;
      sect?: string;
      gender?: string;
      faction: string;
      jobTier?: number;
      level: number;
      x: number;
      z: number;
      yaw: number;
      hp: number;
      maxHp: number;
      cloakDye: string;
      hideCloak?: boolean;
      weaponItemId?: string;
      weaponEnhance: number;
      armorEnhance?: number;
      cloakId?: string;
      isMeditating?: boolean;
      isDancing?: boolean;
      stallTitle?: string;
    },
    mapId: MapId,
    isLocal: boolean,
  ): PlayerVisualEntity {
    const root = new TransformNode(`player_${sessionId}`, this.scene);
    const y = getTerrainHeight(mapId, data.x, data.z);
    root.position.set(data.x, y, data.z);
    root.rotation.y = data.yaw;

    const fallback = new TransformNode(`fallback_${sessionId}`, this.scene);
    fallback.scaling.setAll(WORLD_ENTITY_SCALE);
    fallback.parent = root;
    const body = MeshBuilder.CreateCapsule(
      `pbody_${sessionId}`,
      { radius: 0.42, height: 1.65 },
      this.scene,
    );
    body.position.y = 0.85;
    const bodyMat = new StandardMaterial(`pmat_${sessionId}`, this.scene);
    bodyMat.diffuseColor = isLocal
      ? new Color3(0.95, 0.72, 0.32)
      : new Color3(0.32, 0.68, 0.92);
    body.material = bodyMat;
    body.parent = fallback;
    if (isLocal) {
      body.isPickable = false;
    }

    const nameplate = createNameplate(
      this.scene,
      `pl_${sessionId}`,
      `Lv.${data.level} ${data.name}`,
      isLocal ? '#67e8f9' : '#f8fafc',
      2.35 * WORLD_ENTITY_SCALE,
      root,
    );
    if (!isLocal) {
      tagPickable(root, { kind: 'player', id: data.id });
    }

    const sect = safeSect(data.sect);
    const vis: PlayerVisualEntity = {
      sessionId,
      charId: data.id,
      isLocal,
      name: data.name,
      sect,
      gender: safeGender(data.gender),
      jobTier: data.jobTier ?? 0,
      faction: safeFaction(data.faction),
      level: data.level,
      root,
      modelRoot: null,
      fallbackNode: fallback,
      nameplate,
      modelAttached: false,
      currentModelUrl: '',
      modelGen: 0,
      modelSyncToken: 0,
      equipSyncToken: 0,
      weaponItemId: data.weaponItemId || 'wood_blade',
      weaponEnhance: data.weaponEnhance,
      armorEnhance: data.armorEnhance ?? 0,
      cloakId: data.cloakId || '',
      cloakDye: safeCloakDye(data.cloakDye),
      hideCloak: Boolean(data.hideCloak),
      auraRing: null,
      auraRingMat: null,
      auraRingInner: null,
      auraRingInnerMat: null,
      bodyAuraParticles: null,
      bodyAuraKey: '',
      weaponMountNode: null,
      offhandWeaponMountNode: null,
      cloakMountNode: null,
      cloakBasePitch: 0,
      attachedWeaponNode: null,
      attachedOffhandWeaponNode: null,
      attachedCloakNode: null,
      weaponClonedMaterials: [],
      cloakClonedMaterials: [],
      animGroups: [],
      namedAnims: {
        idle: null,
        run: null,
        walk: null,
        sit: null,
        fall: null,
        dance: null,
      },
      builtinSlashAnims: [],
      slashGroups: {},
      activeAnim: null,
      slashIndex: 0,
      slashStartedAt: 0,
      slashUntil: 0,
      slashVfxAt: 0,
      slashCancelAfter: 0,
      slashClipKey: 'slash_01',
      x: data.x,
      z: data.z,
      yaw: data.yaw,
      lastFrameX: data.x,
      lastFrameZ: data.z,
      moveSpeedVisual: 0,
      targetX: data.x,
      targetZ: data.z,
      targetYaw: data.yaw,
      hp: data.hp,
      maxHp: data.maxHp,
      isDead: data.hp <= 0,
      isMeditating: Boolean(data.isMeditating),
      isDancing: Boolean(data.isDancing),
      isQinggong: false,
      isRage: false,
      stallTitle: '',
      stallNode: null,
    };

    this.updatePlayerStallVisual(vis, data.stallTitle ?? '');
    this.players.set(sessionId, vis);

    const resolved = resolveCharacterModelUrl({
      sect: vis.sect,
      gender: vis.gender,
      jobTier: vis.jobTier,
      faction: vis.faction,
    });
    void this.attachCharacterModel(vis, resolved.url);

    return vis;
  }

  private updatePlayerStallVisual(vis: PlayerVisualEntity, title: string): void {
    vis.stallTitle = title;
    if (vis.stallNode) {
      vis.stallNode.dispose(false, true);
      vis.stallNode = null;
    }
    if (!title) {
      this.updateWeaponVisibility(vis);
      return;
    }

    const stallNode = new TransformNode(`stall_${vis.sessionId}`, this.scene);
    stallNode.parent = vis.root;

    const rug = MeshBuilder.CreateBox(
      `stall_rug_${vis.sessionId}`,
      { width: 2.4, height: 0.06, depth: 1.7 },
      this.scene,
    );
    rug.position.set(0, 0.03, 1.05);
    const rugMat = new StandardMaterial(`stall_rug_mat_${vis.sessionId}`, this.scene);
    rugMat.diffuseColor = new Color3(0.76, 0.45, 0.18);
    rugMat.emissiveColor = new Color3(0.18, 0.1, 0.04);
    rug.material = rugMat;
    rug.parent = stallNode;

    const sign = MeshBuilder.CreatePlane(
      `stall_sign_${vis.sessionId}`,
      { width: 3.1, height: 0.72 },
      this.scene,
    );
    sign.position.set(0, 3.05, 0);
    sign.billboardMode = Mesh.BILLBOARDMODE_ALL;
    sign.parent = stallNode;

    const tex = new DynamicTexture(
      `stall_tex_${vis.sessionId}_${Date.now()}`,
      { width: 360, height: 84 },
      this.scene,
      true,
    );
    tex.hasAlpha = true;
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, 360, 84);
    ctx.fillStyle = 'rgba(120, 53, 15, 0.9)';
    ctx.fillRect(8, 10, 344, 64);
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 3;
    ctx.strokeRect(10, 12, 340, 60);
    ctx.font = `bold 23px ${SONGTI_CANVAS_FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fef3c7';
    ctx.fillText(`【摊】${title}`, 180, 43);
    tex.update();

    const signMat = new StandardMaterial(`stall_sign_mat_${vis.sessionId}`, this.scene);
    signMat.diffuseTexture = tex;
    signMat.opacityTexture = tex;
    signMat.emissiveColor = new Color3(0.95, 0.95, 0.95);
    signMat.backFaceCulling = false;
    signMat.disableLighting = true;
    sign.material = signMat;

    const glow = this.scene.getGlowLayerByName('inksnowGlow');
    if (glow instanceof GlowLayer) {
      glow.addExcludedMesh(rug);
      glow.addExcludedMesh(sign);
    }
    tagPickable(stallNode, { kind: 'stall', id: vis.charId });
    vis.stallNode = stallNode;
    this.updateWeaponVisibility(vis);
  }

  private clearAttachedEquipment(vis: PlayerVisualEntity): void {
    vis.attachedWeaponNode?.dispose(false, false);
    vis.attachedWeaponNode = null;
    vis.attachedOffhandWeaponNode?.dispose(false, false);
    vis.attachedOffhandWeaponNode = null;
    vis.attachedCloakNode?.dispose(false, false);
    vis.attachedCloakNode = null;
    for (const mat of vis.weaponClonedMaterials) {
      mat.dispose(false, false);
    }
    vis.weaponClonedMaterials = [];
    for (const mat of vis.cloakClonedMaterials) {
      mat.dispose(false, false);
    }
    vis.cloakClonedMaterials = [];
  }

  private cleanupModelInstance(vis: PlayerVisualEntity): void {
    for (const ag of vis.animGroups) {
      ag.stop();
      ag.dispose();
    }
    vis.animGroups = [];
    for (const sg of Object.values(vis.slashGroups)) {
      sg?.stop();
      sg?.dispose();
    }
    vis.slashGroups = {};
    vis.builtinSlashAnims = [];
    vis.namedAnims = { idle: null, run: null, walk: null, sit: null, fall: null, dance: null };

    this.clearAttachedEquipment(vis);
    vis.weaponMountNode?.dispose(false, false);
    vis.weaponMountNode = null;
    vis.offhandWeaponMountNode?.dispose(false, false);
    vis.offhandWeaponMountNode = null;
    vis.cloakMountNode?.dispose(false, false);
    vis.cloakMountNode = null;

    // 绝不对包含实例化 glTF 模型的节点传 disposeMaterialAndTextures=true，否则销毁共享贴图导致全场白模
    vis.modelRoot?.dispose(false, false);
    vis.modelRoot = null;
    vis.modelAttached = false;
  }

  private async attachCharacterModel(vis: PlayerVisualEntity, url: string): Promise<void> {
    const token = ++vis.modelSyncToken;
    const [container, clips, sharedClips] = await Promise.all([
      this.ensureCharacterContainer(url),
      loadBladeSlashClips(),
      loadSharedBaseClips(),
    ]);
    if (!container || this.players.get(vis.sessionId) !== vis || vis.modelSyncToken !== token) {
      return;
    }
    this.bladeClips = clips;
    this.sharedBaseClips = sharedClips;

    this.cleanupModelInstance(vis);

    const gen = ++vis.modelGen;
    const prefix = `${vis.sessionId}_g${gen}_`;
    const instance = container.instantiateModelsToScene((name) => `${prefix}${name}`);
    const modelRoot = new TransformNode(`model_${vis.sessionId}_g${gen}`, this.scene);
    for (const node of instance.rootNodes) {
      node.parent = modelRoot;
    }
    // 根据左右手 T-Pose 横展方向自动将模型正面统一对齐 +Z，随后再挂入 vis.root
    modelRoot.rotation.y = resolveHumanoidFacingYaw(modelRoot, prefix);
    modelRoot.scaling.setAll(PLAYER_MODEL_SCALE);
    modelRoot.parent = vis.root;

    vis.modelRoot = modelRoot;
    vis.currentModelUrl = url;
    vis.animGroups = instance.animationGroups;
    vis.builtinSlashAnims = [];
    vis.namedAnims = { idle: null, run: null, walk: null, sit: null, fall: null, dance: null };
    for (const ag of vis.animGroups) {
      ag.stop();
      const clean = (ag.name.startsWith(prefix) ? ag.name.slice(prefix.length) : ag.name)
        .trim()
        .toLowerCase();
      if (clean === 'idle' || (!vis.namedAnims.idle && clean.includes('idle'))) {
        vis.namedAnims.idle = ag;
      } else if (clean === 'run' || (!vis.namedAnims.run && clean.includes('run'))) {
        vis.namedAnims.run = ag;
      } else if (clean === 'walk' || (!vis.namedAnims.walk && clean.includes('walk'))) {
        vis.namedAnims.walk = ag;
      } else if (clean === 'sit' || (!vis.namedAnims.sit && clean.includes('sit'))) {
        vis.namedAnims.sit = ag;
      } else if (clean === 'fall' || (!vis.namedAnims.fall && clean.includes('fall'))) {
        vis.namedAnims.fall = ag;
      } else if (clean.includes('chinese martial arts') || clean.includes('slash')) {
        vis.builtinSlashAnims.push(ag);
      }
    }

    // 未来高转 t1~t5 素体不重复内嵌动画时，自动从基准素体按骨名复刻通用动画
    if (!vis.namedAnims.idle) {
      this.retargetBaseAnimsToModel(vis, modelRoot, prefix);
    }
    if (this.sharedBaseClips && Object.keys(this.sharedBaseClips).length > 0) {
      const clipsForPlayer: typeof this.sharedBaseClips = {};
      for (const k of ['idle', 'walk', 'run', 'sit', 'fall'] as const) {
        if (this.sharedBaseClips[k]) {
          clipsForPlayer[k] = this.sharedBaseClips[k];
        }
      }
      const preferredDanceKey: SharedBaseAnimName =
        vis.gender === 'female' ? 'dance_female' : 'dance_male';
      const fallbackDanceKey: SharedBaseAnimName =
        vis.gender === 'female' ? 'dance_male' : 'dance_female';
      if (this.sharedBaseClips[preferredDanceKey]) {
        clipsForPlayer[preferredDanceKey] = this.sharedBaseClips[preferredDanceKey];
      } else if (this.sharedBaseClips[fallbackDanceKey]) {
        clipsForPlayer[fallbackDanceKey] = this.sharedBaseClips[fallbackDanceKey];
      }

      const sharedGroups = buildSharedBaseAnimGroups({
        scene: this.scene,
        root: modelRoot,
        skeleton: instance.skeletons[0] ?? null,
        clips: clipsForPlayer,
        namePrefix: prefix,
      });
      for (const [key, overrideGroup] of Object.entries(sharedGroups) as [
        SharedBaseAnimName,
        AnimationGroup | undefined,
      ][]) {
        if (!overrideGroup) continue;
        vis.animGroups.push(overrideGroup);
        if (key === 'dance_male' || key === 'dance_female') {
          vis.namedAnims.dance = overrideGroup;
        } else {
          vis.namedAnims[key] = overrideGroup;
        }
      }
    }
    for (const ag of vis.animGroups) {
      enableGroupBlending(ag, 0.16);
    }

    if (this.bladeClips) {
      vis.slashGroups = buildBladeSlashGroups({
        scene: this.scene,
        root: modelRoot,
        skeleton: instance.skeletons[0] ?? null,
        clips: this.bladeClips,
        namePrefix: prefix,
      });
      for (const sg of Object.values(vis.slashGroups)) {
        if (sg) enableGroupBlending(sg, 0.2);
      }
    }

    this.createBoneMountNodes(vis, modelRoot, prefix);
    this.updatePlayerAura(vis);

    const glow = this.scene.getGlowLayerByName('inksnowGlow');
    if (glow instanceof GlowLayer) {
      for (const m of modelRoot.getChildMeshes()) {
        if (m instanceof Mesh) {
          glow.addExcludedMesh(m);
        }
      }
    }

    vis.fallbackNode.setEnabled(false);
    vis.modelAttached = true;
    void this.syncPlayerEquipmentVisuals(vis);
    // 异步模型挂载完成后立即复位并启动待机动画，避免先前锁在 activeAnim='idle' 导致 T-pose
    vis.activeAnim = 'idle';
    vis.namedAnims.idle?.start(true);
    if (vis.isLocal) {
      for (const m of vis.root.getChildMeshes()) {
        m.isPickable = false;
      }
    } else {
      tagPickable(modelRoot, { kind: 'player', id: vis.charId });
    }
  }

  private retargetBaseAnimsToModel(
    vis: PlayerVisualEntity,
    modelRoot: TransformNode,
    prefix: string,
  ): void {
    const baseContainer = this.baseAnimatedContainerUrl
      ? this.characterContainers.get(this.baseAnimatedContainerUrl)
      : null;
    if (!baseContainer) return;

    const nodeByCleanName = new Map<string, TransformNode>();
    for (const tn of modelRoot.getChildTransformNodes(false)) {
      const clean = tn.name.startsWith(prefix) ? tn.name.slice(prefix.length) : tn.name;
      nodeByCleanName.set(clean, tn);
    }

    for (const srcAg of baseContainer.animationGroups) {
      const cleanName = srcAg.name.trim().toLowerCase();
      const targetKey =
        cleanName === 'idle' || cleanName.includes('idle')
          ? 'idle'
          : cleanName === 'run' || cleanName.includes('run')
            ? 'run'
            : cleanName === 'walk' || cleanName.includes('walk')
              ? 'walk'
              : cleanName === 'sit' || cleanName.includes('sit')
                ? 'sit'
                : cleanName === 'fall' || cleanName.includes('fall')
                  ? 'fall'
                  : null;
      if (!targetKey || vis.namedAnims[targetKey]) continue;

      const cloned = new AnimationGroup(`${prefix}retarget_${srcAg.name}`, this.scene);
      for (const ta of srcAg.targetedAnimations) {
        const srcNodeName = (ta.target as { name?: string } | null)?.name;
        if (!srcNodeName) continue;
        const destNode = nodeByCleanName.get(srcNodeName);
        if (destNode) {
          cloned.addTargetedAnimation(ta.animation.clone(), destNode);
        }
      }
      if (cloned.targetedAnimations.length > 0) {
        vis.animGroups.push(cloned);
        vis.namedAnims[targetKey] = cloned;
      } else {
        cloned.dispose();
      }
    }
  }

  private createBoneMountNodes(
    vis: PlayerVisualEntity,
    modelRoot: TransformNode,
    prefix: string,
  ): void {
    const cal = HUMANOID_MOUNT_CALIBRATION[vis.sect] ?? HUMANOID_MOUNT_CALIBRATION.blade;
    const nodes = modelRoot.getChildTransformNodes(false);
    const isMixamoRig = nodes.some((n) => n.name.includes('mixamorig'));
    const aliases: Record<string, string[]> = {
      R_Hand: ['R_Hand', 'mixamorigRightHand'],
      L_Hand: ['L_Hand', 'mixamorigLeftHand'],
      Spine02: ['Spine02', 'mixamorigSpine2'],
      Hip: ['Hip', 'mixamorigHips'],
    };
    const findBone = (boneName: string) => {
      const names = aliases[boneName] ?? [boneName];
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
      const mount = new TransformNode(`weapon_mount_${vis.sessionId}_${vis.modelGen}`, this.scene);
      mount.parent = mainBone;
      if (isMixamoRig && cal.weapon.boneName === 'R_Hand' && !cal.offhandWeapon) {
        mount.position.set(0, 0.045, 0.015);
        mount.rotation.set(0, (35 * Math.PI) / 180, -Math.PI / 2);
        mount.scaling.setAll(0.72);
      } else {
        mount.position.set(...cal.weapon.position);
        mount.rotation.set(...cal.weapon.rotation);
        mount.scaling.setAll(cal.weapon.scale);
      }
      vis.weaponMountNode = mount;
    }

    if (cal.offhandWeapon) {
      const offBone = findBone(cal.offhandWeapon.boneName);
      if (offBone) {
        const mount = new TransformNode(
          `offhand_weapon_mount_${vis.sessionId}_${vis.modelGen}`,
          this.scene,
        );
        mount.parent = offBone;
        mount.position.set(...cal.offhandWeapon.position);
        mount.rotation.set(...cal.offhandWeapon.rotation);
        mount.scaling.setAll(cal.offhandWeapon.scale);
        vis.offhandWeaponMountNode = mount;
      }
    }

    const spine02 = findBone(cal.cloak.boneName);
    if (spine02) {
      const mount = new TransformNode(`cloak_mount_${vis.sessionId}_${vis.modelGen}`, this.scene);
      mount.parent = spine02;
      mount.position.set(...cal.cloak.position);
      mount.rotation.set(...cal.cloak.rotation);
      mount.scaling.setAll(cal.cloak.scale);
      vis.cloakBasePitch = cal.cloak.rotation[0];
      vis.cloakMountNode = mount;
    }

    this.updateWeaponVisibility(vis);
  }

  private updateWeaponVisibility(vis: PlayerVisualEntity): void {
    const visible = !vis.isMeditating && !vis.isDancing && !vis.stallTitle;
    vis.weaponMountNode?.setEnabled(visible);
    vis.offhandWeaponMountNode?.setEnabled(visible);
  }

  private async loadOptionalContainer(
    url: string,
    options?: { stripRootMotion?: boolean },
  ): Promise<AssetContainer | null> {
    if (this.optionalContainers.has(url)) {
      return this.optionalContainers.get(url) ?? null;
    }
    const inflight = this.pendingOptionalLoads.get(url);
    if (inflight) return inflight;

    const task = LoadAssetContainerAsync(url, this.scene)
      .then((container) => {
        for (const ag of container.animationGroups) {
          ag.stop();
        }
        if (options?.stripRootMotion) {
          this.stripHorizontalRootMotion(container);
        }
        this.optionalContainers.set(url, container);
        return container;
      })
      .catch(() => {
        this.optionalContainers.set(url, null);
        return null;
      })
      .finally(() => {
        this.pendingOptionalLoads.delete(url);
      });

    this.pendingOptionalLoads.set(url, task);
    return task;
  }

  private applyClonedMaterialTint(params: {
    meshes: ReturnType<TransformNode['getChildMeshes']>;
    tag: string;
    tintHex: string;
    emissiveHex?: string;
    emissiveIntensity?: number;
    metallicBoost?: number;
    excludeFromGlow?: boolean;
    outList: Material[];
  }): void {
    const glow = this.scene.getGlowLayerByName('inksnowGlow');
    const tintCol = Color3.FromHexString(params.tintHex);
    const emCol = params.emissiveHex
      ? Color3.FromHexString(params.emissiveHex).scale(params.emissiveIntensity ?? 0)
      : null;

    let idx = 0;
    for (const m of params.meshes) {
      if (m instanceof Mesh) {
        m.isPickable = false;
        if (glow instanceof GlowLayer) {
          if (params.excludeFromGlow) {
            glow.addExcludedMesh(m);
          } else {
            glow.removeExcludedMesh(m);
          }
        }
      }
      if (!m.material) continue;
      const cloned = m.material.clone(`${params.tag}_mat_${idx++}`);
      if (!cloned) continue;
      if (cloned instanceof PBRMaterial) {
        cloned.albedoColor = cloned.albedoColor
          ? cloned.albedoColor.multiply(tintCol)
          : tintCol;
        if (emCol) {
          cloned.emissiveColor = emCol;
        }
        if (params.metallicBoost && typeof cloned.metallic === 'number') {
          cloned.metallic = Math.min(1, cloned.metallic + params.metallicBoost);
        }
      } else if (cloned instanceof StandardMaterial) {
        cloned.diffuseColor = cloned.diffuseColor.multiply(tintCol);
        if (emCol) {
          cloned.emissiveColor = emCol;
        }
      }
      m.material = cloned;
      params.outList.push(cloned);
    }
  }

  private async attachOptionalNpcModel(vis: NpcVisualEntity, url: string): Promise<void> {
    const container = await this.loadOptionalContainer(url);
    if (!container || this.npcs.get(vis.id) !== vis || vis.root.isDisposed()) return;
    const prefix = `npc_${vis.id}_`;
    const inst = container.instantiateModelsToScene((name) => `${prefix}${name}`);
    const modelNode = new TransformNode(`npc_model_${vis.id}`, this.scene);
    modelNode.scaling.setAll(PLAYER_MODEL_SCALE);
    modelNode.parent = vis.root;
    for (const n of inst.rootNodes) {
      n.parent = modelNode;
    }
    vis.animGroups = inst.animationGroups;
    let idleAnim: AnimationGroup | null = null;
    for (const ag of vis.animGroups) {
      ag.stop();
      if (!idleAnim && ag.name.toLowerCase().includes('idle')) {
        idleAnim = ag;
      }
    }
    idleAnim?.start(true);

    const glow = this.scene.getGlowLayerByName('inksnowGlow');
    if (glow instanceof GlowLayer) {
      for (const m of modelNode.getChildMeshes()) {
        if (m instanceof Mesh) glow.addExcludedMesh(m);
      }
    }
    tagPickable(modelNode, { kind: 'npc', id: vis.id });
    vis.fallbackNode.setEnabled(false);
    vis.attachedModelNode = modelNode;
  }

  private async attachOptionalMonsterModel(
    vis: MonsterVisualEntity,
    url: string,
    scale: number,
  ): Promise<void> {
    const container = await this.loadOptionalContainer(url);
    if (!container || this.monsters.get(vis.id) !== vis || vis.root.isDisposed()) return;
    const prefix = `mon_${vis.id}_`;
    const inst = container.instantiateModelsToScene((name) => `${prefix}${name}`);
    const modelNode = new TransformNode(`mon_model_${vis.id}`, this.scene);
    modelNode.parent = vis.root;
    modelNode.scaling.setAll(scale);
    for (const n of inst.rootNodes) {
      n.parent = modelNode;
    }
    vis.animGroups = inst.animationGroups;
    let idleAnim: AnimationGroup | null = null;
    for (const ag of vis.animGroups) {
      ag.stop();
      if (!idleAnim && ag.name.toLowerCase().includes('idle')) {
        idleAnim = ag;
      }
    }
    idleAnim?.start(true);

    const glow = this.scene.getGlowLayerByName('inksnowGlow');
    if (glow instanceof GlowLayer) {
      for (const m of modelNode.getChildMeshes()) {
        if (m instanceof Mesh) glow.addExcludedMesh(m);
      }
    }
    tagPickable(modelNode, { kind: 'monster', id: vis.id });
    vis.fallbackNode.setEnabled(false);
    vis.attachedModelNode = modelNode;
  }

  private async syncPlayerEquipmentVisuals(vis: PlayerVisualEntity): Promise<void> {
    if (!vis.modelAttached) return;
    const token = ++vis.equipSyncToken;
    this.clearAttachedEquipment(vis);
    this.updateWeaponVisibility(vis);

    const weaponSpec = resolveWeaponVisual(vis.weaponItemId, vis.sect);
    const enhSpec = getEnhanceVfxSpec(vis.weaponEnhance, vis.faction);

    if (weaponSpec.url && (vis.weaponMountNode || vis.offhandWeaponMountNode)) {
      const container = await this.loadOptionalContainer(weaponSpec.url);
      if (
        container &&
        this.players.get(vis.sessionId) === vis &&
        vis.equipSyncToken === token
      ) {
        if (vis.weaponMountNode && !vis.weaponMountNode.isDisposed()) {
          const inst = container.instantiateModelsToScene(
            (name) => `${vis.sessionId}_g${vis.modelGen}_wp_${name}`,
          );
          const wNode = new TransformNode(`wp_inst_${vis.sessionId}`, this.scene);
          wNode.parent = vis.weaponMountNode;
          for (const n of inst.rootNodes) {
            n.parent = wNode;
          }
          this.applyClonedMaterialTint({
            meshes: wNode.getChildMeshes(),
            tag: `${vis.sessionId}_wp`,
            tintHex: weaponSpec.tintHex,
            emissiveHex: enhSpec.primaryHex,
            emissiveIntensity: vis.weaponEnhance > 0 ? enhSpec.emissiveIntensity * 0.55 : 0,
            metallicBoost: weaponSpec.metallicBoost,
            excludeFromGlow: vis.weaponEnhance <= 0,
            outList: vis.weaponClonedMaterials,
          });
          if (vis.isLocal) {
            for (const m of wNode.getChildMeshes()) m.isPickable = false;
          }
          vis.attachedWeaponNode = wNode;
        }

        if (vis.offhandWeaponMountNode && !vis.offhandWeaponMountNode.isDisposed()) {
          const instOff = container.instantiateModelsToScene(
            (name) => `${vis.sessionId}_g${vis.modelGen}_wpoff_${name}`,
          );
          const oNode = new TransformNode(`wp_off_inst_${vis.sessionId}`, this.scene);
          oNode.parent = vis.offhandWeaponMountNode;
          for (const n of instOff.rootNodes) {
            n.parent = oNode;
          }
          this.applyClonedMaterialTint({
            meshes: oNode.getChildMeshes(),
            tag: `${vis.sessionId}_wpoff`,
            tintHex: weaponSpec.tintHex,
            emissiveHex: enhSpec.primaryHex,
            emissiveIntensity: vis.weaponEnhance > 0 ? enhSpec.emissiveIntensity * 0.55 : 0,
            metallicBoost: weaponSpec.metallicBoost,
            excludeFromGlow: vis.weaponEnhance <= 0,
            outList: vis.weaponClonedMaterials,
          });
          if (vis.isLocal) {
            for (const m of oNode.getChildMeshes()) m.isPickable = false;
          }
          vis.attachedOffhandWeaponNode = oNode;
        }
      }
    }

    const cloakSpec = !vis.hideCloak
      ? resolveCloakVisual(vis.cloakId, vis.faction)
      : null;
    if (cloakSpec?.url && vis.cloakMountNode) {
      const container = await this.loadOptionalContainer(cloakSpec.url);
      if (
        container &&
        this.players.get(vis.sessionId) === vis &&
        vis.equipSyncToken === token &&
        !vis.cloakMountNode.isDisposed()
      ) {
        const inst = container.instantiateModelsToScene(
          (name) => `${vis.sessionId}_g${vis.modelGen}_ck_${name}`,
        );
        const cNode = new TransformNode(`ck_inst_${vis.sessionId}`, this.scene);
        cNode.parent = vis.cloakMountNode;
        for (const n of inst.rootNodes) {
          n.parent = cNode;
        }
        const dyePalette = CLOAK_DYE_PALETTE[vis.cloakDye] ?? CLOAK_DYE_PALETTE.default;
        this.applyClonedMaterialTint({
          meshes: cNode.getChildMeshes(),
          tag: `${vis.sessionId}_ck`,
          tintHex: dyePalette.hex,
          emissiveHex: dyePalette.emissiveHex,
          emissiveIntensity: vis.cloakDye === 'default' ? 0.05 : 0.16,
          excludeFromGlow: true,
          outList: vis.cloakClonedMaterials,
        });
        if (vis.isLocal) {
          for (const m of cNode.getChildMeshes()) m.isPickable = false;
        }
        vis.attachedCloakNode = cNode;
      }
    }
  }

  private disposePlayerVisual(vis: PlayerVisualEntity): void {
    vis.bodyAuraParticles?.stop();
    vis.bodyAuraParticles?.dispose(false);
    vis.bodyAuraParticles = null;
    this.cleanupModelInstance(vis);
    vis.stallNode?.dispose(false, true);
    vis.stallNode = null;
    vis.auraRingMat?.dispose();
    vis.auraRing?.dispose(false, false);
    vis.auraRingInnerMat?.dispose();
    vis.auraRingInner?.dispose(false, false);
    vis.fallbackNode.dispose(false, true);
    vis.nameplate?.dispose(false, true);
    // 绝不对包含实例化 glTF 模型的 player root 传 disposeMaterialAndTextures=true，否则销毁共享贴图导致全场白模
    vis.root.dispose(false, false);
  }

  private disposeNpcVisual(vis: NpcVisualEntity): void {
    for (const ag of vis.animGroups) {
      ag.stop();
      ag.dispose();
    }
    vis.attachedModelNode?.dispose(false, false);
    vis.attachedModelNode = null;
    vis.fallbackNode.dispose(false, false);
    vis.nameplate?.dispose(false, true);
    vis.root.dispose(false, false);
  }

  private disposeMonsterVisual(vis: MonsterVisualEntity): void {
    for (const ag of vis.animGroups) {
      ag.stop();
      ag.dispose();
    }
    vis.attachedModelNode?.dispose(false, false);
    vis.attachedModelNode = null;
    vis.fallbackNode.dispose(false, false);
    vis.nameplate?.dispose(false, true);
    vis.hpBgMesh.dispose(false, true);
    vis.bossRingMesh?.dispose(false, true);
    vis.pickCylMesh.dispose(false, false);
    vis.root.dispose(false, false);
  }

  private updatePlayerAura(vis: PlayerVisualEntity): void {
    if (!vis.auraRing || !vis.auraRingMat) {
      const ring = MeshBuilder.CreateTorus(
        `aura_ring_${vis.sessionId}`,
        { diameter: 1.38, thickness: 0.048, tessellation: 28 },
        this.scene,
      );
      ring.position.y = 0.05;
      ring.parent = vis.root;
      ring.isPickable = false;
      const mat = new StandardMaterial(`aura_mat_${vis.sessionId}`, this.scene);
      mat.disableLighting = true;
      mat.alpha = 0.72;
      ring.material = mat;
      vis.auraRing = ring;
      vis.auraRingMat = mat;
    }

    if (!vis.auraRingInner || !vis.auraRingInnerMat) {
      const inner = MeshBuilder.CreateTorus(
        `aura_ring_inner_${vis.sessionId}`,
        { diameter: 0.96, thickness: 0.035, tessellation: 24 },
        this.scene,
      );
      inner.position.y = 0.06;
      inner.parent = vis.root;
      inner.isPickable = false;
      const mat = new StandardMaterial(`aura_mat_inner_${vis.sessionId}`, this.scene);
      mat.disableLighting = true;
      mat.alpha = 0.78;
      inner.material = mat;
      vis.auraRingInner = inner;
      vis.auraRingInnerMat = mat;
    }

    const effectiveEnhance = Math.max(vis.weaponEnhance, vis.armorEnhance);
    const spec = getEnhanceVfxSpec(effectiveEnhance, vis.faction);
    const dyeSpec = CLOAK_DYE_PALETTE[vis.cloakDye] ?? CLOAK_DYE_PALETTE.default;

    if (spec.auraRing !== 'none') {
      vis.auraRingMat.emissiveColor = Color3.FromHexString(spec.primaryHex).scale(0.75);
      vis.auraRing.isVisible = true;
    } else if (vis.cloakDye !== 'default') {
      vis.auraRingMat.emissiveColor = Color3.FromHexString(dyeSpec.hex).scale(0.6);
      vis.auraRing.isVisible = true;
    } else {
      vis.auraRing.isVisible = false;
    }

    if (spec.auraRing === 'double') {
      vis.auraRingInnerMat.emissiveColor = Color3.FromHexString(spec.secondaryHex).scale(0.8);
      vis.auraRingInner.isVisible = true;
    } else {
      vis.auraRingInner.isVisible = false;
    }

    // 武器 +11+ 或 防具 +7+ 触发周身护体雪华 / 墨焰火星粒子
    const needParticles = vis.weaponEnhance >= 11 || vis.armorEnhance >= 7;
    const nextParticleKey = needParticles
      ? `${vis.faction}_${vis.weaponEnhance >= 13 || vis.armorEnhance >= 13 ? 'rainbow' : vis.weaponEnhance >= 11 ? 'high' : 'mid'}`
      : '';

    if (nextParticleKey !== vis.bodyAuraKey) {
      vis.bodyAuraParticles?.stop();
      vis.bodyAuraParticles?.dispose(false);
      vis.bodyAuraParticles = null;
      vis.bodyAuraKey = nextParticleKey;

      if (needParticles) {
        const ps = new ParticleSystem(`body_aura_ps_${vis.sessionId}`, 28, this.scene);
        ps.particleTexture = this.bodyParticleTex;
        ps.emitter = vis.root.position;
        ps.minEmitBox = new Vector3(-0.48, 0.25, -0.48);
        ps.maxEmitBox = new Vector3(0.48, 1.55, 0.48);

        const isRainbow = vis.weaponEnhance >= 13 || vis.armorEnhance >= 13;
        const primary = isRainbow
          ? new Color3(0.35, 0.9, 1.0)
          : vis.faction === 'evil'
            ? new Color3(1.0, 0.36, 0.22)
            : new Color3(0.55, 0.88, 1.0);
        const secondary = isRainbow
          ? new Color3(1.0, 0.85, 0.32)
          : vis.faction === 'evil'
            ? new Color3(1.0, 0.78, 0.25)
            : new Color3(0.95, 0.98, 1.0);

        ps.color1 = new Color4(primary.r, primary.g, primary.b, 0.95);
        ps.color2 = new Color4(secondary.r, secondary.g, secondary.b, 0.85);
        ps.colorDead = new Color4(primary.r, primary.g, primary.b, 0);
        ps.minSize = 0.08;
        ps.maxSize = isRainbow ? 0.22 : 0.16;
        ps.minLifeTime = 0.65;
        ps.maxLifeTime = 1.25;
        ps.emitRate = isRainbow ? 18 : 10;
        ps.minEmitPower = 0.15;
        ps.maxEmitPower = 0.55;
        ps.direction1 = new Vector3(-0.25, 0.6, -0.25);
        ps.direction2 = new Vector3(0.25, 1.2, 0.25);
        ps.gravity = new Vector3(0, vis.faction === 'evil' ? 0.35 : -0.45, 0);
        vis.bodyAuraParticles = ps;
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
          // 仅消除角色骨架空间中的水平 X/Z 根位移，保留 Y 向自然起伏，防止 BoneRoot 倾角造成下沉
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

  private createMonsterVisual(
    id: string,
    data: {
      templateId: string;
      name: string;
      level: number;
      x: number;
      z: number;
      yaw: number;
      hp: number;
      maxHp: number;
      isBoss: boolean;
      isAggressive: boolean;
      state: string;
    },
    mapId: MapId,
  ): MonsterVisualEntity {
    const tpl = MONSTER_TEMPLATES[data.templateId];
    const scale = (tpl?.scale ?? 1.0) * WORLD_ENTITY_SCALE;
    const root = new TransformNode(`mon_${id}`, this.scene);
    const y = getTerrainHeight(mapId, data.x, data.z);
    root.position.set(data.x, y, data.z);
    root.rotation.y = data.yaw;

    const fallbackNode = new TransformNode(`mon_fb_${id}`, this.scene);
    fallbackNode.parent = root;

    const matKey = `${data.templateId}_${data.isBoss ? 'boss' : 'norm'}`;
    let sharedMats = this.sharedMonsterMaterials.get(matKey);
    if (!sharedMats) {
      const primary = Color3.FromHexString(tpl?.primaryColor ?? '#78909c');
      const accent = Color3.FromHexString(tpl?.accentColor ?? '#ffd54f');

      const bodyMat = new StandardMaterial(`mon_mat_${matKey}`, this.scene);
      bodyMat.diffuseColor = primary;
      bodyMat.specularColor = new Color3(0.12, 0.12, 0.12);
      if (data.isBoss) {
        bodyMat.emissiveColor = accent.scale(0.15);
      }

      const headMat = new StandardMaterial(`mon_hmat_${matKey}`, this.scene);
      headMat.diffuseColor = accent;
      headMat.specularColor = new Color3(0.15, 0.15, 0.15);

      sharedMats = { bodyMat, headMat };
      this.sharedMonsterMaterials.set(matKey, sharedMats);
    }
    const { bodyMat: mat, headMat } = sharedMats;

    const glow = this.scene.getGlowLayerByName('inksnowGlow');

    // 四足与立姿体态
    [-0.3 * scale, 0.3 * scale].forEach((lx, li) => {
      [-0.36 * scale, 0.36 * scale].forEach((lz, lzi) => {
        const leg = MeshBuilder.CreateCylinder(
          `mon_leg_${id}_${li}_${lzi}`,
          { diameter: 0.24 * scale, height: 0.44 * scale, tessellation: 8 },
          this.scene,
        );
        leg.position.set(lx, 0.22 * scale, lz);
        leg.material = mat;
        leg.parent = fallbackNode;
      });
    });

    const body = MeshBuilder.CreateBox(
      `mon_body_${id}`,
      { width: 0.9 * scale, height: 0.84 * scale, depth: 1.24 * scale },
      this.scene,
    );
    body.position.set(0, 0.74 * scale, -0.04 * scale);
    body.material = mat;
    body.parent = fallbackNode;

    const shoulder = MeshBuilder.CreateSphere(
      `mon_shoulder_${id}`,
      { diameter: 0.88 * scale, segments: 8 },
      this.scene,
    );
    shoulder.position.set(0, 0.86 * scale, 0.32 * scale);
    shoulder.material = mat;
    shoulder.parent = fallbackNode;

    const head = MeshBuilder.CreateSphere(
      `mon_head_${id}`,
      { diameter: 0.66 * scale, segments: 10 },
      this.scene,
    );
    head.position.set(0, 1.08 * scale, 0.62 * scale);
    head.material = headMat;
    head.parent = fallbackNode;

    const snout = MeshBuilder.CreateBox(
      `mon_snout_${id}`,
      { width: 0.38 * scale, height: 0.26 * scale, depth: 0.32 * scale },
      this.scene,
    );
    snout.position.set(0, 0.98 * scale, 0.92 * scale);
    snout.material = mat;
    snout.parent = fallbackNode;

    [-0.22 * scale, 0.22 * scale].forEach((hx, hi) => {
      const horn = MeshBuilder.CreateCylinder(
        `mon_horn_${id}_${hi}`,
        { diameterTop: 0.02, diameterBottom: 0.16 * scale, height: 0.36 * scale, tessellation: 6 },
        this.scene,
      );
      horn.position.set(hx, 1.42 * scale, 0.56 * scale);
      horn.rotation.z = hx < 0 ? 0.32 : -0.32;
      horn.material = headMat;
      horn.parent = fallbackNode;
    });

    let bossRingMesh: Mesh | null = null;
    if (data.isBoss) {
      const crownMat = new StandardMaterial(`mon_crown_mat_${id}`, this.scene);
      crownMat.diffuseColor = new Color3(1.0, 0.82, 0.24);
      crownMat.emissiveColor = new Color3(0.45, 0.3, 0.05);
      const crown = MeshBuilder.CreateCylinder(
        `mon_crown_${id}`,
        { diameterTop: 0.54 * scale, diameterBottom: 0.36 * scale, height: 0.28 * scale, tessellation: 6 },
        this.scene,
      );
      crown.position.set(0, 1.48 * scale, 0.62 * scale);
      crown.material = crownMat;
      crown.parent = fallbackNode;

      const aura = MeshBuilder.CreateTorus(
        `mon_boss_ring_${id}`,
        { diameter: 2.8 * WORLD_ENTITY_SCALE, thickness: 0.14 * WORLD_ENTITY_SCALE, tessellation: 24 },
        this.scene,
      );
      aura.position.y = 0.14;
      const auraMat = new StandardMaterial(`mon_bmat_${id}`, this.scene);
      auraMat.emissiveColor = new Color3(1.0, 0.72, 0.18);
      aura.material = auraMat;
      aura.parent = root;
      bossRingMesh = aura;
    }

    if (glow instanceof GlowLayer) {
      for (const m of fallbackNode.getChildMeshes()) {
        if (m instanceof Mesh) glow.addExcludedMesh(m);
      }
    }

    const tag = data.isBoss ? '★首领' : data.isAggressive ? '[主动]' : '[被动]';
    const plateColor = data.isBoss ? '#fbbf24' : data.isAggressive ? '#f87171' : '#86efac';
    const nameplate = createNameplate(
      this.scene,
      `m_${id}`,
      `${tag} Lv.${data.level} ${data.name}`,
      plateColor,
      1.95 * scale + 0.55,
      root,
    );

    const hpBg = MeshBuilder.CreatePlane(
      `hp_bg_${id}`,
      { width: 1.45, height: 0.14 },
      this.scene,
    );
    hpBg.position.y = 1.95 * scale + 0.16;
    hpBg.billboardMode = Mesh.BILLBOARDMODE_ALL;
    hpBg.isPickable = false;
    hpBg.parent = root;
    const bgMat = new StandardMaterial(`hp_bg_mat_${id}`, this.scene);
    bgMat.diffuseColor = new Color3(0.08, 0.09, 0.12);
    bgMat.emissiveColor = new Color3(0.08, 0.09, 0.12);
    bgMat.disableLighting = true;
    hpBg.material = bgMat;

    const hpFill = MeshBuilder.CreatePlane(
      `hp_fill_${id}`,
      { width: 1.4, height: 0.1 },
      this.scene,
    );
    hpFill.position.z = -0.01;
    hpFill.isPickable = false;
    hpFill.parent = hpBg;
    const hpMat = new StandardMaterial(`hp_fill_mat_${id}`, this.scene);
    hpMat.emissiveColor = data.isBoss
      ? new Color3(0.98, 0.72, 0.15)
      : new Color3(0.92, 0.25, 0.28);
    hpMat.disableLighting = true;
    hpFill.material = hpMat;
    if (glow instanceof GlowLayer) {
      glow.addExcludedMesh(hpBg);
      glow.addExcludedMesh(hpFill);
    }

    const pickHeight = Math.max(2.4, 2.4 * scale);
    const pickCyl = MeshBuilder.CreateCylinder(
      `mon_pick_${id}`,
      { diameter: Math.max(2.0, 2.0 * scale), height: pickHeight, tessellation: 12 },
      this.scene,
    );
    pickCyl.position.y = pickHeight / 2;
    pickCyl.visibility = 0;
    pickCyl.parent = root;
    if (glow instanceof GlowLayer) {
      glow.addExcludedMesh(pickCyl);
    }

    tagPickable(root, { kind: 'monster', id });

    const vis: MonsterVisualEntity = {
      id,
      templateId: data.templateId,
      name: data.name,
      level: data.level,
      isBoss: data.isBoss,
      isAggressive: data.isAggressive,
      root,
      fallbackNode,
      nameplate,
      hpBgMesh: hpBg,
      hpFillMesh: hpFill,
      hpFillMat: hpMat,
      pickCylMesh: pickCyl,
      bossRingMesh,
      attachedModelNode: null,
      animGroups: [],
      x: data.x,
      z: data.z,
      yaw: data.yaw,
      targetX: data.x,
      targetZ: data.z,
      targetYaw: data.yaw,
      hp: data.hp,
      maxHp: data.maxHp,
      lastHpRatio: Math.max(0.01, Math.min(1, data.hp / Math.max(1, data.maxHp))),
      state: data.state,
    };
    this.monsters.set(id, vis);

    const customMonsterUrl = ENTITY_ASSET_MANIFEST.monsters[data.templateId];
    if (customMonsterUrl) {
      void this.attachOptionalMonsterModel(vis, customMonsterUrl, scale);
    }
    return vis;
  }

  private createLootVisual(
    id: string,
    data: {
      itemId: string;
      quantity: number;
      gold: number;
      rarity: string;
      x: number;
      z: number;
    },
    mapId: MapId,
  ): void {
    const root = new TransformNode(`loot_${id}`, this.scene);
    const y = getTerrainHeight(mapId, data.x, data.z);
    root.position.set(data.x, y, data.z);

    const rarity = (data.rarity as ItemRarity) || 'common';
    const c =
      data.gold > 0
        ? new Color3(1.0, 0.85, 0.22)
        : Color3.FromHexString(RARITY_COLORS[rarity] ?? '#e0e0e0');

    const box = MeshBuilder.CreateBox(
      `loot_box_${id}`,
      { width: 0.48, height: 0.36, depth: 0.48 },
      this.scene,
    );
    box.position.y = 0.25;
    const mat = new StandardMaterial(`loot_mat_${id}`, this.scene);
    mat.diffuseColor = c;
    mat.emissiveColor = c.scale(0.55);
    box.material = mat;
    box.parent = root;

    if (rarity !== 'common') {
      const beam = MeshBuilder.CreateCylinder(
        `loot_beam_${id}`,
        { diameter: 0.16, height: 3.4, tessellation: 10 },
        this.scene,
      );
      beam.position.y = 1.7;
      const bMat = new StandardMaterial(`loot_bmat_${id}`, this.scene);
      bMat.emissiveColor = c;
      bMat.alpha = 0.42;
      beam.material = bMat;
      beam.parent = root;
      beam.isPickable = false;
    }

    tagPickable(root, { kind: 'loot', id });

    this.loots.set(id, {
      id,
      itemId: data.itemId,
      gold: data.gold,
      rarity,
      x: data.x,
      z: data.z,
      root,
    });
  }

  clearDynamicEntities(): void {
    for (const p of this.players.values()) {
      this.disposePlayerVisual(p);
    }
    this.players.clear();

    for (const m of this.monsters.values()) {
      this.disposeMonsterVisual(m);
    }
    this.monsters.clear();

    for (const l of this.loots.values()) {
      l.root.dispose(false, true);
    }
    this.loots.clear();
  }

  private clearNpcs(): void {
    for (const n of this.npcs.values()) {
      this.disposeNpcVisual(n);
    }
    this.npcs.clear();
  }

  dispose(): void {
    this.clearDynamicEntities();
    this.clearNpcs();
    for (const container of this.characterContainers.values()) {
      container?.dispose();
    }
    this.characterContainers.clear();
    this.pendingCharacterLoads.clear();
    this.baseAnimatedContainerUrl = null;
    for (const container of this.optionalContainers.values()) {
      container?.dispose();
    }
    this.optionalContainers.clear();
    this.pendingOptionalLoads.clear();
    for (const mats of this.sharedMonsterMaterials.values()) {
      mats.bodyMat.dispose();
      mats.headMat.dispose();
    }
    this.sharedMonsterMaterials.clear();
    this.bodyParticleTex.dispose();
  }
}
