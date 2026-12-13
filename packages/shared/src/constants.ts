import type { CloakDye, Faction, ItemRarity, MapId, SectId } from './types.js';

export const GAME_TITLE = '墨雪江湖';
export const GAME_SUBTITLE = 'InkSnow';

export const MAX_LEVEL = 100;
export const MAX_ENHANCE_LEVEL = 15;
export const MAX_CHARACTERS_PER_ACCOUNT = 4;
export const MAX_INVENTORY_SLOTS = 60;
export const MAX_PARTY_SIZE = 6;
export const PARTY_EXP_RADIUS = 80;
export const PK_COOLDOWN_MS = 600_000;
export const LOOT_PROTECT_MS = 30_000;
export const LOOT_EXPIRE_MS = 90_000;
export const BOSS_CHEST_MIN_DAMAGE_PCT = 0.03;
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

export const ASSET_PATHS = {
  characters: {
    blade: './assets/models/characters/blade.glb',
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
  blade: '重刀侠客',
  sword: '轻剑客',
  spear: '长枪将',
  medic: '妙手医',
  bow: '神机弓',
  blade2: '影刃客',
};

export const ALL_SECT_IDS: SectId[] = [
  'blade',
  'sword',
  'spear',
  'medic',
  'bow',
  'blade2',
];

export const CLOAK_DYE_LABELS: Record<CloakDye, string> = {
  default: '素雪本色',
  qingyun_blue: '晴雪苍穹蓝',
  chixiao_red: '赤霄墨焰红',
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
