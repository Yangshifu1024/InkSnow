import type {
  CloakDye,
  Faction,
  Gender,
  ItemRarity,
  MapId,
  PlayerTitleDef,
  SectId,
} from './types.js';

export const GAME_TITLE = '墨雪江湖';
export const GAME_SUBTITLE = 'InkSnow';

export const MAX_LEVEL = 100;
export const MAX_ENHANCE_LEVEL = 15;
export const MAX_CHARACTERS_PER_ACCOUNT = 6;
export const MAX_INVENTORY_SLOTS = 60;
export const MAX_PARTY_SIZE = 6;
export const PARTY_EXP_RADIUS = 80;
export const PK_COOLDOWN_MS = 600_000;
export const RECALL_SKILL_CAST_MS = 5_000;
export const RECALL_SKILL_COOLDOWN_MS = 60_000;
export const OUT_OF_COMBAT_DELAY_MS = 10_000;
export const LOOT_PROTECT_MS = 30_000;
export const LOOT_EXPIRE_MS = 90_000;
export const BOSS_CHEST_MIN_DAMAGE_PCT = 0.03;
export const ZERO_REWARD_LEVEL_DELTA = 5;
export const UNDERLEVEL_SUPPRESSION_START_DELTA = 4;
export const UNDERLEVEL_SEVERE_DELTA = 6;
export const PVP_DAMAGE_MULT = 0.45;
export const PVP_SHIELD_HEAL_MULT = 0.6;

export const DEFAULT_MAP_ID: MapId = 'starter_village';

export const SERVER_SIM_HZ = 20;
export const SERVER_SIM_MS = 1000 / SERVER_SIM_HZ;
export const SERVER_PATCH_HZ = 15;
export const SERVER_PATCH_MS = Math.round(1000 / SERVER_PATCH_HZ);
export const AOI_GRID_CELL_SIZE = 40;
export const AOI_RADIUS = 120;

export const BASE_MOVE_SPEED = 8.5;

export const STALL_MAX_SLOTS = 12;
export const STALL_TAX_RATE = 0.03;
export const STALL_MIN_PRICE = 1;
export const STALL_MAX_PRICE = 999_999_999;
export const STALL_TITLE_MAX_LEN = 20;

export const GUILD_CREATE_GOLD_COST = 500;
export const GUILD_MAX_MEMBERS = 50;
export const GUILD_CHECKIN_GOLD_REWARD = 150;
export const GUILD_CHECKIN_CONTRIB = 50;
export const GUILD_RANK_LABELS: Record<'leader' | 'vice' | 'elder' | 'member', string> = {
  leader: '帮主',
  vice: '副帮主',
  elder: '堂主',
  member: '帮众',
};

export const MAIL_EXPIRE_MS = 30 * 24 * 60 * 60 * 1000;
export const LEADERBOARD_CACHE_TTL_MS = 60_000;

export const PLAYER_TITLE_CATALOG: PlayerTitleDef[] = [
  { id: 'starter', title: '初入青墨', requirement: '初踏江湖即可佩戴' },
  { id: 'tier1', title: '一转 · 淬脉入宗', requirement: '完成 Lv.10 一转分宗' },
  { id: 'tier2', title: '二转 · 踏雪凌风', requirement: '完成 Lv.20 二转轻功' },
  { id: 'tier3', title: '三转 · 横扫八方', requirement: '完成 Lv.40 三转群攻' },
  { id: 'tier4', title: '四转 · 御风破虚', requirement: '完成 Lv.60 四转轻功升阶' },
  { id: 'tier5', title: '五转 · 墨雪大宗师', requirement: '完成 Lv.80 五转终极绝学' },
  { id: 'paragon', title: '无极雪境破界者', requirement: '达到 Lv.100 · 巅峰 1+' },
  { id: 'enh7', title: '百炼流光侠客', requirement: '任意神兵强化至 +7' },
  { id: 'enh10', title: '千锤神芒宗匠', requirement: '任意神兵强化至 +10' },
  { id: 'enh15', title: '十五星无双绝世', requirement: '任意神兵强化至 +15' },
  { id: 'righteous', title: '青云正盟护法', requirement: '加入「青云正盟」' },
  { id: 'evil', title: '赤霄豪盟豪杰', requirement: '加入「赤霄豪盟」' },
];

export const ASSET_PATHS = {
  characters: {
    blade: './assets/models/characters/blade_male_t0.glb',
  },
  anims: {
    blade: {
      slash01: './assets/anims/humanoid/blade/slash_01.json',
      slash02: './assets/anims/humanoid/blade/slash_02.json',
      slash03: './assets/anims/humanoid/blade/slash_03.json',
    },
  },
} as const;

export const FACTION_LABELS: Record<Faction, string> = {
  none: '无门无派',
  righteous: '青云正盟',
  evil: '赤霄豪盟',
};

export const SECT_LABELS: Record<SectId, string> = {
  blade: '断雪门',
  sword: '流云阁',
  spear: '破阵营',
  medic: '杏林谷',
  bow: '追星楼',
  twinblade: '听风堂',
};

export const ALL_SECT_IDS: SectId[] = [
  'blade',
  'sword',
  'spear',
  'medic',
  'bow',
  'twinblade',
];

export const ALL_GENDERS: Gender[] = ['male', 'female'];

export const GENDER_LABELS: Record<Gender, string> = {
  male: '少侠',
  female: '女侠',
};

export interface CloakDyeSpec {
  id: CloakDye;
  label: string;
  hex: string;
  emissiveHex: string;
  faction: 'any' | 'righteous' | 'evil';
}

export const CLOAK_DYE_PALETTE: Record<CloakDye, CloakDyeSpec> = {
  default: {
    id: 'default',
    label: '素雪本色',
    hex: '#dce6f0',
    emissiveHex: '#94a3b8',
    faction: 'any',
  },
  qingyun_blue: {
    id: 'qingyun_blue',
    label: '晴雪苍穹蓝',
    hex: '#38bdf8',
    emissiveHex: '#0284c7',
    faction: 'righteous',
  },
  qingyun_crane_blue: {
    id: 'qingyun_crane_blue',
    label: '鹤羽青云蓝',
    hex: '#60a5fa',
    emissiveHex: '#2563eb',
    faction: 'righteous',
  },
  qingyun_emerald: {
    id: 'qingyun_emerald',
    label: '翠松晴岚青',
    hex: '#34d399',
    emissiveHex: '#059669',
    faction: 'righteous',
  },
  qingyun_silver_snow: {
    id: 'qingyun_silver_snow',
    label: '飞瀑银雪白',
    hex: '#e2e8f0',
    emissiveHex: '#bae6fd',
    faction: 'righteous',
  },
  qingyun_starlight: {
    id: 'qingyun_starlight',
    label: '太虚雪莲辉',
    hex: '#93c5fd',
    emissiveHex: '#38bdf8',
    faction: 'righteous',
  },
  chixiao_red: {
    id: 'chixiao_red',
    label: '赤霄墨焰红',
    hex: '#ef4444',
    emissiveHex: '#dc2626',
    faction: 'evil',
  },
  chixiao_amber_gold: {
    id: 'chixiao_amber_gold',
    label: '烈焰暗金纹',
    hex: '#f59e0b',
    emissiveHex: '#d97706',
    faction: 'evil',
  },
  chixiao_bronze_flame: {
    id: 'chixiao_bronze_flame',
    label: '熔炉赤铜红',
    hex: '#ea580c',
    emissiveHex: '#c2410c',
    faction: 'evil',
  },
  chixiao_violet_flame: {
    id: 'chixiao_violet_flame',
    label: '修罗紫焰金',
    hex: '#c084fc',
    emissiveHex: '#9333ea',
    faction: 'evil',
  },
  chixiao_sovereign: {
    id: 'chixiao_sovereign',
    label: '九霄墨焰至尊',
    hex: '#fb7185',
    emissiveHex: '#e11d48',
    faction: 'evil',
  },
};

export const ALL_CLOAK_DYES: CloakDye[] = Object.keys(CLOAK_DYE_PALETTE) as CloakDye[];

export const CLOAK_DYE_LABELS: Record<CloakDye, string> = {
  default: CLOAK_DYE_PALETTE.default.label,
  qingyun_blue: CLOAK_DYE_PALETTE.qingyun_blue.label,
  qingyun_crane_blue: CLOAK_DYE_PALETTE.qingyun_crane_blue.label,
  qingyun_emerald: CLOAK_DYE_PALETTE.qingyun_emerald.label,
  qingyun_silver_snow: CLOAK_DYE_PALETTE.qingyun_silver_snow.label,
  qingyun_starlight: CLOAK_DYE_PALETTE.qingyun_starlight.label,
  chixiao_red: CLOAK_DYE_PALETTE.chixiao_red.label,
  chixiao_amber_gold: CLOAK_DYE_PALETTE.chixiao_amber_gold.label,
  chixiao_bronze_flame: CLOAK_DYE_PALETTE.chixiao_bronze_flame.label,
  chixiao_violet_flame: CLOAK_DYE_PALETTE.chixiao_violet_flame.label,
  chixiao_sovereign: CLOAK_DYE_PALETTE.chixiao_sovereign.label,
};

export const RARITY_LABELS: Record<ItemRarity, string> = {
  common: '普通',
  uncommon: '精良',
  rare: '稀有',
  epic: '史诗',
  legendary: '绝世',
};

export const RARITY_COLORS: Record<ItemRarity, string> = {
  common: '#e0e0e0',
  uncommon: '#69f0ae',
  rare: '#4fc3f7',
  epic: '#ffd54f',
  legendary: '#ff6e40',
};
