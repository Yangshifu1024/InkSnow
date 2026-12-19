import type { Faction } from '@inksnow/shared';

const DUAL_FACTION_BLADE_ICON_IDS = new Set([
  'blade_wp_lv10',
  'blade_wp_lv20',
  'blade_wp_lv30',
  'blade_wp_lv40',
  'blade_wp_lv50',
  'blade_wp_lv60',
  'blade_wp_lv70',
  'blade_wp_lv80',
  'blade_wp_lv90',
  'blade_wp_lv100',
]);

const EXT_STARTER_WEAPON_RE = /^(sword|spear|medic|bow|twinblade)_wp_lv(?:1|3|5|7|9)$/;
const EXT_TIERED_WEAPON_RE = /^(sword|spear|medic|bow|twinblade)_wp_lv(\d+)$/;

const WEAPON_LEVEL_TO_TIER: Record<number, number> = {
  10: 1,
  20: 2,
  30: 2,
  40: 3,
  50: 3,
  60: 4,
  70: 4,
  80: 5,
  90: 5,
  100: 5,
};

const CLOAK_TIER_BY_ID: Record<string, number> = {
  cloak_lv10: 1,
  cloak_lv20: 2,
  cloak_lv40: 3,
  cloak_lv60: 4,
  cloak_lv80: 5,
  cloak_lv100: 6,
};

const POTION_ICON_IDS = new Set([
  'hp_potion_small',
  'hp_potion_mid',
  'hp_potion_large',
  'hp_potion_xlarge',
  'hp_potion_supreme',
  'mp_potion_small',
  'mp_potion_mid',
  'mp_potion_large',
  'mp_potion_xlarge',
  'mp_potion_supreme',
  'hp_pool_1m',
  'hp_pool_10m',
  'mp_pool_1m',
  'mp_pool_10m',
]);

/**
 * 物品静态 Low-Poly 高清图标映射（支持按正邪阵营自动切换六大门派兵器与双盟披风图标）
 */
export function getItemIconUrl(
  itemId: string | null | undefined,
  faction?: Faction | null,
): string | null {
  if (!itemId) return null;
  if (itemId === 'wood_blade') {
    return '/assets/iso/icons/weapons/wood_blade.png';
  }
  if (POTION_ICON_IDS.has(itemId)) {
    return `/assets/iso/icons/potions/${itemId}.png`;
  }
  const suffix = faction === 'evil' ? 'evil' : 'righteous';
  if (DUAL_FACTION_BLADE_ICON_IDS.has(itemId)) {
    return `/assets/iso/icons/weapons/${itemId}_${suffix}.png`;
  }
  const starterMatch = EXT_STARTER_WEAPON_RE.exec(itemId);
  if (starterMatch) {
    return `/assets/iso/icons/weapons/${starterMatch[1]}_wp_t0.png`;
  }
  const tieredMatch = EXT_TIERED_WEAPON_RE.exec(itemId);
  if (tieredMatch) {
    const lv = Number(tieredMatch[2]);
    const tier = WEAPON_LEVEL_TO_TIER[lv];
    if (tier) {
      return `/assets/iso/icons/weapons/${tieredMatch[1]}_wp_t${tier}_${suffix}.png`;
    }
  }
  const cloakTier = CLOAK_TIER_BY_ID[itemId];
  if (cloakTier) {
    return `/assets/iso/icons/cloaks/cloak_t${cloakTier}_${suffix}.png`;
  }
  return null;
}
