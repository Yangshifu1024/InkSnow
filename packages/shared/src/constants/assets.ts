import type { Faction, Gender, SectId } from '../types.js';
import { ITEM_TEMPLATES } from './items.js';

export interface BoneMountTransform {
  boneName: string;
  position: [number, number, number];
  rotation: [number, number, number];
  scale: number;
}

export interface SectMountCalibration {
  weapon: BoneMountTransform;
  offhandWeapon?: BoneMountTransform;
  cloak: BoneMountTransform;
}

export interface EntityAssetManifest {
  characters: Partial<Record<SectId, string>>;
  npcs: Record<string, string>;
  monsters: Record<string, string>;
}

/**
 * 基于已验证的 Tripo/Mixamo 78 骨人形骨架标定的六大门派兵器与披风挂点。
 * - 重刀/轻剑/长枪/妙手医：右手 R_Hand 单持
 * - 神机弓：左手 L_Hand 持弓
 * - 影刃客：右手 R_Hand + 左手 L_Hand 双持短刃
 */
export const HUMANOID_MOUNT_CALIBRATION: Record<SectId, SectMountCalibration> = {
  blade: {
    weapon: {
      boneName: 'R_Hand',
      position: [0, 0.04, 0.02],
      rotation: [Math.PI / 2, 0, 0],
      scale: 1.0,
    },
    cloak: {
      boneName: 'Spine02',
      position: [0, 0.06, -0.14],
      rotation: [0, 0, 0],
      scale: 1.0,
    },
  },
  sword: {
    weapon: {
      boneName: 'R_Hand',
      position: [0, 0.04, 0.02],
      rotation: [Math.PI / 2, 0, 0],
      scale: 1.0,
    },
    cloak: {
      boneName: 'Spine02',
      position: [0, 0.06, -0.14],
      rotation: [0, 0, 0],
      scale: 1.0,
    },
  },
  spear: {
    weapon: {
      boneName: 'R_Hand',
      position: [0, 0.03, -0.12],
      rotation: [Math.PI / 2, 0, 0],
      scale: 1.0,
    },
    cloak: {
      boneName: 'Spine02',
      position: [0, 0.06, -0.14],
      rotation: [0, 0, 0],
      scale: 1.0,
    },
  },
  medic: {
    weapon: {
      boneName: 'R_Hand',
      position: [0, 0.04, 0.02],
      rotation: [Math.PI / 2, 0, Math.PI * 0.15],
      scale: 0.92,
    },
    cloak: {
      boneName: 'Spine02',
      position: [0, 0.06, -0.14],
      rotation: [0, 0, 0],
      scale: 1.0,
    },
  },
  bow: {
    weapon: {
      boneName: 'L_Hand',
      position: [0, 0.03, 0.02],
      rotation: [Math.PI / 2, 0, Math.PI / 2],
      scale: 1.0,
    },
    cloak: {
      boneName: 'Spine02',
      position: [0, 0.06, -0.14],
      rotation: [0, 0, 0],
      scale: 1.0,
    },
  },
  twinblade: {
    weapon: {
      boneName: 'R_Hand',
      position: [0, 0.04, 0.02],
      rotation: [Math.PI / 2, 0, 0],
      scale: 0.88,
    },
    offhandWeapon: {
      boneName: 'L_Hand',
      position: [0, 0.04, 0.02],
      rotation: [Math.PI / 2, Math.PI, 0],
      scale: 0.88,
    },
    cloak: {
      boneName: 'Spine02',
      position: [0, 0.06, -0.14],
      rotation: [0, 0, 0],
      scale: 1.0,
    },
  },
};

/**
 * 已入库的主角整模 GLB 清单（Key = <sect>_<gender>_t0 或 <sect>_<gender>_t<1..5>_<righteous|evil>）。
 * 未入库的模型自动走 5 级降级链回退至已验证素体，绝不发 404 请求。
 */
export const CHARACTER_ASSET_MANIFEST: Record<string, string> = {
  blade_male_t0: './assets/models/characters/blade_male_t0.glb',
  blade_male_t1_righteous: './assets/models/characters/blade_male_t1_righteous.glb',
  blade_male_t1_evil: './assets/models/characters/blade_male_t1_evil.glb',
  blade_male_t2_righteous: './assets/models/characters/blade_male_t2_righteous.glb',
  blade_male_t2_evil: './assets/models/characters/blade_male_t2_evil.glb',
  blade_male_t3_righteous: './assets/models/characters/blade_male_t3_righteous.glb',
  blade_male_t3_evil: './assets/models/characters/blade_male_t3_evil.glb',
  blade_male_t4_righteous: './assets/models/characters/blade_male_t4_righteous.glb',
  blade_male_t4_evil: './assets/models/characters/blade_male_t4_evil.glb',
  blade_male_t5_righteous: './assets/models/characters/blade_male_t5_righteous.glb',
  blade_male_t5_evil: './assets/models/characters/blade_male_t5_evil.glb',
  blade_female_t0: './assets/models/characters/blade_female_t0.glb',
  blade_female_t1_righteous: './assets/models/characters/blade_female_t1_righteous.glb',
  blade_female_t1_evil: './assets/models/characters/blade_female_t1_evil.glb',
  blade_female_t2_righteous: './assets/models/characters/blade_female_t2_righteous.glb',
  blade_female_t2_evil: './assets/models/characters/blade_female_t2_evil.glb',
  blade_female_t3_righteous: './assets/models/characters/blade_female_t3_righteous.glb',
  blade_female_t3_evil: './assets/models/characters/blade_female_t3_evil.glb',
  blade_female_t4_righteous: './assets/models/characters/blade_female_t4_righteous.glb',
  blade_female_t4_evil: './assets/models/characters/blade_female_t4_evil.glb',
  blade_female_t5_righteous: './assets/models/characters/blade_female_t5_righteous.glb',
  blade_female_t5_evil: './assets/models/characters/blade_female_t5_evil.glb',
};

/**
 * 外部兵器/披风可选 GLB 运行时注册表：仅登记实际存在于 public/assets/ 下的成品，
 * 支持登记具体 itemId（如 wood_blade）或通用阶位键（如 blade_wp_t1 / cloak_t1）。
 */
export const OPTIONAL_ASSET_MANIFEST: {
  weapons: Record<string, string>;
  cloaks: Record<string, string>;
} = {
  weapons: {
    blade_wp_lv1: './assets/models/weapons/blade/blade_wp_lv1.glb',
    blade_wp_lv10_righteous: './assets/models/weapons/blade/blade_wp_lv10_righteous.glb',
    blade_wp_lv10_evil: './assets/models/weapons/blade/blade_wp_lv10_evil.glb',
    blade_wp_lv20_righteous: './assets/models/weapons/blade/blade_wp_lv20_righteous.glb',
    blade_wp_lv20_evil: './assets/models/weapons/blade/blade_wp_lv20_evil.glb',
    blade_wp_lv30_righteous: './assets/models/weapons/blade/blade_wp_lv30_righteous.glb',
    blade_wp_lv30_evil: './assets/models/weapons/blade/blade_wp_lv30_evil.glb',
    blade_wp_lv40_righteous: './assets/models/weapons/blade/blade_wp_lv40_righteous.glb',
    blade_wp_lv40_evil: './assets/models/weapons/blade/blade_wp_lv40_evil.glb',
    blade_wp_lv50_righteous: './assets/models/weapons/blade/blade_wp_lv50_righteous.glb',
    blade_wp_lv50_evil: './assets/models/weapons/blade/blade_wp_lv50_evil.glb',
    blade_wp_lv60_righteous: './assets/models/weapons/blade/blade_wp_lv60_righteous.glb',
    blade_wp_lv60_evil: './assets/models/weapons/blade/blade_wp_lv60_evil.glb',
    blade_wp_lv70_righteous: './assets/models/weapons/blade/blade_wp_lv70_righteous.glb',
    blade_wp_lv70_evil: './assets/models/weapons/blade/blade_wp_lv70_evil.glb',
    blade_wp_lv80_righteous: './assets/models/weapons/blade/blade_wp_lv80_righteous.glb',
    blade_wp_lv80_evil: './assets/models/weapons/blade/blade_wp_lv80_evil.glb',
    blade_wp_lv90_righteous: './assets/models/weapons/blade/blade_wp_lv90_righteous.glb',
    blade_wp_lv90_evil: './assets/models/weapons/blade/blade_wp_lv90_evil.glb',
    blade_wp_lv100_righteous: './assets/models/weapons/blade/blade_wp_lv100_righteous.glb',
    blade_wp_lv100_evil: './assets/models/weapons/blade/blade_wp_lv100_evil.glb',
  },
  cloaks: {},
};

/**
 * 外部多门派角色、NPC 与怪物可选 GLB 运行时注册表：
 * 未登记条目自动降级使用程序化 3D 轮廓或已加载的 blade.glb 骨架，杜绝多余 404 请求。
 */
export const ENTITY_ASSET_MANIFEST: EntityAssetManifest = {
  characters: {},
  npcs: {},
  monsters: {},
};

/**
 * 青墨镇 21 项场景 3D 资产标准键（对应 docs/starter-village-level-design.md 第四节）。
 */
export type StarterVillageSceneAssetKey =
  | 'sv_moxue_hall'
  | 'sv_bailian_forge'
  | 'sv_jubao_shop'
  | 'sv_chunfeng_inn'
  | 'sv_jinxiu_dye'
  | 'sv_yizhan_pavilion'
  | 'sv_town_gate'
  | 'sv_wood_bridge'
  | 'sv_forge_furnace'
  | 'sv_market_stall'
  | 'sv_dye_rack'
  | 'sv_gaze_pavilion'
  | 'prop_peach_tree'
  | 'prop_pine_tree'
  | 'prop_maple_tree'
  | 'prop_oak_tree'
  | 'prop_reed_cluster'
  | 'prop_boulder_set'
  | 'prop_stone_lantern'
  | 'prop_faction_banner'
  | 'prop_waterwheel';

/**
 * 场景建筑与环境 Props 历史 GLB 注册表：
 * 2D 等距客户端（轨道一）建筑已切换为纯 2D 精灵（apps/client/public/assets/iso/buildings/），
 * 不再挂载建筑 .glb，此处保持空表以避免 404 请求（保留接口兼容自定义覆写）。
 */
export const SCENE_ASSET_MANIFEST: Record<string, string> = {};

export function resolveSceneAssetUrl(
  assetKey: string,
  manifestOverride?: Record<string, string>,
): string | null {
  const manifest = manifestOverride ?? SCENE_ASSET_MANIFEST;
  return manifest[assetKey] ?? null;
}

export type SharedBaseAnimName =
  | 'idle'
  | 'walk'
  | 'run'
  | 'sit'
  | 'fall'
  | 'dance_male'
  | 'dance_female';
export type BladeSlashAnimName = 'slash_01' | 'slash_02' | 'slash_03';

/**
 * 全门派共享人形基础动作外部 JSON 注册表（anims/humanoid/shared/*.json）。
 * 登记条目将优先覆盖角色 GLB 内置动画，未登记条目自动回退 GLB 内置且不产生 404。
 */
export const SHARED_ANIM_MANIFEST: Partial<Record<SharedBaseAnimName, string>> = {
  idle: './assets/anims/humanoid/shared/idle.json',
  walk: './assets/anims/humanoid/shared/walk.json',
  run: './assets/anims/humanoid/shared/run.json',
  sit: './assets/anims/humanoid/shared/sit.json',
  fall: './assets/anims/humanoid/shared/fall.json',
  dance_male: './assets/anims/humanoid/shared/dance_male.json',
  dance_female: './assets/anims/humanoid/shared/dance_female.json',
};

/**
 * 门派专属战斗动作外部 JSON 注册表（anims/humanoid/<sect>/*.json）。
 * 仅登记已入库文件，杜绝启动时无意义 404 请求。
 */
export const SECT_SLASH_ANIM_MANIFEST: Partial<
  Record<SectId, Partial<Record<BladeSlashAnimName, string>>>
> = {
  blade: {
    slash_01: './assets/anims/humanoid/blade/slash_01.json',
    slash_02: './assets/anims/humanoid/blade/slash_02.json',
    slash_03: './assets/anims/humanoid/blade/slash_03.json',
  },
};

export function buildCharacterModelKey(
  sect: SectId,
  gender: Gender,
  jobTier: number,
  faction: Faction,
): string {
  const safeTier = Math.max(0, Math.min(5, Math.floor(jobTier || 0)));
  if (safeTier >= 1 && (faction === 'righteous' || faction === 'evil')) {
    return `${sect}_${gender}_t${safeTier}_${faction}`;
  }
  return `${sect}_${gender}_t0`;
}

export interface ResolvedCharacterModel {
  key: string;
  requestedKey: string;
  url: string;
  isFallback: boolean;
}

export function resolveCharacterModelUrl(params: {
  sect: SectId;
  gender?: Gender;
  jobTier: number;
  faction: Faction;
  overrideKey?: string | null;
  manifest?: Record<string, string>;
}): ResolvedCharacterModel {
  const manifest = params.manifest ?? CHARACTER_ASSET_MANIFEST;
  const gender: Gender = params.gender === 'female' ? 'female' : 'male';
  const otherGender: Gender = gender === 'male' ? 'female' : 'male';
  const safeTier = Math.max(0, Math.min(5, Math.floor(params.jobTier || 0)));
  const requestedKey =
    params.overrideKey ||
    buildCharacterModelKey(params.sect, gender, safeTier, params.faction);

  const candidates: string[] = [];
  if (params.overrideKey) {
    candidates.push(params.overrideKey);
  }
  if (safeTier >= 1 && (params.faction === 'righteous' || params.faction === 'evil')) {
    for (let t = safeTier; t >= 1; t--) {
      candidates.push(`${params.sect}_${gender}_t${t}_${params.faction}`);
    }
  }
  candidates.push(`${params.sect}_${gender}_t0`);
  candidates.push(`${params.sect}_${otherGender}_t0`);
  candidates.push('blade_male_t0');

  for (const key of candidates) {
    const url = manifest[key];
    if (url) {
      return {
        key,
        requestedKey,
        url,
        isFallback: key !== requestedKey,
      };
    }
  }

  return {
    key: 'blade_male_t0',
    requestedKey,
    url: CHARACTER_ASSET_MANIFEST.blade_male_t0,
    isFallback: requestedKey !== 'blade_male_t0',
  };
}

export type WeaponVisualTier = 0 | 1 | 2 | 3 | 4 | 5;
export type CloakVisualTier = 1 | 2 | 3 | 4 | 5 | 6;

export interface ResolvedWeaponVisual {
  tier: WeaponVisualTier;
  modelKey: string;
  url: string | null;
  tintHex: string;
  metallicBoost: number;
}

function weaponTintByLevel(levelReq: number): string {
  if (levelReq >= 100) return '#ffffff';
  if (levelReq >= 90) return '#fde68a';
  if (levelReq >= 80) return '#fcd34d';
  if (levelReq >= 70) return '#c7d2fe';
  if (levelReq >= 60) return '#99f6e4';
  if (levelReq >= 50) return '#e0e7ff';
  if (levelReq >= 40) return '#fed7aa';
  if (levelReq >= 30) return '#a7f3d0';
  if (levelReq >= 20) return '#cbd5e1';
  if (levelReq >= 9) return '#bae6fd';
  if (levelReq >= 7) return '#fecaca';
  if (levelReq >= 5) return '#e2e8f0';
  if (levelReq >= 3) return '#cbd5e1';
  return '#f5e6d3';
}

export function resolveWeaponVisual(
  itemId: string,
  sect: SectId,
  manifestOverride?: Record<string, string>,
  faction?: Faction,
): ResolvedWeaponVisual {
  const tpl = ITEM_TEMPLATES[itemId];
  const levelReq = tpl?.levelReq ?? 1;
  const effectiveSect = tpl?.sectReq ?? sect;
  let tier: WeaponVisualTier = 0;
  if (levelReq >= 80) tier = 5;
  else if (levelReq >= 60) tier = 4;
  else if (levelReq >= 40) tier = 3;
  else if (levelReq >= 20) tier = 2;
  else if (levelReq >= 10) tier = 1;

  const lvBaseKey = `${effectiveSect}_wp_lv1`;
  const lvTierBaseKey =
    levelReq >= 10 ? `${effectiveSect}_wp_lv${Math.min(100, Math.max(10, Math.floor(levelReq / 10) * 10))}` : lvBaseKey;
  const perLevelFactionKey =
    levelReq >= 10 && (faction === 'righteous' || faction === 'evil')
      ? `${lvTierBaseKey}_${faction}`
      : null;

  const baseKey = `${effectiveSect}_wp_t${tier}`;
  const factionKey =
    tier >= 1 && (faction === 'righteous' || faction === 'evil')
      ? `${baseKey}_${faction}`
      : null;
  const manifest = manifestOverride ?? OPTIONAL_ASSET_MANIFEST.weapons;

  let modelKey = factionKey ?? baseKey;
  let url: string | null = null;
  if (perLevelFactionKey && manifest[perLevelFactionKey]) {
    modelKey = perLevelFactionKey;
    url = manifest[perLevelFactionKey];
  } else if (levelReq >= 10 && manifest[`${lvTierBaseKey}_righteous`]) {
    modelKey = `${lvTierBaseKey}_righteous`;
    url = manifest[modelKey];
  } else if (itemId && manifest[itemId]) {
    modelKey = itemId;
    url = manifest[itemId];
  } else if (tier === 0 && manifest[lvBaseKey]) {
    modelKey = lvBaseKey;
    url = manifest[lvBaseKey];
  } else if (factionKey && manifest[factionKey]) {
    modelKey = factionKey;
    url = manifest[factionKey];
  } else if (manifest[baseKey]) {
    modelKey = baseKey;
    url = manifest[baseKey];
  } else if (tier >= 1 && manifest[`${baseKey}_righteous`]) {
    modelKey = `${baseKey}_righteous`;
    url = manifest[modelKey];
  } else if (tier === 0) {
    if (manifest[`${effectiveSect}_wp_t1`]) {
      url = manifest[`${effectiveSect}_wp_t1`];
    } else if (manifest[`${effectiveSect}_wp_t1_righteous`]) {
      url = manifest[`${effectiveSect}_wp_t1_righteous`];
    } else if (manifest[`${effectiveSect}_wp_lv10_righteous`]) {
      url = manifest[`${effectiveSect}_wp_lv10_righteous`];
    }
  }

  return {
    tier,
    modelKey,
    url,
    tintHex: weaponTintByLevel(levelReq),
    metallicBoost: tier === 0 ? 0 : Number((0.05 + (tier - 1) * 0.08).toFixed(2)),
  };
}

export interface ResolvedCloakVisual {
  tier: CloakVisualTier;
  modelKey: string;
  url: string | null;
}

export function resolveCloakVisual(
  cloakId: string,
  faction: Faction = 'righteous',
  manifestOverride?: Record<string, string>,
): ResolvedCloakVisual {
  const factionKey = faction === 'evil' ? 'evil' : 'righteous';
  if (!cloakId) {
    return { tier: 1, modelKey: `cloak_t1_${factionKey}`, url: null };
  }
  const levelReq = ITEM_TEMPLATES[cloakId]?.levelReq ?? 10;
  let tier: CloakVisualTier = 1;
  if (levelReq >= 100) tier = 6;
  else if (levelReq >= 80) tier = 5;
  else if (levelReq >= 60) tier = 4;
  else if (levelReq >= 40) tier = 3;
  else if (levelReq >= 20) tier = 2;

  const modelKey = `cloak_t${tier}_${factionKey}`;
  const manifest = manifestOverride ?? OPTIONAL_ASSET_MANIFEST.cloaks;
  const url =
    manifest[cloakId] ??
    manifest[modelKey] ??
    manifest[`cloak_t${tier}_righteous`] ??
    manifest[`cloak_t${tier}`] ??
    null;
  return { tier, modelKey, url };
}

export interface EnhanceVfxSpec {
  tier: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
  label: string;
  primaryHex: string;
  secondaryHex: string;
  emissiveIntensity: number;
  slashTrail: boolean;
  auraRing: 'none' | 'single' | 'double';
  particles: boolean;
  rainbowCycle: boolean;
}

export const ENHANCE_VFX_TIERS: readonly EnhanceVfxSpec[] = [
  {
    tier: 0,
    label: '未淬锋',
    primaryHex: '#262d38',
    secondaryHex: '#262d38',
    emissiveIntensity: 0,
    slashTrail: false,
    auraRing: 'none',
    particles: false,
    rainbowCycle: false,
  },
  {
    tier: 1,
    label: '寒微白芒',
    primaryHex: '#dce8f5',
    secondaryHex: '#ffffff',
    emissiveIntensity: 0.45,
    slashTrail: false,
    auraRing: 'none',
    particles: false,
    rainbowCycle: false,
  },
  {
    tier: 2,
    label: '晴雪蓝光',
    primaryHex: '#52c7ff',
    secondaryHex: '#bae6fd',
    emissiveIntensity: 0.72,
    slashTrail: true,
    auraRing: 'single',
    particles: false,
    rainbowCycle: false,
  },
  {
    tier: 3,
    label: '朝阳金辉',
    primaryHex: '#fbbf24',
    secondaryHex: '#fef08a',
    emissiveIntensity: 0.96,
    slashTrail: true,
    auraRing: 'single',
    particles: false,
    rainbowCycle: false,
  },
  {
    tier: 4,
    label: '墨焰炽红',
    primaryHex: '#f9412f',
    secondaryHex: '#fdba74',
    emissiveIntensity: 1.2,
    slashTrail: true,
    auraRing: 'single',
    particles: false,
    rainbowCycle: false,
  },
  {
    tier: 5,
    label: '金红紫电双色流韵',
    primaryHex: '#f59e0b',
    secondaryHex: '#a855f7',
    emissiveIntensity: 1.45,
    slashTrail: true,
    auraRing: 'double',
    particles: false,
    rainbowCycle: false,
  },
  {
    tier: 6,
    label: '双盟觉醒神芒',
    primaryHex: '#7dd3fc',
    secondaryHex: '#e0f2fe',
    emissiveIntensity: 1.72,
    slashTrail: true,
    auraRing: 'double',
    particles: true,
    rainbowCycle: false,
  },
  {
    tier: 7,
    label: '无极七彩幻光 · 日月星辉',
    primaryHex: '#38bdf8',
    secondaryHex: '#fde047',
    emissiveIntensity: 2.0,
    slashTrail: true,
    auraRing: 'double',
    particles: true,
    rainbowCycle: true,
  },
];

export function getEnhanceVfxSpec(enhanceLevel: number, faction: Faction = 'none'): EnhanceVfxSpec {
  const lv = Math.max(0, Math.floor(enhanceLevel || 0));
  if (lv >= 13) return ENHANCE_VFX_TIERS[7];
  if (lv >= 11) {
    if (faction === 'evil') {
      return {
        ...ENHANCE_VFX_TIERS[6],
        primaryHex: '#f43f5e',
        secondaryHex: '#fbbf24',
      };
    }
    return ENHANCE_VFX_TIERS[6];
  }
  if (lv >= 10) return ENHANCE_VFX_TIERS[5];
  if (lv >= 8) return ENHANCE_VFX_TIERS[4];
  if (lv >= 6) return ENHANCE_VFX_TIERS[3];
  if (lv >= 4) return ENHANCE_VFX_TIERS[2];
  if (lv >= 1) return ENHANCE_VFX_TIERS[1];
  return ENHANCE_VFX_TIERS[0];
}
