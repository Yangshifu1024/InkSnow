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
const TIERED_ARMOR_RE = /^(blade|sword|spear|medic|bow|twinblade)_ar_lv(\d+)$/;
const TIERED_GLOVES_OR_BOOTS_RE = /^(heavy|light|robe)_(gl|bt)_lv(\d+)$/;

const GEAR_LEVEL_TO_TIER: Record<number, number> = {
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

const MATERIAL_ICON_IDS = new Set([
  'toad_leg',
  'cat_pelt',
  'fox_tail',
  'boar_tusk',
  'wolf_fang',
  'bull_horn',
  'enhance_stone',
  'enhance_fragment',
  'reroll_stone',
  'refined_iron',
  'cold_crystal',
  'protect_charm_mid',
  'protect_charm_high',
  'luck_charm_small',
  'luck_charm_mid',
  'luck_charm_large',
  'transfer_token_3',
  'transfer_token_4',
  'transfer_token_5',
  'bandit_waistband',
  'leopard_pelt',
  'chieftain_token',
  'boss_chest_10',
  'boss_chest_20',
]);

const EQUIPMENT_ICON_IDS = new Set([
  'leather_gloves',
  'iron_gloves',
  'wind_boots',
  'straw_boots',
  'jade_pendant',
  'acc_lv10',
  'acc_lv20',
  'acc_lv40',
  'acc_lv60',
  'acc_lv80',
  'acc_lv100',
]);

const ARMOR_ICON_IDS = new Set([
  'cloth_robe',
  'sword_ar_lv1',
  'spear_ar_lv1',
  'medic_ar_lv1',
  'bow_ar_lv1',
  'twinblade_ar_lv1',
  'blue_armor',
  'sword_ar_lv4',
  'spear_ar_lv4',
  'medic_ar_lv4',
  'bow_ar_lv4',
  'twinblade_ar_lv4',
  'iron_armor',
  'sword_ar_lv7',
  'spear_ar_lv7',
  'medic_ar_lv7',
  'bow_ar_lv7',
  'twinblade_ar_lv7',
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
  if (MATERIAL_ICON_IDS.has(itemId)) {
    return `/assets/iso/icons/materials/${itemId}.png`;
  }
  if (EQUIPMENT_ICON_IDS.has(itemId)) {
    return `/assets/iso/icons/equipment/${itemId}.png`;
  }
  if (ARMOR_ICON_IDS.has(itemId)) {
    return `/assets/iso/icons/armors/${itemId}.png`;
  }
  const tieredArmorMatch = TIERED_ARMOR_RE.exec(itemId);
  if (tieredArmorMatch) {
    const tier = GEAR_LEVEL_TO_TIER[Number(tieredArmorMatch[2])];
    if (tier) {
      return `/assets/iso/icons/armors/${tieredArmorMatch[1]}_ar_t${tier}.png`;
    }
  }
  const tieredGbMatch = TIERED_GLOVES_OR_BOOTS_RE.exec(itemId);
  if (tieredGbMatch) {
    const tier = GEAR_LEVEL_TO_TIER[Number(tieredGbMatch[3])];
    if (tier) {
      return `/assets/iso/icons/equipment/${tieredGbMatch[1]}_${tieredGbMatch[2]}_t${tier}.png`;
    }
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
    const tier = GEAR_LEVEL_TO_TIER[lv];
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
