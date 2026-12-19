import * as THREE from 'three';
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
  buildBladeSlashClips,
  buildSharedBaseClips,
  loadBladeSlashClips,
  loadSharedBaseClips,
  resolveBladeSlashPlayback,
  resolveHumanoidFacingYaw,
  resolveLocomotionTimeScale,
  type BladeClipName,
} from './BladeAnimLoader.js';
import { cloneGltfScene, disposeObject3D, loadGltfCached } from './gltfLoader.js';

const WORLD_ENTITY_SCALE = 1.4;
const PLAYER_MODEL_SCALE = 1.75 * WORLD_ENTITY_SCALE; // 2.45

export type PlayerAnimKey = 'idle' | 'walk' | 'run' | 'sit' | 'fall' | 'dance';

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
  root: THREE.Group;
  modelRoot: THREE.Group | null;
  fallbackNode: THREE.Group;
  nameplate: THREE.Sprite | null;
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
  auraRing: THREE.Mesh | null;
  auraRingMat: THREE.MeshBasicMaterial | null;
  auraRingInner: THREE.Mesh | null;
  auraRingInnerMat: THREE.MeshBasicMaterial | null;
  bodyAuraParticles: BodyAuraEmitter | null;
  bodyAuraKey: string;
  weaponMountNode: THREE.Group | null;
  offhandWeaponMountNode: THREE.Group | null;
  cloakMountNode: THREE.Group | null;
  cloakBasePitch: number;
  attachedWeaponNode: THREE.Object3D | null;
  attachedOffhandWeaponNode: THREE.Object3D | null;
  attachedCloakNode: THREE.Object3D | null;
  weaponClonedMaterials: THREE.Material[];
  cloakClonedMaterials: THREE.Material[];
  mixer: THREE.AnimationMixer | null;
  actions: Partial<Record<PlayerAnimKey, THREE.AnimationAction>>;
  builtinSlashActions: THREE.AnimationAction[];
  slashActions: Partial<Record<BladeClipName, THREE.AnimationAction>>;
  currentAction: THREE.AnimationAction | null;
  activeAnim: PlayerAnimKey | 'slash' | null;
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
  stallNode: THREE.Group | null;
}

export interface MonsterVisualEntity {
  id: string;
  mapId: MapId;
  templateId: string;
  name: string;
  level: number;
  isBoss: boolean;
  isAggressive: boolean;
  isAlive: boolean;
  root: THREE.Group;
  fallbackNode: THREE.Group;
  nameplate: THREE.Sprite | null;
  hpBgMesh: THREE.Mesh;
  hpFillMesh: THREE.Mesh;
  hpFillMat: THREE.MeshBasicMaterial;
  pickCylMesh: THREE.Mesh;
  bossRingMesh: THREE.Mesh | null;
  attachedModelNode: THREE.Object3D | null;
  mixer: THREE.AnimationMixer | null;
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
  root: THREE.Group;
  fallbackNode: THREE.Group;
  nameplate: THREE.Sprite | null;
  attachedModelNode: THREE.Object3D | null;
  mixer: THREE.AnimationMixer | null;
}

export interface LootVisualEntity {
  id: string;
  itemId: string;
  gold: number;
  rarity: ItemRarity;
  x: number;
  z: number;
  root: THREE.Group;
}

interface BodyAuraEmitter {
  points: THREE.Points;
  geometry: THREE.BufferGeometry;
  material: THREE.PointsMaterial;
  velocities: Float32Array;
  ages: Float32Array;
  lifetimes: Float32Array;
  isEvil: boolean;
  emitting: boolean;
}

const SONGTI_CANVAS_FONT_FAMILY =
  '"Noto Serif SC", "Source Han Serif SC", "Songti SC", "STSong", "NSimSun", "SimSun", serif';

function drawNameplateCanvas(
  canvas: HTMLCanvasElement,
  line1: string,
  color: string,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = 'rgba(10, 15, 28, 0.68)';
  ctx.fillRect(10, 12, 300, 50);
  ctx.font = `bold 24px ${SONGTI_CANVAS_FONT_FAMILY}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(line1, 160, 38);
}

function createNameplate(
  id: string,
  line1: string,
  color: string,
  yOffset: number,
  parent: THREE.Object3D,
): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 74;
  drawNameplateCanvas(canvas, line1, color);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;

  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.name = `plate_${id}`;
  sprite.position.set(0, yOffset, 0);
  sprite.scale.set(2.8, 0.65, 1);
  parent.add(sprite);
  return sprite;
}

function updateNameplateText(
  sprite: THREE.Sprite | null,
  line1: string,
  color: string,
): void {
  if (!sprite) return;
  const tex = sprite.material.map;
  if (!(tex instanceof THREE.CanvasTexture)) return;
  const canvas = tex.image as HTMLCanvasElement | undefined;
  if (!canvas) return;
  drawNameplateCanvas(canvas, line1, color);
  tex.needsUpdate = true;
}

function tagPickable(root: THREE.Object3D, metadata: { kind: string; id: string }): void {
  root.traverse((obj) => {
    if (obj.name.startsWith('plate_') || obj.name.startsWith('hp_')) return;
    if ((obj as THREE.Mesh).isMesh || (obj as THREE.Sprite).isSprite) {
      obj.userData.pickMeta = metadata;
    }
  });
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

function createBodyParticleTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 32;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.5, 'rgba(255,255,255,0.65)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.clearRect(0, 0, 32, 32);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 32, 32);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export class EntityVisualAdapter {
  private readonly scene: THREE.Scene;
  private readonly entitiesRoot: THREE.Group;
  private readonly bodyParticleTex: THREE.CanvasTexture;
  private baseAnimatedModelUrl: string | null = null;
  private bladeClips: Awaited<ReturnType<typeof loadBladeSlashClips>> | null = null;
  private sharedBaseClips: Awaited<ReturnType<typeof loadSharedBaseClips>> | null = null;

  private readonly sharedMonsterMaterials = new Map<
    string,
    { bodyMat: THREE.MeshStandardMaterial; headMat: THREE.MeshStandardMaterial }
  >();
  private readonly sharedMonsterGeometries = new Map<
    string,
    {
      legGeo: THREE.CylinderGeometry;
      bodyGeo: THREE.BoxGeometry;
      shoulderGeo: THREE.SphereGeometry;
      headGeo: THREE.SphereGeometry;
      snoutGeo: THREE.BoxGeometry;
      hornGeo: THREE.CylinderGeometry;
      crownGeo: THREE.CylinderGeometry;
      pickCylGeo: THREE.CylinderGeometry;
    }
  >();
  private readonly sharedMonsterNameplates = new Map<
    string,
    { mat: THREE.SpriteMaterial; tex: THREE.CanvasTexture }
  >();
  private readonly sharedHpBgGeo = new THREE.PlaneGeometry(1.45, 0.14);
  private readonly sharedHpBgMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.08, 0.09, 0.12),
    side: THREE.DoubleSide,
  });
  private readonly sharedHpFillGeo = new THREE.PlaneGeometry(1.4, 0.1);
  private readonly sharedHpFillNormalMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.92, 0.25, 0.28),
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  private readonly sharedHpFillBossMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.98, 0.72, 0.15),
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  private readonly sharedPickCylMat = new THREE.MeshBasicMaterial({
    transparent: true,
    opacity: 0,
    depthWrite: false,
    colorWrite: false,
  });
  private readonly sharedBossCrownMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(1.0, 0.82, 0.24),
    emissive: new THREE.Color(0.45, 0.3, 0.05),
  });
  private readonly sharedBossAuraGeo = (() => {
    const geo = new THREE.TorusGeometry(
      1.4 * WORLD_ENTITY_SCALE,
      0.07 * WORLD_ENTITY_SCALE,
      8,
      24,
    );
    geo.rotateX(Math.PI / 2);
    return geo;
  })();
  private readonly sharedBossAuraMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.0, 0.72, 0.18).multiplyScalar(1.25),
    toneMapped: false,
  });
  private readonly sharedNpcGeometries = (() => {
    const ringGeo = new THREE.TorusGeometry(0.675, 0.03, 8, 24);
    ringGeo.rotateX(Math.PI / 2);
    const bandGeo = new THREE.TorusGeometry(0.26, 0.035, 8, 16);
    bandGeo.rotateX(Math.PI / 2);
    return {
      ringGeo,
      skirtGeo: new THREE.CylinderGeometry(0.27, 0.47, 0.9, 12),
      tunicGeo: new THREE.CylinderGeometry(0.25, 0.27, 0.55, 12),
      sashGeo: new THREE.CylinderGeometry(0.3, 0.3, 0.16, 12),
      sleeveGeo: new THREE.CylinderGeometry(0.09, 0.13, 0.52, 8),
      headGeo: new THREE.SphereGeometry(0.25, 16, 10),
      crownGeo: new THREE.CylinderGeometry(0.13, 0.17, 0.26, 8),
      douliGeo: new THREE.CylinderGeometry(0.04, 0.45, 0.24, 12),
      bandGeo,
      capGeo: new THREE.CylinderGeometry(0.22, 0.22, 0.24, 10),
      bunGeo: new THREE.SphereGeometry(0.12, 12, 8),
      pinGeo: new THREE.BoxGeometry(0.56, 0.04, 0.04),
    };
  })();
  private readonly rainbowColScratch = new THREE.Color();
  private readonly rainbowInnerScratch = new THREE.Color();
  private readonly seenPlayersScratch = new Set<string>();
  private readonly seenMonstersScratch = new Set<string>();
  private readonly seenLootsScratch = new Set<string>();

  readonly players = new Map<string, PlayerVisualEntity>();
  readonly monsters = new Map<string, MonsterVisualEntity>();
  readonly npcs = new Map<string, NpcVisualEntity>();
  readonly loots = new Map<string, LootVisualEntity>();

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.entitiesRoot = new THREE.Group();
    this.entitiesRoot.name = 'inksnow_entities';
    this.scene.add(this.entitiesRoot);
    this.bodyParticleTex = createBodyParticleTexture();
    void this.preloadAssets();
  }

  private async preloadAssets(): Promise<void> {
    try {
      const baseUrl = CHARACTER_ASSET_MANIFEST.blade_male_t0;
      const [baseGltf, clips, sharedClips] = await Promise.all([
        loadGltfCached(baseUrl),
        loadBladeSlashClips(),
        loadSharedBaseClips(),
      ]);
      if (baseGltf) {
        this.baseAnimatedModelUrl = baseUrl;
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
        if (!p.modelAttached || p.currentModelUrl !== resolved.url || !p.actions.idle) {
          void this.attachCharacterModel(p, resolved.url);
        }
      }
    } catch (err) {
      console.warn('3D 角色模型或动作资源加载降级为几何替身:', err);
    }
  }

  buildNpcs(mapId: MapId): void {
    this.clearNpcs();

    for (const npc of getNpcsForMap(mapId)) {
      const root = new THREE.Group();
      root.name = `npc_${npc.id}`;
      const y = getTerrainHeight(mapId, npc.x, npc.z);
      root.position.set(npc.x, y, npc.z);
      this.entitiesRoot.add(root);

      const fallbackNode = new THREE.Group();
      fallbackNode.name = `npc_fb_${npc.id}`;
      fallbackNode.scale.setScalar(WORLD_ENTITY_SCALE);
      root.add(fallbackNode);

      const robeColor =
        npc.factionScope === 'righteous'
          ? new THREE.Color(0.24, 0.58, 0.86)
          : npc.factionScope === 'evil'
            ? new THREE.Color(0.82, 0.26, 0.2)
            : npc.services.includes('forge')
              ? new THREE.Color(0.76, 0.44, 0.18)
              : npc.services.includes('shop')
                ? new THREE.Color(0.84, 0.68, 0.26)
                : new THREE.Color(0.26, 0.66, 0.56);

      const sashColor =
        npc.factionScope === 'righteous'
          ? new THREE.Color(0.85, 0.92, 0.98)
          : npc.factionScope === 'evil'
            ? new THREE.Color(0.95, 0.72, 0.25)
            : new THREE.Color(0.92, 0.84, 0.58);

      const robeMat = new THREE.MeshStandardMaterial({
        color: robeColor,
        roughness: 0.82,
        metalness: 0.05,
      });
      const sashMat = new THREE.MeshStandardMaterial({
        color: sashColor,
        roughness: 0.78,
        metalness: 0.08,
      });
      const skinMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(0.96, 0.83, 0.7),
        roughness: 0.85,
      });
      const hatColor =
        npc.services.includes('transfer') || npc.factionScope
          ? new THREE.Color(0.88, 0.7, 0.26)
          : npc.services.includes('forge')
            ? new THREE.Color(0.28, 0.26, 0.28)
            : new THREE.Color(0.72, 0.56, 0.34);
      const hatMat = new THREE.MeshStandardMaterial({
        color: hatColor,
        roughness: 0.8,
      });

      const npcGeos = this.sharedNpcGeometries;
      const ringMat = new THREE.MeshBasicMaterial({
        color: robeColor,
        transparent: true,
        opacity: 0.75,
        depthWrite: false,
      });
      const baseRing = new THREE.Mesh(npcGeos.ringGeo, ringMat);
      baseRing.position.y = 0.04;
      fallbackNode.add(baseRing);

      const skirt = new THREE.Mesh(npcGeos.skirtGeo, robeMat);
      skirt.position.y = 0.45;
      fallbackNode.add(skirt);

      const tunic = new THREE.Mesh(npcGeos.tunicGeo, robeMat);
      tunic.position.y = 1.16;
      fallbackNode.add(tunic);

      const sash = new THREE.Mesh(npcGeos.sashGeo, sashMat);
      sash.position.y = 0.92;
      fallbackNode.add(sash);

      [-0.36, 0.36].forEach((sx) => {
        const sleeve = new THREE.Mesh(npcGeos.sleeveGeo, robeMat);
        sleeve.position.set(sx, 1.15, 0.03);
        sleeve.rotation.z = sx < 0 ? 0.22 : -0.22;
        fallbackNode.add(sleeve);
      });

      const head = new THREE.Mesh(npcGeos.headGeo, skinMat);
      head.position.y = 1.69;
      fallbackNode.add(head);

      if (npc.services.includes('transfer') || npc.factionScope) {
        const crown = new THREE.Mesh(npcGeos.crownGeo, hatMat);
        crown.position.y = 1.98;
        fallbackNode.add(crown);
      } else if (npc.services.includes('teleport') || npc.services.includes('quests')) {
        const douli = new THREE.Mesh(npcGeos.douliGeo, hatMat);
        douli.position.y = 1.94;
        fallbackNode.add(douli);
      } else if (npc.services.includes('forge')) {
        const band = new THREE.Mesh(npcGeos.bandGeo, hatMat);
        band.position.y = 1.76;
        fallbackNode.add(band);
      } else if (npc.services.includes('shop')) {
        const cap = new THREE.Mesh(npcGeos.capGeo, hatMat);
        cap.position.y = 1.94;
        fallbackNode.add(cap);
      } else {
        const bun = new THREE.Mesh(npcGeos.bunGeo, hatMat);
        bun.position.y = 1.96;
        fallbackNode.add(bun);
        const pin = new THREE.Mesh(npcGeos.pinGeo, sashMat);
        pin.position.y = 1.96;
        fallbackNode.add(pin);
      }

      const nameplate = createNameplate(
        `npc_${npc.id}`,
        `${npc.name} · ${npc.title}`,
        '#fde047',
        2.62 * WORLD_ENTITY_SCALE,
        root,
      );
      tagPickable(root, { kind: 'npc', id: npc.id });
      root.updateMatrixWorld(true);
      root.matrixAutoUpdate = false;
      fallbackNode.traverse((obj) => {
        obj.matrixAutoUpdate = false;
        obj.updateMatrix();
      });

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
        mixer: null,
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

    const seenPlayers = this.seenPlayersScratch;
    seenPlayers.clear();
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

    const seenMonsters = this.seenMonstersScratch;
    seenMonsters.clear();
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
      mVis.isAlive = alive;
      if (!alive) {
        if (mVis.root.visible) mVis.root.visible = false;
      } else {
        const ratio = Math.max(0.01, Math.min(1, m.hp / Math.max(1, m.maxHp)));
        if (Math.abs(ratio - mVis.lastHpRatio) > 0.001) {
          mVis.lastHpRatio = ratio;
          mVis.hpFillMesh.scale.x = ratio;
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

    const seenLoots = this.seenLootsScratch;
    seenLoots.clear();
    state.loots?.forEach((l, id) => {
      seenLoots.add(id);
      if (!this.loots.has(id)) {
        this.createLootVisual(id, l, mapId);
      }
    });

    for (const [id, lVis] of this.loots.entries()) {
      if (!seenLoots.has(id)) {
        this.entitiesRoot.remove(lVis.root);
        disposeObject3D(lVis.root, {
          disposeGeometries: true,
          disposeMaterials: true,
          disposeTextures: false,
        });
        this.loots.delete(id);
      }
    }
  }

  transitionPlayerAnimAction(
    vis: PlayerVisualEntity,
    desired: PlayerAnimKey,
    initialTimeScale = 1.0,
  ): void {
    const targetAction =
      desired === 'fall'
        ? vis.actions.fall ?? vis.actions.idle
        : desired === 'run'
          ? vis.actions.run ?? vis.actions.walk ?? vis.actions.idle
          : desired === 'walk'
            ? vis.actions.walk ?? vis.actions.run ?? vis.actions.idle
            : desired === 'sit'
              ? vis.actions.sit ?? vis.actions.idle
              : desired === 'dance'
                ? vis.actions.dance ?? vis.actions.idle
                : vis.actions.idle;

    if (!targetAction) return;
    if (desired === 'fall') {
      targetAction.setLoop(THREE.LoopOnce, 1);
      targetAction.clampWhenFinished = true;
    } else {
      targetAction.setLoop(THREE.LoopRepeat, Infinity);
      targetAction.clampWhenFinished = false;
    }
    targetAction.timeScale = initialTimeScale;
    targetAction.reset();

    if (vis.currentAction && vis.currentAction !== targetAction) {
      targetAction.crossFadeFrom(vis.currentAction, 0.16, false);
    } else {
      targetAction.fadeIn(0.16);
    }
    targetAction.play();
    vis.currentAction = targetAction;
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

    let chosen: THREE.AnimationAction | undefined;
    let clipKey: BladeClipName | 'builtin' = 'builtin';
    if (vis.builtinSlashActions.length > 0) {
      chosen = vis.builtinSlashActions[vis.slashIndex % vis.builtinSlashActions.length];
    } else {
      const keys: BladeClipName[] = ['slash_01', 'slash_02', 'slash_03'];
      const picked = keys[vis.slashIndex % keys.length];
      chosen = vis.slashActions[picked];
      clipKey = picked;
    }
    vis.slashIndex++;

    if (chosen) {
      const rawDurationSec = Math.max(0.4, chosen.getClip().duration || 1.0);
      const playback = resolveBladeSlashPlayback(clipKey, rawDurationSec, 'combat');

      chosen.setLoop(THREE.LoopOnce, 1);
      chosen.clampWhenFinished = true;
      chosen.timeScale = playback.playSpeed;
      chosen.reset();
      if (vis.currentAction && vis.currentAction !== chosen) {
        chosen.crossFadeFrom(vis.currentAction, 0.12, false);
      } else {
        chosen.fadeIn(0.12);
      }
      chosen.play();
      vis.currentAction = chosen;

      vis.activeAnim = 'slash';
      vis.slashStartedAt = now;
      vis.slashUntil = now + playback.durationMs;
      vis.slashVfxAt = now + Math.round(playback.durationMs * playback.vfxRatio);
      vis.slashCancelAfter = now + Math.round(playback.durationMs * playback.cancelRatio);
      vis.slashClipKey = clipKey;
    }
    return vis;
  }

  updateFrameVisuals(
    dt: number,
    localPos: THREE.Vector3 | null,
    camera?: THREE.Camera | null,
  ): void {
    const nowSec = performance.now() * 0.001;
    const particleCandidates: Array<{ vis: PlayerVisualEntity; distSq: number }> = [];
    const rainbowCol = this.rainbowColScratch;
    const rainbowInner = this.rainbowInnerScratch;

    const speedAlpha = 1 - Math.exp(-16 * dt);
    for (const vis of this.players.values()) {
      const dx = vis.x - vis.lastFrameX;
      const dz = vis.z - vis.lastFrameZ;
      const instSpeed = dt > 0.0001 ? Math.hypot(dx, dz) / dt : 0;
      vis.moveSpeedVisual += (Math.min(20, instSpeed) - vis.moveSpeedVisual) * speedAlpha;
      vis.lastFrameX = vis.x;
      vis.lastFrameZ = vis.z;

      if ((vis.activeAnim === 'walk' || vis.activeAnim === 'run') && vis.currentAction) {
        const effectiveSpeed = Math.max(vis.moveSpeedVisual, instSpeed > 0.25 ? instSpeed : 0);
        if (effectiveSpeed > 0.1) {
          vis.currentAction.timeScale = resolveLocomotionTimeScale(
            vis.activeAnim,
            effectiveSpeed,
            vis.isQinggong,
          );
        }
      }
      vis.mixer?.update(dt);

      if (vis.cloakMountNode) {
        const speedNorm = Math.min(1, vis.moveSpeedVisual / 11);
        const qinggongLift = vis.isQinggong ? 0.24 : 0;
        const sway =
          Math.sin(nowSec * (3.2 + speedNorm * 4.5) + vis.x * 0.2) *
          (0.03 + speedNorm * 0.05);
        const targetPitch = vis.cloakBasePitch + speedNorm * 0.34 + qinggongLift + sway;
        vis.cloakMountNode.rotation.x +=
          (targetPitch - vis.cloakMountNode.rotation.x) * Math.min(1, dt * 10);
      }

      if (vis.auraRing && vis.auraRing.visible) {
        vis.auraRing.rotation.y += dt * 0.7;
      }
      if (vis.auraRingInner && vis.auraRingInner.visible) {
        vis.auraRingInner.rotation.y -= dt * 1.15;
      }

      const peakEnhance = Math.max(vis.weaponEnhance, vis.armorEnhance);
      if (peakEnhance >= 13) {
        const hue = (nowSec * 0.32) % 1;
        rainbowCol.setHSL(hue, 0.85, 0.58);
        rainbowInner.setHSL((hue + 0.35) % 1, 0.85, 0.58);
        if (vis.auraRingMat) {
          vis.auraRingMat.color.copy(rainbowCol).multiplyScalar(1.3);
        }
        if (vis.auraRingInnerMat) {
          vis.auraRingInnerMat.color.copy(rainbowInner).multiplyScalar(1.3);
        }
        if (vis.weaponEnhance >= 13) {
          for (const mat of vis.weaponClonedMaterials) {
            if (mat instanceof THREE.MeshStandardMaterial) {
              mat.emissive.copy(rainbowCol);
              mat.emissiveIntensity = 1.15;
            }
          }
        }
      }

      if (vis.bodyAuraParticles) {
        const dSq = localPos
          ? (vis.x - localPos.x) * (vis.x - localPos.x) +
            (vis.z - localPos.z) * (vis.z - localPos.z)
          : 0;
        particleCandidates.push({ vis, distSq: vis.isLocal ? -1 : dSq });
      }
    }

    if (particleCandidates.length > 0) {
      particleCandidates.sort((a, b) => a.distSq - b.distSq);
      let activeCount = 0;
      for (const item of particleCandidates) {
        const emitter = item.vis.bodyAuraParticles;
        if (!emitter) continue;
        const withinRange = item.vis.isLocal || item.distSq <= 35 * 35;
        const shouldEmit = withinRange && activeCount < 8 && !item.vis.isDead;
        if (shouldEmit) activeCount++;
        emitter.emitting = shouldEmit;
        emitter.points.visible = shouldEmit;
        if (shouldEmit) {
          this.stepBodyAuraEmitter(emitter, dt);
        }
      }
    }

    for (const m of this.monsters.values()) {
      if (!m.isAlive) {
        if (m.root.visible) m.root.visible = false;
        continue;
      }
      const dx = localPos ? m.x - localPos.x : 0;
      const dz = localPos ? m.z - localPos.z : 0;
      const distSq = dx * dx + dz * dz;
      const cullRadius = m.isBoss ? 140 : 95;
      const inRenderRange = !localPos || distSq <= cullRadius * cullRadius;
      if (m.root.visible !== inRenderRange) {
        m.root.visible = inRenderRange;
        if (inRenderRange) {
          m.root.position.set(m.x, getTerrainHeight(m.mapId, m.x, m.z), m.z);
          m.root.rotation.y = m.targetYaw;
        }
      }
      if (!inRenderRange) continue;

      m.mixer?.update(dt);
      const inHudRange = !localPos || distSq <= 48 * 48;
      if (m.nameplate && m.nameplate.visible !== inHudRange) {
        m.nameplate.visible = inHudRange;
      }
      if (m.hpBgMesh.visible !== inHudRange) {
        m.hpBgMesh.visible = inHudRange;
      }
      if (camera && inHudRange) {
        m.hpBgMesh.quaternion.copy(camera.quaternion);
      }
    }

    for (const n of this.npcs.values()) {
      n.mixer?.update(dt);
    }
  }

  private stepBodyAuraEmitter(emitter: BodyAuraEmitter, dt: number): void {
    const posAttr = emitter.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    const count = emitter.ages.length;

    for (let i = 0; i < count; i++) {
      emitter.ages[i] += dt;
      const i3 = i * 3;
      if (emitter.ages[i] >= emitter.lifetimes[i]) {
        emitter.ages[i] = 0;
        emitter.lifetimes[i] = 0.65 + Math.random() * 0.6;
        arr[i3] = (Math.random() - 0.5) * 0.96;
        arr[i3 + 1] = 0.25 + Math.random() * 1.3;
        arr[i3 + 2] = (Math.random() - 0.5) * 0.96;
        emitter.velocities[i3] = (Math.random() - 0.5) * 0.5;
        emitter.velocities[i3 + 1] = 0.3 + Math.random() * 0.55;
        emitter.velocities[i3 + 2] = (Math.random() - 0.5) * 0.5;
      } else {
        emitter.velocities[i3 + 1] += (emitter.isEvil ? 0.35 : -0.45) * dt;
        arr[i3] += emitter.velocities[i3] * dt;
        arr[i3 + 1] += emitter.velocities[i3 + 1] * dt;
        arr[i3 + 2] += emitter.velocities[i3 + 2] * dt;
      }
    }
    posAttr.needsUpdate = true;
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
    const root = new THREE.Group();
    root.name = `player_${sessionId}`;
    const y = getTerrainHeight(mapId, data.x, data.z);
    root.position.set(data.x, y, data.z);
    root.rotation.y = data.yaw;
    this.entitiesRoot.add(root);

    const fallback = new THREE.Group();
    fallback.name = `fallback_${sessionId}`;
    fallback.scale.setScalar(WORLD_ENTITY_SCALE);
    root.add(fallback);

    const bodyGeo = new THREE.CapsuleGeometry(0.42, 0.81, 6, 12);
    const bodyMat = new THREE.MeshStandardMaterial({
      color: isLocal ? new THREE.Color(0.95, 0.72, 0.32) : new THREE.Color(0.32, 0.68, 0.92),
      roughness: 0.78,
    });
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.name = `pbody_${sessionId}`;
    body.position.y = 0.85;
    fallback.add(body);

    const nameplate = createNameplate(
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
      mixer: null,
      actions: {},
      builtinSlashActions: [],
      slashActions: {},
      currentAction: null,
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
      vis.root.remove(vis.stallNode);
      disposeObject3D(vis.stallNode, {
        disposeGeometries: true,
        disposeMaterials: true,
        disposeTextures: true,
      });
      vis.stallNode = null;
    }
    if (!title) {
      this.updateWeaponVisibility(vis);
      return;
    }

    const stallNode = new THREE.Group();
    stallNode.name = `stall_${vis.sessionId}`;
    vis.root.add(stallNode);

    const rug = new THREE.Mesh(
      new THREE.BoxGeometry(2.4, 0.06, 1.7),
      new THREE.MeshStandardMaterial({
        color: new THREE.Color(0.76, 0.45, 0.18),
        emissive: new THREE.Color(0.18, 0.1, 0.04),
        roughness: 0.9,
      }),
    );
    rug.name = `stall_rug_${vis.sessionId}`;
    rug.position.set(0, 0.03, 1.05);
    stallNode.add(rug);

    const canvas = document.createElement('canvas');
    canvas.width = 360;
    canvas.height = 84;
    const ctx = canvas.getContext('2d');
    if (ctx) {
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
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;

    const sign = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: tex,
        transparent: true,
        depthWrite: false,
      }),
    );
    sign.name = `stall_sign_${vis.sessionId}`;
    sign.position.set(0, 3.05, 0);
    sign.scale.set(3.1, 0.72, 1);
    stallNode.add(sign);

    tagPickable(stallNode, { kind: 'stall', id: vis.charId });
    vis.stallNode = stallNode;
    this.updateWeaponVisibility(vis);
  }

  private clearAttachedEquipment(vis: PlayerVisualEntity): void {
    if (vis.attachedWeaponNode) {
      vis.attachedWeaponNode.parent?.remove(vis.attachedWeaponNode);
      disposeObject3D(vis.attachedWeaponNode, {
        disposeGeometries: false,
        disposeMaterials: false,
        disposeTextures: false,
      });
      vis.attachedWeaponNode = null;
    }
    if (vis.attachedOffhandWeaponNode) {
      vis.attachedOffhandWeaponNode.parent?.remove(vis.attachedOffhandWeaponNode);
      disposeObject3D(vis.attachedOffhandWeaponNode, {
        disposeGeometries: false,
        disposeMaterials: false,
        disposeTextures: false,
      });
      vis.attachedOffhandWeaponNode = null;
    }
    if (vis.attachedCloakNode) {
      vis.attachedCloakNode.parent?.remove(vis.attachedCloakNode);
      disposeObject3D(vis.attachedCloakNode, {
        disposeGeometries: false,
        disposeMaterials: false,
        disposeTextures: false,
      });
      vis.attachedCloakNode = null;
    }
    for (const mat of vis.weaponClonedMaterials) {
      mat.dispose();
    }
    vis.weaponClonedMaterials = [];
    for (const mat of vis.cloakClonedMaterials) {
      mat.dispose();
    }
    vis.cloakClonedMaterials = [];
  }

  private cleanupModelInstance(vis: PlayerVisualEntity): void {
    if (vis.mixer) {
      vis.mixer.stopAllAction();
      if (vis.modelRoot) {
        vis.mixer.uncacheRoot(vis.modelRoot);
      }
      vis.mixer = null;
    }
    vis.actions = {};
    vis.builtinSlashActions = [];
    vis.slashActions = {};
    vis.currentAction = null;

    this.clearAttachedEquipment(vis);
    vis.weaponMountNode?.parent?.remove(vis.weaponMountNode);
    vis.weaponMountNode = null;
    vis.offhandWeaponMountNode?.parent?.remove(vis.offhandWeaponMountNode);
    vis.offhandWeaponMountNode = null;
    vis.cloakMountNode?.parent?.remove(vis.cloakMountNode);
    vis.cloakMountNode = null;

    if (vis.modelRoot) {
      vis.root.remove(vis.modelRoot);
      // 严禁销毁共享 glTF 材质与贴图，避免全场白模
      disposeObject3D(vis.modelRoot, {
        disposeGeometries: false,
        disposeMaterials: false,
        disposeTextures: false,
      });
      vis.modelRoot = null;
    }
    vis.modelAttached = false;
  }

  private async attachCharacterModel(vis: PlayerVisualEntity, url: string): Promise<void> {
    const token = ++vis.modelSyncToken;
    const [gltf, clips, sharedClips] = await Promise.all([
      loadGltfCached(url),
      loadBladeSlashClips(),
      loadSharedBaseClips(),
    ]);
    if (!gltf || this.players.get(vis.sessionId) !== vis || vis.modelSyncToken !== token) {
      return;
    }
    this.bladeClips = clips;
    this.sharedBaseClips = sharedClips;

    this.cleanupModelInstance(vis);

    const gen = ++vis.modelGen;
    const cloned = cloneGltfScene(gltf, true);
    const modelRoot = new THREE.Group();
    modelRoot.name = `model_${vis.sessionId}_g${gen}`;
    modelRoot.add(cloned);

    modelRoot.rotation.y = resolveHumanoidFacingYaw(modelRoot);
    modelRoot.scale.setScalar(PLAYER_MODEL_SCALE);
    vis.root.add(modelRoot);

    vis.modelRoot = modelRoot;
    vis.currentModelUrl = url;

    const mixer = new THREE.AnimationMixer(modelRoot);
    vis.mixer = mixer;
    vis.actions = {};
    vis.builtinSlashActions = [];
    vis.slashActions = {};
    vis.currentAction = null;

    for (const clip of gltf.animations) {
      const clean = clip.name.trim().toLowerCase();
      const action = mixer.clipAction(clip);
      if (clean === 'idle' || (!vis.actions.idle && clean.includes('idle'))) {
        vis.actions.idle = action;
      } else if (clean === 'run' || (!vis.actions.run && clean.includes('run'))) {
        vis.actions.run = action;
      } else if (clean === 'walk' || (!vis.actions.walk && clean.includes('walk'))) {
        vis.actions.walk = action;
      } else if (clean === 'sit' || (!vis.actions.sit && clean.includes('sit'))) {
        vis.actions.sit = action;
      } else if (clean === 'fall' || (!vis.actions.fall && clean.includes('fall'))) {
        vis.actions.fall = action;
      } else if (clean.includes('chinese martial arts') || clean.includes('slash')) {
        vis.builtinSlashActions.push(action);
      }
    }

    if (!vis.actions.idle && this.baseAnimatedModelUrl) {
      const baseGltf = await loadGltfCached(this.baseAnimatedModelUrl);
      if (baseGltf && this.players.get(vis.sessionId) === vis && vis.modelSyncToken === token) {
        for (const clip of baseGltf.animations) {
          const cleanName = clip.name.trim().toLowerCase();
          const targetKey: PlayerAnimKey | null =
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
          if (targetKey && !vis.actions[targetKey]) {
            vis.actions[targetKey] = mixer.clipAction(clip);
          }
        }
      }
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

      const builtShared = buildSharedBaseClips(modelRoot, clipsForPlayer);
      for (const [key, clip] of Object.entries(builtShared) as [
        SharedBaseAnimName,
        THREE.AnimationClip | undefined,
      ][]) {
        if (!clip) continue;
        const action = mixer.clipAction(clip);
        if (key === 'dance_male' || key === 'dance_female') {
          vis.actions.dance = action;
        } else {
          vis.actions[key] = action;
        }
      }
    }

    if (this.bladeClips) {
      const builtSlashes = buildBladeSlashClips(modelRoot, this.bladeClips);
      for (const [key, clip] of Object.entries(builtSlashes) as [
        BladeClipName,
        THREE.AnimationClip | undefined,
      ][]) {
        if (clip) {
          vis.slashActions[key] = mixer.clipAction(clip);
        }
      }
    }

    this.createBoneMountNodes(vis, modelRoot);
    this.updatePlayerAura(vis);

    vis.fallbackNode.visible = false;
    vis.modelAttached = true;
    void this.syncPlayerEquipmentVisuals(vis);

    vis.activeAnim = 'idle';
    if (vis.actions.idle) {
      vis.actions.idle.setLoop(THREE.LoopRepeat, Infinity);
      vis.actions.idle.reset().play();
      vis.currentAction = vis.actions.idle;
    }

    if (!vis.isLocal) {
      tagPickable(modelRoot, { kind: 'player', id: vis.charId });
    }
  }

  private createBoneMountNodes(vis: PlayerVisualEntity, modelRoot: THREE.Object3D): void {
    const cal = HUMANOID_MOUNT_CALIBRATION[vis.sect] ?? HUMANOID_MOUNT_CALIBRATION.blade;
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
      const names = aliases[boneName] ?? [boneName];
      for (const candidate of names) {
        const hit = nodes.find(
          (n) => n.name === candidate || n.name.replace(/:/g, '') === candidate,
        );
        if (hit) return hit;
      }
      return null;
    };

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
      mount.name = `weapon_mount_${vis.sessionId}_${vis.modelGen}`;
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
      vis.weaponMountNode = mount;
    }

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
        mount.name = `offhand_weapon_mount_${vis.sessionId}_${vis.modelGen}`;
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
        vis.offhandWeaponMountNode = mount;
      }
    }

    const spine02 = findBone(cal.cloak.boneName);
    if (spine02) {
      const mount = new THREE.Group();
      mount.name = `cloak_mount_${vis.sessionId}_${vis.modelGen}`;
      mount.rotation.order = 'YXZ';
      mount.position.set(...cal.cloak.position);
      mount.rotation.set(...cal.cloak.rotation);
      mount.scale.setScalar(cal.cloak.scale);
      spine02.add(mount);
      vis.cloakBasePitch = cal.cloak.rotation[0];
      vis.cloakMountNode = mount;
    }

    this.updateWeaponVisibility(vis);
  }

  private updateWeaponVisibility(vis: PlayerVisualEntity): void {
    const visible = !vis.isMeditating && !vis.isDancing && !vis.stallTitle;
    if (vis.weaponMountNode) vis.weaponMountNode.visible = visible;
    if (vis.offhandWeaponMountNode) vis.offhandWeaponMountNode.visible = visible;
  }

  private applyClonedMaterialTint(params: {
    root: THREE.Object3D;
    tintHex: string;
    emissiveHex?: string;
    emissiveIntensity?: number;
    metallicBoost?: number;
    outList: THREE.Material[];
  }): void {
    const tintCol = new THREE.Color(params.tintHex);
    const emIntensity = params.emissiveIntensity ?? 0;
    const emCol = params.emissiveHex && emIntensity > 0 ? new THREE.Color(params.emissiveHex) : null;

    params.root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh || !mesh.material) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const nextMats = mats.map((rawMat) => {
        const cloned = rawMat.clone();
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
      mesh.material = Array.isArray(mesh.material) ? nextMats : nextMats[0];
    });
  }

  private async attachOptionalNpcModel(vis: NpcVisualEntity, url: string): Promise<void> {
    const gltf = await loadGltfCached(url);
    if (!gltf || this.npcs.get(vis.id) !== vis) return;

    const cloned = cloneGltfScene(gltf, true);
    const modelNode = new THREE.Group();
    modelNode.name = `npc_model_${vis.id}`;
    modelNode.scale.setScalar(PLAYER_MODEL_SCALE);
    modelNode.add(cloned);
    vis.root.add(modelNode);

    if (gltf.animations.length > 0) {
      const mixer = new THREE.AnimationMixer(modelNode);
      const idleClip =
        gltf.animations.find((c) => c.name.toLowerCase().includes('idle')) ?? gltf.animations[0];
      if (idleClip) {
        mixer.clipAction(idleClip).play();
      }
      vis.mixer = mixer;
    }

    tagPickable(modelNode, { kind: 'npc', id: vis.id });
    vis.fallbackNode.visible = false;
    vis.attachedModelNode = modelNode;
  }

  private async attachOptionalMonsterModel(
    vis: MonsterVisualEntity,
    url: string,
    scale: number,
  ): Promise<void> {
    const gltf = await loadGltfCached(url);
    if (!gltf || this.monsters.get(vis.id) !== vis) return;

    const cloned = cloneGltfScene(gltf, true);
    const modelNode = new THREE.Group();
    modelNode.name = `mon_model_${vis.id}`;
    modelNode.scale.setScalar(scale);
    modelNode.add(cloned);
    vis.root.add(modelNode);

    if (gltf.animations.length > 0) {
      const mixer = new THREE.AnimationMixer(modelNode);
      const idleClip =
        gltf.animations.find((c) => c.name.toLowerCase().includes('idle')) ?? gltf.animations[0];
      if (idleClip) {
        mixer.clipAction(idleClip).play();
      }
      vis.mixer = mixer;
    }

    tagPickable(modelNode, { kind: 'monster', id: vis.id });
    vis.fallbackNode.visible = false;
    vis.attachedModelNode = modelNode;
  }

  private async syncPlayerEquipmentVisuals(vis: PlayerVisualEntity): Promise<void> {
    if (!vis.modelAttached) return;
    const token = ++vis.equipSyncToken;
    this.clearAttachedEquipment(vis);
    this.updateWeaponVisibility(vis);

    const weaponSpec = resolveWeaponVisual(vis.weaponItemId, vis.sect, undefined, vis.faction);
    const enhSpec = getEnhanceVfxSpec(vis.weaponEnhance, vis.faction);

    if (weaponSpec.url && (vis.weaponMountNode || vis.offhandWeaponMountNode)) {
      const gltf = await loadGltfCached(weaponSpec.url);
      if (gltf && this.players.get(vis.sessionId) === vis && vis.equipSyncToken === token) {
        if (vis.weaponMountNode) {
          const wNode = cloneGltfScene(gltf, false);
          wNode.name = `wp_inst_${vis.sessionId}`;
          vis.weaponMountNode.add(wNode);
          this.applyClonedMaterialTint({
            root: wNode,
            tintHex: weaponSpec.tintHex,
            emissiveHex: enhSpec.primaryHex,
            emissiveIntensity: vis.weaponEnhance > 0 ? enhSpec.emissiveIntensity * 0.55 : 0,
            metallicBoost: weaponSpec.metallicBoost,
            outList: vis.weaponClonedMaterials,
          });
          vis.attachedWeaponNode = wNode;
        }

        if (vis.offhandWeaponMountNode) {
          const oNode = cloneGltfScene(gltf, false);
          oNode.name = `wp_off_inst_${vis.sessionId}`;
          vis.offhandWeaponMountNode.add(oNode);
          this.applyClonedMaterialTint({
            root: oNode,
            tintHex: weaponSpec.tintHex,
            emissiveHex: enhSpec.primaryHex,
            emissiveIntensity: vis.weaponEnhance > 0 ? enhSpec.emissiveIntensity * 0.55 : 0,
            metallicBoost: weaponSpec.metallicBoost,
            outList: vis.weaponClonedMaterials,
          });
          vis.attachedOffhandWeaponNode = oNode;
        }
      }
    }

    const cloakSpec = !vis.hideCloak ? resolveCloakVisual(vis.cloakId, vis.faction) : null;
    if (cloakSpec?.url && vis.cloakMountNode) {
      const gltf = await loadGltfCached(cloakSpec.url);
      if (
        gltf &&
        this.players.get(vis.sessionId) === vis &&
        vis.equipSyncToken === token &&
        vis.cloakMountNode
      ) {
        const cNode = cloneGltfScene(gltf, false);
        cNode.name = `ck_inst_${vis.sessionId}`;
        vis.cloakMountNode.add(cNode);
        const dyePalette = CLOAK_DYE_PALETTE[vis.cloakDye] ?? CLOAK_DYE_PALETTE.default;
        this.applyClonedMaterialTint({
          root: cNode,
          tintHex: dyePalette.hex,
          emissiveHex: dyePalette.emissiveHex,
          emissiveIntensity: vis.cloakDye === 'default' ? 0.05 : 0.16,
          outList: vis.cloakClonedMaterials,
        });
        vis.attachedCloakNode = cNode;
      }
    }
  }

  private disposePlayerVisual(vis: PlayerVisualEntity): void {
    if (vis.bodyAuraParticles) {
      vis.root.remove(vis.bodyAuraParticles.points);
      vis.bodyAuraParticles.geometry.dispose();
      vis.bodyAuraParticles.material.dispose();
      vis.bodyAuraParticles = null;
    }
    this.cleanupModelInstance(vis);
    if (vis.stallNode) {
      vis.root.remove(vis.stallNode);
      disposeObject3D(vis.stallNode, {
        disposeGeometries: true,
        disposeMaterials: true,
        disposeTextures: true,
      });
      vis.stallNode = null;
    }
    if (vis.auraRing) {
      vis.auraRing.geometry.dispose();
      vis.auraRingMat?.dispose();
    }
    if (vis.auraRingInner) {
      vis.auraRingInner.geometry.dispose();
      vis.auraRingInnerMat?.dispose();
    }
    disposeObject3D(vis.fallbackNode, {
      disposeGeometries: false,
      disposeMaterials: true,
      disposeTextures: false,
    });
    if (vis.nameplate) {
      vis.nameplate.material.map?.dispose();
      vis.nameplate.material.dispose();
    }
    this.entitiesRoot.remove(vis.root);
  }

  private disposeNpcVisual(vis: NpcVisualEntity): void {
    if (vis.mixer) {
      vis.mixer.stopAllAction();
      if (vis.attachedModelNode) vis.mixer.uncacheRoot(vis.attachedModelNode);
      vis.mixer = null;
    }
    if (vis.attachedModelNode) {
      vis.root.remove(vis.attachedModelNode);
      disposeObject3D(vis.attachedModelNode, {
        disposeGeometries: false,
        disposeMaterials: false,
        disposeTextures: false,
      });
      vis.attachedModelNode = null;
    }
    disposeObject3D(vis.fallbackNode, {
      disposeGeometries: false,
      disposeMaterials: true,
      disposeTextures: false,
    });
    if (vis.nameplate) {
      vis.nameplate.material.map?.dispose();
      vis.nameplate.material.dispose();
    }
    this.entitiesRoot.remove(vis.root);
  }

  private disposeMonsterVisual(vis: MonsterVisualEntity): void {
    if (vis.mixer) {
      vis.mixer.stopAllAction();
      if (vis.attachedModelNode) vis.mixer.uncacheRoot(vis.attachedModelNode);
      vis.mixer = null;
    }
    if (vis.attachedModelNode) {
      vis.root.remove(vis.attachedModelNode);
      disposeObject3D(vis.attachedModelNode, {
        disposeGeometries: false,
        disposeMaterials: false,
        disposeTextures: false,
      });
      vis.attachedModelNode = null;
    }
    disposeObject3D(vis.fallbackNode, {
      disposeGeometries: false,
      disposeMaterials: false,
      disposeTextures: false,
    });
    this.entitiesRoot.remove(vis.root);
  }

  private updatePlayerAura(vis: PlayerVisualEntity): void {
    if (!vis.auraRing || !vis.auraRingMat) {
      const ringGeo = new THREE.TorusGeometry(0.69, 0.024, 8, 28);
      ringGeo.rotateX(Math.PI / 2);
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.72,
        toneMapped: false,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.name = `aura_ring_${vis.sessionId}`;
      ring.position.y = 0.05;
      vis.root.add(ring);
      vis.auraRing = ring;
      vis.auraRingMat = ringMat;
    }

    if (!vis.auraRingInner || !vis.auraRingInnerMat) {
      const innerGeo = new THREE.TorusGeometry(0.48, 0.0175, 8, 24);
      innerGeo.rotateX(Math.PI / 2);
      const innerMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.78,
        toneMapped: false,
        depthWrite: false,
      });
      const inner = new THREE.Mesh(innerGeo, innerMat);
      inner.name = `aura_ring_inner_${vis.sessionId}`;
      inner.position.y = 0.06;
      vis.root.add(inner);
      vis.auraRingInner = inner;
      vis.auraRingInnerMat = innerMat;
    }

    const effectiveEnhance = Math.max(vis.weaponEnhance, vis.armorEnhance);
    const spec = getEnhanceVfxSpec(effectiveEnhance, vis.faction);
    const dyeSpec = CLOAK_DYE_PALETTE[vis.cloakDye] ?? CLOAK_DYE_PALETTE.default;

    if (spec.auraRing !== 'none') {
      vis.auraRingMat.color.set(spec.primaryHex).multiplyScalar(1.25);
      vis.auraRing.visible = true;
    } else if (vis.cloakDye !== 'default') {
      vis.auraRingMat.color.set(dyeSpec.hex).multiplyScalar(0.95);
      vis.auraRing.visible = true;
    } else {
      vis.auraRing.visible = false;
    }

    if (spec.auraRing === 'double') {
      vis.auraRingInnerMat.color.set(spec.secondaryHex).multiplyScalar(1.3);
      vis.auraRingInner.visible = true;
    } else {
      vis.auraRingInner.visible = false;
    }

    const needParticles = vis.weaponEnhance >= 11 || vis.armorEnhance >= 7;
    const nextParticleKey = needParticles
      ? `${vis.faction}_${vis.weaponEnhance >= 13 || vis.armorEnhance >= 13 ? 'rainbow' : vis.weaponEnhance >= 11 ? 'high' : 'mid'}`
      : '';

    if (nextParticleKey !== vis.bodyAuraKey) {
      if (vis.bodyAuraParticles) {
        vis.root.remove(vis.bodyAuraParticles.points);
        vis.bodyAuraParticles.geometry.dispose();
        vis.bodyAuraParticles.material.dispose();
        vis.bodyAuraParticles = null;
      }
      vis.bodyAuraKey = nextParticleKey;

      if (needParticles) {
        const count = 28;
        const isRainbow = vis.weaponEnhance >= 13 || vis.armorEnhance >= 13;
        const primary = isRainbow
          ? new THREE.Color(0.35, 0.9, 1.0)
          : vis.faction === 'evil'
            ? new THREE.Color(1.0, 0.36, 0.22)
            : new THREE.Color(0.55, 0.88, 1.0);
        const secondary = isRainbow
          ? new THREE.Color(1.0, 0.85, 0.32)
          : vis.faction === 'evil'
            ? new THREE.Color(1.0, 0.78, 0.25)
            : new THREE.Color(0.95, 0.98, 1.0);

        const positions = new Float32Array(count * 3);
        const colors = new Float32Array(count * 3);
        const velocities = new Float32Array(count * 3);
        const ages = new Float32Array(count);
        const lifetimes = new Float32Array(count);

        for (let i = 0; i < count; i++) {
          const i3 = i * 3;
          positions[i3] = (Math.random() - 0.5) * 0.96;
          positions[i3 + 1] = 0.25 + Math.random() * 1.3;
          positions[i3 + 2] = (Math.random() - 0.5) * 0.96;
          velocities[i3] = (Math.random() - 0.5) * 0.5;
          velocities[i3 + 1] = 0.3 + Math.random() * 0.55;
          velocities[i3 + 2] = (Math.random() - 0.5) * 0.5;
          lifetimes[i] = 0.65 + Math.random() * 0.6;
          ages[i] = Math.random() * lifetimes[i];

          const col = i % 2 === 0 ? primary : secondary;
          colors[i3] = col.r;
          colors[i3 + 1] = col.g;
          colors[i3 + 2] = col.b;
        }

        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

        const material = new THREE.PointsMaterial({
          size: isRainbow ? 0.24 : 0.18,
          map: this.bodyParticleTex,
          vertexColors: true,
          transparent: true,
          opacity: 0.9,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
          sizeAttenuation: true,
        });

        const points = new THREE.Points(geometry, material);
        points.name = `body_aura_ps_${vis.sessionId}`;
        points.frustumCulled = false;
        vis.root.add(points);

        vis.bodyAuraParticles = {
          points,
          geometry,
          material,
          velocities,
          ages,
          lifetimes,
          isEvil: vis.faction === 'evil',
          emitting: false,
        };
      }
    }
  }

  private getSharedMonsterGeometries(scale: number) {
    const key = scale.toFixed(2);
    let geos = this.sharedMonsterGeometries.get(key);
    if (!geos) {
      const s = Number(key);
      const pickHeight = Math.max(2.4, 2.4 * s);
      const pickRadius = Math.max(1.0, s);
      geos = {
        legGeo: new THREE.CylinderGeometry(0.12 * s, 0.12 * s, 0.44 * s, 8),
        bodyGeo: new THREE.BoxGeometry(0.9 * s, 0.84 * s, 1.24 * s),
        shoulderGeo: new THREE.SphereGeometry(0.44 * s, 12, 8),
        headGeo: new THREE.SphereGeometry(0.33 * s, 16, 10),
        snoutGeo: new THREE.BoxGeometry(0.38 * s, 0.26 * s, 0.32 * s),
        hornGeo: new THREE.CylinderGeometry(0.01, 0.08 * s, 0.36 * s, 6),
        crownGeo: new THREE.CylinderGeometry(0.27 * s, 0.18 * s, 0.28 * s, 6),
        pickCylGeo: new THREE.CylinderGeometry(pickRadius, pickRadius, pickHeight, 12),
      };
      this.sharedMonsterGeometries.set(key, geos);
    }
    return geos;
  }

  private getOrCreateMonsterNameplateSprite(
    id: string,
    line1: string,
    color: string,
    yOffset: number,
    parent: THREE.Object3D,
  ): THREE.Sprite {
    const cacheKey = `${line1}|${color}`;
    let entry = this.sharedMonsterNameplates.get(cacheKey);
    if (!entry) {
      const canvas = document.createElement('canvas');
      canvas.width = 320;
      canvas.height = 74;
      drawNameplateCanvas(canvas, line1, color);
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
      const mat = new THREE.SpriteMaterial({
        map: tex,
        transparent: true,
        depthWrite: false,
      });
      entry = { mat, tex };
      this.sharedMonsterNameplates.set(cacheKey, entry);
    }
    const sprite = new THREE.Sprite(entry.mat);
    sprite.name = `plate_${id}`;
    sprite.position.set(0, yOffset, 0);
    sprite.scale.set(2.8, 0.65, 1);
    parent.add(sprite);
    return sprite;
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
    const geos = this.getSharedMonsterGeometries(scale);

    const root = new THREE.Group();
    root.name = `mon_${id}`;
    const y = getTerrainHeight(mapId, data.x, data.z);
    root.position.set(data.x, y, data.z);
    root.rotation.y = data.yaw;
    this.entitiesRoot.add(root);

    const fallbackNode = new THREE.Group();
    fallbackNode.name = `mon_fb_${id}`;
    root.add(fallbackNode);

    const matKey = `${data.templateId}_${data.isBoss ? 'boss' : 'norm'}`;
    let sharedMats = this.sharedMonsterMaterials.get(matKey);
    if (!sharedMats) {
      const primary = new THREE.Color(tpl?.primaryColor ?? '#78909c');
      const accent = new THREE.Color(tpl?.accentColor ?? '#ffd54f');

      const bodyMat = new THREE.MeshStandardMaterial({
        color: primary,
        roughness: 0.85,
        emissive: data.isBoss ? accent.clone().multiplyScalar(0.15) : new THREE.Color(0x000000),
      });
      const headMat = new THREE.MeshStandardMaterial({
        color: accent,
        roughness: 0.8,
      });

      sharedMats = { bodyMat, headMat };
      this.sharedMonsterMaterials.set(matKey, sharedMats);
    }
    const { bodyMat: mat, headMat } = sharedMats;

    [-0.3 * scale, 0.3 * scale].forEach((lx) => {
      [-0.36 * scale, 0.36 * scale].forEach((lz) => {
        const leg = new THREE.Mesh(geos.legGeo, mat);
        leg.position.set(lx, 0.22 * scale, lz);
        fallbackNode.add(leg);
      });
    });

    const body = new THREE.Mesh(geos.bodyGeo, mat);
    body.position.set(0, 0.74 * scale, -0.04 * scale);
    fallbackNode.add(body);

    const shoulder = new THREE.Mesh(geos.shoulderGeo, mat);
    shoulder.position.set(0, 0.86 * scale, 0.32 * scale);
    fallbackNode.add(shoulder);

    const head = new THREE.Mesh(geos.headGeo, headMat);
    head.position.set(0, 1.08 * scale, 0.62 * scale);
    fallbackNode.add(head);

    const snout = new THREE.Mesh(geos.snoutGeo, mat);
    snout.position.set(0, 0.98 * scale, 0.92 * scale);
    fallbackNode.add(snout);

    [-0.22 * scale, 0.22 * scale].forEach((hx) => {
      const horn = new THREE.Mesh(geos.hornGeo, headMat);
      horn.position.set(hx, 1.42 * scale, 0.56 * scale);
      horn.rotation.z = hx < 0 ? 0.32 : -0.32;
      fallbackNode.add(horn);
    });

    let bossRingMesh: THREE.Mesh | null = null;
    if (data.isBoss) {
      const crown = new THREE.Mesh(geos.crownGeo, this.sharedBossCrownMat);
      crown.position.set(0, 1.48 * scale, 0.62 * scale);
      fallbackNode.add(crown);

      const aura = new THREE.Mesh(this.sharedBossAuraGeo, this.sharedBossAuraMat);
      aura.name = `mon_boss_ring_${id}`;
      aura.position.y = 0.14;
      root.add(aura);
      bossRingMesh = aura;
    }

    const tag = data.isBoss ? '★首领' : data.isAggressive ? '[主动]' : '[被动]';
    const plateColor = data.isBoss ? '#fbbf24' : data.isAggressive ? '#f87171' : '#86efac';
    const nameplate = this.getOrCreateMonsterNameplateSprite(
      `m_${id}`,
      `${tag} Lv.${data.level} ${data.name}`,
      plateColor,
      1.95 * scale + 0.55,
      root,
    );

    const hpBg = new THREE.Mesh(this.sharedHpBgGeo, this.sharedHpBgMat);
    hpBg.name = `hp_bg_${id}`;
    hpBg.position.y = 1.95 * scale + 0.16;
    root.add(hpBg);

    const hpFillMat = data.isBoss ? this.sharedHpFillBossMat : this.sharedHpFillNormalMat;
    const hpFill = new THREE.Mesh(this.sharedHpFillGeo, hpFillMat);
    hpFill.name = `hp_fill_${id}`;
    hpFill.position.z = 0.01;
    hpBg.add(hpFill);

    const pickHeight = Math.max(2.4, 2.4 * scale);
    const pickCyl = new THREE.Mesh(geos.pickCylGeo, this.sharedPickCylMat);
    pickCyl.name = `mon_pick_${id}`;
    pickCyl.position.y = pickHeight / 2;
    pickCyl.layers.set(1);
    pickCyl.matrixAutoUpdate = false;
    pickCyl.updateMatrix();
    root.add(pickCyl);

    tagPickable(root, { kind: 'monster', id });
    fallbackNode.traverse((obj) => {
      if (obj !== fallbackNode) {
        obj.matrixAutoUpdate = false;
        obj.updateMatrix();
      }
    });
    if (bossRingMesh) {
      bossRingMesh.matrixAutoUpdate = false;
      bossRingMesh.updateMatrix();
    }

    const isAlive = data.state !== 'dead' && data.hp > 0;
    root.visible = isAlive;

    const vis: MonsterVisualEntity = {
      id,
      mapId,
      templateId: data.templateId,
      name: data.name,
      level: data.level,
      isBoss: data.isBoss,
      isAggressive: data.isAggressive,
      isAlive,
      root,
      fallbackNode,
      nameplate,
      hpBgMesh: hpBg,
      hpFillMesh: hpFill,
      hpFillMat,
      pickCylMesh: pickCyl,
      bossRingMesh,
      attachedModelNode: null,
      mixer: null,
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
    const root = new THREE.Group();
    root.name = `loot_${id}`;
    const y = getTerrainHeight(mapId, data.x, data.z);
    root.position.set(data.x, y, data.z);
    this.entitiesRoot.add(root);

    const rarity = (data.rarity as ItemRarity) || 'common';
    const c =
      data.gold > 0
        ? new THREE.Color(1.0, 0.85, 0.22)
        : new THREE.Color(RARITY_COLORS[rarity] ?? '#e0e0e0');

    const box = new THREE.Mesh(
      new THREE.BoxGeometry(0.48, 0.36, 0.48),
      new THREE.MeshStandardMaterial({
        color: c,
        emissive: c,
        emissiveIntensity: 0.65,
      }),
    );
    box.name = `loot_box_${id}`;
    box.position.y = 0.25;
    root.add(box);

    if (rarity !== 'common') {
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.08, 0.08, 3.4, 10),
        new THREE.MeshBasicMaterial({
          color: c.clone().multiplyScalar(1.3),
          transparent: true,
          opacity: 0.42,
          depthWrite: false,
          toneMapped: false,
        }),
      );
      beam.name = `loot_beam_${id}`;
      beam.position.y = 1.7;
      root.add(beam);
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
      this.entitiesRoot.remove(l.root);
      disposeObject3D(l.root, {
        disposeGeometries: true,
        disposeMaterials: true,
        disposeTextures: false,
      });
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
    for (const mats of this.sharedMonsterMaterials.values()) {
      mats.bodyMat.dispose();
      mats.headMat.dispose();
    }
    this.sharedMonsterMaterials.clear();
    for (const geos of this.sharedMonsterGeometries.values()) {
      geos.legGeo.dispose();
      geos.bodyGeo.dispose();
      geos.shoulderGeo.dispose();
      geos.headGeo.dispose();
      geos.snoutGeo.dispose();
      geos.hornGeo.dispose();
      geos.crownGeo.dispose();
      geos.pickCylGeo.dispose();
    }
    this.sharedMonsterGeometries.clear();
    for (const entry of this.sharedMonsterNameplates.values()) {
      entry.tex.dispose();
      entry.mat.dispose();
    }
    this.sharedMonsterNameplates.clear();
    this.sharedHpBgGeo.dispose();
    this.sharedHpBgMat.dispose();
    this.sharedHpFillGeo.dispose();
    this.sharedHpFillNormalMat.dispose();
    this.sharedHpFillBossMat.dispose();
    this.sharedPickCylMat.dispose();
    this.sharedBossCrownMat.dispose();
    this.sharedBossAuraGeo.dispose();
    this.sharedBossAuraMat.dispose();
    for (const geo of Object.values(this.sharedNpcGeometries)) {
      geo.dispose();
    }
    this.bodyParticleTex.dispose();
    this.scene.remove(this.entitiesRoot);
  }
}
