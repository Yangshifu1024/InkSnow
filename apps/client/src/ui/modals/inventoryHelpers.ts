import {
  ITEM_TEMPLATES,
  MAX_ENHANCE_LEVEL,
  SECT_CONFIGS,
  SECT_LABELS,
  type EquipmentSlot,
  type ItemCategory,
  type ItemInstance,
  type ItemTemplate,
  type SectId,
} from '@inksnow/shared';

export type EquipmentCompareResult = 'better' | 'worse' | 'equal' | 'none';

function isEquipCategory(category: ItemCategory): category is EquipmentSlot {
  return (
    category !== 'consumable' &&
    category !== 'material' &&
    category !== 'quest'
  );
}

/**
 * 与服务端 ShopAndDyeSystem.ts 保持一致：判断当前门派是否允许穿戴该装备。
 * 非装备品类（丹药/材料/任务）始终返回 true。
 */
export function isEquipmentUsableBySect(
  tpl: ItemTemplate,
  sect: SectId,
): boolean {
  if (!isEquipCategory(tpl.category)) return true;
  if (tpl.sectReq && tpl.sectReq !== sect) return false;
  const playerArmorClass = SECT_CONFIGS[sect].armorClass;
  if (tpl.armorClassReq && tpl.armorClassReq !== playerArmorClass) return false;
  return true;
}

/**
 * 返回当前门派无法穿戴该装备的原因文案；可穿戴或非装备则返回 null。
 */
export function getUnusableSectReason(
  tpl: ItemTemplate,
  sect: SectId,
): string | null {
  if (!isEquipCategory(tpl.category)) return null;
  if (tpl.sectReq && tpl.sectReq !== sect) {
    return `仅限「${SECT_LABELS[tpl.sectReq]}」穿戴`;
  }
  const playerArmorClass = SECT_CONFIGS[sect].armorClass;
  if (tpl.armorClassReq && tpl.armorClassReq !== playerArmorClass) {
    return '防具系别与当前门派不符，无法穿戴';
  }
  return null;
}

/**
 * 按 packages/shared/src/formulas.ts 同口径计算装备综合战力评分，用于背包与已穿戴对比。
 */
export function scoreEquipmentItem(item: ItemInstance): number {
  const tpl = ITEM_TEMPLATES[item.itemId];
  if (!tpl || !isEquipCategory(tpl.category)) return 0;

  const enh = Math.max(
    0,
    Math.min(MAX_ENHANCE_LEVEL, tpl.enhanceable ? item.enhanceLevel : 0),
  );
  const scaleAtkDef = 1 + 0.12 * enh;
  const scaleHpMp = 1 + 0.08 * enh;

  const baseMin = tpl.atkMin ?? 0;
  const baseMax = tpl.atkMax ?? 0;
  const baseDef = tpl.def ?? 0;
  const baseHp = tpl.hpBonus ?? 0;
  const baseMp = tpl.mpBonus ?? 0;

  let atkMin = 0;
  let atkMax = 0;
  let def = 0;
  let hp = 0;
  let mp = 0;
  let hit = tpl.hitBonus ?? 0;
  let dodge = tpl.dodgeBonus ?? 0;
  let critRate = tpl.critRateBonus ?? 0;
  let critDmgPct = 0;
  let moveSpeedPct = tpl.moveSpeedPct ?? 0;
  let damageReductionPct = tpl.damageReductionPct ?? 0;
  let dropBonusPct = 0;
  let milestoneBonus = 0;

  if (tpl.category === 'weapon') {
    atkMin += Math.round(baseMin * scaleAtkDef) + 2 * enh;
    atkMax += Math.round(baseMax * scaleAtkDef) + 3 * enh;
    hit += enh;
    if (enh >= 7) critRate += 2;
    if (enh >= 10) milestoneBonus += 45;
    if (enh >= 12) critDmgPct += 12;
    if (enh >= 15) milestoneBonus += 120;
  } else {
    atkMin += Math.round(baseMin * scaleAtkDef);
    atkMax += Math.round(baseMax * scaleAtkDef);
    def += Math.round(baseDef * scaleAtkDef) + Math.round(1.5 * enh);
    hp += Math.round(baseHp * scaleHpMp);
    mp += Math.round(baseMp * scaleHpMp);
    hit += tpl.enhanceable ? enh : 0;
    if (tpl.enhanceable) {
      if (enh >= 7) milestoneBonus += 30;
      if (enh >= 10) {
        damageReductionPct += 3;
        milestoneBonus += 40;
      }
      if (enh >= 15) milestoneBonus += 100;
    }
  }

  for (const affix of item.affixes) {
    switch (affix.type) {
      case 'atk':
        atkMin += Math.round(affix.value * 0.8);
        atkMax += Math.round(affix.value);
        break;
      case 'def':
        def += affix.value;
        break;
      case 'hp':
        hp += affix.value;
        break;
      case 'hit':
        hit += affix.value;
        break;
      case 'dodge':
        dodge += affix.value;
        break;
      case 'crit_rate':
        critRate += affix.value;
        break;
      case 'crit_dmg':
        critDmgPct += affix.value;
        break;
      case 'move_speed':
        moveSpeedPct += affix.value;
        break;
      case 'drop_bonus':
        dropBonusPct += affix.value;
        break;
    }
  }

  const avgAtk = (atkMin + atkMax) * 0.5;
  const legendaryBonus = item.legendaryAffixId ? 120 : 0;

  return (
    avgAtk * 2.2 +
    def * 1.6 +
    hp * 0.14 +
    mp * 0.06 +
    hit * 1.1 +
    dodge * 1.1 +
    critRate * 8 +
    critDmgPct * 3 +
    moveSpeedPct * 4 +
    damageReductionPct * 12 +
    dropBonusPct * 1.5 +
    milestoneBonus +
    legendaryBonus
  );
}

/**
 * 对比背包装备与自身同部位已穿戴装备。
 * 非装备或当前门派不可穿戴时返回 'none'；空槽位返回 'better'。
 */
export function compareEquipmentToEquipped(
  item: ItemInstance,
  sect: SectId,
  equipped: Partial<Record<EquipmentSlot, ItemInstance>>,
): EquipmentCompareResult {
  const tpl = ITEM_TEMPLATES[item.itemId];
  if (!tpl || !isEquipCategory(tpl.category)) return 'none';
  if (!isEquipmentUsableBySect(tpl, sect)) return 'none';

  const current = equipped[tpl.category];
  if (!current) return 'better';

  const diff = scoreEquipmentItem(item) - scoreEquipmentItem(current);
  if (diff > 0.01) return 'better';
  if (diff < -0.01) return 'worse';
  return 'equal';
}

/**
 * 解析背包信息框当前应展示的目标：已固定（pinned）优先于悬停（hover）。
 */
export function resolveInventoryTooltipTarget(
  inventory: ItemInstance[],
  hoveredUid: string | null,
  pinnedUid: string | null,
): { item: ItemInstance; pinned: boolean } | null {
  if (pinnedUid) {
    const pinnedItem = inventory.find((x) => x.uid === pinnedUid);
    if (pinnedItem) return { item: pinnedItem, pinned: true };
  }
  if (hoveredUid) {
    const hoveredItem = inventory.find((x) => x.uid === hoveredUid);
    if (hoveredItem) return { item: hoveredItem, pinned: false };
  }
  return null;
}
