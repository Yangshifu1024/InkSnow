import { ITEM_TEMPLATES } from './constants/items.js';
import type {
  AutoEquipAction,
  AutoLootMinRarity,
  AutoOutOfSupplyAction,
  AutoPotionTierChoice,
  AutoSettings,
  ItemRarity,
} from './types.js';

export const AUTO_POTION_TIER_ORDER: ReadonlyArray<Exclude<AutoPotionTierChoice, 'auto'>> = [
  'small',
  'mid',
  'large',
  'xlarge',
  'supreme',
];

export const HP_POTION_IDS: ReadonlyArray<string> = [
  'hp_potion_supreme',
  'hp_potion_xlarge',
  'hp_potion_large',
  'hp_potion_mid',
  'hp_potion_small',
];

export const MP_POTION_IDS: ReadonlyArray<string> = [
  'mp_potion_supreme',
  'mp_potion_xlarge',
  'mp_potion_large',
  'mp_potion_mid',
  'mp_potion_small',
];

const EQUIP_ACTION_SET = new Set<AutoEquipAction>(['keep', 'salvage', 'sell']);
const LOOT_RARITY_SET = new Set<AutoLootMinRarity>(['all', 'uncommon', 'rare']);
const OUT_OF_SUPPLY_SET = new Set<AutoOutOfSupplyAction>(['stop', 'recall', 'none']);
const POTION_TIER_SET = new Set<AutoPotionTierChoice>([
  'auto',
  'small',
  'mid',
  'large',
  'xlarge',
  'supreme',
]);
const EQUIP_CATEGORY_SET = new Set([
  'weapon',
  'armor',
  'gloves',
  'boots',
  'accessory',
  'cloak',
]);

export function createDefaultAutoSettings(): AutoSettings {
  return {
    autoPotionHpPct: 50,
    autoPotionMpPct: 50,
    autoHunt: false,
    autoBuyHpPotion: false,
    autoBuyHpTier: 'auto',
    autoBuyHpMinQty: 5,
    autoBuyHpTargetQty: 30,
    autoBuyMpPotion: false,
    autoBuyMpTier: 'auto',
    autoBuyMpMinQty: 5,
    autoBuyMpTargetQty: 30,
    autoEquipPolicy: {
      common: 'keep',
      uncommon: 'keep',
      rare: 'keep',
    },
    autoProcessOtherSectOnly: false,
    autoSellJunk: false,
    autoLootEnabled: true,
    autoLootMinRarity: 'all',
    autoHuntRadius: 35,
    autoUseSkills: true,
    autoSkillMinMpPct: 20,
    autoOutOfSupplyAction: 'stop',
  };
}

function clampInt(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(value)));
}

export function sanitizeAutoSettingsPatch(
  current: AutoSettings,
  patch: Partial<AutoSettings> | null | undefined,
): AutoSettings {
  const next: AutoSettings = {
    ...current,
    autoEquipPolicy: { ...current.autoEquipPolicy },
  };
  if (!patch || typeof patch !== 'object') return next;

  if (typeof patch.autoPotionHpPct === 'number') {
    next.autoPotionHpPct = clampInt(patch.autoPotionHpPct, 0, 90, next.autoPotionHpPct);
  }
  if (typeof patch.autoPotionMpPct === 'number') {
    next.autoPotionMpPct = clampInt(patch.autoPotionMpPct, 0, 90, next.autoPotionMpPct);
  }
  if (typeof patch.autoBuyHpPotion === 'boolean') {
    next.autoBuyHpPotion = patch.autoBuyHpPotion;
  }
  if (patch.autoBuyHpTier && POTION_TIER_SET.has(patch.autoBuyHpTier)) {
    next.autoBuyHpTier = patch.autoBuyHpTier;
  }
  if (typeof patch.autoBuyHpMinQty === 'number') {
    next.autoBuyHpMinQty = clampInt(patch.autoBuyHpMinQty, 1, 50, next.autoBuyHpMinQty);
  }
  if (typeof patch.autoBuyHpTargetQty === 'number') {
    next.autoBuyHpTargetQty = clampInt(patch.autoBuyHpTargetQty, 10, 99, next.autoBuyHpTargetQty);
  }
  if (next.autoBuyHpTargetQty < next.autoBuyHpMinQty) {
    next.autoBuyHpTargetQty = Math.min(99, Math.max(10, next.autoBuyHpMinQty));
  }

  if (typeof patch.autoBuyMpPotion === 'boolean') {
    next.autoBuyMpPotion = patch.autoBuyMpPotion;
  }
  if (patch.autoBuyMpTier && POTION_TIER_SET.has(patch.autoBuyMpTier)) {
    next.autoBuyMpTier = patch.autoBuyMpTier;
  }
  if (typeof patch.autoBuyMpMinQty === 'number') {
    next.autoBuyMpMinQty = clampInt(patch.autoBuyMpMinQty, 1, 50, next.autoBuyMpMinQty);
  }
  if (typeof patch.autoBuyMpTargetQty === 'number') {
    next.autoBuyMpTargetQty = clampInt(patch.autoBuyMpTargetQty, 10, 99, next.autoBuyMpTargetQty);
  }
  if (next.autoBuyMpTargetQty < next.autoBuyMpMinQty) {
    next.autoBuyMpTargetQty = Math.min(99, Math.max(10, next.autoBuyMpMinQty));
  }

  if (patch.autoEquipPolicy && typeof patch.autoEquipPolicy === 'object') {
    const p = patch.autoEquipPolicy;
    if (p.common && EQUIP_ACTION_SET.has(p.common)) {
      next.autoEquipPolicy.common = p.common;
    }
    if (p.uncommon && EQUIP_ACTION_SET.has(p.uncommon)) {
      next.autoEquipPolicy.uncommon = p.uncommon;
    }
    if (p.rare && EQUIP_ACTION_SET.has(p.rare)) {
      next.autoEquipPolicy.rare = p.rare;
    }
  }
  if (typeof patch.autoProcessOtherSectOnly === 'boolean') {
    next.autoProcessOtherSectOnly = patch.autoProcessOtherSectOnly;
  }
  if (typeof patch.autoSellJunk === 'boolean') {
    next.autoSellJunk = patch.autoSellJunk;
  }

  if (typeof patch.autoLootEnabled === 'boolean') {
    next.autoLootEnabled = patch.autoLootEnabled;
  }
  if (patch.autoLootMinRarity && LOOT_RARITY_SET.has(patch.autoLootMinRarity)) {
    next.autoLootMinRarity = patch.autoLootMinRarity;
  }

  if (patch.autoHuntRadius === 20 || patch.autoHuntRadius === 35 || patch.autoHuntRadius === 50) {
    next.autoHuntRadius = patch.autoHuntRadius;
  }
  if (typeof patch.autoUseSkills === 'boolean') {
    next.autoUseSkills = patch.autoUseSkills;
  }
  if (typeof patch.autoSkillMinMpPct === 'number') {
    next.autoSkillMinMpPct = clampInt(patch.autoSkillMinMpPct, 0, 80, next.autoSkillMinMpPct);
  }
  if (patch.autoOutOfSupplyAction && OUT_OF_SUPPLY_SET.has(patch.autoOutOfSupplyAction)) {
    next.autoOutOfSupplyAction = patch.autoOutOfSupplyAction;
  }

  return next;
}

export function parsePersistedAutoSettings(raw: string | null | undefined): AutoSettings {
  const defaults = createDefaultAutoSettings();
  if (!raw || typeof raw !== 'string') return defaults;
  try {
    const parsed = JSON.parse(raw) as Partial<AutoSettings>;
    const merged = sanitizeAutoSettingsPatch(defaults, parsed);
    merged.autoHunt = false;
    return merged;
  } catch {
    return defaults;
  }
}

export function resolveAutoPotionItemId(
  kind: 'hp' | 'mp',
  tier: AutoPotionTierChoice,
  level: number,
): string {
  const resolved: Exclude<AutoPotionTierChoice, 'auto'> =
    tier !== 'auto'
      ? tier
      : level >= 80
        ? 'supreme'
        : level >= 60
          ? 'xlarge'
          : level >= 35
            ? 'large'
            : level >= 6
              ? 'mid'
              : 'small';
  return `${kind}_potion_${resolved}`;
}

const RARITY_RANK: Record<ItemRarity, number> = {
  common: 0,
  uncommon: 1,
  rare: 2,
  epic: 3,
  legendary: 4,
};

export function isEquipmentCategory(category: string): boolean {
  return EQUIP_CATEGORY_SET.has(category);
}

/**
 * 挂机自动拾取过滤：
 * - 进行中任务收集物、消耗品、强化材料与宝石始终允许拾取；
 * - 装备类按 autoLootMinRarity（全部 / 优秀及以上 / 精良及以上）过滤。
 */
export function isAutoLootItemAllowed(
  itemId: string,
  rarity: ItemRarity,
  settings: AutoSettings,
  activeCollectItemIds?: ReadonlySet<string>,
): boolean {
  if (!settings.autoLootEnabled) return false;
  if (activeCollectItemIds?.has(itemId)) return true;
  if (settings.autoLootMinRarity === 'all') return true;
  const tpl = ITEM_TEMPLATES[itemId];
  if (!tpl) return true;
  if (!EQUIP_CATEGORY_SET.has(tpl.category)) {
    return true;
  }
  const minRank = settings.autoLootMinRarity === 'rare' ? RARITY_RANK.rare : RARITY_RANK.uncommon;
  return RARITY_RANK[rarity] >= minRank;
}

export function hasAnyAutoDisposeRule(settings: AutoSettings): boolean {
  return (
    settings.autoSellJunk ||
    settings.autoEquipPolicy.common !== 'keep' ||
    settings.autoEquipPolicy.uncommon !== 'keep' ||
    settings.autoEquipPolicy.rare !== 'keep'
  );
}

export function formatAutoSettingsSummary(settings: AutoSettings): string {
  const parts: string[] = [`补血${settings.autoPotionHpPct}%`, `回蓝${settings.autoPotionMpPct}%`];
  if (settings.autoBuyHpPotion || settings.autoBuyMpPotion) {
    parts.push('自动买药');
  }
  const hasSalvage =
    settings.autoEquipPolicy.common === 'salvage' ||
    settings.autoEquipPolicy.uncommon === 'salvage' ||
    settings.autoEquipPolicy.rare === 'salvage';
  const hasSell =
    settings.autoSellJunk ||
    settings.autoEquipPolicy.common === 'sell' ||
    settings.autoEquipPolicy.uncommon === 'sell' ||
    settings.autoEquipPolicy.rare === 'sell';
  if (hasSalvage) parts.push('自动分解');
  if (hasSell) parts.push('自动卖出');
  parts.push(`范围${settings.autoHuntRadius}m`);
  return parts.join(' · ');
}
