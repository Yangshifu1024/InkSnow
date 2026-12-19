import { describe, expect, it } from 'vitest';
import { ITEM_TEMPLATES, SECT_LABELS, type ItemInstance } from '@inksnow/shared';
import {
  buildEquipmentComparison,
  compareEquipmentToEquipped,
  getEquipmentSectLabel,
  getItemUnusableReason,
  getUnusableSectReason,
  isEquipmentUsableBySect,
  resolveInventoryTooltipTarget,
  scoreEquipmentItem,
} from './inventoryHelpers.js';

function makeItem(overrides: Partial<ItemInstance> & { itemId: string }): ItemInstance {
  const tpl = ITEM_TEMPLATES[overrides.itemId];
  return {
    uid: `uid_${overrides.itemId}`,
    slotType: tpl?.category ?? 'weapon',
    equippedSlot: null,
    quantity: 1,
    rarity: 'common',
    enhanceLevel: 0,
    blessing: 0,
    affixes: [],
    legendaryAffixId: null,
    lockedRerollIndex: null,
    ...overrides,
  };
}

describe('inventoryHelpers', () => {
  it('detects sect- and armor-class-restricted equipment accurately', () => {
    // 重刀专属武器
    const bladeWp = ITEM_TEMPLATES.blade_wp_lv10!;
    expect(isEquipmentUsableBySect(bladeWp, 'blade')).toBe(true);
    expect(getUnusableSectReason(bladeWp, 'blade')).toBeNull();
    expect(isEquipmentUsableBySect(bladeWp, 'sword')).toBe(false);
    expect(getUnusableSectReason(bladeWp, 'sword')).toContain(SECT_LABELS.blade);

    // 剑客专属武器
    const swordWp = ITEM_TEMPLATES.sword_wp_lv1!;
    expect(isEquipmentUsableBySect(swordWp, 'sword')).toBe(true);
    expect(isEquipmentUsableBySect(swordWp, 'blade')).toBe(false);

    // 防具系别（重甲 vs 轻甲/布甲）
    const heavyGloves = ITEM_TEMPLATES.heavy_gl_lv10!;
    expect(isEquipmentUsableBySect(heavyGloves, 'blade')).toBe(true);
    expect(isEquipmentUsableBySect(heavyGloves, 'spear')).toBe(true);
    expect(isEquipmentUsableBySect(heavyGloves, 'bow')).toBe(false);
    expect(getUnusableSectReason(heavyGloves, 'bow')).toContain('防具系别');

    // 通用护心玉 / 披风 / 消耗品
    expect(isEquipmentUsableBySect(ITEM_TEMPLATES.acc_lv20!, 'blade')).toBe(true);
    expect(isEquipmentUsableBySect(ITEM_TEMPLATES.acc_lv20!, 'medic')).toBe(true);
    expect(isEquipmentUsableBySect(ITEM_TEMPLATES.hp_potion_small!, 'bow')).toBe(true);
  });

  it('compares usable equipment against the equipped item in the same slot', () => {
    const curWeapon = makeItem({ uid: 'cur_wp', itemId: 'blade_wp_lv10', equippedSlot: 'weapon' });
    const strongerWeapon = makeItem({
      uid: 'strong_wp',
      itemId: 'blade_wp_lv20',
    });
    const enhancedSameWeapon = makeItem({
      uid: 'enh_wp',
      itemId: 'blade_wp_lv10',
      enhanceLevel: 5,
    });
    const identicalWeapon = makeItem({ uid: 'same_wp', itemId: 'blade_wp_lv10' });
    const weakerWeapon = makeItem({ uid: 'weak_wp', itemId: 'wood_blade' });
    const wrongSectWeapon = makeItem({ uid: 'sword_wp', itemId: 'sword_wp_lv1' });
    const potion = makeItem({ uid: 'pot', itemId: 'hp_potion_small' });

    // 空槽位时可穿戴装备视为更好
    expect(compareEquipmentToEquipped(curWeapon, 'blade', {})).toBe('better');
    // 不可穿戴装备和非装备不显示对比箭头
    expect(compareEquipmentToEquipped(wrongSectWeapon, 'blade', {})).toBe('none');
    expect(compareEquipmentToEquipped(potion, 'blade', {})).toBe('none');

    const equipped = { weapon: curWeapon };
    expect(compareEquipmentToEquipped(strongerWeapon, 'blade', equipped)).toBe('better');
    // 同款装备强化等级不同，按原始属性对比应视为相等
    expect(compareEquipmentToEquipped(enhancedSameWeapon, 'blade', equipped)).toBe('equal');
    expect(compareEquipmentToEquipped(weakerWeapon, 'blade', equipped)).toBe('worse');
    expect(compareEquipmentToEquipped(identicalWeapon, 'blade', equipped)).toBe('equal');
    expect(scoreEquipmentItem(enhancedSameWeapon)).toBe(scoreEquipmentItem(curWeapon));

    // 已穿戴高强化低阶武器 vs 背包未强化高阶武器：应提示更好
    const highEnhancedCur = makeItem({
      uid: 'cur_wp_15',
      itemId: 'blade_wp_lv10',
      enhanceLevel: 15,
      equippedSlot: 'weapon',
    });
    expect(compareEquipmentToEquipped(strongerWeapon, 'blade', { weapon: highEnhancedCur })).toBe(
      'better',
    );

    // 已穿戴高强化无词缀同阶武器 vs 背包未强化带词缀同阶武器：应提示更好
    const highEnhancedNoAffix = makeItem({
      uid: 'cur_wp_12',
      itemId: 'blade_wp_lv10',
      enhanceLevel: 12,
      equippedSlot: 'weapon',
    });
    const rawWithAffix = makeItem({
      uid: 'bag_wp_affix',
      itemId: 'blade_wp_lv10',
      enhanceLevel: 0,
      affixes: [{ type: 'atk', value: 15 }],
    });
    expect(compareEquipmentToEquipped(rawWithAffix, 'blade', { weapon: highEnhancedNoAffix })).toBe(
      'better',
    );

    // 已穿戴未强化高阶武器 vs 背包高强化低阶武器：应提示更差
    const enhancedWeakerWeapon = makeItem({
      uid: 'weak_wp_15',
      itemId: 'wood_blade',
      enhanceLevel: 15,
    });
    expect(compareEquipmentToEquipped(enhancedWeakerWeapon, 'blade', equipped)).toBe('worse');
  });

  it('prioritizes pinned item over hovered item and clears when removed from inventory', () => {
    const itemA = makeItem({ uid: 'a', itemId: 'blade_wp_lv10' });
    const itemB = makeItem({ uid: 'b', itemId: 'hp_potion_small' });
    const inv = [itemA, itemB];

    // 悬停显示
    expect(resolveInventoryTooltipTarget(inv, 'a', null)).toEqual({
      item: itemA,
      pinned: false,
    });
    // 固定后鼠标划过其它格子不会切换目标
    expect(resolveInventoryTooltipTarget(inv, 'b', 'a')).toEqual({
      item: itemA,
      pinned: true,
    });
    // 固定物品被移出背包后自动回退（未悬停则关闭）
    expect(resolveInventoryTooltipTarget([itemB], null, 'a')).toBeNull();
    expect(resolveInventoryTooltipTarget([itemB], 'b', 'a')).toEqual({
      item: itemB,
      pinned: false,
    });
  });

  it('formats sect and armor-class labels for armor, weapons, and universal gear', () => {
    expect(getEquipmentSectLabel(ITEM_TEMPLATES.blue_armor!)).toBe(`门派：${SECT_LABELS.blade}`);
    expect(getEquipmentSectLabel(ITEM_TEMPLATES.sword_ar_lv4!)).toBe(`门派：${SECT_LABELS.sword}`);
    expect(getEquipmentSectLabel(ITEM_TEMPLATES.medic_ar_lv7!)).toBe(`门派：${SECT_LABELS.medic}`);
    expect(getEquipmentSectLabel(ITEM_TEMPLATES.heavy_gl_lv10!)).toBe('防具系：重甲系（刀/枪）');
    expect(getEquipmentSectLabel(ITEM_TEMPLATES.wind_boots!)).toBeNull();
    expect(getEquipmentSectLabel(ITEM_TEMPLATES.acc_lv20!)).toBeNull();
  });

  it('builds unified raw-stat comparison deltas including affixes and legendary affixes', () => {
    // Same base template & same affix count (1 vs 1), different affix types
    const equippedSameTpl = makeItem({
      uid: 'eq_same',
      itemId: 'iron_armor',
      equippedSlot: 'armor',
      affixes: [{ type: 'drop_bonus', value: 2 }],
    });
    const betterAffixCandidate = makeItem({
      uid: 'bag_same',
      itemId: 'iron_armor',
      affixes: [{ type: 'crit_rate', value: 3 }],
    });
    const cmp1 = buildEquipmentComparison(betterAffixCandidate, equippedSameTpl);
    expect(cmp1.verdict).toBe('better');
    expect(compareEquipmentToEquipped(betterAffixCandidate, 'blade', { armor: equippedSameTpl })).toBe(
      'better',
    );
    expect(cmp1.deltas).toEqual([
      { key: 'critRate', label: '暴击率', delta: 3, suffix: '%' },
      { key: 'dropBonusPct', label: '爆率', delta: -2, suffix: '%' },
    ]);

    // Same base template & same affix type/count, higher value
    const eqHp = makeItem({
      uid: 'eq_hp',
      itemId: 'iron_armor',
      equippedSlot: 'armor',
      affixes: [{ type: 'hp', value: 15 }],
    });
    const bagHp = makeItem({
      uid: 'bag_hp',
      itemId: 'iron_armor',
      affixes: [{ type: 'hp', value: 40 }],
    });
    const cmp2 = buildEquipmentComparison(bagHp, eqHp);
    expect(cmp2.verdict).toBe('better');
    expect(cmp2.deltas).toEqual([{ key: 'hp', label: '气血', delta: 25 }]);

    // Identical raw stats with different enhance levels -> equal, no deltas
    const enhEq = makeItem({
      uid: 'eq_enh',
      itemId: 'blade_wp_lv10',
      equippedSlot: 'weapon',
      enhanceLevel: 12,
    });
    const rawBag = makeItem({ uid: 'bag_raw', itemId: 'blade_wp_lv10', enhanceLevel: 0 });
    expect(buildEquipmentComparison(rawBag, enhEq)).toEqual({
      scoreDiff: 0,
      verdict: 'equal',
      deltas: [],
    });

    // Legendary affix delta
    const legendaryBag = makeItem({
      uid: 'bag_leg',
      itemId: 'blade_wp_lv10',
      legendaryAffixId: 'kuanglan_juanxue',
    });
    const cmpLeg = buildEquipmentComparison(legendaryBag, enhEq);
    expect(cmpLeg.verdict).toBe('better');
    expect(cmpLeg.deltas).toEqual([{ key: 'legendary', label: '绝世词缀', delta: 1 }]);
  });

  it('flags both under-leveled equipment and consumables alongside sect mismatch', () => {
    expect(getItemUnusableReason(ITEM_TEMPLATES.blue_armor!, 'blade', 1)).toBe('需要达到 Lv.2');
    expect(getItemUnusableReason(ITEM_TEMPLATES.blue_armor!, 'blade', 2)).toBeNull();
    expect(getItemUnusableReason(ITEM_TEMPLATES.iron_armor!, 'blade', 5)).toBe('需要达到 Lv.7');
    expect(getItemUnusableReason(ITEM_TEMPLATES.iron_armor!, 'blade', 7)).toBeNull();
    expect(getItemUnusableReason(ITEM_TEMPLATES.hp_potion_mid!, 'blade', 5)).toBe('需要达到 Lv.6');
    expect(getItemUnusableReason(ITEM_TEMPLATES.hp_potion_mid!, 'blade', 6)).toBeNull();
    expect(getItemUnusableReason(ITEM_TEMPLATES.sword_ar_lv4!, 'blade', 10)).toBe(
      `仅限「${SECT_LABELS.sword}」穿戴`,
    );
  });
});
