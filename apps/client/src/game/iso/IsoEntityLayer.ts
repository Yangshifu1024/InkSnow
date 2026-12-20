import { Container, Graphics, Rectangle, Sprite, Text, Texture } from 'pixi.js';
import {
  CLOAK_DYE_PALETTE,
  ITEM_TEMPLATES,
  MONSTER_TEMPLATES,
  getEnhanceVfxSpec,
  getItemDisplayName,
  getNpcsForMap,
  resolveMonsterLevelThreat,
  worldToIsoScreen,
  worldYawToIsoDir,
  type CloakDye,
  type Faction,
  type Gender,
  type ItemRarity,
  type MapId,
  type MonsterLevelThreat,
  type NpcDef,
  type SectId,
} from '@inksnow/shared';
import type { ZoneStateLike } from '../../net/colyseusClient.js';
import { getItemIconUrl } from '../../ui/itemIcons.js';
import {
  resolveMonsterDirectionRow,
  type BakedCharacterMeta,
  type IsoCharacterStateKey,
  type IsoSpriteRegistry,
  type LoadedAnimatedMonster,
  type LoadedBakedCharacterSheet,
  type MonsterAnimStateKey,
} from './IsoSpriteRegistry.js';
import {
  resolveNpcQuestIndicator,
  type NpcQuestIndicatorKind,
  type QuestIndicatorSelfView,
} from './npcQuestIndicator.js';
import { resolveQinggongPalette } from './IsoVfxLayer.js';

export type IsoPickTarget =
  | { kind: 'monster'; id: string }
  | { kind: 'player'; id: string }
  | { kind: 'npc'; id: string }
  | { kind: 'loot'; id: string }
  | { kind: 'waypoint'; id: string }
  | { kind: 'stall'; id: string };

export function computeOverheadBarWidths(params: {
  hp: number;
  maxHp: number;
  mp: number;
  maxMp: number;
  maxWidth: number;
}): { hpWidth: number; mpWidth: number } {
  const hpPct = Math.max(0, Math.min(1, params.hp / Math.max(1, params.maxHp)));
  const mpPct = Math.max(0, Math.min(1, params.mp / Math.max(1, params.maxMp)));
  return {
    hpWidth: params.maxWidth * hpPct,
    mpWidth: params.maxWidth * mpPct,
  };
}

export interface IsoBridgeSpan {
  x: number;
  z: number;
  w: number;
  d: number;
}

/**
 * Computes smooth cosine vertical lift (in CSS pixels) while an entity walks across an arched bridge.
 * Keeps world-space sorting depth (`scr.sy`) untouched so draw order stays stable.
 */
export function computeBridgeArchLiftPx(
  worldX: number,
  worldZ: number,
  bridges: readonly IsoBridgeSpan[],
  maxLiftPx = 22,
): number {
  for (const b of bridges) {
    const isEastWest = b.w >= b.d;
    const halfAlong = Math.max(0.5, (isEastWest ? b.w : b.d) * 0.5);
    const halfAcross = Math.max(0.5, (isEastWest ? b.d : b.w) * 0.5);
    const along = Math.abs((isEastWest ? worldX : worldZ) - (isEastWest ? b.x : b.z)) / halfAlong;
    const across = Math.abs((isEastWest ? worldZ : worldX) - (isEastWest ? b.z : b.x)) / halfAcross;
    if (along < 1 && across <= 1.05) {
      return maxLiftPx * 0.5 * (1 + Math.cos(Math.PI * along));
    }
  }
  return 0;
}

export interface IsoHillMound {
  x: number;
  z: number;
  w: number;
  d: number;
}

/**
 * Computes smooth cosine vertical lift (in CSS pixels) while an entity walks over a low-poly hill mound.
 */
export function computeHillMoundLiftPx(
  worldX: number,
  worldZ: number,
  hills: readonly IsoHillMound[],
  maxLiftPx = 22,
): number {
  let maxLift = 0;
  for (const h of hills) {
    const rx = Math.max(0.5, h.w * 0.5);
    const rz = Math.max(0.5, h.d * 0.5);
    const r = Math.hypot((worldX - h.x) / rx, (worldZ - h.z) / rz);
    if (r < 1) {
      const lift = maxLiftPx * 0.5 * (1 + Math.cos(Math.PI * r));
      if (lift > maxLift) maxLift = lift;
    }
  }
  return maxLift;
}

export interface LeapSlamPose {
  liftY: number;
  scaleX: number;
  scaleY: number;
  shadowScale: number;
  shadowAlpha: number;
  isPlunging: boolean;
}

/**
 * Computes stylized vertical leap-and-slam kinematics (lift height, squash/stretch,
 * ground shadow shrink/fade, and plunge window for mid-air afterimages).
 */
export function computeLeapSlamPose(
  progress: number,
  peakHeightPx: number,
  apexHold = false,
): LeapSlamPose {
  const p = Math.max(0, Math.min(1, progress));
  if (apexHold) {
    if (p < 0.12) {
      const e = p / 0.12;
      return {
        liftY: 0,
        scaleX: 1 + 0.12 * e,
        scaleY: 1 - 0.14 * e,
        shadowScale: 1 + 0.06 * e,
        shadowAlpha: 1,
        isPlunging: false,
      };
    }
    if (p < 0.34) {
      const e = (p - 0.12) / 0.22;
      const easeOut = 1 - (1 - e) * (1 - e);
      const liftY = peakHeightPx * easeOut;
      const airFrac = easeOut;
      return {
        liftY,
        scaleX: 1.12 - 0.22 * easeOut,
        scaleY: 0.86 + 0.28 * easeOut,
        shadowScale: 1.06 - 0.58 * airFrac,
        shadowAlpha: 1 - 0.58 * airFrac,
        isPlunging: false,
      };
    }
    if (p < 0.44) {
      const e = (p - 0.34) / 0.10;
      const liftY = peakHeightPx - 2 * e;
      const airFrac = Math.max(0, Math.min(1, liftY / Math.max(1, peakHeightPx)));
      return {
        liftY,
        scaleX: 0.90 + 0.14 * e,
        scaleY: 1.14 - 0.10 * e,
        shadowScale: 1.06 - 0.58 * airFrac,
        shadowAlpha: 1 - 0.58 * airFrac,
        isPlunging: false,
      };
    }
    if (p < 0.56) {
      const e = (p - 0.44) / 0.12;
      const easeIn = e * e;
      const liftY = Math.max(0, (peakHeightPx - 2) * (1 - easeIn));
      const airFrac = Math.max(0, Math.min(1, liftY / Math.max(1, peakHeightPx)));
      return {
        liftY,
        scaleX: 1.04 - 0.16 * Math.sin(e * Math.PI * 0.8),
        scaleY: 1.04 + 0.12 * Math.sin(e * Math.PI * 0.8),
        shadowScale: 1.0 - 0.52 * airFrac,
        shadowAlpha: 1 - 0.58 * airFrac,
        isPlunging: true,
      };
    }
    if (p < 0.72) {
      const e = (p - 0.56) / 0.16;
      return {
        liftY: 0,
        scaleX: 1.20 - 0.16 * e,
        scaleY: 0.80 + 0.16 * e,
        shadowScale: 1.24 - 0.20 * e,
        shadowAlpha: 1,
        isPlunging: false,
      };
    }
    const e = (p - 0.72) / 0.28;
    const settle = 1 - e;
    return {
      liftY: 0,
      scaleX: 1 + 0.04 * settle,
      scaleY: 1 - 0.04 * settle,
      shadowScale: 1 + 0.04 * settle,
      shadowAlpha: 1,
      isPlunging: false,
    };
  }

  // Short cleave leap (e.g. 断山重劈 34px)
  if (p < 0.15) {
    const e = p / 0.15;
    return {
      liftY: 0,
      scaleX: 1 + 0.08 * e,
      scaleY: 1 - 0.10 * e,
      shadowScale: 1 + 0.04 * e,
      shadowAlpha: 1,
      isPlunging: false,
    };
  }
  if (p < 0.42) {
    const e = (p - 0.15) / 0.27;
    const easeOut = 1 - (1 - e) * (1 - e);
    return {
      liftY: peakHeightPx * easeOut,
      scaleX: 1.08 - 0.16 * easeOut,
      scaleY: 0.90 + 0.22 * easeOut,
      shadowScale: 1.04 - 0.36 * easeOut,
      shadowAlpha: 1 - 0.34 * easeOut,
      isPlunging: false,
    };
  }
  if (p < 0.58) {
    const e = (p - 0.42) / 0.16;
    const easeIn = e * e;
    const liftY = peakHeightPx * (1 - easeIn);
    const airFrac = 1 - easeIn;
    return {
      liftY,
      scaleX: 0.92 + 0.04 * e,
      scaleY: 1.12 - 0.02 * e,
      shadowScale: 1 - 0.32 * airFrac,
      shadowAlpha: 1 - 0.34 * airFrac,
      isPlunging: true,
    };
  }
  const e = (p - 0.58) / 0.42;
  const settle = 1 - e;
  return {
    liftY: 0,
    scaleX: 1 + 0.14 * settle * settle,
    scaleY: 1 - 0.14 * settle * settle,
    shadowScale: 1 + 0.12 * settle * settle,
    shadowAlpha: 1,
    isPlunging: false,
  };
}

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
  mp: number;
  maxMp: number;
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
  partyId: string;
  activeTitle: string;
  stallTitle: string;
  slashUntil: number;
  heavyStrikeStartedAt: number;
  heavyStrikeUntil: number;
  heavyStrikeDirX: number;
  heavyStrikeDirY: number;
  actionKind: 'none' | 'heavy' | 'leap_slam' | 'whirlwind' | 'roar';
  actionStartedAt: number;
  actionUntil: number;
  actionPeakHeightPx: number;
  actionApexHold: boolean;
  lastActionAfterimageAt: number;
  lastQinggongTrailAt: number;
  animTime: number;
  sheetKey: string;
  root: Container;
  shadow: Graphics;
  sprite: Sprite;
  weaponSprite: Sprite;
  cloakContainer: Container;
  cloakG: Graphics;
  cloakSprite: Sprite;
  auraG: Graphics;
  hasAuraGraphics: boolean;
  hasCloakGraphics: boolean;
  returnPortalSprite: Sprite | null;
  hpFill: Graphics;
  mpFill: Graphics;
  nameText: Text;
  stallBanner: Container | null;
}

export const MONSTER_DEATH_HOLD_MS = 1200;
export const MONSTER_DEATH_FADE_MS = 700;
export const MONSTER_RESPAWN_FADE_MS = 450;

export interface MonsterLifecycleVisual {
  visible: boolean;
  rootAlpha: number;
  scaleMul: number;
  showOverheadUi: boolean;
  shouldTriggerDespawnPuff: boolean;
}

export function computeMonsterLifecycleVisual(params: {
  isDead: boolean;
  deadSince: number | null;
  despawnPuffPlayed: boolean;
  spawnedAt: number | null;
  nowMs: number;
}): MonsterLifecycleVisual {
  const { isDead, deadSince, despawnPuffPlayed, spawnedAt, nowMs } = params;
  if (isDead) {
    if (deadSince === null || deadSince <= 0) {
      return {
        visible: false,
        rootAlpha: 0,
        scaleMul: 1,
        showOverheadUi: false,
        shouldTriggerDespawnPuff: false,
      };
    }
    const elapsed = Math.max(0, nowMs - deadSince);
    if (elapsed < MONSTER_DEATH_HOLD_MS) {
      return {
        visible: true,
        rootAlpha: 1,
        scaleMul: 1,
        showOverheadUi: false,
        shouldTriggerDespawnPuff: false,
      };
    }
    if (elapsed < MONSTER_DEATH_HOLD_MS + MONSTER_DEATH_FADE_MS) {
      const fadeT = (elapsed - MONSTER_DEATH_HOLD_MS) / MONSTER_DEATH_FADE_MS;
      return {
        visible: true,
        rootAlpha: Math.max(0, 1 - fadeT),
        scaleMul: 1 - 0.08 * fadeT,
        showOverheadUi: false,
        shouldTriggerDespawnPuff: !despawnPuffPlayed,
      };
    }
    return {
      visible: false,
      rootAlpha: 0,
      scaleMul: 1,
      showOverheadUi: false,
      shouldTriggerDespawnPuff: !despawnPuffPlayed,
    };
  }

  if (spawnedAt !== null) {
    const elapsed = Math.max(0, nowMs - spawnedAt);
    if (elapsed < MONSTER_RESPAWN_FADE_MS) {
      const t = elapsed / MONSTER_RESPAWN_FADE_MS;
      const easeOut = 1 - (1 - t) * (1 - t);
      return {
        visible: true,
        rootAlpha: easeOut,
        scaleMul: 0.72 + 0.28 * easeOut,
        showOverheadUi: t >= 0.35,
        shouldTriggerDespawnPuff: false,
      };
    }
  }

  return {
    visible: true,
    rootAlpha: 1,
    scaleMul: 1,
    showOverheadUi: true,
    shouldTriggerDespawnPuff: false,
  };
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
  heavyHitUntil: number;
  deadSince: number | null;
  despawnPuffPlayed: boolean;
  spawnedAt: number | null;
  root: Container;
  bodyContainer: Container;
  animSprite: Sprite | null;
  animSheet: LoadedAnimatedMonster | null;
  animTime: number;
  lastAnimState: MonsterAnimStateKey;
  bossRing: Graphics | null;
  hpBg: Graphics;
  hpFill: Graphics;
  nameText: Text;
}

export interface IsoNpcEntity {
  id: string;
  def: NpcDef;
  x: number;
  z: number;
  root: Container;
  body: Container;
  serviceBadge: Container;
  questSprite: Sprite;
  questIndicator: NpcQuestIndicatorKind;
}

export function resolveMonsterNameplateStyle(params: {
  name: string;
  level: number;
  isBoss: boolean;
  isAggressive: boolean;
  playerLevel: number;
}): { text: string; fill: number; threat: MonsterLevelThreat } {
  const { name, level, isBoss, isAggressive, playerLevel } = params;
  const threat = resolveMonsterLevelThreat(playerLevel, level);
  const star = isBoss ? '★ ' : '';
  if (threat === 'dangerous') {
    return { text: `[险] ${star}${name} Lv.${level}`, fill: 0xf87171, threat };
  }
  if (threat === 'elevated') {
    return { text: `${star}${name} Lv.${level}`, fill: 0xfb923c, threat };
  }
  if (threat === 'trivial') {
    return { text: `${star}${name} Lv.${level}`, fill: 0x9ca3af, threat };
  }
  return {
    text: `${star}${name} Lv.${level}`,
    fill: isBoss ? 0xfde047 : isAggressive ? 0xfecaca : 0xfef9c3,
    threat,
  };
}

export interface GroundLootVisualSpec {
  kind: 'item' | 'silver';
  iconUrl: string | null;
  iconSizePx: number;
  label: string;
}

export function resolveGroundLootVisualSpec(params: {
  itemId: string;
  gold: number;
  rarity: ItemRarity;
  faction: Faction;
}): GroundLootVisualSpec {
  const { itemId, gold, rarity, faction } = params;
  if (itemId) {
    const tpl = ITEM_TEMPLATES[itemId];
    const iconSizePx =
      rarity === 'legendary' || rarity === 'epic' ? 36 : rarity === 'rare' ? 33 : 30;
    const label = tpl ? getItemDisplayName(tpl, faction) : itemId;
    const iconUrl = getItemIconUrl(itemId, faction);
    return { kind: 'item', iconUrl, iconSizePx, label };
  }
  return {
    kind: 'silver',
    iconUrl: null,
    iconSizePx: 26,
    label: `${gold} 碎银`,
  };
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
  iconContainer: Container;
  baseIconY: number;
}

const RARITY_HEX: Record<ItemRarity, number> = {
  common: 0xe2e8f0,
  uncommon: 0x4ade80,
  rare: 0x38bdf8,
  epic: 0xfbbf24,
  legendary: 0xff6e40,
};

const TARGET_PLAYER_HEIGHT_PX = 80;

/**
 * Scales baked character spritesheets so visible standing height matches NPCs (~80px),
 * downsampling crisp 256×256 HD sheets cleanly (~0.57x).
 */
export function computePlayerSpriteScale(
  meta: Pick<BakedCharacterMeta, 'frameHeight' | 'standingHeightPx'>,
): number {
  const standingPx =
    meta.standingHeightPx && meta.standingHeightPx > 0
      ? meta.standingHeightPx
      : meta.frameHeight * 0.48;
  return TARGET_PLAYER_HEIGHT_PX / Math.max(1, standingPx);
}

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

const TARGET_CLOAK_HEIGHT_BY_TIER: Record<number, number> = {
  1: 35,
  2: 38,
  3: 40,
  4: 43,
  5: 45,
  6: 48,
};

function scaleTintHex(hex: number, factor: number): number {
  const r = Math.max(0, Math.min(255, Math.round(((hex >> 16) & 255) * factor)));
  const g = Math.max(0, Math.min(255, Math.round(((hex >> 8) & 255) * factor)));
  const b = Math.max(0, Math.min(255, Math.round((hex & 255) * factor)));
  return (r << 16) | (g << 8) | b;
}

function blendTintHex(baseHex: number, dyeHexStr: string, weight: number): number {
  const clean = dyeHexStr.startsWith('#') ? dyeHexStr.slice(1) : dyeHexStr;
  const dyeNum = parseInt(clean, 16);
  const br = (baseHex >> 16) & 255;
  const bg = (baseHex >> 8) & 255;
  const bb = baseHex & 255;
  const dr = (dyeNum >> 16) & 255;
  const dg = (dyeNum >> 8) & 255;
  const db = dyeNum & 255;
  const r = Math.round(br * (1 - weight) + dr * weight);
  const g = Math.round(bg * (1 - weight) + dg * weight);
  const b = Math.round(bb * (1 - weight) + db * weight);
  return (r << 16) | (g << 8) | b;
}

function drawLegendaryCloakAura(
  g: Graphics,
  faction: Faction,
  cloakDye: CloakDye,
  nowSec: number,
  centerY: number,
): void {
  const dye = CLOAK_DYE_PALETTE[cloakDye] ?? CLOAK_DYE_PALETTE.default;
  const mainColor =
    cloakDye === 'default'
      ? faction === 'evil'
        ? 0xfb7185
        : 0x7dd3fc
      : dye.emissiveHex;
  const accentColor = faction === 'evil' ? 0xfbbf24 : 0xfef08a;
  const cy = centerY;
  const pulse = 0.68 + Math.sin(nowSec * 3.8) * 0.22;

  g.poly([0, cy - 19, 17, cy, 0, cy + 19, -17, cy]).stroke({
    color: mainColor,
    width: 1.5,
    alpha: 0.65 * pulse,
  });

  for (let i = 0; i < 2; i++) {
    const phase = nowSec * 2.2 + i * Math.PI;
    const sx = Math.cos(phase) * 18;
    const sy = cy + Math.sin(phase * 1.3) * 7 - 2;
    g.poly([sx, sy - 4, sx + 3.2, sy, sx, sy + 4, sx - 3.2, sy]).fill({
      color: i === 0 ? accentColor : mainColor,
      alpha: 0.92 * pulse,
    });
  }
}

function shadeHexColor(hex: string, factor: number): number {
  const clean = hex.startsWith('#') ? hex.slice(1) : hex;
  const num = parseInt(clean, 16);
  const r = Math.max(0, Math.min(255, Math.round(((num >> 16) & 255) * factor)));
  const g = Math.max(0, Math.min(255, Math.round(((num >> 8) & 255) * factor)));
  const b = Math.max(0, Math.min(255, Math.round((num & 255) * factor)));
  return (r << 16) | (g << 8) | b;
}

function drawIsoCloak(
  g: Graphics,
  dir: number,
  cloakDye: CloakDye,
  faction: Faction,
  nowSec: number,
  moving: boolean,
  yOff: number,
): void {
  const dye = CLOAK_DYE_PALETTE[cloakDye] ?? CLOAK_DYE_PALETTE.default;
  const cloakColor =
    cloakDye === 'default'
      ? faction === 'evil'
        ? '#b91c1c'
        : '#3b82f6'
      : dye.hex;
  const litHex = shadeHexColor(cloakColor, 1.24);
  const midHex = shadeHexColor(cloakColor, 1.0);
  const darkHex = shadeHexColor(cloakColor, 0.72);
  const hemHex = shadeHexColor(cloakColor, 0.56);
  const sway = Math.sin(nowSec * (moving ? 9.5 : 2.6)) * (moving ? 3.2 : 1.6);
  const hemLift = moving ? Math.abs(Math.sin(nowSec * 9.5)) * 2.4 : 0;

  if (dir === 3 || dir === 4 || dir === 5) {
    // Back / oblique back facing: full Low-Poly cape draped from shoulders (y≈-46) to lower calves (y≈-11)
    const xShift = dir === 3 ? 3 : dir === 5 ? -3 : 0;
    const topY = -46 + yOff;
    const hemY = -12 + yOff - hemLift;
    g.poly([
      xShift - 10, topY,
      xShift - 3, topY + 1,
      xShift - 6 + sway * 0.85, hemY - 2,
      xShift - 16 + sway, hemY - 5,
    ])
      .fill({ color: darkHex, alpha: 0.95 })
      .poly([
        xShift + 3, topY + 1,
        xShift + 10, topY,
        xShift + 16 + sway, hemY - 5,
        xShift + 6 + sway * 0.85, hemY - 2,
      ])
      .fill({ color: midHex, alpha: 0.95 })
      .poly([
        xShift - 3, topY + 1,
        xShift + 3, topY + 1,
        xShift + 6 + sway * 0.85, hemY - 2,
        xShift + sway * 0.9, hemY + 1,
        xShift - 6 + sway * 0.85, hemY - 2,
      ])
      .fill({ color: litHex, alpha: 0.96 })
      .poly([xShift - 9, topY, xShift, topY - 3, xShift + 9, topY, xShift, topY + 4])
      .fill({ color: litHex, alpha: 0.97 })
      .poly([
        xShift - 16 + sway, hemY - 5,
        xShift + sway * 0.9, hemY + 1,
        xShift + 16 + sway, hemY - 5,
        xShift + 13 + sway * 0.92, hemY,
        xShift + sway * 0.9, hemY + 4,
        xShift - 13 + sway * 0.92, hemY,
      ])
      .fill({ color: hemHex, alpha: 0.92 })
      .poly([xShift - 9, topY, xShift - 6.5, topY + 2, xShift - 9, topY + 4, xShift - 11.5, topY + 2])
      .fill({ color: dye.emissiveHex, alpha: 0.96 })
      .poly([xShift + 9, topY, xShift + 11.5, topY + 2, xShift + 9, topY + 4, xShift + 6.5, topY + 2])
      .fill({ color: dye.emissiveHex, alpha: 0.96 });
  } else if (dir === 2 || dir === 6) {
    // Pure side facing: cape trails behind the hero's back
    const trail = dir === 2 ? 1 : -1;
    const topY = -45 + yOff;
    const hemY = -13 + yOff - hemLift;
    const tail = moving ? 6 : 2;
    g.poly([
      trail * 2, topY,
      trail * 9, topY + 3,
      trail * (17 + tail) + sway * 0.6, hemY - 4,
      trail * (7 + tail * 0.4) + sway * 0.4, hemY,
    ])
      .fill({ color: midHex, alpha: 0.92 })
      .poly([
        trail * 5, topY + 1,
        trail * 10, topY + 4,
        trail * (19 + tail) + sway * 0.7, hemY - 5,
        trail * (12 + tail * 0.5) + sway * 0.5, hemY - 2,
      ])
      .fill({ color: litHex, alpha: 0.94 })
      .poly([
        trail * 7 + tail * 0.4 + sway * 0.4, hemY,
        trail * (19 + tail) + sway * 0.7, hemY - 5,
        trail * (16 + tail * 0.8) + sway * 0.6, hemY + 2,
        trail * (5 + tail * 0.3) + sway * 0.35, hemY + 3,
      ])
      .fill({ color: hemHex, alpha: 0.9 })
      .poly([trail * 4, topY, trail * 6.5, topY + 2, trail * 4, topY + 4, trail * 1.5, topY + 2])
      .fill({ color: dye.emissiveHex, alpha: 0.95 });
  } else {
    // Front / oblique front facing: visible side cape wings & collar clasps behind shoulders
    const xShift = dir === 1 ? 3 : dir === 7 ? -3 : 0;
    const topY = -44 + yOff;
    const hemY = -14 + yOff - hemLift;
    g.poly([
      xShift - 11, topY + 1,
      xShift - 6, topY - 1,
      xShift - 8 + sway * 0.7, hemY,
      xShift - 17 + sway, hemY - 3,
    ])
      .fill({ color: midHex, alpha: 0.88 })
      .poly([
        xShift - 14, topY + 2,
        xShift - 10, topY + 1,
        xShift - 12 + sway * 0.8, hemY - 1,
        xShift - 17 + sway, hemY - 3,
      ])
      .fill({ color: darkHex, alpha: 0.88 })
      .poly([
        xShift + 6, topY - 1,
        xShift + 11, topY + 1,
        xShift + 17 + sway, hemY - 3,
        xShift + 8 + sway * 0.7, hemY,
      ])
      .fill({ color: litHex, alpha: 0.88 })
      .poly([
        xShift + 10, topY + 1,
        xShift + 14, topY + 2,
        xShift + 17 + sway, hemY - 3,
        xShift + 12 + sway * 0.8, hemY - 1,
      ])
      .fill({ color: midHex, alpha: 0.86 })
      .poly([xShift - 9, topY, xShift - 7, topY + 2, xShift - 9, topY + 4, xShift - 11, topY + 2])
      .fill({ color: dye.emissiveHex, alpha: 0.92 })
      .poly([xShift + 9, topY, xShift + 11, topY + 2, xShift + 9, topY + 4, xShift + 7, topY + 2])
      .fill({ color: dye.emissiveHex, alpha: 0.92 });
  }
}

export interface PickableEntitiesView {
  monsters: Iterable<{
    id: string;
    x: number;
    z: number;
    hp: number;
    state: string;
    scale: number;
    isBoss: boolean;
    terrainLiftPx?: number;
  }>;
  npcs: Iterable<{ id: string; x: number; z: number }>;
  loots: Iterable<{ id: string; x: number; z: number }>;
  waypoints?: Iterable<{ id: string; x: number; z: number }>;
  players: Iterable<{
    sessionId?: string;
    charId: string;
    isLocal: boolean;
    x: number;
    z: number;
    stallTitle: string;
    terrainLiftPx?: number;
  }>;
}

/**
 * Deterministic screen-space + world-proximity entity picker (front-to-back by screen Y).
 */
export function pickIsoEntityAt(
  sx: number,
  sy: number,
  worldX: number,
  worldZ: number,
  entities: PickableEntitiesView,
): IsoPickTarget | null {
  // 1. Stall banners
  let bestStall: { id: string; sy: number } | null = null;
  for (const p of entities.players) {
    if (!p.stallTitle) continue;
    const scr = worldToIsoScreen(p.x, p.z);
    const visSy = scr.sy - (p.terrainLiftPx ?? 0);
    if (Math.abs(sx - scr.sx) <= 44 && sy >= visSy - 128 && sy <= visSy - 100) {
      const id = p.charId || p.sessionId || '';
      if (id && (!bestStall || scr.sy > bestStall.sy)) {
        bestStall = { id, sy: scr.sy };
      }
    }
  }
  if (bestStall) return { kind: 'stall', id: bestStall.id };

  // 2. Unified front-to-back depth picking across other players, alive monsters, and NPCs
  let bestActor: { kind: 'player' | 'monster' | 'npc'; id: string; depth: number; dist: number } | null =
    null;
  const considerActor = (
    kind: 'player' | 'monster' | 'npc',
    id: string,
    depth: number,
    dist: number,
  ) => {
    if (!id) return;
    if (
      !bestActor ||
      depth > bestActor.depth + 0.5 ||
      (Math.abs(depth - bestActor.depth) <= 0.5 && dist < bestActor.dist)
    ) {
      bestActor = { kind, id, depth, dist };
    }
  };

  for (const p of entities.players) {
    if (p.isLocal) continue;
    const scr = worldToIsoScreen(p.x, p.z);
    const visSy = scr.sy - (p.terrainLiftPx ?? 0);
    const hitBody =
      Math.abs(sx - scr.sx) <= 42 && sy >= visSy - 102 && sy <= visSy + 22;
    const hitNameplate =
      Math.abs(sx - scr.sx) <= 64 && sy >= visSy - 122 && sy <= visSy - 82;
    if (hitBody || hitNameplate) {
      const dist = Math.hypot(sx - scr.sx, sy - (visSy - 40));
      considerActor('player', p.charId || p.sessionId || '', scr.sy + 6, dist);
    }
  }

  for (const m of entities.monsters) {
    if (m.state === 'dead' || m.hp <= 0) continue;
    const scr = worldToIsoScreen(m.x, m.z);
    const visSy = scr.sy - (m.terrainLiftPx ?? 0);
    const halfW = (m.isBoss ? 48 : 40) * m.scale;
    const topY = -(m.isBoss ? 102 : 84) * m.scale;
    const bottomY = 20 * m.scale;
    if (Math.abs(sx - scr.sx) <= halfW && sy >= visSy + topY && sy <= visSy + bottomY) {
      const dist = Math.hypot(sx - scr.sx, sy - (visSy - 28 * m.scale));
      considerActor('monster', m.id, scr.sy, dist);
    }
  }

  for (const npc of entities.npcs) {
    const scr = worldToIsoScreen(npc.x, npc.z);
    if (Math.abs(sx - scr.sx) <= 34 && sy >= scr.sy - 112 && sy <= scr.sy + 16) {
      const dist = Math.hypot(sx - scr.sx, sy - (scr.sy - 40));
      considerActor('npc', npc.id, scr.sy, dist);
    }
  }

  if (bestActor) {
    const chosen: { kind: 'player' | 'monster' | 'npc'; id: string } = bestActor;
    return { kind: chosen.kind, id: chosen.id };
  }

  // 3. Loots
  let bestLoot: { id: string; sy: number } | null = null;
  for (const l of entities.loots) {
    const scr = worldToIsoScreen(l.x, l.z);
    if (Math.abs(sx - scr.sx) <= 38 && sy >= scr.sy - 56 && sy <= scr.sy + 18) {
      if (!bestLoot || scr.sy > bestLoot.sy) {
        bestLoot = { id: l.id, sy: scr.sy };
      }
    }
  }
  if (bestLoot) return { kind: 'loot', id: bestLoot.id };

  // 4. Waypoints / obelisks
  if (entities.waypoints) {
    let bestWaypoint: { id: string; sy: number } | null = null;
    for (const wp of entities.waypoints) {
      const scr = worldToIsoScreen(wp.x, wp.z);
      if (Math.abs(sx - scr.sx) <= 46 && sy >= scr.sy - 106 && sy <= scr.sy + 26) {
        if (!bestWaypoint || scr.sy > bestWaypoint.sy) {
          bestWaypoint = { id: wp.id, sy: scr.sy };
        }
      }
    }
    if (bestWaypoint) return { kind: 'waypoint', id: bestWaypoint.id };
  }

  // 5. World-space proximity fallback across alive monsters and other players
  let bestFallback: { kind: 'monster' | 'player'; id: string; dist: number } | null = null;
  for (const m of entities.monsters) {
    if (m.state === 'dead' || m.hp <= 0) continue;
    const dist = Math.hypot(m.x - worldX, m.z - worldZ);
    if (dist <= 1.65 && (!bestFallback || dist < bestFallback.dist)) {
      bestFallback = { kind: 'monster', id: m.id, dist };
    }
  }
  for (const p of entities.players) {
    if (p.isLocal) continue;
    const id = p.charId || p.sessionId || '';
    if (!id) continue;
    const dist = Math.hypot(p.x - worldX, p.z - worldZ);
    if (dist <= 1.45 && (!bestFallback || dist < bestFallback.dist)) {
      bestFallback = { kind: 'player', id, dist };
    }
  }
  if (bestFallback) return { kind: bestFallback.kind, id: bestFallback.id };

  return null;
}

function makeHitAreaEvent(node: Container): void {
  node.eventMode = 'static';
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
  private lastQuestSelf: QuestIndicatorSelfView | null = null;
  private localReturnCastActive = false;
  private localFaction: Faction = 'none';
  private localLevel = 1;
  private bridges: IsoBridgeSpan[] = [];
  private hills: IsoHillMound[] = [];

  setBridges(bridges: IsoBridgeSpan[]): void {
    this.bridges = bridges;
  }

  setHills(hills: IsoHillMound[]): void {
    this.hills = hills;
  }

  onMonsterDespawnPuff?: (x: number, z: number, scale: number, isBoss: boolean) => void;
  onMonsterRespawn?: (x: number, z: number, scale: number, isBoss: boolean) => void;
  onPlayerQinggongActivate?: (x: number, z: number, faction: Faction) => void;
  onPlayerQinggongTrail?: (params: {
    x: number;
    z: number;
    yaw: number;
    faction: Faction;
    terrainLiftPx: number;
    texture: Texture | null;
    scaleX: number;
    scaleY: number;
    anchorX: number;
    anchorY: number;
    liftY: number;
  }) => void;
  onPlayerActionAfterimage?: (params: {
    x: number;
    z: number;
    faction: Faction;
    terrainLiftPx: number;
    texture: Texture | null;
    weaponTexture: Texture | null;
    scaleX: number;
    scaleY: number;
    wpScaleX: number;
    wpScaleY: number;
    anchorX: number;
    anchorY: number;
    wpAnchorX: number;
    wpAnchorY: number;
    liftY: number;
    alpha?: number;
    maxLife?: number;
    tint?: number;
  }) => void;

  constructor(
    private readonly sortableLayer: Container,
    private readonly registry: IsoSpriteRegistry,
  ) {}

  pickEntityAt(
    sx: number,
    sy: number,
    worldX: number,
    worldZ: number,
    waypoints?: Iterable<{ id: string; x: number; z: number }>,
  ): IsoPickTarget | null {
    const monsters = Array.from(this.monsters.values(), (m) => ({
      id: m.id,
      x: m.x,
      z: m.z,
      hp: m.hp,
      state: m.state,
      scale: m.scale,
      isBoss: m.isBoss,
      terrainLiftPx: Math.max(
        computeBridgeArchLiftPx(m.x, m.z, this.bridges, 94),
        computeHillMoundLiftPx(m.x, m.z, this.hills),
      ),
    }));
    const players = Array.from(this.players.values(), (p) => ({
      sessionId: p.sessionId,
      charId: p.charId,
      isLocal: p.isLocal,
      x: p.x,
      z: p.z,
      stallTitle: p.stallTitle,
      terrainLiftPx: Math.max(
        computeBridgeArchLiftPx(p.x, p.z, this.bridges, 94),
        computeHillMoundLiftPx(p.x, p.z, this.hills),
      ),
    }));
    return pickIsoEntityAt(sx, sy, worldX, worldZ, {
      monsters,
      npcs: this.npcs.values(),
      loots: this.loots.values(),
      waypoints,
      players,
    });
  }

  updateNpcQuestIndicators(self: QuestIndicatorSelfView | null): void {
    this.lastQuestSelf = self;
    for (const npc of this.npcs.values()) {
      const kind = resolveNpcQuestIndicator(npc.id, self);
      npc.questIndicator = kind;
      if (kind) {
        const anim = this.registry.getMiscAnim(kind);
        if (anim && anim.frames.length > 0) {
          npc.questSprite.texture = anim.frames[0]!;
        }
        npc.questSprite.visible = true;
        npc.serviceBadge.visible = false;
      } else {
        npc.questSprite.visible = false;
        npc.serviceBadge.visible = npc.serviceBadge.children.length > 0;
      }
    }
  }

  setLocalReturnCastActive(active: boolean): void {
    this.localReturnCastActive = active;
    for (const vis of this.players.values()) {
      if (vis.isLocal && vis.returnPortalSprite) {
        vis.returnPortalSprite.visible = active;
      }
    }
  }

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

      const serviceBadge = new Container();
      const badgeLabel = def.services.includes('forge')
        ? '⚒'
        : def.services.includes('shop')
          ? '宝'
          : def.services.includes('heal')
            ? '茶'
            : def.services.includes('dye')
              ? '染'
              : def.services.includes('teleport')
                ? '驿'
                : '';
      if (badgeLabel) {
        const badgeBg = new Graphics();
        badgeBg.circle(0, -118, 10).fill({ color: 0x1f2937, alpha: 0.9 }).stroke({ color: 0xf2cf82, width: 1.5 });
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
        badgeText.position.set(0, -118);
        serviceBadge.addChild(badgeBg, badgeText);
      } else {
        serviceBadge.visible = false;
      }
      root.addChild(serviceBadge);

      const questSprite = new Sprite(Texture.EMPTY);
      questSprite.anchor.set(0.5, 0.9);
      questSprite.position.set(0, -110);
      questSprite.scale.set(0.46);
      questSprite.visible = false;
      root.addChild(questSprite);

      makeHitAreaEvent(root);
      this.sortableLayer.addChild(root);
      this.npcs.set(def.id, {
        id: def.id,
        def,
        x: def.x,
        z: def.z,
        root,
        body,
        serviceBadge,
        questSprite,
        questIndicator: null,
      });
    }

    this.updateNpcQuestIndicators(this.lastQuestSelf);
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
    const localPlayer = state.players?.get(localSessionId);
    if (localPlayer) {
      this.localFaction = safeFaction(localPlayer.faction);
      if (localPlayer.level !== this.localLevel) {
        this.localLevel = localPlayer.level;
        for (const vis of this.monsters.values()) {
          const np = resolveMonsterNameplateStyle({
            name: vis.name,
            level: vis.level,
            isBoss: vis.isBoss,
            isAggressive: vis.isAggressive,
            playerLevel: this.localLevel,
          });
          vis.nameText.text = np.text;
          vis.nameText.style.fill = np.fill;
        }
      }
    }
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
        if (p.id) vis.charId = p.id;
        vis.name = p.name;
        vis.level = p.level;
        vis.sect = safeSect(p.sect);
        vis.gender = safeGender(p.gender);
        vis.faction = safeFaction(p.faction);
        vis.jobTier = p.jobTier ?? 0;
        vis.hp = p.hp;
        vis.maxHp = Math.max(1, p.maxHp);
        vis.mp = p.mp ?? 0;
        vis.maxMp = Math.max(1, p.maxMp ?? 1);
        vis.isDead = p.hp <= 0;
        vis.pkMode = p.pkMode;
        vis.cloakId = p.cloakId || '';
        vis.cloakDye = safeCloakDye(p.cloakDye);
        vis.hideCloak = Boolean(p.hideCloak);
        vis.weaponItemId = p.weaponItemId || 'wood_blade';
        vis.weaponEnhance = p.weaponEnhance ?? 0;
        const wasQinggong = vis.isQinggong;
        vis.isQinggong = Boolean(p.isQinggong);
        if (!wasQinggong && vis.isQinggong && !vis.isDead) {
          this.onPlayerQinggongActivate?.(vis.x, vis.z, vis.faction);
        }
        vis.isRage = Boolean(p.isRage);
        vis.isMeditating = Boolean(p.isMeditating);
        vis.isDancing = Boolean(p.isDancing);
        vis.partyId = p.partyId || '';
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
        const wasDead = vis.state === 'dead' || vis.hp <= 0;
        const isDead = m.state === 'dead' || m.hp <= 0;
        vis.yaw = m.yaw;
        vis.hp = m.hp;
        vis.maxHp = Math.max(1, m.maxHp);
        vis.state = m.state;
        if (!wasDead && isDead) {
          vis.deadSince = performance.now();
          vis.despawnPuffPlayed = false;
          vis.spawnedAt = null;
          vis.targetX = m.x;
          vis.targetZ = m.z;
        } else if (wasDead && !isDead) {
          vis.x = m.x;
          vis.z = m.z;
          vis.targetX = m.x;
          vis.targetZ = m.z;
          vis.deadSince = null;
          vis.despawnPuffPlayed = false;
          vis.spawnedAt = performance.now();
          vis.animTime = 0;
          vis.lastAnimState = 'idle';
          vis.bodyContainer.rotation = 0;
          vis.root.visible = true;
          this.onMonsterRespawn?.(m.x, m.z, vis.scale, vis.isBoss);
        } else {
          vis.targetX = m.x;
          vis.targetZ = m.z;
          if (!isDead) {
            vis.deadSince = null;
          }
        }
        vis.root.eventMode = isDead ? 'none' : 'static';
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
    shadow.ellipse(0, 2, 20, 9).fill({ color: 0x16201a, alpha: 0.3 });
    root.addChild(shadow);

    const auraG = new Graphics();
    root.addChild(auraG);

    let returnPortalSprite: Sprite | null = null;
    if (isLocal) {
      const portalAnim = this.registry.getMiscAnim('gowaypoint');
      returnPortalSprite = new Sprite(portalAnim?.frames[0] ?? Texture.EMPTY);
      returnPortalSprite.anchor.set(portalAnim?.meta.anchorX ?? 0.5, portalAnim?.meta.anchorY ?? 0.5);
      const portalBaseScale = portalAnim ? 0.72 * (128 / Math.max(1, portalAnim.meta.frameWidth)) : 0.72;
      returnPortalSprite.scale.set(portalBaseScale);
      returnPortalSprite.visible = this.localReturnCastActive;
      root.addChild(returnPortalSprite);
    }

    const cloakContainer = new Container();
    const cloakG = new Graphics();
    const cloakSprite = new Sprite(Texture.EMPTY);
    cloakSprite.anchor.set(0.5, 0.16);
    cloakSprite.visible = false;
    cloakContainer.addChild(cloakG, cloakSprite);
    root.addChild(cloakContainer);

    const sprite = new Sprite(Texture.EMPTY);
    sprite.anchor.set(0.5, 0.84);
    sprite.scale.set(0.57);
    root.addChild(sprite);

    const weaponSprite = new Sprite(Texture.EMPTY);
    weaponSprite.anchor.set(0.5, 0.84);
    weaponSprite.visible = false;
    root.addChild(weaponSprite);

    const barsBg = new Graphics();
    barsBg.roundRect(-25, -96, 50, 12, 3).fill({ color: 0x0f172a, alpha: 0.86 });
    barsBg.roundRect(-24, -95, 48, 5, 1.5).fill({ color: 0x1e293b, alpha: 0.9 });
    barsBg.roundRect(-24, -89, 48, 4, 1.5).fill({ color: 0x1e293b, alpha: 0.9 });
    const hpFill = new Graphics();
    const mpFill = new Graphics();
    root.addChild(barsBg, hpFill, mpFill);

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
    nameText.position.set(0, -99);
    root.addChild(nameText);

    if (!isLocal) {
      makeHitAreaEvent(root);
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
      mp: p.mp ?? 0,
      maxMp: Math.max(1, p.maxMp ?? 1),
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
      partyId: p.partyId || '',
      activeTitle: p.activeTitle || '',
      stallTitle: p.stallTitle || '',
      slashUntil: 0,
      heavyStrikeStartedAt: 0,
      heavyStrikeUntil: 0,
      heavyStrikeDirX: 0,
      heavyStrikeDirY: 0,
      actionKind: 'none',
      actionStartedAt: 0,
      actionUntil: 0,
      actionPeakHeightPx: 0,
      actionApexHold: false,
      lastActionAfterimageAt: 0,
      lastQinggongTrailAt: 0,
      animTime: 0,
      sheetKey: '',
      root,
      shadow,
      sprite,
      weaponSprite,
      cloakContainer,
      cloakG,
      cloakSprite,
      auraG,
      hasAuraGraphics: false,
      hasCloakGraphics: false,
      returnPortalSprite,
      hpFill,
      mpFill,
      nameText,
      stallBanner: null,
    };
  }

  private refreshPlayerDecorations(vis: IsoPlayerEntity): void {
    const { hpWidth, mpWidth } = computeOverheadBarWidths({
      hp: vis.hp,
      maxHp: vis.maxHp,
      mp: vis.mp,
      maxMp: vis.maxMp,
      maxWidth: 48,
    });
    vis.hpFill.clear();
    if (hpWidth > 0) {
      vis.hpFill
        .roundRect(-24, -95, hpWidth, 5, Math.min(1.5, hpWidth / 2))
        .fill({
          color: vis.isLocal ? 0x4ade80 : vis.pkMode ? 0xf87171 : 0x34d399,
        });
    }
    vis.mpFill.clear();
    if (mpWidth > 0) {
      vis.mpFill
        .roundRect(-24, -89, mpWidth, 4, Math.min(1.5, mpWidth / 2))
        .fill({ color: 0x38bdf8 });
    }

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
      bg.roundRect(-42, -130, 84, 20, 5)
        .fill({ color: 0x3b2314, alpha: 0.94 })
        .stroke({ color: 0xf2cf82, width: 1.5 });
      const txt = new Text({
        text: `摊: ${vis.stallTitle.slice(0, 8)}`,
        style: { fontFamily: '"Microsoft YaHei", sans-serif', fontSize: 10, fill: 0xfef08a },
      });
      txt.anchor.set(0.5, 0.5);
      txt.position.set(0, -120);
      banner.addChild(bg, txt);
      makeHitAreaEvent(banner);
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

    let bossRing: Graphics | null = null;
    if (m.isBoss) {
      bossRing = new Graphics();
      bossRing.ellipse(0, 0, 28 * scale, 14 * scale).stroke({ color: 0xfbbf24, width: 2.5, alpha: 0.85 });
      root.addChild(bossRing);
    }

    const animSheet = this.registry.getAnimatedMonster(m.templateId);
    let bodyContainer: Container;
    let animSprite: Sprite | null = null;
    if (animSheet && animSheet.frames[0]?.[0]) {
      bodyContainer = new Container();
      animSprite = new Sprite(animSheet.frames[0][0]);
      animSprite.anchor.set(animSheet.meta.anchorX, animSheet.meta.anchorY);
      const s = (animSheet.meta.targetHeightPx * scale) / Math.max(1, animSheet.meta.frameHeight);
      animSprite.scale.set(s);
      bodyContainer.addChild(animSprite);
    } else {
      bodyContainer = this.buildMonsterArt(m.templateId, primaryColor, accentColor, scale, m.isBoss);
    }
    root.addChild(bodyContainer);

    const hpBg = new Graphics();
    hpBg.roundRect(-22, -62 * scale, 44, 5, 2).fill({ color: 0x111827, alpha: 0.82 });
    const hpFill = new Graphics();
    hpFill.roundRect(-22, -62 * scale, 44, 5, 2).fill({
      color: m.isBoss ? 0xfbbf24 : m.isAggressive ? 0xf87171 : 0xfacc15,
    });
    root.addChild(hpBg, hpFill);

    const nameplate = resolveMonsterNameplateStyle({
      name: m.name,
      level: m.level,
      isBoss: m.isBoss,
      isAggressive: m.isAggressive,
      playerLevel: this.localLevel,
    });
    const nameText = new Text({
      text: nameplate.text,
      style: {
        fontFamily: '"Microsoft YaHei", sans-serif',
        fontSize: m.isBoss ? 12 : 11,
        fontWeight: 'bold',
        fill: nameplate.fill,
        stroke: { color: 0x0f172a, width: 3 },
      },
    });
    nameText.anchor.set(0.5, 1);
    nameText.position.set(0, -65 * scale);
    root.addChild(nameText);

    const hitW = (m.isBoss ? 68 : 56) * scale;
    const hitH = (m.isBoss ? 96 : 78) * scale;
    root.hitArea = new Rectangle(-hitW * 0.5, -hitH + 12 * scale, hitW, hitH);

    makeHitAreaEvent(root);
    const isDead = m.state === 'dead' || m.hp <= 0;
    root.eventMode = isDead ? 'none' : 'static';
    if (isDead) {
      root.visible = false;
      root.alpha = 0;
      hpBg.visible = false;
      hpFill.visible = false;
      nameText.visible = false;
      if (bossRing) bossRing.visible = false;
    }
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
      heavyHitUntil: 0,
      deadSince: isDead ? 0 : null,
      despawnPuffPlayed: isDead,
      spawnedAt: null,
      root,
      bodyContainer,
      animSprite,
      animSheet,
      animTime: 0,
      lastAnimState: isDead ? 'death' : 'idle',
      bossRing,
      hpBg,
      hpFill,
      nameText,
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
    const terrainLift = Math.max(
      computeBridgeArchLiftPx(l.x, l.z, this.bridges),
      computeHillMoundLiftPx(l.x, l.z, this.hills),
    );
    const root = new Container();
    root.position.set(scr.sx, scr.sy - terrainLift);
    root.zIndex = Math.round(scr.sy) - 2;

    const spec = resolveGroundLootVisualSpec({
      itemId: l.itemId,
      gold: l.gold,
      rarity,
      faction: this.localFaction,
    });

    const glowG = new Graphics();
    glowG.ellipse(0, 2, 14, 6.5).fill({ color: 0x0f172a, alpha: 0.32 });
    glowG
      .ellipse(0, 0, 17, 8.5)
      .fill({ color, alpha: 0.22 })
      .stroke({ color, width: 1.8, alpha: 0.85 });
    if (rarity !== 'common') {
      glowG.rect(-3, -52, 6, 52).fill({ color, alpha: 0.24 });
    }
    root.addChild(glowG);

    const baseIconY = spec.kind === 'item' ? -19 : -12;
    const iconContainer = new Container();
    iconContainer.position.set(0, baseIconY);

    if (spec.kind === 'item' && spec.iconUrl) {
      const halo = new Graphics();
      halo
        .circle(0, 0, spec.iconSizePx * 0.44)
        .fill({ color, alpha: rarity === 'common' ? 0.14 : 0.24 });
      iconContainer.addChild(halo);

      const fallbackBag = new Graphics();
      fallbackBag
        .roundRect(-9, -7, 18, 15, 5)
        .fill({ color: 0x92400e })
        .stroke({ color, width: 2 });
      fallbackBag.rect(-3, -9, 6, 4).fill({ color: 0xfde047 });
      iconContainer.addChild(fallbackBag);

      const iconSprite = new Sprite(Texture.EMPTY);
      iconSprite.anchor.set(0.5, 0.5);
      iconSprite.visible = false;
      iconContainer.addChild(iconSprite);

      const applyTex = (tex: Texture) => {
        if (root.destroyed || iconSprite.destroyed) return;
        iconSprite.texture = tex;
        const maxSide = Math.max(1, tex.width, tex.height);
        iconSprite.scale.set(spec.iconSizePx / maxSide);
        iconSprite.visible = true;
        fallbackBag.visible = false;
      };

      const cached = this.registry.getItemIconTexture(spec.iconUrl);
      if (cached) {
        applyTex(cached);
      } else {
        void this.registry.ensureItemIconTexture(spec.iconUrl).then((tex) => {
          if (tex) applyTex(tex);
        });
      }
    } else if (spec.kind === 'silver') {
      const ingot = new Graphics();
      // Faceted low-poly silver ingot (元宝)
      ingot
        .poly([-11, 2, -8, -5, 8, -5, 11, 2, 7, 7, -7, 7])
        .fill({ color: 0xe2e8f0 })
        .stroke({ color: 0x334155, width: 1.5 });
      ingot.poly([-11, 2, -6, 1, 6, 1, 11, 2, 7, 7, -7, 7]).fill({ color: 0x94a3b8 });
      ingot.poly([-5, -4, 0, -9, 5, -4, 4, 0, -4, 0]).fill({ color: 0xf8fafc });
      ingot.poly([-2, -5, 0, -7, 2, -5, 0, -2]).fill({ color: 0xfde68a });
      iconContainer.addChild(ingot);
    } else {
      const fallbackBag = new Graphics();
      fallbackBag
        .roundRect(-9, -7, 18, 15, 5)
        .fill({ color: 0x92400e })
        .stroke({ color, width: 2 });
      fallbackBag.rect(-3, -9, 6, 4).fill({ color: 0xfde047 });
      iconContainer.addChild(fallbackBag);
    }
    root.addChild(iconContainer);

    const lbl = new Text({
      text: l.quantity > 1 ? `${spec.label}×${l.quantity}` : spec.label,
      style: {
        fontFamily: '"Microsoft YaHei", sans-serif',
        fontSize: 10,
        fontWeight: 'bold',
        fill: color,
        stroke: { color: 0x0f172a, width: 2.5 },
      },
    });
    lbl.anchor.set(0.5, 1);
    lbl.position.set(0, spec.kind === 'item' ? -(spec.iconSizePx + 8) : -24);
    root.addChild(lbl);

    makeHitAreaEvent(root);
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
      iconContainer,
      baseIconY,
    };
  }

  triggerPlayerSlash(sessionId: string, durationMs = 520): void {
    const vis = this.players.get(sessionId);
    if (!vis) return;
    vis.slashUntil = performance.now() + durationMs;
    vis.animTime = 0;
  }

  triggerPlayerHeavyStrike(
    sessionId: string,
    targetX?: number,
    targetZ?: number,
    durationMs = 560,
  ): void {
    const vis = this.players.get(sessionId);
    if (!vis) return;
    const now = performance.now();
    vis.slashUntil = now + durationMs;
    vis.animTime = 0;
    vis.heavyStrikeStartedAt = now;
    vis.heavyStrikeUntil = now + durationMs;

    if (targetX !== undefined && targetZ !== undefined) {
      const dx = targetX - vis.x;
      const dz = targetZ - vis.z;
      if (Math.hypot(dx, dz) > 0.05) {
        vis.yaw = Math.atan2(dx, dz);
      }
      const fromScr = worldToIsoScreen(vis.x, vis.z);
      const toScr = worldToIsoScreen(targetX, targetZ);
      const sdx = toScr.sx - fromScr.sx;
      const sdy = toScr.sy - fromScr.sy;
      const slen = Math.hypot(sdx, sdy);
      if (slen > 1) {
        vis.heavyStrikeDirX = sdx / slen;
        vis.heavyStrikeDirY = sdy / slen;
        return;
      }
    }

    const fwd = worldToIsoScreen(Math.sin(vis.yaw), Math.cos(vis.yaw));
    const flen = Math.hypot(fwd.sx, fwd.sy) || 1;
    vis.heavyStrikeDirX = fwd.sx / flen;
    vis.heavyStrikeDirY = fwd.sy / flen;
  }

  triggerPlayerLeapSlam(
    sessionId: string,
    peakHeightPx: number,
    durationMs: number,
    apexHold = false,
    targetX?: number,
    targetZ?: number,
  ): void {
    const vis = this.players.get(sessionId);
    if (!vis) return;
    const now = performance.now();
    vis.slashUntil = now + durationMs;
    vis.animTime = 0;
    vis.actionKind = 'leap_slam';
    vis.actionStartedAt = now;
    vis.actionUntil = now + durationMs;
    vis.actionPeakHeightPx = peakHeightPx;
    vis.actionApexHold = apexHold;
    vis.lastActionAfterimageAt = 0;

    if (targetX !== undefined && targetZ !== undefined) {
      const dx = targetX - vis.x;
      const dz = targetZ - vis.z;
      if (Math.hypot(dx, dz) > 0.05) {
        vis.yaw = Math.atan2(dx, dz);
      }
      const fromScr = worldToIsoScreen(vis.x, vis.z);
      const toScr = worldToIsoScreen(targetX, targetZ);
      const sdx = toScr.sx - fromScr.sx;
      const sdy = toScr.sy - fromScr.sy;
      const slen = Math.hypot(sdx, sdy);
      if (slen > 1) {
        vis.heavyStrikeDirX = sdx / slen;
        vis.heavyStrikeDirY = sdy / slen;
        return;
      }
    }

    const fwd = worldToIsoScreen(Math.sin(vis.yaw), Math.cos(vis.yaw));
    const flen = Math.hypot(fwd.sx, fwd.sy) || 1;
    vis.heavyStrikeDirX = fwd.sx / flen;
    vis.heavyStrikeDirY = fwd.sy / flen;
  }

  triggerPlayerWhirlwind(sessionId: string, durationMs = 740): void {
    const vis = this.players.get(sessionId);
    if (!vis) return;
    const now = performance.now();
    vis.slashUntil = now + durationMs;
    vis.animTime = 0;
    vis.actionKind = 'whirlwind';
    vis.actionStartedAt = now;
    vis.actionUntil = now + durationMs;
    vis.lastActionAfterimageAt = 0;
  }

  triggerPlayerRoar(sessionId: string, durationMs = 580): void {
    const vis = this.players.get(sessionId);
    if (!vis) return;
    const now = performance.now();
    vis.slashUntil = now + durationMs;
    vis.animTime = 0;
    vis.actionKind = 'roar';
    vis.actionStartedAt = now;
    vis.actionUntil = now + durationMs;
    vis.lastActionAfterimageAt = 0;
  }

  triggerPlayerDashAfterimages(
    sessionId: string,
    originX: number,
    originZ: number,
  ): void {
    const vis = this.players.get(sessionId);
    if (!vis || !this.onPlayerActionAfterimage) return;
    const bodyTex = vis.sprite.texture ?? null;
    if (!bodyTex || bodyTex === Texture.EMPTY) return;
    const wpTex =
      vis.weaponSprite.visible && vis.weaponSprite.texture !== Texture.EMPTY
        ? vis.weaponSprite.texture
        : null;
    const steps = 4;
    for (let i = 0; i < steps; i++) {
      const f = i / steps;
      const gx = originX + (vis.x - originX) * f;
      const gz = originZ + (vis.z - originZ) * f;
      const terrainLift = Math.max(
        computeBridgeArchLiftPx(gx, gz, this.bridges),
        computeHillMoundLiftPx(gx, gz, this.hills),
      );
      this.onPlayerActionAfterimage({
        x: gx,
        z: gz,
        faction: vis.faction,
        terrainLiftPx: terrainLift,
        texture: bodyTex,
        weaponTexture: wpTex,
        scaleX: vis.sprite.scale.x,
        scaleY: vis.sprite.scale.y,
        wpScaleX: vis.weaponSprite.scale.x,
        wpScaleY: vis.weaponSprite.scale.y,
        anchorX: vis.sprite.anchor.x,
        anchorY: vis.sprite.anchor.y,
        wpAnchorX: vis.weaponSprite.anchor.x,
        wpAnchorY: vis.weaponSprite.anchor.y,
        liftY: 4,
        alpha: 0.22 + f * 0.24,
        maxLife: 0.34,
      });
    }
  }

  private emitPlayerActionAfterimage(
    vis: IsoPlayerEntity,
    terrainLiftPx: number,
    liftY: number,
    alpha: number,
    maxLife: number,
  ): void {
    if (!this.onPlayerActionAfterimage) return;
    const bodyTex = vis.sprite.texture ?? null;
    if (!bodyTex || bodyTex === Texture.EMPTY) return;
    const wpTex =
      vis.weaponSprite.visible && vis.weaponSprite.texture !== Texture.EMPTY
        ? vis.weaponSprite.texture
        : null;
    this.onPlayerActionAfterimage({
      x: vis.x,
      z: vis.z,
      faction: vis.faction,
      terrainLiftPx,
      texture: bodyTex,
      weaponTexture: wpTex,
      scaleX: vis.sprite.scale.x,
      scaleY: vis.sprite.scale.y,
      wpScaleX: vis.weaponSprite.scale.x,
      wpScaleY: vis.weaponSprite.scale.y,
      anchorX: vis.sprite.anchor.x,
      anchorY: vis.sprite.anchor.y,
      wpAnchorX: vis.weaponSprite.anchor.x,
      wpAnchorY: vis.weaponSprite.anchor.y,
      liftY,
      alpha,
      maxLife,
    });
  }

  triggerMonsterHitFlash(monsterId: string): void {
    const m = this.monsters.get(monsterId);
    if (m) m.hitFlashUntil = performance.now() + 140;
  }

  triggerMonsterHeavyHit(monsterId: string, durationMs = 240): void {
    const m = this.monsters.get(monsterId);
    if (!m) return;
    const now = performance.now();
    m.hitFlashUntil = Math.max(m.hitFlashUntil, now + 180);
    m.heavyHitUntil = Math.max(m.heavyHitUntil, now + durationMs);
  }

  triggerMonsterLunge(monsterId: string): void {
    const m = this.monsters.get(monsterId);
    if (!m) return;
    if (m.animSheet) {
      if (m.lastAnimState !== 'attack') {
        m.animTime = 0;
      }
      m.lungeUntil = performance.now() + 500;
    } else {
      m.lungeUntil = performance.now() + 240;
    }
  }

  update(
    dt: number,
    nowMs: number,
    nowSec: number,
    viewBounds?: { minX: number; maxX: number; minY: number; maxY: number },
  ): void {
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
      if (
        !vis.isLocal &&
        viewBounds &&
        (scr.sx + 240 < viewBounds.minX ||
          scr.sx - 240 > viewBounds.maxX ||
          scr.sy + 240 < viewBounds.minY ||
          scr.sy - 240 > viewBounds.maxY)
      ) {
        vis.root.visible = false;
        continue;
      }
      vis.root.visible = true;
      const terrainLift = Math.max(
        computeBridgeArchLiftPx(vis.x, vis.z, this.bridges, 94),
        computeHillMoundLiftPx(vis.x, vis.z, this.hills),
      );
      vis.root.position.set(scr.sx, scr.sy - terrainLift);
      const nextPlayerZ = Math.round(scr.sy);
      if (vis.root.zIndex !== nextPlayerZ) {
        vis.root.zIndex = nextPlayerZ;
      }

      const sheet: LoadedBakedCharacterSheet | null = this.registry.getCharacterSheetSync(
        vis.sect,
        vis.gender,
        vis.jobTier,
        vis.faction,
      );
      const baseDir = worldYawToIsoDir(vis.yaw);
      let dir = baseDir;
      let stateKey: IsoCharacterStateKey = 'idle';
      if (vis.isDead) stateKey = 'fall';
      else if (nowMs < vis.slashUntil) stateKey = 'slash';
      else if (moving) stateKey = 'run';
      else if (vis.isMeditating) stateKey = 'sit';

      if (vis.actionKind !== 'none' && nowMs >= vis.actionUntil) {
        vis.actionKind = 'none';
      }
      const actionActive =
        !vis.isDead &&
        vis.actionKind !== 'none' &&
        nowMs < vis.actionUntil &&
        vis.actionUntil > vis.actionStartedAt;
      const actionProgress = actionActive
        ? Math.max(0, Math.min(1, (nowMs - vis.actionStartedAt) / (vis.actionUntil - vis.actionStartedAt)))
        : 0;
      if (actionActive && vis.actionKind === 'whirlwind') {
        dir = (baseDir + Math.floor(actionProgress * 16)) % 8;
      }

      vis.shadow.scale.set(1, 1);
      vis.shadow.alpha = 1;

      const isAirborneQinggong = vis.isQinggong && !vis.isDead && !vis.isMeditating;
      const qinggongLiftY = isAirborneQinggong
        ? moving
          ? 6.5 + Math.sin(nowSec * 12) * 3.0
          : 3.0 + Math.sin(nowSec * 4.2) * 1.8
        : 0;

      if (sheet) {
        const stateSpec = sheet.meta.states[stateKey] ?? sheet.meta.states.idle;
        const speedMul = isAirborneQinggong && stateKey === 'run' ? 1.22 : 1;
        vis.animTime += dt * stateSpec.fps * speedMul;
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
        const baseScale = computePlayerSpriteScale(sheet.meta);
        if (actionActive && vis.actionKind === 'leap_slam') {
          const pose = computeLeapSlamPose(
            actionProgress,
            vis.actionPeakHeightPx,
            vis.actionApexHold,
          );
          const lungeAmt = vis.actionApexHold
            ? 0
            : Math.sin(actionProgress * Math.PI) * 9;
          const ox = vis.heavyStrikeDirX * lungeAmt;
          const oy = vis.heavyStrikeDirY * lungeAmt - pose.liftY - qinggongLiftY;
          vis.sprite.scale.set(baseScale * pose.scaleX, baseScale * pose.scaleY);
          vis.sprite.position.set(ox, oy);
          vis.shadow.scale.set(pose.shadowScale, pose.shadowScale);
          vis.shadow.alpha = pose.shadowAlpha;
          if (
            (pose.isPlunging || pose.liftY > 28) &&
            nowMs - vis.lastActionAfterimageAt >= 45
          ) {
            vis.lastActionAfterimageAt = nowMs;
            this.emitPlayerActionAfterimage(vis, terrainLift, pose.liftY + qinggongLiftY, 0.36, 0.24);
          }
        } else if (actionActive && vis.actionKind === 'whirlwind') {
          const hover = 10 * Math.sin(actionProgress * Math.PI);
          vis.sprite.scale.set(baseScale * 1.05, baseScale * 0.96);
          vis.sprite.position.set(0, -hover - qinggongLiftY);
          vis.shadow.scale.set(0.84, 0.84);
          if (nowMs - vis.lastActionAfterimageAt >= 75) {
            vis.lastActionAfterimageAt = nowMs;
            this.emitPlayerActionAfterimage(vis, terrainLift, hover + qinggongLiftY, 0.32, 0.22);
          }
        } else if (actionActive && vis.actionKind === 'roar') {
          if (actionProgress < 0.20) {
            const e = actionProgress / 0.20;
            vis.sprite.scale.set(baseScale * (1 + 0.14 * e), baseScale * (1 - 0.16 * e));
            vis.sprite.position.set(0, -qinggongLiftY);
          } else if (actionProgress < 0.52) {
            const e = (actionProgress - 0.20) / 0.32;
            const arc = Math.sin(e * Math.PI);
            vis.sprite.scale.set(baseScale * (1 - 0.08 * arc), baseScale * (1 + 0.16 * arc));
            vis.sprite.position.set(0, -8 * arc - qinggongLiftY);
          } else {
            const e = (actionProgress - 0.52) / 0.48;
            const settle = 1 - e;
            vis.sprite.scale.set(
              baseScale * (1 + 0.04 * settle),
              baseScale * (1 - 0.04 * settle),
            );
            vis.sprite.position.set(0, -qinggongLiftY);
          }
        } else if (nowMs < vis.heavyStrikeUntil && vis.heavyStrikeUntil > vis.heavyStrikeStartedAt) {
          const p = Math.max(
            0,
            Math.min(1, (nowMs - vis.heavyStrikeStartedAt) / (vis.heavyStrikeUntil - vis.heavyStrikeStartedAt)),
          );
          if (p < 0.18) {
            const e = p / 0.18;
            vis.sprite.scale.set(baseScale * (1 + 0.08 * e), baseScale * (1 - 0.09 * e));
            vis.sprite.position.set(
              -vis.heavyStrikeDirX * 3 * e,
              -vis.heavyStrikeDirY * 3 * e - 4 * e - qinggongLiftY,
            );
          } else if (p < 0.42) {
            const e = (p - 0.18) / 0.24;
            const lunge = Math.sin(e * Math.PI * 0.85);
            vis.sprite.scale.set(baseScale * (1 - 0.04 * lunge), baseScale * (1 + 0.09 * lunge));
            vis.sprite.position.set(
              vis.heavyStrikeDirX * 10 * lunge,
              vis.heavyStrikeDirY * 10 * lunge - 2 * (1 - e) - qinggongLiftY,
            );
          } else {
            const e = (p - 0.42) / 0.58;
            const settle = 1 - e;
            vis.sprite.scale.set(
              baseScale * (1 - 0.02 * settle),
              baseScale * (1 + 0.03 * settle),
            );
            vis.sprite.position.set(
              vis.heavyStrikeDirX * 3 * settle,
              vis.heavyStrikeDirY * 3 * settle - qinggongLiftY,
            );
          }
        } else {
          vis.sprite.position.set(0, -qinggongLiftY);
          vis.sprite.scale.set(baseScale);
        }

        if (sheet.meta.splitWeapon) {
          const wpSheet = this.registry.getWeaponSheetSync(
            vis.weaponItemId,
            vis.sect,
            vis.faction,
          );
          if (wpSheet) {
            const wpStateSpec = wpSheet.meta.states[stateKey] ?? wpSheet.meta.states.idle;
            const wpFrameIdx =
              stateKey === 'fall'
                ? Math.min(wpStateSpec.count - 1, Math.floor(vis.animTime))
                : Math.floor(vis.animTime) % wpStateSpec.count;
            const wpCol = wpStateSpec.startCol + Math.max(0, wpFrameIdx);
            const wpTex = wpSheet.frames[dir]?.[wpCol] ?? wpSheet.frames[0]?.[0];
            if (wpTex) {
              vis.weaponSprite.visible = true;
              vis.weaponSprite.texture = wpTex;
              vis.weaponSprite.anchor.set(wpSheet.meta.anchorX, wpSheet.meta.anchorY);
              vis.weaponSprite.position.set(vis.sprite.position.x, vis.sprite.position.y);
              const wpRatio = sheet.meta.frameHeight / Math.max(1, wpSheet.meta.frameHeight);
              vis.weaponSprite.scale.set(
                vis.sprite.scale.x * wpRatio,
                vis.sprite.scale.y * wpRatio,
              );
            } else {
              vis.weaponSprite.visible = false;
            }
          } else {
            vis.weaponSprite.visible = false;
          }
        } else {
          vis.weaponSprite.visible = false;
        }
      } else {
        vis.weaponSprite.visible = false;
      }

      // Enhance glow + qinggong + rage aura (avoid redundant Graphics.clear() when no aura is active)
      const hasHeavyStrikeAura =
        nowMs < vis.heavyStrikeUntil &&
        vis.heavyStrikeUntil > vis.heavyStrikeStartedAt &&
        (nowMs - vis.heavyStrikeStartedAt) / (vis.heavyStrikeUntil - vis.heavyStrikeStartedAt) < 0.22;
      const enhance = getEnhanceVfxSpec(vis.weaponEnhance, vis.faction);
      const needsAuraDraw =
        hasHeavyStrikeAura ||
        enhance.tier >= 1 ||
        isAirborneQinggong ||
        vis.isRage ||
        vis.isMeditating;
      if (needsAuraDraw) {
        vis.auraG.clear();
        vis.hasAuraGraphics = true;
      } else if (vis.hasAuraGraphics) {
        vis.auraG.clear();
        vis.hasAuraGraphics = false;
      }
      if (hasHeavyStrikeAura) {
        const p = Math.max(
          0,
          Math.min(1, (nowMs - vis.heavyStrikeStartedAt) / (vis.heavyStrikeUntil - vis.heavyStrikeStartedAt)),
        );
        const e = p / 0.22;
        const auraColor =
          vis.faction === 'evil'
            ? 0xff5722
            : vis.faction === 'righteous'
              ? 0x7dd3fc
              : 0xf2cf82;
        const radius = 34 - 16 * e;
        vis.auraG
          .ellipse(0, 0, radius, radius * 0.46)
          .stroke({ color: auraColor, width: 2.2, alpha: 0.85 });
      }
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
      if (isAirborneQinggong) {
        const qp = resolveQinggongPalette(vis.faction);
        const qPulse = 0.72 + Math.sin(nowSec * 9) * 0.24;
        const qSpin = nowSec * 4.5;

        // Dual pulsing wind rings at feet
        vis.auraG
          .ellipse(0, 1, 26 + Math.sin(qSpin * 1.4) * 2.5, 12 + Math.sin(qSpin * 1.4) * 1.1)
          .stroke({ color: qp.main, width: 2.2, alpha: 0.78 * qPulse });
        vis.auraG
          .ellipse(0, 1, 17 + Math.cos(qSpin * 1.8) * 1.8, 8 + Math.cos(qSpin * 1.8) * 0.9)
          .stroke({ color: qp.core, width: 1.5, alpha: 0.82 * qPulse });

        // 2 graceful orbiting curved wind ribbons spiraling around the silhouette
        for (let r = 0; r < 2; r++) {
          const baseAngle = qSpin + r * Math.PI;
          for (let seg = 0; seg < 6; seg++) {
            const a0 = baseAngle + seg * 0.34;
            const a1 = a0 + 0.36;
            const y0 = -8 - seg * 6.5 - r * 4;
            const y1 = y0 - 6.5;
            const rx0 = 18 + Math.sin(nowSec * 3 + seg * 0.5) * 3;
            const rx1 = 18 + Math.sin(nowSec * 3 + (seg + 1) * 0.5) * 3;
            vis.auraG
              .moveTo(Math.cos(a0) * rx0, y0 + Math.sin(a0) * 5)
              .lineTo(Math.cos(a1) * rx1, y1 + Math.sin(a1) * 5)
              .stroke({
                color: seg >= 3 ? qp.core : qp.light,
                width: Math.max(1.1, 2.4 - seg * 0.22),
                alpha: (0.78 - seg * 0.1) * qPulse,
              });
          }
        }

        // 5 drifting snow-petal / wind-mote diamonds hovering around character
        for (let m = 0; m < 5; m++) {
          const mp = nowSec * 2.6 + (m * Math.PI * 2) / 5;
          const mx = Math.cos(mp) * (16 + (m % 2) * 8);
          const my = -((nowSec * 30 + m * 13) % 58) - 6;
          vis.auraG
            .poly([mx, my - 3.2, mx + 2.2, my, mx, my + 3.2, mx - 2.2, my])
            .fill({ color: m % 2 === 0 ? qp.core : qp.light, alpha: 0.85 * qPulse });
        }

        if (moving) {
          const fwd = worldToIsoScreen(Math.sin(vis.yaw), Math.cos(vis.yaw));
          const fl = Math.hypot(fwd.sx, fwd.sy) || 1;
          const bx = -fwd.sx / fl;
          const by = -fwd.sy / fl;
          const streamOffsets = [-24, -14, -6, 2];
          for (let s = 0; s < streamOffsets.length; s++) {
            const oy = streamOffsets[s]!;
            const len = s === 1 || s === 2 ? 36 : 24;
            vis.auraG
              .moveTo(bx * 5, oy + by * 3 - qinggongLiftY * 0.4)
              .lineTo(bx * len, oy + by * len * 0.72 - qinggongLiftY * 0.4)
              .stroke({
                color: s % 2 === 0 ? qp.core : qp.light,
                width: s === 1 || s === 2 ? 2.4 : 1.7,
                alpha: 0.72 * qPulse,
              });
          }
          if (nowMs - vis.lastQinggongTrailAt >= 75) {
            vis.lastQinggongTrailAt = nowMs;
            this.onPlayerQinggongTrail?.({
              x: vis.x,
              z: vis.z,
              yaw: vis.yaw,
              faction: vis.faction,
              terrainLiftPx: terrainLift,
              texture: vis.sprite.texture ?? null,
              scaleX: vis.sprite.scale.x,
              scaleY: vis.sprite.scale.y,
              anchorX: vis.sprite.anchor.x,
              anchorY: vis.sprite.anchor.y,
              liftY: qinggongLiftY,
            });
          }
        }
      }
      if (vis.isRage) {
        const rMain = vis.faction === 'righteous' ? 0x38bdf8 : 0xff5722;
        const rCore = vis.faction === 'righteous' ? 0xe0f2fe : 0xfde047;
        const rPulse = 0.72 + Math.sin(nowSec * 8) * 0.24;
        vis.auraG.ellipse(0, -32, 24, 34).fill({ color: rMain, alpha: 0.16 * rPulse });
        vis.auraG
          .ellipse(0, 0, 27 + Math.sin(nowSec * 7) * 2, 12.5 + Math.sin(nowSec * 7) * 1)
          .stroke({ color: rMain, width: 2.4, alpha: 0.84 * rPulse });
        vis.auraG
          .ellipse(0, 0, 19, 8.8)
          .stroke({ color: rCore, width: 1.6, alpha: 0.82 * rPulse });
        for (let w = 0; w < 4; w++) {
          const phase = nowSec * 5 + (w * Math.PI) / 2;
          const wx = Math.cos(phase) * 17;
          const wy = -((nowSec * 38 + w * 14) % 52) - 4;
          vis.auraG.circle(wx, wy, 2.2).fill({ color: rCore, alpha: 0.85 });
        }
      }
      if (vis.isMeditating) {
        vis.auraG
          .ellipse(0, 2, 28, 13)
          .stroke({ color: 0x5eead4, width: 2, alpha: 0.75 });
      }
      if (vis.isLocal && vis.returnPortalSprite) {
        vis.returnPortalSprite.visible = this.localReturnCastActive;
        if (this.localReturnCastActive) {
          const portalAnim = this.registry.getMiscAnim('gowaypoint');
          if (portalAnim && portalAnim.frames.length > 0) {
            const pIdx =
              Math.floor(nowSec * portalAnim.meta.fps) % portalAnim.frames.length;
            vis.returnPortalSprite.texture = portalAnim.frames[pIdx]!;
          }
          const portalResScale = 128 / Math.max(1, portalAnim?.meta.frameWidth ?? 128);
          vis.returnPortalSprite.scale.set((0.72 + Math.sin(nowSec * 5) * 0.04) * portalResScale);
        }
      }

      // Tiered dual-faction Low-Poly cloak rendering:
      // Prefer true 8-dir×22-frame depth-occluded baked sheets when available;
      // fall back cleanly to 10-cloak 2D cutouts + geometric cloak while loading.
      let drewCloakGraphics = false;
      vis.cloakSprite.visible = false;
      const yOff = vis.isMeditating ? 10 : 0;
      vis.cloakContainer.position.set(vis.sprite.position.x, vis.sprite.position.y);
      if (vis.cloakId && !vis.hideCloak && !vis.isDead) {
        const spriteIdx = vis.root.getChildIndex(vis.sprite);
        const cloakIdx = vis.root.getChildIndex(vis.cloakContainer);
        const cloakInFront = dir === 3 || dir === 4 || dir === 5;
        if (cloakInFront && cloakIdx < spriteIdx) {
          vis.root.setChildIndex(vis.cloakContainer, spriteIdx);
        } else if (!cloakInFront && cloakIdx > spriteIdx) {
          vis.root.setChildIndex(vis.cloakContainer, spriteIdx);
        }
        const bakedCloak = this.registry.getCloakSheetSync(vis.cloakId, vis.faction);
        if (bakedCloak) {
          const cloakStateSpec =
            bakedCloak.sheet.meta.states[stateKey] ?? bakedCloak.sheet.meta.states.idle;
          const cloakFrameIdx =
            stateKey === 'fall'
              ? Math.min(cloakStateSpec.count - 1, Math.floor(vis.animTime))
              : Math.floor(vis.animTime) % Math.max(1, cloakStateSpec.count);
          const cloakCol = cloakStateSpec.startCol + Math.max(0, cloakFrameIdx);
          const cloakTex =
            bakedCloak.sheet.frames[dir]?.[cloakCol] ?? bakedCloak.sheet.frames[0]?.[0];
          if (cloakTex) {
            vis.cloakSprite.visible = true;
            vis.cloakSprite.texture = cloakTex;
            vis.cloakSprite.anchor.set(
              bakedCloak.sheet.meta.anchorX,
              bakedCloak.sheet.meta.anchorY,
            );
            const cloakRatio = sheet
              ? sheet.meta.frameHeight / Math.max(1, bakedCloak.sheet.meta.frameHeight)
              : 1;
            vis.cloakSprite.scale.set(
              vis.sprite.scale.x * cloakRatio,
              vis.sprite.scale.y * cloakRatio,
            );
            vis.cloakSprite.skew.set(0, 0);
            vis.cloakSprite.tint =
              vis.cloakDye === 'default'
                ? 0xffffff
                : blendTintHex(
                    0xffffff,
                    (CLOAK_DYE_PALETTE[vis.cloakDye] ?? CLOAK_DYE_PALETTE.default).hex,
                    0.58,
                  );
            if (bakedCloak.isLegendary) {
              vis.cloakG.clear();
              drewCloakGraphics = true;
              drawLegendaryCloakAura(vis.cloakG, vis.faction, vis.cloakDye, nowSec, -28 + yOff);
            }
          }
        } else {
          vis.cloakSprite.anchor.set(0.5, 0.16);

          const cloakAsset = this.registry.getCloakTexture(vis.cloakId, vis.faction);
          if (cloakAsset) {
            const { texture, tier, isLegendary } = cloakAsset;
            const targetH = isLegendary
              ? 48
              : (TARGET_CLOAK_HEIGHT_BY_TIER[tier] ?? 35);
            const baseScale = targetH / Math.max(1, texture.height * 0.72);
            const swaySkew =
              Math.sin(nowSec * (moving ? 9.5 : 2.6)) * (moving ? 0.08 : 0.035);
            const hemSquash = moving ? 1 - Math.abs(Math.sin(nowSec * 9.5)) * 0.06 : 1;
            const shoulderY = (isLegendary ? -49 : -48) + yOff;

            vis.cloakSprite.visible = true;
            vis.cloakSprite.texture = texture;

            const baseTint =
              vis.cloakDye === 'default'
                ? 0xffffff
                : blendTintHex(
                    0xffffff,
                    (CLOAK_DYE_PALETTE[vis.cloakDye] ?? CLOAK_DYE_PALETTE.default).hex,
                    0.58,
                  );
            const isFrontLining = dir === 0 || dir === 1 || dir === 7;
            vis.cloakSprite.tint = isFrontLining ? scaleTintHex(baseTint, 0.86) : baseTint;

            if (dir === 3 || dir === 4 || dir === 5) {
              const xShift = dir === 3 ? 3 : dir === 5 ? -3 : 0;
              const widthFactor = dir === 4 ? 0.96 : 0.88;
              const dirSkewX = dir === 3 ? 0.09 : dir === 5 ? -0.09 : 0;
              const dirSkewY = dir === 3 ? 0.04 : dir === 5 ? -0.04 : 0;
              vis.cloakContainer.position.set(
                vis.sprite.position.x + xShift,
                vis.sprite.position.y + shoulderY,
              );
              vis.cloakSprite.scale.set(
                baseScale * widthFactor,
                baseScale * hemSquash,
              );
              vis.cloakSprite.skew.set(dirSkewX + swaySkew, dirSkewY);
            } else if (dir === 2 || dir === 6) {
              const trail = dir === 2 ? 1 : -1;
              vis.cloakContainer.position.set(
                vis.sprite.position.x + trail * 5,
                vis.sprite.position.y + shoulderY + 1,
              );
              vis.cloakSprite.scale.set(
                baseScale * 0.62,
                baseScale * 0.96 * hemSquash,
              );
              vis.cloakSprite.skew.set(
                trail * (0.28 + (moving ? 0.14 : 0)) + swaySkew * 0.5,
                trail * 0.05,
              );
            } else {
              const xShift = dir === 1 ? 3 : dir === 7 ? -3 : 0;
              const dirSkewX = dir === 1 ? 0.08 : dir === 7 ? -0.08 : 0;
              vis.cloakContainer.position.set(
                vis.sprite.position.x + xShift,
                vis.sprite.position.y + shoulderY + 1,
              );
              vis.cloakSprite.scale.set(
                baseScale * 1.06,
                baseScale * 0.95 * hemSquash,
              );
              vis.cloakSprite.skew.set(dirSkewX + swaySkew * 0.65, 0);
            }

            if (isLegendary) {
              vis.cloakG.clear();
              drewCloakGraphics = true;
              drawLegendaryCloakAura(vis.cloakG, vis.faction, vis.cloakDye, nowSec, targetH * 0.48);
            }
          } else {
            vis.cloakG.clear();
            drewCloakGraphics = true;
            drawIsoCloak(
              vis.cloakG,
              dir,
              vis.cloakDye,
              vis.faction,
              nowSec,
              moving,
              yOff,
            );
          }
        }
      }
      if (drewCloakGraphics) {
        vis.hasCloakGraphics = true;
      } else if (vis.hasCloakGraphics) {
        vis.cloakG.clear();
        vis.hasCloakGraphics = false;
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
        m.yaw = Math.atan2(dx, dz);
        if (!m.animSheet) {
          // Auto-flip static 2D monster sprite horizontally based on isometric screen travel direction
          const screenDx = dx - dz;
          if (Math.abs(screenDx) > 0.02) {
            const absScaleX = Math.abs(m.bodyContainer.scale.x) || 1;
            m.bodyContainer.scale.x = screenDx < 0 ? -absScaleX : absScaleX;
          }
        }
      } else {
        m.x = m.targetX;
        m.z = m.targetZ;
      }

      const scr = worldToIsoScreen(m.x, m.z);
      const isDead = m.state === 'dead' || m.hp <= 0;
      if (
        viewBounds &&
        (scr.sx + 220 < viewBounds.minX ||
          scr.sx - 220 > viewBounds.maxX ||
          scr.sy + 220 < viewBounds.minY ||
          scr.sy - 220 > viewBounds.maxY)
      ) {
        if (isDead && !m.despawnPuffPlayed && m.deadSince !== null && nowMs - m.deadSince >= MONSTER_DEATH_HOLD_MS) {
          m.despawnPuffPlayed = true;
        }
        m.root.visible = false;
        continue;
      }

      const terrainLift = Math.max(
        computeBridgeArchLiftPx(m.x, m.z, this.bridges, 94),
        computeHillMoundLiftPx(m.x, m.z, this.hills),
      );
      m.root.position.set(scr.sx, scr.sy - terrainLift);
      const nextMonsterZ = Math.round(scr.sy);
      if (m.root.zIndex !== nextMonsterZ) {
        m.root.zIndex = nextMonsterZ;
      }

      const lifecycle = computeMonsterLifecycleVisual({
        isDead,
        deadSince: m.deadSince,
        despawnPuffPlayed: m.despawnPuffPlayed,
        spawnedAt: m.spawnedAt,
        nowMs,
      });
      if (lifecycle.shouldTriggerDespawnPuff) {
        m.despawnPuffPlayed = true;
        this.onMonsterDespawnPuff?.(m.x, m.z, m.scale, m.isBoss);
      }
      if (!isDead && m.spawnedAt !== null && nowMs - m.spawnedAt >= MONSTER_RESPAWN_FADE_MS) {
        m.spawnedAt = null;
      }
      m.root.visible = lifecycle.visible;
      if (!lifecycle.visible) {
        continue;
      }
      m.hpBg.visible = lifecycle.showOverheadUi;
      m.hpFill.visible = lifecycle.showOverheadUi;
      m.nameText.visible = lifecycle.showOverheadUi;
      if (m.bossRing) {
        m.bossRing.visible = !isDead;
      }
      m.root.alpha = lifecycle.rootAlpha;

      const flipSign = !m.animSheet && m.bodyContainer.scale.x < 0 ? -1 : 1;
      if (m.animSheet && m.animSprite) {
        const animState: MonsterAnimStateKey = isDead
          ? 'death'
          : nowMs < m.lungeUntil
            ? 'attack'
            : moving
              ? 'run'
              : 'idle';
        if (animState !== m.lastAnimState) {
          m.animTime = 0;
          m.lastAnimState = animState;
        }
        const stateSpec = m.animSheet.meta.states[animState] ?? m.animSheet.meta.states.idle;
        m.animTime += dt * stateSpec.fps;
        const frameIdx =
          animState === 'death' || animState === 'attack'
            ? Math.min(stateSpec.count - 1, Math.floor(m.animTime))
            : Math.floor(m.animTime) % stateSpec.count;
        const col = stateSpec.startCol + Math.max(0, frameIdx);
        const dir8 = worldYawToIsoDir(m.yaw);
        const row = resolveMonsterDirectionRow(dir8, m.animSheet.meta.rows);
        const tex = m.animSheet.frames[row]?.[col] ?? m.animSheet.frames[0]?.[0];
        if (tex && m.animSprite.texture !== tex) {
          m.animSprite.texture = tex;
        }

        m.bodyContainer.rotation = 0;
        m.bodyContainer.position.y = 0;
        if (isDead) {
          m.bodyContainer.position.x = 0;
          m.bodyContainer.scale.set(lifecycle.scaleMul, lifecycle.scaleMul);
          m.bodyContainer.tint = 0xffffff;
        } else if (nowMs < m.heavyHitUntil) {
          const remainRatio = Math.max(0, Math.min(1, (m.heavyHitUntil - nowMs) / 240));
          const squashY = 0.84 + 0.16 * (1 - remainRatio);
          m.bodyContainer.scale.set(lifecycle.scaleMul, squashY * lifecycle.scaleMul);
          m.bodyContainer.position.x = Math.sin(nowMs * 0.09) * 3.5 * remainRatio;
          m.bodyContainer.tint = 0xfff3c4;
        } else {
          m.bodyContainer.scale.set(lifecycle.scaleMul, lifecycle.scaleMul);
          m.bodyContainer.position.x = 0;
          m.bodyContainer.tint = nowMs < m.hitFlashUntil ? 0xffaaaa : 0xffffff;
        }
      } else if (isDead) {
        const tipT =
          m.deadSince !== null && m.deadSince > 0
            ? Math.min(1, Math.max(0, (nowMs - m.deadSince) / 320))
            : 1;
        m.bodyContainer.rotation = Math.PI * 0.45 * tipT;
        m.bodyContainer.position.x = 0;
        m.bodyContainer.scale.set(flipSign * lifecycle.scaleMul, lifecycle.scaleMul);
      } else {
        m.bodyContainer.rotation = 0;
        const bounce = moving
          ? Math.abs(Math.sin(nowSec * 11)) * 6
          : Math.sin(nowSec * 3.2 + m.x) * 1.6;
        const lungeY = nowMs < m.lungeUntil ? -6 : 0;
        m.bodyContainer.position.y = -bounce + lungeY;
        if (nowMs < m.heavyHitUntil) {
          const remainRatio = Math.max(0, Math.min(1, (m.heavyHitUntil - nowMs) / 240));
          const squashY = 0.84 + 0.16 * (1 - remainRatio);
          m.bodyContainer.scale.set(flipSign * lifecycle.scaleMul, squashY * lifecycle.scaleMul);
          m.bodyContainer.position.x = Math.sin(nowMs * 0.09) * 3.5 * remainRatio;
          m.bodyContainer.tint = 0xfff3c4;
        } else {
          m.bodyContainer.scale.set(flipSign * lifecycle.scaleMul, lifecycle.scaleMul);
          m.bodyContainer.position.x = 0;
          m.bodyContainer.tint = nowMs < m.hitFlashUntil ? 0xffaaaa : 0xffffff;
        }
      }
    }

    // Gentle breathing animation & animated quest indicators on NPCs (frustum-culled)
    for (const npc of this.npcs.values()) {
      const nx = npc.root.position.x;
      const ny = npc.root.position.y;
      if (
        viewBounds &&
        (nx + 240 < viewBounds.minX ||
          nx - 240 > viewBounds.maxX ||
          ny + 240 < viewBounds.minY ||
          ny - 240 > viewBounds.maxY)
      ) {
        npc.root.visible = false;
        continue;
      }
      npc.root.visible = true;
      npc.body.scale.y = 1 + Math.sin(nowSec * 2.4 + npc.x * 0.2) * 0.015;
      if (npc.questIndicator && npc.questSprite.visible) {
        const qAnim = this.registry.getMiscAnim(npc.questIndicator);
        if (qAnim && qAnim.frames.length > 0) {
          const qIdx =
            Math.floor((nowSec + npc.x * 0.07) * qAnim.meta.fps) % qAnim.frames.length;
          const qTex = qAnim.frames[qIdx]!;
          if (npc.questSprite.texture !== qTex) {
            npc.questSprite.texture = qTex;
          }
        }
        npc.questSprite.position.y = -96 + Math.sin(nowSec * 3.6 + npc.x) * 2.5;
      }
    }

    // Gentle float on loots (frustum-culled)
    for (const l of this.loots.values()) {
      const lx = l.root.position.x;
      const ly = l.root.position.y;
      if (
        viewBounds &&
        (lx + 160 < viewBounds.minX ||
          lx - 160 > viewBounds.maxX ||
          ly + 160 < viewBounds.minY ||
          ly - 160 > viewBounds.maxY)
      ) {
        l.root.visible = false;
        continue;
      }
      l.root.visible = true;
      l.glowG.alpha = 0.65 + Math.sin(nowSec * 4.5 + l.x) * 0.25;
      l.iconContainer.position.y =
        l.baseIconY + Math.sin(nowSec * 3.8 + l.x * 1.3 + l.z) * 2.4;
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
