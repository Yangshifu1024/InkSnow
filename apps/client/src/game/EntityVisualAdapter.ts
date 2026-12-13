import {
  Color3,
  DynamicTexture,
  GlowLayer,
  LoadAssetContainerAsync,
  Mesh,
  MeshBuilder,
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
  MONSTER_TEMPLATES,
  RARITY_COLORS,
  getNpcsForMap,
  getTerrainHeight,
  type ItemRarity,
  type MapId,
} from '@inksnow/shared';
import type { ZoneStateLike } from '../net/colyseusClient.js';
import {
  buildBladeSlashGroups,
  loadBladeSlashClips,
  type BladeClipName,
} from './BladeAnimLoader.js';

export interface PlayerVisualEntity {
  sessionId: string;
  charId: string;
  name: string;
  faction: string;
  level: number;
  root: TransformNode;
  fallbackNode: TransformNode;
  modelAttached: boolean;
  rHandNode: TransformNode | null;
  spineNode: TransformNode | null;
  weaponNode: TransformNode | null;
  weaponEnhance: number;
  cloakMesh: Mesh | null;
  cloakDye: string;
  animGroups: AnimationGroup[];
  slashGroups: Partial<Record<BladeClipName, AnimationGroup>>;
  activeAnim: 'idle' | 'run' | 'slash' | null;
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
  isQinggong: boolean;
  isRage: boolean;
}

export interface MonsterVisualEntity {
  id: string;
  templateId: string;
  name: string;
  level: number;
  isBoss: boolean;
  isAggressive: boolean;
  root: TransformNode;
  hpFillMesh: Mesh;
  hpFillMat: StandardMaterial;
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
      this.bladeContainer = container;
      this.bladeClips = clips;

      for (const p of this.players.values()) {
        if (!p.modelAttached) {
          this.attachBladeModelToPlayer(p);
        }
      }
    } catch (err) {
      console.warn('3D 角色模型或动作资源加载降级为几何替身:', err);
    }
  }

  buildNpcs(mapId: MapId): void {
    this.clearNpcs();
    for (const npc of getNpcsForMap(mapId)) {
      const root = new TransformNode(`npc_${npc.id}`, this.scene);
      const y = getTerrainHeight(mapId, npc.x, npc.z);
      root.position.set(npc.x, y, npc.z);

      const robeColor =
        npc.factionScope === 'righteous'
          ? new Color3(0.28, 0.65, 0.92)
          : npc.factionScope === 'evil'
            ? new Color3(0.88, 0.3, 0.22)
            : npc.services.includes('forge')
              ? new Color3(0.85, 0.52, 0.22)
              : npc.services.includes('shop')
                ? new Color3(0.92, 0.76, 0.3)
                : new Color3(0.32, 0.74, 0.62);

      const mat = new StandardMaterial(`npc_mat_${npc.id}`, this.scene);
      mat.diffuseColor = robeColor;
      mat.specularColor = new Color3(0.15, 0.15, 0.15);

      const body = MeshBuilder.CreateCylinder(
        `npc_body_${npc.id}`,
        { diameterTop: 0.65, diameterBottom: 0.9, height: 1.4 },
        this.scene,
      );
      body.position.y = 0.75;
      body.material = mat;
      body.parent = root;

      const headMat = new StandardMaterial(`npc_head_mat_${npc.id}`, this.scene);
      headMat.diffuseColor = new Color3(0.98, 0.85, 0.72);
      const head = MeshBuilder.CreateSphere(`npc_head_${npc.id}`, { diameter: 0.55 }, this.scene);
      head.position.y = 1.7;
      head.material = headMat;
      head.parent = root;

      createNameplate(
        this.scene,
        `npc_${npc.id}`,
        `${npc.name} · ${npc.title}`,
        '#fde047',
        2.5,
        root,
      );
      tagPickable(root, { kind: 'npc', id: npc.id });

      this.npcs.set(npc.id, {
        id: npc.id,
        name: npc.name,
        title: npc.title,
        x: npc.x,
        z: npc.z,
        root,
      });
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
      vis.level = p.level;
      vis.faction = p.faction;
      vis.hp = p.hp;
      vis.maxHp = p.maxHp;
      vis.isQinggong = Boolean(p.isQinggong);
      vis.isRage = Boolean(p.isRage);
      if (vis.weaponEnhance !== p.weaponEnhance) {
        vis.weaponEnhance = p.weaponEnhance;
        this.rebuildWeaponMesh(vis);
      }
      if (vis.cloakDye !== p.cloakDye) {
        vis.cloakDye = p.cloakDye;
        this.updateCloakColor(vis);
      }
    });

    for (const [sid, vis] of this.players.entries()) {
      if (!seenPlayers.has(sid)) {
        for (const ag of vis.animGroups) ag.dispose();
        for (const sg of Object.values(vis.slashGroups)) sg?.dispose();
        vis.root.dispose(false, true);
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
        mVis.root.dispose(false, true);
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
    if (!vis) return;
    const keys: BladeClipName[] = ['slash_01', 'slash_02', 'slash_03'];
    const clipKey = keys[vis.slashIndex % keys.length];
    vis.slashIndex++;
    const grp = vis.slashGroups[clipKey];
    if (grp) {
      for (const ag of vis.animGroups) ag.stop();
      grp.stop();
      grp.start(false);
      vis.activeAnim = 'slash';
      vis.slashUntil = performance.now() + 650;
    }
  }

  private createPlayerVisual(
    sessionId: string,
    data: {
      id: string;
      name: string;
      faction: string;
      level: number;
      x: number;
      z: number;
      yaw: number;
      hp: number;
      maxHp: number;
      cloakDye: string;
      weaponEnhance: number;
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

    createNameplate(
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
      name: data.name,
      faction: data.faction,
      level: data.level,
      root,
      fallbackNode: fallback,
      modelAttached: false,
      rHandNode: null,
      spineNode: null,
      weaponNode: null,
      weaponEnhance: data.weaponEnhance,
      cloakMesh: null,
      cloakDye: data.cloakDye || 'default',
      animGroups: [],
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
      isQinggong: false,
      isRage: false,
    };

    if (this.bladeContainer) {
      this.attachBladeModelToPlayer(vis);
    }
    this.players.set(sessionId, vis);
    return vis;
  }

  private attachBladeModelToPlayer(vis: PlayerVisualEntity): void {
    if (!this.bladeContainer || vis.modelAttached) return;
    const instance = this.bladeContainer.instantiateModelsToScene(
      (name) => `${vis.sessionId}_${name}`,
    );
    const modelRoot = new TransformNode(`model_${vis.sessionId}`, this.scene);
    modelRoot.parent = vis.root;
    modelRoot.scaling.setAll(1.1);

    const nodesByCleanName = new Map<string, TransformNode>();
    for (const node of instance.rootNodes) {
      node.parent = modelRoot;
    }
    for (const child of modelRoot.getChildTransformNodes(false)) {
      const clean = child.name.replace(`${vis.sessionId}_`, '');
      nodesByCleanName.set(clean, child);
    }

    vis.rHandNode = nodesByCleanName.get('R_Hand') ?? modelRoot;
    vis.spineNode = nodesByCleanName.get('Spine02') ?? modelRoot;
    vis.animGroups = instance.animationGroups;

    if (this.bladeClips) {
      vis.slashGroups = buildBladeSlashGroups({
        scene: this.scene,
        root: modelRoot,
        skeleton: instance.skeletons[0] ?? null,
        clips: this.bladeClips,
      });
    }

    this.rebuildWeaponMesh(vis);
    this.attachCloakMesh(vis);

    vis.fallbackNode.setEnabled(false);
    vis.modelAttached = true;
  }

  private rebuildWeaponMesh(vis: PlayerVisualEntity): void {
    vis.weaponNode?.dispose(false, true);
    const parent = vis.rHandNode ?? vis.fallbackNode;
    const wNode = new TransformNode(`wp_${vis.sessionId}`, this.scene);
    wNode.parent = parent;
    wNode.position.set(0, 0.05, 0.12);

    const glowColor = enhanceGlowColor(vis.weaponEnhance);
    const blade = MeshBuilder.CreateBox(
      `blade_steel_${vis.sessionId}`,
      { width: 0.14, height: 0.04, depth: 1.15 },
      this.scene,
    );
    blade.position.set(0, 0, 0.6);
    const mat = new StandardMaterial(`blade_mat_${vis.sessionId}_${vis.weaponEnhance}`, this.scene);
    mat.diffuseColor = new Color3(0.75, 0.82, 0.9);
    if (vis.weaponEnhance > 0) {
      mat.emissiveColor = glowColor.scale(0.5 + Math.min(0.6, vis.weaponEnhance * 0.04));
    }
    blade.material = mat;
    blade.parent = wNode;

    if (vis.weaponEnhance >= 7) {
      const ring = MeshBuilder.CreateTorus(
        `blade_ring_${vis.sessionId}`,
        { diameter: 0.36, thickness: 0.035, tessellation: 16 },
        this.scene,
      );
      ring.position.set(0, 0, 0.25);
      ring.rotation.x = Math.PI / 2;
      ring.material = mat;
      ring.parent = wNode;
    }

    vis.weaponNode = wNode;
  }

  private attachCloakMesh(vis: PlayerVisualEntity): void {
    if (vis.cloakMesh) vis.cloakMesh.dispose();
    const parent = vis.spineNode ?? vis.fallbackNode;
    const cloak = MeshBuilder.CreateBox(
      `cloak_${vis.sessionId}`,
      { width: 0.56, height: 0.92, depth: 0.06 },
      this.scene,
    );
    cloak.position.set(0, -0.22, -0.18);
    cloak.rotation.x = 0.14;
    const mat = new StandardMaterial(`cloak_mat_${vis.sessionId}`, this.scene);
    mat.diffuseColor = cloakDyeColor(vis.cloakDye);
    cloak.material = mat;
    cloak.parent = parent;
    vis.cloakMesh = cloak;
  }

  private updateCloakColor(vis: PlayerVisualEntity): void {
    const mat = vis.cloakMesh?.material;
    if (mat instanceof StandardMaterial) {
      mat.diffuseColor = cloakDyeColor(vis.cloakDye);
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

    const primary = Color3.FromHexString(tpl?.primaryColor ?? '#78909c');
    const accent = Color3.FromHexString(tpl?.accentColor ?? '#ffd54f');

    const mat = new StandardMaterial(`mon_mat_${id}`, this.scene);
    mat.diffuseColor = primary;
    if (data.isBoss) {
      mat.emissiveColor = accent.scale(0.18);
    }

    const body = MeshBuilder.CreateBox(
      `mon_body_${id}`,
      { width: 0.95 * scale, height: 1.05 * scale, depth: 1.2 * scale },
      this.scene,
    );
    body.position.y = 0.65 * scale;
    body.material = mat;
    body.parent = root;

    const head = MeshBuilder.CreateSphere(
      `mon_head_${id}`,
      { diameter: 0.65 * scale },
      this.scene,
    );
    head.position.set(0, 1.0 * scale, 0.52 * scale);
    const headMat = new StandardMaterial(`mon_hmat_${id}`, this.scene);
    headMat.diffuseColor = accent;
    head.material = headMat;
    head.parent = root;

    if (data.isBoss) {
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
    }

    const tag = data.isBoss ? '★首领' : data.isAggressive ? '[主动]' : '[被动]';
    const plateColor = data.isBoss ? '#fbbf24' : data.isAggressive ? '#f87171' : '#86efac';
    createNameplate(
      this.scene,
      `m_${id}`,
      `${tag} Lv.${data.level} ${data.name}`,
      plateColor,
      1.9 * scale + 0.55,
      root,
    );

    const hpBg = MeshBuilder.CreatePlane(
      `hp_bg_${id}`,
      { width: 1.45, height: 0.14 },
      this.scene,
    );
    hpBg.position.y = 1.9 * scale + 0.16;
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
    const glow = this.scene.getGlowLayerByName('inksnowGlow');
    if (glow instanceof GlowLayer) {
      glow.addExcludedMesh(hpBg);
      glow.addExcludedMesh(hpFill);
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
      hpFillMesh: hpFill,
      hpFillMat: hpMat,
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
      for (const ag of p.animGroups) ag.dispose();
      for (const sg of Object.values(p.slashGroups)) sg?.dispose();
      p.root.dispose(false, true);
    }
    this.players.clear();

    for (const m of this.monsters.values()) {
      m.root.dispose(false, true);
    }
    this.monsters.clear();

    for (const l of this.loots.values()) {
      l.root.dispose(false, true);
    }
    this.loots.clear();
  }

  private clearNpcs(): void {
    for (const n of this.npcs.values()) {
      n.root.dispose(false, true);
    }
    this.npcs.clear();
  }

  dispose(): void {
    this.clearDynamicEntities();
    this.clearNpcs();
    this.bladeContainer?.dispose();
    this.bladeContainer = null;
  }
}
