import { describe, expect, it } from 'vitest';
import { ITEM_TEMPLATES, SECT_LABELS, type ItemInstance } from '@inksnow/shared';
import {
  compareEquipmentToEquipped,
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
    expect(compareEquipmentToEquipped(enhancedSameWeapon, 'blade', equipped)).toBe('better');
    expect(compareEquipmentToEquipped(weakerWeapon, 'blade', equipped)).toBe('worse');
    expect(compareEquipmentToEquipped(identicalWeapon, 'blade', equipped)).toBe('equal');
    expect(scoreEquipmentItem(enhancedSameWeapon)).toBeGreaterThan(
      scoreEquipmentItem(curWeapon),
    );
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
});
