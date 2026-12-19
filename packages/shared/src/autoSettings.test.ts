import { describe, expect, it } from 'vitest';
import {
  createDefaultAutoSettings,
  formatAutoSettingsSummary,
  hasAnyAutoDisposeRule,
  isAutoLootItemAllowed,
  parsePersistedAutoSettings,
  resolveAutoPotionItemId,
  sanitizeAutoSettingsPatch,
} from './autoSettings.js';
import type { AutoSettings } from './types.js';

describe('autoSettings helpers', () => {
  it('returns expected safe default auto settings', () => {
    const def = createDefaultAutoSettings();
    expect(def.autoHunt).toBe(false);
    expect(def.autoPotionHpPct).toBe(50);
    expect(def.autoPotionMpPct).toBe(50);
    expect(def.autoBuyHpPotion).toBe(false);
    expect(def.autoBuyMpPotion).toBe(false);
    expect(def.autoBuyHpTier).toBe('auto');
    expect(def.autoBuyMpTier).toBe('auto');
    expect(def.autoBuyHpMinQty).toBe(5);
    expect(def.autoBuyHpTargetQty).toBe(30);
    expect(def.autoEquipPolicy).toEqual({
      common: 'keep',
      uncommon: 'keep',
      rare: 'keep',
    });
    expect(def.autoProcessOtherSectOnly).toBe(false);
    expect(def.autoSellJunk).toBe(false);
    expect(def.autoLootEnabled).toBe(true);
    expect(def.autoLootMinRarity).toBe('all');
    expect(def.autoHuntRadius).toBe(35);
    expect(def.autoUseSkills).toBe(true);
    expect(def.autoSkillMinMpPct).toBe(20);
    expect(def.autoOutOfSupplyAction).toBe('stop');
  });

  it('clamps numeric ranges, rejects invalid enums/radius, and merges autoEquipPolicy per rarity', () => {
    const base = createDefaultAutoSettings();
    const patched = sanitizeAutoSettingsPatch(base, {
      autoPotionHpPct: 120,
      autoPotionMpPct: -15,
      autoBuyHpMinQty: 40,
      autoBuyHpTargetQty: 12,
      autoBuyMpMinQty: 0,
      autoBuyMpTargetQty: 250,
      autoBuyHpTier: 'invalid_tier' as unknown as AutoSettings['autoBuyHpTier'],
      autoLootMinRarity: 'legendary' as unknown as AutoSettings['autoLootMinRarity'],
      autoHuntRadius: 99 as unknown as AutoSettings['autoHuntRadius'],
      autoSkillMinMpPct: 95,
      autoOutOfSupplyAction: 'logout' as unknown as AutoSettings['autoOutOfSupplyAction'],
      autoEquipPolicy: {
        common: 'sell',
        uncommon: 'salvage',
        rare: 'destroy' as unknown as AutoSettings['autoEquipPolicy']['rare'],
      },
    });

    expect(patched.autoPotionHpPct).toBe(90);
    expect(patched.autoPotionMpPct).toBe(0);
    expect(patched.autoBuyHpMinQty).toBe(40);
    // targetQty is bumped to at least minQty
    expect(patched.autoBuyHpTargetQty).toBe(40);
    expect(patched.autoBuyMpMinQty).toBe(1);
    expect(patched.autoBuyMpTargetQty).toBe(99);
    expect(patched.autoBuyHpTier).toBe('auto');
    expect(patched.autoLootMinRarity).toBe('all');
    expect(patched.autoHuntRadius).toBe(35);
    expect(patched.autoSkillMinMpPct).toBe(80);
    expect(patched.autoOutOfSupplyAction).toBe('stop');
    expect(patched.autoEquipPolicy).toEqual({
      common: 'sell',
      uncommon: 'salvage',
      rare: 'keep',
    });

    const validRadius = sanitizeAutoSettingsPatch(patched, { autoHuntRadius: 50 });
    expect(validRadius.autoHuntRadius).toBe(50);
  });

  it('parses persisted JSON, handles malformed JSON, and always forces autoHunt=false', () => {
    const raw = JSON.stringify({
      autoHunt: true,
      autoBuyHpPotion: true,
      autoBuyHpTier: 'large',
      autoSellJunk: true,
      autoHuntRadius: 20,
      autoOutOfSupplyAction: 'recall',
      autoEquipPolicy: { common: 'salvage', uncommon: 'keep', rare: 'sell' },
    });
    const parsed = parsePersistedAutoSettings(raw);
    expect(parsed.autoHunt).toBe(false);
    expect(parsed.autoBuyHpPotion).toBe(true);
    expect(parsed.autoBuyHpTier).toBe('large');
    expect(parsed.autoSellJunk).toBe(true);
    expect(parsed.autoHuntRadius).toBe(20);
    expect(parsed.autoOutOfSupplyAction).toBe('recall');
    expect(parsed.autoEquipPolicy).toEqual({
      common: 'salvage',
      uncommon: 'keep',
      rare: 'sell',
    });

    expect(parsePersistedAutoSettings('{broken-json')).toEqual(createDefaultAutoSettings());
    expect(parsePersistedAutoSettings(null)).toEqual(createDefaultAutoSettings());
  });

  it('resolves potion tier ids across levels and explicit tier overrides', () => {
    expect(resolveAutoPotionItemId('hp', 'auto', 1)).toBe('hp_potion_small');
    expect(resolveAutoPotionItemId('hp', 'auto', 6)).toBe('hp_potion_mid');
    expect(resolveAutoPotionItemId('hp', 'auto', 35)).toBe('hp_potion_large');
    expect(resolveAutoPotionItemId('hp', 'auto', 60)).toBe('hp_potion_xlarge');
    expect(resolveAutoPotionItemId('hp', 'auto', 80)).toBe('hp_potion_supreme');
    expect(resolveAutoPotionItemId('mp', 'auto', 100)).toBe('mp_potion_supreme');

    for (const tier of ['small', 'mid', 'large', 'xlarge', 'supreme'] as const) {
      expect(resolveAutoPotionItemId('hp', tier, 1)).toBe(`hp_potion_${tier}`);
      expect(resolveAutoPotionItemId('mp', tier, 100)).toBe(`mp_potion_${tier}`);
    }
  });

  it('filters auto-loot by rarity for equipment while always allowing quest items, potions, and materials', () => {
    const base = createDefaultAutoSettings();
    const disabled = { ...base, autoLootEnabled: false };
    expect(isAutoLootItemAllowed('wood_blade', 'legendary', disabled)).toBe(false);

    const questItems = new Set(['bandit_waistband']);
    const rareOnly = { ...base, autoLootMinRarity: 'rare' as const };
    expect(isAutoLootItemAllowed('wood_blade', 'common', rareOnly)).toBe(false);
    expect(isAutoLootItemAllowed('blade_wp_lv10', 'uncommon', rareOnly)).toBe(false);
    expect(isAutoLootItemAllowed('blade_wp_lv20', 'rare', rareOnly)).toBe(true);
    expect(isAutoLootItemAllowed('blade_wp_lv60', 'epic', rareOnly)).toBe(true);
    // Non-equipment and quest items always pass
    expect(isAutoLootItemAllowed('bandit_waistband', 'common', rareOnly, questItems)).toBe(true);
    expect(isAutoLootItemAllowed('toad_leg', 'common', rareOnly)).toBe(true);
    expect(isAutoLootItemAllowed('hp_potion_small', 'common', rareOnly)).toBe(true);

    const uncommonPlus = { ...base, autoLootMinRarity: 'uncommon' as const };
    expect(isAutoLootItemAllowed('wood_blade', 'common', uncommonPlus)).toBe(false);
    expect(isAutoLootItemAllowed('blade_wp_lv10', 'uncommon', uncommonPlus)).toBe(true);
  });

  it('detects active dispose rules and formats readable summary', () => {
    const base = createDefaultAutoSettings();
    expect(hasAnyAutoDisposeRule(base)).toBe(false);
    expect(formatAutoSettingsSummary(base)).toBe('补血50% · 回蓝50% · 范围35m');

    const customized: AutoSettings = {
      ...base,
      autoBuyHpPotion: true,
      autoSellJunk: true,
      autoHuntRadius: 50,
      autoEquipPolicy: { common: 'salvage', uncommon: 'keep', rare: 'keep' },
    };
    expect(hasAnyAutoDisposeRule(customized)).toBe(true);
    expect(formatAutoSettingsSummary(customized)).toBe(
      '补血50% · 回蓝50% · 自动买药 · 自动分解 · 自动卖出 · 范围50m',
    );
  });
});
