import { Container, Graphics, Sprite, Text, Texture } from 'pixi.js';
import {
  CLOAK_DYE_PALETTE,
  ITEM_TEMPLATES,
  MONSTER_TEMPLATES,
  getEnhanceVfxSpec,
  getNpcsForMap,
  worldToIsoScreen,
  worldYawToIsoDir,
  type CloakDye,
  type Faction,
  type Gender,
  type ItemRarity,
  type MapId,
  type NpcDef,
  type SectId,
} from '@inksnow/shared';
import type { ZoneStateLike } from '../../net/colyseusClient.js';
import type {
  IsoCharacterStateKey,
  IsoSpriteRegistry,
  LoadedBakedCharacterSheet,
} from './IsoSpriteRegistry.js';

export type IsoPickTarget =
  | { kind: 'monster'; id: string }
  | { kind: 'player'; id: string }
  | { kind: 'npc'; id: string }
  | { kind: 'loot'; id: string }
  | { kind: 'stall'; id: string };

export interface IsoPlayerEntity {
  sessionId: string;
  charId: string;
  isLocal: boolean;
  name: string;
  sect: SectId;
  gender: Gender;
  jobTier: number;
  faction: Faction;
  level: number;
  x: number;
  z: number;
  targetX: number;
  targetZ: number;
  yaw: number;
  hp: number;
  maxHp: number;
  isDead: boolean;
  pkMode: boolean;
  cloakId: string;
  cloakDye: CloakDye;
  hideCloak: boolean;
  weaponItemId: string;
  weaponEnhance: number;
  isQinggong: boolean;
  isRage: boolean;
  isMeditating: boolean;
  isDancing: boolean;
  localMoving: boolean;
  activeTitle: string;
  stallTitle: string;
  slashUntil: number;
  animTime: number;
  sheetKey: string;
  root: Container;
  sprite: Sprite;
  cloakG: Graphics;
  auraG: Graphics;
  hpFill: Graphics;
  nameText: Text;
  stallBanner: Container | null;
}

export interface IsoMonsterEntity {
  id: string;
  templateId: string;
  name: string;
  level: number;
  x: number;
  z: number;
  targetX: number;
  targetZ: number;
  yaw: number;
  hp: number;
  maxHp: number;
  isBoss: boolean;
  isAggressive: boolean;
  state: string;
  scale: number;
  primaryColor: string;
  accentColor: string;
  hitFlashUntil: number;
  lungeUntil: number;
  deadSince: number | null;
  root: Container;
  bodyContainer: Container;
  hpFill: Graphics;
}

export interface IsoNpcEntity {
  id: string;
  def: NpcDef;
  x: number;
  z: number;
  root: Container;
  body: Container;
}

export interface IsoLootEntity {
  id: string;
  itemId: string;
  quantity: number;
  gold: number;
  rarity: ItemRarity;
  x: number;
  z: number;
  root: Container;
  glowG: Graphics;
}

const RARITY_HEX: Record<ItemRarity, number> = {
  common: 0xe2e8f0,
  uncommon: 0x4ade80,
  rare: 0x38bdf8,
  epic: 0xfbbf24,
  legendary: 0xff6e40,
};

function safeFaction(v?: string): Faction {
  return v === 'righteous' || v === 'evil' ? v : 'none';
}

function safeGender(v?: string): Gender {
  return v === 'female' ? 'female' : 'male';
}

function safeSect(v?: string): SectId {
  return v === 'sword' ||
    v === 'spear' ||
    v === 'medic' ||
    v === 'bow' ||
    v === 'twinblade'
    ? v
    : 'blade';
}

function safeCloakDye(v?: string): CloakDye {
  if (v && v in CLOAK_DYE_PALETTE) {
    return v as CloakDye;
  }
  return 'default';
}

function makeHitAreaEvent(
  node: Container,
  target: IsoPickTarget,
  onPick: (t: IsoPickTarget, button: number, clientX: number, clientY: number) => void,
): void {
  node.eventMode = 'static';
  node.cursor = 'pointer';
  node.on('pointerdown', (e) => {
    e.stopPropagation();
    const native = e.nativeEvent as PointerEvent | MouseEvent | undefined;
    onPick(target, e.button ?? 0, native?.clientX ?? 0, native?.clientY ?? 0);
  });
  node.on('pointerover', () => {
    node.alpha = 1;
    node.scale.set(1.03);
  });
  node.on('pointerout', () => {
    node.scale.set(1.0);
  });
}

export class IsoEntityLayer {
  readonly players = new Map<string, IsoPlayerEntity>();
  readonly monsters = new Map<string, IsoMonsterEntity>();
  readonly npcs = new Map<string, IsoNpcEntity>();
  readonly loots = new Map<string, IsoLootEntity>();

  constructor(
    private readonly sortableLayer: Container,
    private readonly registry: IsoSpriteRegistry,
    private readonly onPick: (
      target: IsoPickTarget,
      button: number,
      clientX: number,
      clientY: number,
    ) => void,
  ) {}

  buildNpcs(mapId: MapId): void {
    for (const npc of this.npcs.values()) {
      this.sortableLayer.removeChild(npc.root);
      npc.root.destroy({ children: true });
    }
    this.npcs.clear();

    for (const def of getNpcsForMap(mapId)) {
      const scr = worldToIsoScreen(def.x, def.z);
      const root = new Container();
      root.position.set(scr.sx, scr.sy);
      root.zIndex = Math.round(scr.sy);

      const shadow = new Graphics();
      shadow.ellipse(0, 2, 20, 9).fill({ color: 0x16201a, alpha: 0.28 });
      root.addChild(shadow);

      const body = this.createNpcVisual(def);
      root.addChild(body);

      const titleText = new Text({
        text: `${def.name} · ${def.title}`,
        style: {
          fontFamily: '"Microsoft YaHei", sans-serif',
          fontSize: 11,
          fontWeight: 'bold',
          fill: def.factionScope === 'righteous' ? 0xbae6fd : def.factionScope === 'evil' ? 0xfecaca : 0xfef08a,
          stroke: { color: 0x111827, width: 3 },
        },
      });
      titleText.anchor.set(0.5, 1);
      titleText.position.set(0, -82);
      root.addChild(titleText);

      const badgeLabel = def.services.includes('quests')
        ? '!'
        : def.services.includes('forge')
          ? '⚒'
          : def.services.includes('shop')
            ? '宝'
            : def.services.includes('heal')
              ? '茶'
              : def.services.includes('dye')
                ? '染'
                : '驿';
      const badgeBg = new Graphics();
      badgeBg.circle(0, -104, 10).fill({ color: 0x1f2937, alpha: 0.9 }).stroke({ color: 0xf2cf82, width: 1.5 });
      const badgeText = new Text({
        text: badgeLabel,
        style: {
          fontFamily: '"Microsoft YaHei", sans-serif',
          fontSize: 11,
          fontWeight: 'bold',
          fill: 0xfde047,
        },
      });
      badgeText.anchor.set(0.5, 0.5);
      badgeText.position.set(0, -104);
      root.addChild(badgeBg, badgeText);

      makeHitAreaEvent(root, { kind: 'npc', id: def.id }, this.onPick);
      this.sortableLayer.addChild(root);
      this.npcs.set(def.id, { id: def.id, def, x: def.x, z: def.z, root, body });
    }
  }

  private createNpcVisual(def: NpcDef): Container {
    const c = new Container();
    const cutout = this.registry.getNpc(def.id);
    if (cutout) {
      const sp = new Sprite(cutout.texture);
      sp.anchor.set(cutout.meta.anchorX, cutout.meta.anchorY);
      const targetHeight = 80;
      const scale = targetHeight / Math.max(1, cutout.meta.height);
      sp.scale.set(scale);
      c.addChild(sp);
      return c;
    }

    const g = new Graphics();
    let robeColor = 0x3b82f6;
    let trimColor = 0xf2cf82;
    if (def.factionScope === 'righteous') {
      robeColor = 0x2563eb;
      trimColor = 0x93c5fd;
    } else if (def.factionScope === 'evil') {
      robeColor = 0xb91c1c;
      trimColor = 0xfca5a5;
    } else if (def.services.includes('forge')) {
      robeColor = 0x78350f;
      trimColor = 0xfb923c;
    } else if (def.services.includes('heal')) {
      robeColor = 0xec4899;
      trimColor = 0xfbcfe8;
    } else if (def.services.includes('shop')) {
      robeColor = 0xb45309;
      trimColor = 0xfde047;
    } else if (def.services.includes('dye')) {
      robeColor = 0x7c3aed;
      trimColor = 0xddd6fe;
    } else if (def.services.includes('teleport')) {
      robeColor = 0x0f766e;
      trimColor = 0x99f6e4;
    }

    // Robe & body
    g.roundRect(-14, -44, 28, 38, 8).fill({ color: robeColor }).stroke({ color: trimColor, width: 2 });
    // Sash
    g.rect(-13, -24, 26, 5).fill({ color: trimColor });
    // Head
    g.circle(0, -56, 13).fill({ color: 0xfde2c8 }).stroke({ color: 0x3f2a1d, width: 1.5 });
    // Eyes
    g.circle(-4, -56, 1.8).fill({ color: 0x1f2937 });
    g.circle(4, -56, 1.8).fill({ color: 0x1f2937 });
    // Hair / Hat
    g.ellipse(0, -68, 13, 6).fill({ color: 0x1f2937 });
    g.circle(0, -73, 5).fill({ color: trimColor });
    if (def.services.includes('forge')) {
      // Blacksmith hammer
      g.roundRect(14, -40, 4, 22, 1).fill({ color: 0x78350f });
      g.roundRect(10, -45, 12, 7, 2).fill({ color: 0x94a3b8 });
    }
    c.addChild(g);
    return c;
  }

  syncState(state: ZoneStateLike, localSessionId: string): void {
    // 1. Players
    const activePlayers = new Set<string>();
    state.players.forEach((p, sid) => {
      activePlayers.add(sid);
      const isLocal = sid === localSessionId;
      let vis = this.players.get(sid);
      if (!vis) {
        vis = this.createPlayerEntity(sid, p, isLocal);
        this.players.set(sid, vis);
      } else {
        vis.isLocal = isLocal;
        vis.name = p.name;
        vis.level = p.level;
        vis.sect = safeSect(p.sect);
        vis.gender = safeGender(p.gender);
        vis.faction = safeFaction(p.faction);
        vis.jobTier = p.jobTier ?? 0;
        vis.hp = p.hp;
        vis.maxHp = Math.max(1, p.maxHp);
        vis.isDead = p.hp <= 0;
        vis.pkMode = p.pkMode;
        vis.cloakId = p.cloakId || '';
        vis.cloakDye = safeCloakDye(p.cloakDye);
        vis.hideCloak = Boolean(p.hideCloak);
        vis.weaponItemId = p.weaponItemId || 'wood_blade';
        vis.weaponEnhance = p.weaponEnhance ?? 0;
        vis.isQinggong = Boolean(p.isQinggong);
        vis.isRage = Boolean(p.isRage);
        vis.isMeditating = Boolean(p.isMeditating);
        vis.isDancing = Boolean(p.isDancing);
        vis.activeTitle = p.activeTitle || '';
        vis.stallTitle = p.stallTitle || '';
        if (!isLocal) {
          vis.targetX = p.x;
          vis.targetZ = p.z;
          vis.yaw = p.yaw;
        }
      }
      this.refreshPlayerDecorations(vis);
    });
    for (const [sid, vis] of this.players.entries()) {
      if (!activePlayers.has(sid)) {
        this.sortableLayer.removeChild(vis.root);
        vis.root.destroy({ children: true });
        this.players.delete(sid);
      }
    }

    // 2. Monsters
    const activeMonsters = new Set<string>();
    state.monsters?.forEach((m, mid) => {
      activeMonsters.add(mid);
      let vis = this.monsters.get(mid);
      if (!vis) {
        vis = this.createMonsterEntity(mid, m);
        this.monsters.set(mid, vis);
      } else {
        vis.targetX = m.x;
        vis.targetZ = m.z;
        vis.yaw = m.yaw;
        vis.hp = m.hp;
        vis.maxHp = Math.max(1, m.maxHp);
        vis.state = m.state;
        if (m.state === 'dead' || m.hp <= 0) {
          if (vis.deadSince === null) vis.deadSince = performance.now();
        } else {
          vis.deadSince = null;
        }
      }
      const pct = Math.max(0, Math.min(1, vis.hp / Math.max(1, vis.maxHp)));
      vis.hpFill.clear();
      vis.hpFill.roundRect(-22, -62 * vis.scale, 44 * pct, 5, 2).fill({
        color: vis.isBoss ? 0xfbbf24 : vis.isAggressive ? 0xf87171 : 0xfacc15,
      });
    });
    for (const [mid, vis] of this.monsters.entries()) {
      if (!activeMonsters.has(mid)) {
        this.sortableLayer.removeChild(vis.root);
        vis.root.destroy({ children: true });
        this.monsters.delete(mid);
      }
    }

    // 3. Loots
    const activeLoots = new Set<string>();
    state.loots?.forEach((l, lid) => {
      activeLoots.add(lid);
      if (!this.loots.has(lid)) {
        this.loots.set(lid, this.createLootEntity(lid, l));
      }
    });
    for (const [lid, vis] of this.loots.entries()) {
      if (!activeLoots.has(lid)) {
        this.sortableLayer.removeChild(vis.root);
        vis.root.destroy({ children: true });
        this.loots.delete(lid);
      }
    }
  }

  private createPlayerEntity(
    sid: string,
    p: ZoneStateLike['players'] extends Map<string, infer V> ? V : never,
    isLocal: boolean,
  ): IsoPlayerEntity {
    const scr = worldToIsoScreen(p.x, p.z);
    const root = new Container();
    root.position.set(scr.sx, scr.sy);
    root.zIndex = Math.round(scr.sy);

    const shadow = new Graphics();
    shadow.ellipse(0, 2, 19, 8).fill({ color: 0x16201a, alpha: 0.3 });
    root.addChild(shadow);

    const auraG = new Graphics();
    root.addChild(auraG);

    const cloakG = new Graphics();
    root.addChild(cloakG);

    const sprite = new Sprite(Texture.EMPTY);
    sprite.anchor.set(0.5, 0.84);
    sprite.scale.set(0.82);
    root.addChild(sprite);

    const hpBg = new Graphics();
    hpBg.roundRect(-24, -92, 48, 6, 2).fill({ color: 0x0f172a, alpha: 0.8 });
    const hpFill = new Graphics();
    root.addChild(hpBg, hpFill);

    const nameText = new Text({
      text: p.name,
      style: {
        fontFamily: '"Microsoft YaHei", sans-serif',
        fontSize: 12,
        fontWeight: 'bold',
        fill: 0xffffff,
        stroke: { color: 0x0f172a, width: 3 },
      },
    });
    nameText.anchor.set(0.5, 1);
    nameText.position.set(0, -96);
    root.addChild(nameText);

    if (!isLocal) {
      makeHitAreaEvent(root, { kind: 'player', id: p.id }, this.onPick);
    }

    this.sortableLayer.addChild(root);

    return {
      sessionId: sid,
      charId: p.id,
      isLocal,
      name: p.name,
      sect: safeSect(p.sect),
      gender: safeGender(p.gender),
      jobTier: p.jobTier ?? 0,
      faction: safeFaction(p.faction),
      level: p.level,
      x: p.x,
      z: p.z,
      targetX: p.x,
      targetZ: p.z,
      yaw: p.yaw,
      hp: p.hp,
      maxHp: Math.max(1, p.maxHp),
      isDead: p.hp <= 0,
      pkMode: p.pkMode,
      cloakId: p.cloakId || '',
      cloakDye: safeCloakDye(p.cloakDye),
      hideCloak: Boolean(p.hideCloak),
      weaponItemId: p.weaponItemId || 'wood_blade',
      weaponEnhance: p.weaponEnhance ?? 0,
      isQinggong: Boolean(p.isQinggong),
      isRage: Boolean(p.isRage),
      isMeditating: Boolean(p.isMeditating),
      isDancing: Boolean(p.isDancing),
      localMoving: false,
      activeTitle: p.activeTitle || '',
      stallTitle: p.stallTitle || '',
      slashUntil: 0,
      animTime: 0,
      sheetKey: '',
      root,
      sprite,
      cloakG,
      auraG,
      hpFill,
      nameText,
      stallBanner: null,
    };
  }

  private refreshPlayerDecorations(vis: IsoPlayerEntity): void {
    const pct = Math.max(0, Math.min(1, vis.hp / Math.max(1, vis.maxHp)));
    vis.hpFill.clear();
    vis.hpFill.roundRect(-24, -92, 48 * pct, 6, 2).fill({
      color: vis.isLocal ? 0x4ade80 : vis.pkMode ? 0xf87171 : 0x60a5fa,
    });

    const titlePrefix = vis.activeTitle ? `[${vis.activeTitle}] ` : '';
    vis.nameText.text = `${titlePrefix}${vis.name} Lv.${vis.level}`;
    vis.nameText.style.fill =
      vis.pkMode && !vis.isLocal
        ? 0xfca5a5
        : vis.faction === 'righteous'
          ? 0xbae6fd
          : vis.faction === 'evil'
            ? 0xfecaca
            : 0xfef3c7;

    // Stall sign
    if (vis.stallTitle && !vis.stallBanner) {
      const banner = new Container();
      const bg = new Graphics();
      bg.roundRect(-42, -124, 84, 20, 5)
        .fill({ color: 0x3b2314, alpha: 0.94 })
        .stroke({ color: 0xf2cf82, width: 1.5 });
      const txt = new Text({
        text: `摊: ${vis.stallTitle.slice(0, 8)}`,
        style: { fontFamily: '"Microsoft YaHei", sans-serif', fontSize: 10, fill: 0xfef08a },
      });
      txt.anchor.set(0.5, 0.5);
      txt.position.set(0, -114);
      banner.addChild(bg, txt);
      makeHitAreaEvent(banner, { kind: 'stall', id: vis.charId }, this.onPick);
      vis.root.addChild(banner);
      vis.stallBanner = banner;
    } else if (!vis.stallTitle && vis.stallBanner) {
      vis.root.removeChild(vis.stallBanner);
      vis.stallBanner.destroy({ children: true });
      vis.stallBanner = null;
    }
  }

  private createMonsterEntity(
    id: string,
    m: NonNullable<ZoneStateLike['monsters']> extends Map<string, infer V> ? V : never,
  ): IsoMonsterEntity {
    const tpl = MONSTER_TEMPLATES[m.templateId];
    const scale = tpl?.scale ?? (m.isBoss ? 1.45 : 1.0);
    const primaryColor = tpl?.primaryColor ?? '#6d4c41';
    const accentColor = tpl?.accentColor ?? '#fef3c7';

    const scr = worldToIsoScreen(m.x, m.z);
    const root = new Container();
    root.position.set(scr.sx, scr.sy);
    root.zIndex = Math.round(scr.sy);

    const shadow = new Graphics();
    shadow.ellipse(0, 2, 20 * scale, 9 * scale).fill({ color: 0x16201a, alpha: 0.3 });
    root.addChild(shadow);

    if (m.isBoss) {
      const bossRing = new Graphics();
      bossRing.ellipse(0, 0, 28 * scale, 14 * scale).stroke({ color: 0xfbbf24, width: 2.5, alpha: 0.85 });
      root.addChild(bossRing);
    }

    const bodyContainer = this.buildMonsterArt(m.templateId, primaryColor, accentColor, scale, m.isBoss);
    root.addChild(bodyContainer);

    const hpBg = new Graphics();
    hpBg.roundRect(-22, -62 * scale, 44, 5, 2).fill({ color: 0x111827, alpha: 0.82 });
    const hpFill = new Graphics();
    hpFill.roundRect(-22, -62 * scale, 44, 5, 2).fill({
      color: m.isBoss ? 0xfbbf24 : m.isAggressive ? 0xf87171 : 0xfacc15,
    });
    root.addChild(hpBg, hpFill);

    const nameText = new Text({
      text: `${m.isBoss ? '★ ' : ''}${m.name} Lv.${m.level}`,
      style: {
        fontFamily: '"Microsoft YaHei", sans-serif',
        fontSize: m.isBoss ? 12 : 11,
        fontWeight: 'bold',
        fill: m.isBoss ? 0xfde047 : m.isAggressive ? 0xfecaca : 0xfef9c3,
        stroke: { color: 0x0f172a, width: 3 },
      },
    });
    nameText.anchor.set(0.5, 1);
    nameText.position.set(0, -65 * scale);
    root.addChild(nameText);

    makeHitAreaEvent(root, { kind: 'monster', id }, this.onPick);
    this.sortableLayer.addChild(root);

    return {
      id,
      templateId: m.templateId,
      name: m.name,
      level: m.level,
      x: m.x,
      z: m.z,
      targetX: m.x,
      targetZ: m.z,
      yaw: m.yaw,
      hp: m.hp,
      maxHp: Math.max(1, m.maxHp),
      isBoss: m.isBoss,
      isAggressive: m.isAggressive,
      state: m.state,
      scale,
      primaryColor,
      accentColor,
      hitFlashUntil: 0,
      lungeUntil: 0,
      deadSince: m.state === 'dead' || m.hp <= 0 ? performance.now() : null,
      root,
      bodyContainer,
      hpFill,
    };
  }

  private buildMonsterArt(
    templateId: string,
    primaryHex: string,
    accentHex: string,
    scale: number,
    isBoss: boolean,
  ): Container {
    const c = new Container();
    const cutout = this.registry.getMonster(templateId);
    if (cutout) {
      const sp = new Sprite(cutout.texture);
      sp.anchor.set(cutout.meta.anchorX, cutout.meta.anchorY);
      const targetHeight = (isBoss ? 86 : 68) * scale;
      const s = targetHeight / Math.max(1, cutout.meta.height);
      sp.scale.set(s);
      c.addChild(sp);
      return c;
    }

    const g = new Graphics();

    if (templateId === 'toad') {
      g.ellipse(0, -14, 18, 13).fill({ color: primaryHex }).stroke({ color: 0x2f4f2f, width: 2 });
      g.ellipse(0, -10, 11, 7).fill({ color: accentHex });
      g.circle(-7, -25, 4.5).fill({ color: 0xffffff });
      g.circle(7, -25, 4.5).fill({ color: 0xffffff });
      g.circle(-7, -25, 2).fill({ color: 0x111827 });
      g.circle(7, -25, 2).fill({ color: 0x111827 });
    } else if (templateId === 'wild_cat' || templateId === 'fox' || templateId === 'taoxi_leopard') {
      g.ellipse(0, -17, 16, 12).fill({ color: primaryHex });
      g.circle(0, -31, 11).fill({ color: primaryHex });
      g.poly([-10, -38, -5, -49, -1, -40]).fill({ color: primaryHex });
      g.poly([10, -38, 5, -49, 1, -40]).fill({ color: primaryHex });
      g.ellipse(0, -28, 6, 4).fill({ color: accentHex });
      g.circle(-4, -32, 1.8).fill({ color: 0x111827 });
      g.circle(4, -32, 1.8).fill({ color: 0x111827 });
      g.roundRect(10, -22, 14, 5, 2.5).fill({ color: accentHex });
    } else if (templateId === 'boar' || templateId === 'mad_bull') {
      g.ellipse(0, -20, 22, 15).fill({ color: primaryHex }).stroke({ color: 0x2b1d17, width: 2 });
      g.circle(0, -28, 13).fill({ color: primaryHex });
      g.ellipse(0, -24, 7, 4.5).fill({ color: accentHex });
      if (templateId === 'mad_bull' || isBoss) {
        g.poly([-10, -38, -20, -47, -11, -33]).fill({ color: 0xfef3c7 });
        g.poly([10, -38, 20, -47, 11, -33]).fill({ color: 0xfef3c7 });
      }
      g.circle(-5, -31, 2).fill({ color: isBoss ? 0xef4444 : 0x111827 });
      g.circle(5, -31, 2).fill({ color: isBoss ? 0xef4444 : 0x111827 });
    } else if (templateId === 'grey_wolf') {
      g.ellipse(0, -19, 18, 13).fill({ color: primaryHex });
      g.circle(0, -33, 12).fill({ color: primaryHex });
      g.poly([-9, -41, -6, -52, -1, -42]).fill({ color: primaryHex });
      g.poly([9, -41, 6, -52, 1, -42]).fill({ color: primaryHex });
      g.circle(-4, -34, 2).fill({ color: 0xfacc15 });
      g.circle(4, -34, 2).fill({ color: 0xfacc15 });
    } else {
      // Humanoid bandits / sect foes / extended monsters
      g.roundRect(-13, -42, 26, 36, 7).fill({ color: primaryHex }).stroke({ color: accentHex, width: 2 });
      g.circle(0, -52, 11).fill({ color: 0xfde2c8 });
      g.rect(-10, -56, 20, 5).fill({ color: isBoss ? 0xfbbf24 : 0x991b1b });
      g.circle(-4, -52, 1.8).fill({ color: 0x111827 });
      g.circle(4, -52, 1.8).fill({ color: 0x111827 });
    }

    c.addChild(g);
    c.scale.set(scale);
    return c;
  }

  private createLootEntity(
    id: string,
    l: NonNullable<ZoneStateLike['loots']> extends Map<string, infer V> ? V : never,
  ): IsoLootEntity {
    const rarity = (l.rarity as ItemRarity) || 'common';
    const color = RARITY_HEX[rarity] ?? 0xe2e8f0;
    const scr = worldToIsoScreen(l.x, l.z);
    const root = new Container();
    root.position.set(scr.sx, scr.sy);
    root.zIndex = Math.round(scr.sy) - 2;

    const glowG = new Graphics();
    glowG.ellipse(0, 0, 18, 9).fill({ color, alpha: 0.25 }).stroke({ color, width: 2, alpha: 0.85 });
    if (rarity !== 'common') {
      glowG.rect(-3, -46, 6, 46).fill({ color, alpha: 0.28 });
    }
    root.addChild(glowG);

    const bag = new Graphics();
    if (l.gold > 0 && !l.itemId) {
      bag.circle(0, -7, 8).fill({ color: 0xfbbf24 }).stroke({ color: 0x78350f, width: 1.5 });
    } else {
      bag.roundRect(-9, -15, 18, 15, 5).fill({ color: 0x92400e }).stroke({ color, width: 2 });
      bag.rect(-3, -17, 6, 4).fill({ color: 0xfde047 });
    }
    root.addChild(bag);

    const labelStr = l.itemId
      ? ITEM_TEMPLATES[l.itemId]?.name ?? l.itemId
      : `${l.gold} 碎银`;
    const lbl = new Text({
      text: l.quantity > 1 ? `${labelStr}×${l.quantity}` : labelStr,
      style: {
        fontFamily: '"Microsoft YaHei", sans-serif',
        fontSize: 10,
        fontWeight: 'bold',
        fill: color,
        stroke: { color: 0x0f172a, width: 2.5 },
      },
    });
    lbl.anchor.set(0.5, 1);
    lbl.position.set(0, -20);
    root.addChild(lbl);

    makeHitAreaEvent(root, { kind: 'loot', id }, this.onPick);
    this.sortableLayer.addChild(root);

    return {
      id,
      itemId: l.itemId,
      quantity: l.quantity,
      gold: l.gold,
      rarity,
      x: l.x,
      z: l.z,
      root,
      glowG,
    };
  }

  triggerPlayerSlash(sessionId: string, durationMs = 520): void {
    const vis = this.players.get(sessionId);
    if (!vis) return;
    vis.slashUntil = performance.now() + durationMs;
    vis.animTime = 0;
  }

  triggerMonsterHitFlash(monsterId: string): void {
    const m = this.monsters.get(monsterId);
    if (m) m.hitFlashUntil = performance.now() + 140;
  }

  triggerMonsterLunge(monsterId: string): void {
    const m = this.monsters.get(monsterId);
    if (m) m.lungeUntil = performance.now() + 240;
  }

  update(dt: number, nowMs: number, nowSec: number): void {
    // Players interpolation, 8-dir baked animation, aura & cloak
    for (const vis of this.players.values()) {
      let moving = false;
      if (!vis.isLocal) {
        const dx = vis.targetX - vis.x;
        const dz = vis.targetZ - vis.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.04) {
          moving = true;
          const step = Math.min(dist, dist * Math.min(1, dt * 14));
          vis.x += (dx / dist) * step;
          vis.z += (dz / dist) * step;
          vis.yaw = Math.atan2(dx, dz);
        } else {
          vis.x = vis.targetX;
          vis.z = vis.targetZ;
        }
      } else {
        moving = vis.localMoving;
      }

      const scr = worldToIsoScreen(vis.x, vis.z);
      vis.root.position.set(scr.sx, scr.sy);
      vis.root.zIndex = Math.round(scr.sy);

      const sheet: LoadedBakedCharacterSheet | null = this.registry.getCharacterSheetSync(
        vis.sect,
        vis.gender,
        vis.jobTier,
        vis.faction,
      );
      if (sheet) {
        const dir = worldYawToIsoDir(vis.yaw);
        let stateKey: IsoCharacterStateKey = 'idle';
        if (vis.isDead) stateKey = 'fall';
        else if (nowMs < vis.slashUntil) stateKey = 'slash';
        else if (moving) stateKey = 'run';
        else if (vis.isMeditating) stateKey = 'sit';

        const stateSpec = sheet.meta.states[stateKey] ?? sheet.meta.states.idle;
        vis.animTime += dt * stateSpec.fps;
        const frameIdx =
          stateKey === 'fall'
            ? Math.min(stateSpec.count - 1, Math.floor(vis.animTime))
            : Math.floor(vis.animTime) % stateSpec.count;
        const col = stateSpec.startCol + Math.max(0, frameIdx);
        const tex = sheet.frames[dir]?.[col] ?? sheet.frames[0]?.[0];
        if (tex) {
          vis.sprite.texture = tex;
          vis.sprite.anchor.set(sheet.meta.anchorX, sheet.meta.anchorY);
        }
      }

      // Enhance glow + qinggong + rage aura
      vis.auraG.clear();
      const enhance = getEnhanceVfxSpec(vis.weaponEnhance, vis.faction);
      if (enhance.tier >= 1) {
        const pulse = 0.65 + Math.sin(nowSec * 4) * 0.25;
        vis.auraG
          .ellipse(0, 0, 24, 11)
          .stroke({ color: enhance.primaryHex, width: enhance.tier >= 5 ? 2.5 : 1.6, alpha: 0.7 * pulse });
        if (enhance.auraRing === 'double') {
          vis.auraG
            .ellipse(0, 0, 30, 14)
            .stroke({ color: enhance.secondaryHex, width: 1.5, alpha: 0.55 * pulse });
        }
      }
      if (vis.isRage) {
        vis.auraG.ellipse(0, -18, 22, 26).fill({ color: 0xf97316, alpha: 0.16 });
      }
      if (vis.isMeditating) {
        vis.auraG
          .ellipse(0, 2, 28, 13)
          .stroke({ color: 0x5eead4, width: 2, alpha: 0.75 });
      }

      // Cloak visual ribbon
      vis.cloakG.clear();
      if (vis.cloakId && !vis.hideCloak) {
        const dye = CLOAK_DYE_PALETTE[vis.cloakDye] ?? CLOAK_DYE_PALETTE.default;
        const dir = worldYawToIsoDir(vis.yaw);
        const cloakColor =
          vis.cloakDye === 'default'
            ? vis.faction === 'evil'
              ? '#b91c1c'
              : '#3b82f6'
            : dye.hex;
        // Draw cloak behind or peeking beside shoulders depending on facing
        const sway = Math.sin(nowSec * (moving ? 9 : 2.5)) * 2.5;
        if (dir >= 2 && dir <= 6) {
          vis.cloakG
            .poly([-10, -56, 10, -56, 14 + sway, -14, -14 + sway, -14])
            .fill({ color: cloakColor, alpha: 0.88 })
            .stroke({ color: dye.emissiveHex, width: 1.2 });
        } else {
          vis.cloakG
            .poly([-13, -52, -7, -52, -10 + sway, -18, -16 + sway, -18])
            .fill({ color: cloakColor, alpha: 0.72 });
        }
      }
    }

    // Monsters interpolation & state animation
    for (const m of this.monsters.values()) {
      const dx = m.targetX - m.x;
      const dz = m.targetZ - m.z;
      const dist = Math.hypot(dx, dz);
      let moving = false;
      if (dist > 0.04 && m.state !== 'dead') {
        moving = true;
        const step = Math.min(dist, dist * Math.min(1, dt * 12));
        m.x += (dx / dist) * step;
        m.z += (dz / dist) * step;
        // Auto-flip 2D monster sprite horizontally based on isometric screen travel direction
        const screenDx = dx - dz;
        if (Math.abs(screenDx) > 0.02) {
          const absScaleX = Math.abs(m.bodyContainer.scale.x) || 1;
          m.bodyContainer.scale.x = screenDx < 0 ? -absScaleX : absScaleX;
        }
      } else {
        m.x = m.targetX;
        m.z = m.targetZ;
      }

      const scr = worldToIsoScreen(m.x, m.z);
      m.root.position.set(scr.sx, scr.sy);
      m.root.zIndex = Math.round(scr.sy);

      if (m.state === 'dead' || m.hp <= 0) {
        m.bodyContainer.rotation = Math.PI * 0.45;
        m.root.alpha = 0.4;
      } else {
        m.bodyContainer.rotation = 0;
        m.root.alpha = 1;
        const bounce = moving
          ? Math.abs(Math.sin(nowSec * 11)) * 6
          : Math.sin(nowSec * 3.2 + m.x) * 1.6;
        const lungeY = nowMs < m.lungeUntil ? -6 : 0;
        m.bodyContainer.position.y = -bounce + lungeY;
        m.bodyContainer.tint = nowMs < m.hitFlashUntil ? 0xffaaaa : 0xffffff;
      }
    }

    // Gentle breathing animation on NPCs
    for (const npc of this.npcs.values()) {
      npc.body.scale.y = 1 + Math.sin(nowSec * 2.4 + npc.x * 0.2) * 0.015;
    }

    // Gentle float on loots
    for (const l of this.loots.values()) {
      l.glowG.alpha = 0.65 + Math.sin(nowSec * 4.5 + l.x) * 0.25;
    }
  }

  dispose(): void {
    for (const v of this.players.values()) {
      this.sortableLayer.removeChild(v.root);
      v.root.destroy({ children: true });
    }
    this.players.clear();
    for (const v of this.monsters.values()) {
      this.sortableLayer.removeChild(v.root);
      v.root.destroy({ children: true });
    }
    this.monsters.clear();
    for (const v of this.npcs.values()) {
      this.sortableLayer.removeChild(v.root);
      v.root.destroy({ children: true });
    }
    this.npcs.clear();
    for (const v of this.loots.values()) {
      this.sortableLayer.removeChild(v.root);
      v.root.destroy({ children: true });
    }
    this.loots.clear();
  }
}
