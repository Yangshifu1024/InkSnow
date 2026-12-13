import type { MapConfig, MapId } from './types.js';

export const GAME_TITLE = '墨雪江湖';
export const GAME_SUBTITLE = 'InkSnow';

export const MAX_LEVEL = 100;
export const MAX_ENHANCE_LEVEL = 15;
export const MAX_CHARACTERS_PER_ACCOUNT = 4;
export const DEFAULT_MAP_ID: MapId = 'starter_village';

export const SERVER_SIM_HZ = 20;
export const SERVER_SIM_MS = 1000 / SERVER_SIM_HZ;
export const SERVER_PATCH_HZ = 15;
export const SERVER_PATCH_MS = Math.round(1000 / SERVER_PATCH_HZ);
export const AOI_GRID_CELL_SIZE = 40;
export const AOI_RADIUS = 120;

export const BASE_MOVE_SPEED = 8.5;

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

export const WORLD_MAPS: Record<MapId, MapConfig> = {
  starter_village: {
    id: 'starter_village',
    name: '青墨镇 · 映雪原',
    subtitle: '新手村与江湖中枢',
    recommendedLevelMin: 1,
    recommendedLevelMax: 10,
    halfExtent: 320,
    safeZone: { x: 0, z: 0, radius: 110 },
    spawnPoint: { x: 0, z: 12 },
    allMonstersPassive: true,
    pkAllowed: false,
  },
  taoxi_road: {
    id: 'taoxi_road',
    name: '桃溪古道 · 青峰寨',
    subtitle: '十里桃林官道与青峰山寨',
    recommendedLevelMin: 11,
    recommendedLevelMax: 20,
    halfExtent: 240,
    safeZone: { x: 0, z: 0, radius: 32 },
    spawnPoint: { x: 0, z: 4 },
    allMonstersPassive: false,
    pkAllowed: true,
  },
};

export const FACTION_LABELS = {
  none: '无门无派',
  righteous: '青云正盟',
  evil: '赤霄豪盟',
} as const;

export const SECT_LABELS = {
  blade: '重刀侠客',
} as const;
