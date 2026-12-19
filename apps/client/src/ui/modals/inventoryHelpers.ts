import {
  ITEM_TEMPLATES,
  SECT_CONFIGS,
  SECT_LABELS,
  type ArmorClass,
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

export const ARMOR_CLASS_LABELS: Record<ArmorClass, string> = {
  heavy: '重甲系（刀/枪）',
  light: '轻甲系（剑/弓/影）',
  robe: '道袍系（医）',
};

/**
 * 返回装备对应的门派或防具系标签；全门派通用件及非装备返回 null。
 */
export function getEquipmentSectLabel(tpl: ItemTemplate): string | null {
  if (tpl.sectReq) return `门派：${SECT_LABELS[tpl.sectReq]}`;
  if (tpl.armorClassReq) return `防具系：${ARMOR_CLASS_LABELS[tpl.armorClassReq]}`;
  return null;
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
 * 统一校验物品是否因门派/防具系或等级不足而无法穿戴/使用。
 */
export function getItemUnusableReason(
  tpl: ItemTemplate,
  sect: SectId,
  level?: number,
): string | null {
  const sectReason = getUnusableSectReason(tpl, sect);
  if (sectReason) return sectReason;
  if (
    level !== undefined &&
    tpl.levelReq > 1 &&
    level < tpl.levelReq &&
    (isEquipCategory(tpl.category) || tpl.category === 'consumable')
  ) {
    return `需要达到 Lv.${tpl.levelReq}`;
  }
  return null;
}

export interface RawEquipmentStats {
  atkMin: number;
  atkMax: number;
  avgAtk: number;
  def: number;
  hp: number;
  mp: number;
  hit: number;
  dodge: number;
  critRate: number;
  critDmgPct: number;
  moveSpeedPct: number;
  damageReductionPct: number;
  dropBonusPct: number;
  hasLegendary: boolean;
}

export interface EquipmentStatDelta {
  key: string;
  label: string;
  delta: number;
  suffix?: string;
}

export interface EquipmentComparisonSummary {
  scoreDiff: number;
  verdict: 'better' | 'worse' | 'equal';
  deltas: EquipmentStatDelta[];
}

/**
 * 汇总单件装备的原始属性（模板基础属性 + 随机词缀 + 是否拥有绝世词缀）。
 * 忽略强化等级与突破里程碑（因同部位支持自由无损继承）。
 */
export function extractRawEquipmentStats(item: ItemInstance): RawEquipmentStats {
  const tpl = ITEM_TEMPLATES[item.itemId];
  const stats: RawEquipmentStats = {
    atkMin: 0,
    atkMax: 0,
    avgAtk: 0,
    def: 0,
    hp: 0,
    mp: 0,
    hit: 0,
    dodge: 0,
    critRate: 0,
    critDmgPct: 0,
    moveSpeedPct: 0,
    damageReductionPct: 0,
    dropBonusPct: 0,
    hasLegendary: Boolean(item.legendaryAffixId),
  };
  if (!tpl || !isEquipCategory(tpl.category)) return stats;

  stats.atkMin = tpl.atkMin ?? 0;
  stats.atkMax = tpl.atkMax ?? 0;
  stats.def = tpl.def ?? 0;
  stats.hp = tpl.hpBonus ?? 0;
  stats.mp = tpl.mpBonus ?? 0;
  stats.hit = tpl.hitBonus ?? 0;
  stats.dodge = tpl.dodgeBonus ?? 0;
  stats.critRate = tpl.critRateBonus ?? 0;
  stats.moveSpeedPct = tpl.moveSpeedPct ?? 0;
  stats.damageReductionPct = tpl.damageReductionPct ?? 0;

  for (const affix of item.affixes) {
    switch (affix.type) {
      case 'atk':
        stats.atkMin += Math.round(affix.value * 0.8);
        stats.atkMax += Math.round(affix.value);
        break;
      case 'def':
        stats.def += affix.value;
        break;
      case 'hp':
        stats.hp += affix.value;
        break;
      case 'hit':
        stats.hit += affix.value;
        break;
      case 'dodge':
        stats.dodge += affix.value;
        break;
      case 'crit_rate':
        stats.critRate += affix.value;
        break;
      case 'crit_dmg':
        stats.critDmgPct += affix.value;
        break;
      case 'move_speed':
        stats.moveSpeedPct += affix.value;
        break;
      case 'drop_bonus':
        stats.dropBonusPct += affix.value;
        break;
    }
  }

  stats.avgAtk = (stats.atkMin + stats.atkMax) * 0.5;
  return stats;
}

/**
 * 按原始装备属性（模板基础属性 + 随机词缀 + 绝世词缀）计算综合战力评分。
 * 忽略强化等级与突破里程碑（因同部位支持自由继承强化）。
 */
export function scoreEquipmentItem(item: ItemInstance): number {
  const s = extractRawEquipmentStats(item);
  const legendaryBonus = s.hasLegendary ? 120 : 0;

  return (
    s.avgAtk * 2.2 +
    s.def * 1.6 +
    s.hp * 0.14 +
    s.mp * 0.06 +
    s.hit * 1.1 +
    s.dodge * 1.1 +
    s.critRate * 8 +
    s.critDmgPct * 3 +
    s.moveSpeedPct * 4 +
    s.damageReductionPct * 12 +
    s.dropBonusPct * 1.5 +
    legendaryBonus
  );
}

/**
 * 生成候选装备相对已穿戴装备的原始属性差值汇总（与箭头评分 100% 同源）。
 */
export function buildEquipmentComparison(
  candidate: ItemInstance,
  equipped: ItemInstance,
): EquipmentComparisonSummary {
  const cand = extractRawEquipmentStats(candidate);
  const eq = extractRawEquipmentStats(equipped);
  const scoreDiff = scoreEquipmentItem(candidate) - scoreEquipmentItem(equipped);
  const verdict: EquipmentComparisonSummary['verdict'] =
    scoreDiff > 0.01 ? 'better' : scoreDiff < -0.01 ? 'worse' : 'equal';

  const specs: Array<{ key: string; label: string; rawDiff: number; suffix?: string }> = [
    { key: 'avgAtk', label: '均攻', rawDiff: cand.avgAtk - eq.avgAtk },
    { key: 'def', label: '防御', rawDiff: cand.def - eq.def },
    { key: 'hp', label: '气血', rawDiff: cand.hp - eq.hp },
    { key: 'mp', label: '内力', rawDiff: cand.mp - eq.mp },
    { key: 'hit', label: '命中', rawDiff: cand.hit - eq.hit },
    { key: 'dodge', label: '闪避', rawDiff: cand.dodge - eq.dodge },
    { key: 'critRate', label: '暴击率', rawDiff: cand.critRate - eq.critRate, suffix: '%' },
    { key: 'critDmgPct', label: '暴伤', rawDiff: cand.critDmgPct - eq.critDmgPct, suffix: '%' },
    {
      key: 'moveSpeedPct',
      label: '移速',
      rawDiff: cand.moveSpeedPct - eq.moveSpeedPct,
      suffix: '%',
    },
    {
      key: 'damageReductionPct',
      label: '减伤',
      rawDiff: cand.damageReductionPct - eq.damageReductionPct,
      suffix: '%',
    },
    {
      key: 'dropBonusPct',
      label: '爆率',
      rawDiff: cand.dropBonusPct - eq.dropBonusPct,
      suffix: '%',
    },
    {
      key: 'legendary',
      label: '绝世词缀',
      rawDiff: (cand.hasLegendary ? 1 : 0) - (eq.hasLegendary ? 1 : 0),
    },
  ];

  const deltas: EquipmentStatDelta[] = [];
  for (const spec of specs) {
    const rounded = Math.round(spec.rawDiff * 10) / 10;
    if (rounded === 0) continue;
    deltas.push({
      key: spec.key,
      label: spec.label,
      delta: rounded,
      ...(spec.suffix ? { suffix: spec.suffix } : {}),
    });
  }

  return { scoreDiff, verdict, deltas };
}

/**
 * 对比背包装备与自身同部位已穿戴装备的原始属性（忽略强化等级）。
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
