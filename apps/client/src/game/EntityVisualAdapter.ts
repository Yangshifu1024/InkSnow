import {
  Color3,
  DynamicTexture,
  GlowLayer,
  LoadAssetContainerAsync,
  Mesh,
  MeshBuilder,
  Quaternion,
  StandardMaterial,
  TransformNode,
  Vector3,
  type AnimationGroup,
  type AssetContainer,
  type Scene,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF';
import {
  ASSET_PATHS,
  ENTITY_ASSET_MANIFEST,
  HUMANOID_MOUNT_CALIBRATION,
  MONSTER_TEMPLATES,
  OPTIONAL_ASSET_MANIFEST,
  RARITY_COLORS,
  getNpcsForMap,
  getTerrainHeight,
  type ItemRarity,
  type MapId,
  type SectId,
} from '@inksnow/shared';
import type { ZoneStateLike } from '../net/colyseusClient.js';
import {
  buildBladeSlashGroups,
  loadBladeSlashClips,
  type BladeClipName,
} from './BladeAnimLoader.js';

export interface PlayerNamedAnims {
  idle: AnimationGroup | null;
  run: AnimationGroup | null;
  walk: AnimationGroup | null;
  sit: AnimationGroup | null;
  fall: AnimationGroup | null;
}

export interface PlayerVisualEntity {
  sessionId: string;
  charId: string;
  isLocal: boolean;
  name: string;
  sect: SectId;
  faction: string;
  level: number;
  root: TransformNode;
  fallbackNode: TransformNode;
  nameplate: Mesh | null;
  modelAttached: boolean;
  modelLoading: boolean;
  attachedModelNode: TransformNode | null;
  weaponItemId: string;
  weaponEnhance: number;
  cloakId: string;
  cloakDye: string;
  auraRing: Mesh | null;
  auraRingMat: StandardMaterial | null;
  weaponMountNode: TransformNode | null;
  cloakMountNode: TransformNode | null;
  attachedWeaponNode: TransformNode | null;
  attachedCloakNode: TransformNode | null;
  weaponGlowMesh: Mesh | null;
  weaponGlowMat: StandardMaterial | null;
  animGroups: AnimationGroup[];
  namedAnims: PlayerNamedAnims;
  builtinSlashAnims: AnimationGroup[];
  slashGroups: Partial<Record<BladeClipName, AnimationGroup>>;
  activeAnim: 'idle' | 'run' | 'sit' | 'fall' | 'slash' | null;
  slashIndex: number;
  slashUntil: number;
  x: number;
  z: number;
  yaw: number;
  targetX: number;
  targetZ: number;
  targetYaw: number;
  hp: number;
  maxHp: number;
  isDead: boolean;
  isMeditating: boolean;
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

function enhanceGlowColor(enhanceLevel: number): Color3 {
  if (enhanceLevel >= 15) return new Color3(0.4, 1.0, 0.85);
  if (enhanceLevel >= 13) return new Color3(1.0, 0.28, 0.25);
  if (enhanceLevel >= 10) return new Color3(1.0, 0.78, 0.22);
  if (enhanceLevel >= 7) return new Color3(0.55, 0.45, 1.0);
  if (enhanceLevel >= 4) return new Color3(0.32, 0.78, 1.0);
  if (enhanceLevel >= 1) return new Color3(0.75, 0.85, 0.95);
  return new Color3(0.15, 0.18, 0.22);
}

function cloakDyeColor(dye: string): Color3 {
  if (dye === 'qingyun_blue') return new Color3(0.24, 0.68, 0.96);
  if (dye === 'chixiao_red') return new Color3(0.92, 0.24, 0.18);
  return new Color3(0.86, 0.9, 0.94);
}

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
  ctx.font = 'bold 24px sans-serif';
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

function tagPickable(root: TransformNode, metadata: { kind: string; id: string }): void {
  for (const m of root.getChildMeshes()) {
    if (m.name.startsWith('plate_') || m.name.startsWith('hp_')) continue;
    m.isPickable = true;
    m.metadata = metadata;
  }
}

export class EntityVisualAdapter {
  private readonly scene: Scene;
  private bladeContainer: AssetContainer | null = null;
  private bladeClips: Awaited<ReturnType<typeof loadBladeSlashClips>> | null = null;
  private optionalContainers = new Map<string, AssetContainer | null>();
  private optionalContainerLoads = new Map<string, Promise<AssetContainer | null>>();

  readonly players = new Map<string, PlayerVisualEntity>();
  readonly monsters = new Map<string, MonsterVisualEntity>();
  readonly npcs = new Map<string, NpcVisualEntity>();
  readonly loots = new Map<string, LootVisualEntity>();

  constructor(scene: Scene) {
    this.scene = scene;
    void this.preloadAssets();
  }

  private async preloadAssets(): Promise<void> {
    try {
      const [container, clips] = await Promise.all([
        LoadAssetContainerAsync(ASSET_PATHS.characters.blade, this.scene),
        loadBladeSlashClips(),
      ]);
      for (const ag of container.animationGroups) {
        ag.stop();
      }
      this.stripHorizontalRootMotion(container);
      this.bladeContainer = container;
      this.bladeClips = clips;

      for (const p of this.players.values()) {
        if (!p.modelAttached && !p.modelLoading) {
          void this.attachCharacterModelToPlayer(p);
        }
      }
    } catch (err) {
      console.warn('3D 角色模型或动作资源加载降级为几何替身:', err);
    }
  }

  buildNpcs(mapId: MapId): void {
    this.clearNpcs();
    const glow = this.scene.getGlowLayerByName('inksnowGlow');

    for (const npc of getNpcsForMap(mapId)) {
      const root = new TransformNode(`npc_${npc.id}`, this.scene);
      const y = getTerrainHeight(mapId, npc.x, npc.z);
      root.position.set(npc.x, y, npc.z);

      const fallbackNode = new TransformNode(`npc_fb_${npc.id}`, this.scene);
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
        2.62,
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
      vis.sect = ((p.sect as SectId) || 'blade');
      vis.level = p.level;
      vis.faction = p.faction;
      vis.hp = p.hp;
      vis.maxHp = p.maxHp;
      vis.isDead = p.hp <= 0;
      vis.isMeditating = Boolean(p.isMeditating);
      vis.isQinggong = Boolean(p.isQinggong);
      vis.isRage = Boolean(p.isRage);
      const nextStallTitle = p.stallTitle ?? '';
      if (vis.stallTitle !== nextStallTitle) {
        this.updatePlayerStallVisual(vis, nextStallTitle);
      }
      const nextWeaponId = p.weaponItemId || 'wood_blade';
      const nextCloakId = p.cloakId || '';
      if (
        vis.weaponEnhance !== p.weaponEnhance ||
        vis.cloakDye !== (p.cloakDye || 'default') ||
        vis.weaponItemId !== nextWeaponId ||
        vis.cloakId !== nextCloakId
      ) {
        vis.weaponEnhance = p.weaponEnhance;
        vis.cloakDye = p.cloakDye || 'default';
        vis.weaponItemId = nextWeaponId;
        vis.cloakId = nextCloakId;
        this.updatePlayerAura(vis);
        if (vis.modelAttached) {
          void this.syncPlayerEquipmentVisuals(vis);
        }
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
      mVis.root.setEnabled(alive);
      if (alive) {
        const ratio = Math.max(0.01, Math.min(1, m.hp / Math.max(1, m.maxHp)));
        mVis.hpFillMesh.scaling.x = ratio;
        mVis.hpFillMesh.position.x = -(1 - ratio) * 0.7;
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

  triggerPlayerSlashAnim(sessionId: string): void {
    const vis = this.players.get(sessionId);
    if (!vis || !vis.modelAttached) return;

    let chosen: AnimationGroup | undefined;
    if (vis.builtinSlashAnims.length > 0) {
      chosen = vis.builtinSlashAnims[vis.slashIndex % vis.builtinSlashAnims.length];
    } else {
      const keys: BladeClipName[] = ['slash_01', 'slash_02', 'slash_03'];
      const clipKey = keys[vis.slashIndex % keys.length];
      chosen = vis.slashGroups[clipKey];
    }
    vis.slashIndex++;

    if (chosen) {
      for (const ag of vis.animGroups) {
        if (ag !== chosen) ag.stop();
      }
      for (const sg of Object.values(vis.slashGroups)) {
        if (sg && sg !== chosen) sg.stop();
      }
      chosen.stop();
      chosen.start(false, 1.35);
      vis.activeAnim = 'slash';
      vis.slashUntil = performance.now() + 650;
    }
  }

  private createPlayerVisual(
    sessionId: string,
    data: {
      id: string;
      name: string;
      sect?: string;
      faction: string;
      level: number;
      x: number;
      z: number;
      yaw: number;
      hp: number;
      maxHp: number;
      cloakDye: string;
      weaponItemId?: string;
      weaponEnhance: number;
      cloakId?: string;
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
      2.35,
      root,
    );
    if (!isLocal) {
      tagPickable(root, { kind: 'player', id: data.id });
    }

    const vis: PlayerVisualEntity = {
      sessionId,
      charId: data.id,
      isLocal,
      name: data.name,
      sect: (data.sect as SectId) || 'blade',
      faction: data.faction,
      level: data.level,
      root,
      fallbackNode: fallback,
      nameplate,
      modelAttached: false,
      modelLoading: false,
      attachedModelNode: null,
      weaponItemId: data.weaponItemId || 'wood_blade',
      weaponEnhance: data.weaponEnhance,
      cloakId: data.cloakId || '',
      cloakDye: data.cloakDye || 'default',
      auraRing: null,
      auraRingMat: null,
      weaponMountNode: null,
      cloakMountNode: null,
      attachedWeaponNode: null,
      attachedCloakNode: null,
      weaponGlowMesh: null,
      weaponGlowMat: null,
      animGroups: [],
      namedAnims: {
        idle: null,
        run: null,
        walk: null,
        sit: null,
        fall: null,
      },
      builtinSlashAnims: [],
      slashGroups: {},
      activeAnim: null,
      slashIndex: 0,
      slashUntil: 0,
      x: data.x,
      z: data.z,
      yaw: data.yaw,
      targetX: data.x,
      targetZ: data.z,
      targetYaw: data.yaw,
      hp: data.hp,
      maxHp: data.maxHp,
      isDead: data.hp <= 0,
      isMeditating: false,
      isQinggong: false,
      isRage: false,
      stallTitle: '',
      stallNode: null,
    };

    if (this.bladeContainer || ENTITY_ASSET_MANIFEST.characters[vis.sect]) {
      void this.attachCharacterModelToPlayer(vis);
    }
    this.updatePlayerStallVisual(vis, data.stallTitle ?? '');
    this.players.set(sessionId, vis);
    return vis;
  }

  private updatePlayerStallVisual(vis: PlayerVisualEntity, title: string): void {
    vis.stallTitle = title;
    if (vis.stallNode) {
      vis.stallNode.dispose(false, true);
      vis.stallNode = null;
    }
    if (!title) return;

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
    ctx.font = 'bold 23px sans-serif';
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
  }

  private async attachCharacterModelToPlayer(vis: PlayerVisualEntity): Promise<void> {
    if (vis.modelAttached || vis.modelLoading) return;
    vis.modelLoading = true;
    try {
      const sectUrl = ENTITY_ASSET_MANIFEST.characters[vis.sect];
      let container: AssetContainer | null = null;
      if (sectUrl) {
        container = await this.loadOptionalContainer(sectUrl, { stripRootMotion: true });
      }
      container ??= this.bladeContainer;
      if (
        !container ||
        this.players.get(vis.sessionId) !== vis ||
        vis.modelAttached ||
        vis.root.isDisposed()
      ) {
        return;
      }
      this.instantiatePlayerContainer(vis, container);
    } finally {
      vis.modelLoading = false;
    }
  }

  private instantiatePlayerContainer(vis: PlayerVisualEntity, container: AssetContainer): void {
    if (vis.modelAttached) return;
    const prefix = `${vis.sessionId}_`;
    const instance = container.instantiateModelsToScene((name) => `${prefix}${name}`);
    const modelRoot = new TransformNode(`model_${vis.sessionId}`, this.scene);
    modelRoot.parent = vis.root;
    // Tripo/Mixamo 导出的角色内部面朝 +X 且总高约 1.0，旋转 -90° 对齐 +Z 前向并缩放到约 1.75m
    modelRoot.rotation.y = -Math.PI / 2;
    modelRoot.scaling.setAll(1.75);

    for (const node of instance.rootNodes) {
      node.parent = modelRoot;
    }
    vis.attachedModelNode = modelRoot;

    vis.animGroups = instance.animationGroups;
    vis.builtinSlashAnims = [];
    vis.namedAnims = { idle: null, run: null, walk: null, sit: null, fall: null };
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

    if (this.bladeClips) {
      vis.slashGroups = buildBladeSlashGroups({
        scene: this.scene,
        root: modelRoot,
        skeleton: instance.skeletons[0] ?? null,
        clips: this.bladeClips,
        namePrefix: prefix,
      });
    }

    this.updatePlayerAura(vis);
    this.createBoneMountNodes(vis, modelRoot, prefix);
    void this.syncPlayerEquipmentVisuals(vis);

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
    // 异步模型挂载完成后立即复位并启动待机动画，避免先前锁在 activeAnim='idle' 导致 T-pose
    vis.activeAnim = 'idle';
    vis.namedAnims.idle?.start(true);
    if (vis.isLocal) {
      for (const m of vis.root.getChildMeshes()) {
        m.isPickable = false;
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
    const findBone = (boneName: string) =>
      nodes.find((n) => n.name === `${prefix}${boneName}` || n.name === boneName) ?? null;

    const weaponBone = findBone(cal.weapon.boneName);
    if (weaponBone) {
      const mount = new TransformNode(`weapon_mount_${vis.sessionId}`, this.scene);
      mount.parent = weaponBone;
      mount.position.set(...cal.weapon.position);
      mount.rotation.set(...cal.weapon.rotation);
      mount.scaling.setAll(cal.weapon.scale);
      vis.weaponMountNode = mount;
    }

    const spine02 = findBone(cal.cloak.boneName);
    if (spine02) {
      const mount = new TransformNode(`cloak_mount_${vis.sessionId}`, this.scene);
      mount.parent = spine02;
      mount.position.set(...cal.cloak.position);
      mount.rotation.set(...cal.cloak.rotation);
      mount.scaling.setAll(cal.cloak.scale);
      vis.cloakMountNode = mount;
    }
  }

  private async loadOptionalContainer(
    url: string,
    options?: { stripRootMotion?: boolean },
  ): Promise<AssetContainer | null> {
    if (this.optionalContainers.has(url)) {
      return this.optionalContainers.get(url) ?? null;
    }
    const pending = this.optionalContainerLoads.get(url);
    if (pending) {
      return pending;
    }
    const task = (async () => {
      try {
        const container = await LoadAssetContainerAsync(url, this.scene);
        for (const ag of container.animationGroups) {
          ag.stop();
        }
        if (options?.stripRootMotion) {
          this.stripHorizontalRootMotion(container);
        }
        this.optionalContainers.set(url, container);
        return container;
      } catch {
        this.optionalContainers.set(url, null);
        return null;
      } finally {
        this.optionalContainerLoads.delete(url);
      }
    })();
    this.optionalContainerLoads.set(url, task);
    return task;
  }

  private async attachOptionalNpcModel(vis: NpcVisualEntity, url: string): Promise<void> {
    const container = await this.loadOptionalContainer(url);
    if (!container || this.npcs.get(vis.id) !== vis || vis.root.isDisposed()) return;
    const prefix = `npc_${vis.id}_`;
    const inst = container.instantiateModelsToScene((name) => `${prefix}${name}`);
    const modelNode = new TransformNode(`npc_model_${vis.id}`, this.scene);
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
    vis.attachedWeaponNode?.dispose(false, false);
    vis.attachedWeaponNode = null;
    vis.attachedCloakNode?.dispose(false, false);
    vis.attachedCloakNode = null;
    vis.weaponGlowMesh?.dispose(false, false);
    vis.weaponGlowMesh = null;
    vis.weaponGlowMat?.dispose();
    vis.weaponGlowMat = null;

    const glow = this.scene.getGlowLayerByName('inksnowGlow');
    const weaponUrl = OPTIONAL_ASSET_MANIFEST.weapons[vis.weaponItemId];
    if (weaponUrl && vis.weaponMountNode) {
      const container = await this.loadOptionalContainer(weaponUrl);
      if (container && this.players.get(vis.sessionId) === vis && !vis.weaponMountNode.isDisposed()) {
        const inst = container.instantiateModelsToScene(
          (name) => `${vis.sessionId}_wp_${name}`,
        );
        const wNode = new TransformNode(`wp_inst_${vis.sessionId}`, this.scene);
        wNode.parent = vis.weaponMountNode;
        for (const n of inst.rootNodes) {
          n.parent = wNode;
        }
        if (glow instanceof GlowLayer) {
          for (const m of wNode.getChildMeshes()) {
            if (m instanceof Mesh) glow.addExcludedMesh(m);
          }
        }
        vis.attachedWeaponNode = wNode;

        if (vis.weaponEnhance >= 7) {
          const strip = MeshBuilder.CreateBox(
            `wp_glow_${vis.sessionId}`,
            { width: 0.04, height: 0.95, depth: 0.08 },
            this.scene,
          );
          strip.position.set(0, 0.55, 0);
          strip.parent = vis.weaponMountNode;
          strip.isPickable = false;
          const gMat = new StandardMaterial(`wp_glow_mat_${vis.sessionId}`, this.scene);
          const col = enhanceGlowColor(vis.weaponEnhance);
          gMat.emissiveColor = col;
          gMat.diffuseColor = col;
          gMat.alpha = 0.55;
          strip.material = gMat;
          vis.weaponGlowMesh = strip;
          vis.weaponGlowMat = gMat;
        }
      }
    }

    const cloakUrl = vis.cloakId ? OPTIONAL_ASSET_MANIFEST.cloaks[vis.cloakId] : undefined;
    if (cloakUrl && vis.cloakMountNode) {
      const container = await this.loadOptionalContainer(cloakUrl);
      if (container && this.players.get(vis.sessionId) === vis && !vis.cloakMountNode.isDisposed()) {
        const inst = container.instantiateModelsToScene(
          (name) => `${vis.sessionId}_ck_${name}`,
        );
        const cNode = new TransformNode(`ck_inst_${vis.sessionId}`, this.scene);
        cNode.parent = vis.cloakMountNode;
        for (const n of inst.rootNodes) {
          n.parent = cNode;
        }
        if (glow instanceof GlowLayer) {
          for (const m of cNode.getChildMeshes()) {
            if (m instanceof Mesh) glow.addExcludedMesh(m);
          }
        }
        vis.attachedCloakNode = cNode;
      }
    }
  }

  private disposePlayerVisual(vis: PlayerVisualEntity): void {
    for (const ag of vis.animGroups) {
      ag.stop();
      ag.dispose();
    }
    for (const sg of Object.values(vis.slashGroups)) {
      sg?.stop();
      sg?.dispose();
    }
    vis.attachedWeaponNode?.dispose(false, false);
    vis.attachedWeaponNode = null;
    vis.attachedCloakNode?.dispose(false, false);
    vis.attachedCloakNode = null;
    vis.weaponGlowMat?.dispose();
    vis.weaponGlowMat = null;
    vis.weaponGlowMesh?.dispose(false, false);
    vis.weaponGlowMesh = null;
    vis.weaponMountNode?.dispose(false, false);
    vis.weaponMountNode = null;
    vis.cloakMountNode?.dispose(false, false);
    vis.cloakMountNode = null;
    vis.attachedModelNode?.dispose(false, false);
    vis.attachedModelNode = null;
    vis.stallNode?.dispose(false, true);
    vis.stallNode = null;
    vis.auraRingMat?.dispose();
    vis.auraRing?.dispose(false, false);
    vis.fallbackNode.dispose(false, true);
    vis.nameplate?.dispose(false, true);
    // 绝不对包含实例化 glTF 模型的 player root 传 disposeMaterialAndTextures=true，否则会销毁共享的贴图导致全场白模
    vis.root.dispose(false, false);
  }

  private disposeNpcVisual(vis: NpcVisualEntity): void {
    for (const ag of vis.animGroups) {
      ag.stop();
      ag.dispose();
    }
    vis.attachedModelNode?.dispose(false, false);
    vis.attachedModelNode = null;
    vis.fallbackNode.dispose(false, true);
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
    vis.fallbackNode.dispose(false, true);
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
        { diameter: 1.32, thickness: 0.05, tessellation: 28 },
        this.scene,
      );
      ring.rotation.x = Math.PI / 2;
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

    const baseColor =
      vis.cloakDye !== 'default'
        ? cloakDyeColor(vis.cloakDye)
        : vis.weaponEnhance > 0
          ? enhanceGlowColor(vis.weaponEnhance)
          : new Color3(0.25, 0.75, 0.92);
    vis.auraRingMat.emissiveColor = baseColor.scale(0.65);
    vis.auraRing.isVisible = vis.weaponEnhance > 0 || vis.cloakDye !== 'default';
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
    const scale = tpl?.scale ?? 1.0;
    const root = new TransformNode(`mon_${id}`, this.scene);
    const y = getTerrainHeight(mapId, data.x, data.z);
    root.position.set(data.x, y, data.z);
    root.rotation.y = data.yaw;

    const fallbackNode = new TransformNode(`mon_fb_${id}`, this.scene);
    fallbackNode.parent = root;

    const primary = Color3.FromHexString(tpl?.primaryColor ?? '#78909c');
    const accent = Color3.FromHexString(tpl?.accentColor ?? '#ffd54f');

    const mat = new StandardMaterial(`mon_mat_${id}`, this.scene);
    mat.diffuseColor = primary;
    mat.specularColor = new Color3(0.12, 0.12, 0.12);
    if (data.isBoss) {
      mat.emissiveColor = accent.scale(0.15);
    }

    const headMat = new StandardMaterial(`mon_hmat_${id}`, this.scene);
    headMat.diffuseColor = accent;
    headMat.specularColor = new Color3(0.15, 0.15, 0.15);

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
        { diameter: 2.8, thickness: 0.14, tessellation: 24 },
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
    this.bladeContainer?.dispose();
    this.bladeContainer = null;
    for (const container of this.optionalContainers.values()) {
      container?.dispose();
    }
    this.optionalContainers.clear();
    this.optionalContainerLoads.clear();
  }
}
