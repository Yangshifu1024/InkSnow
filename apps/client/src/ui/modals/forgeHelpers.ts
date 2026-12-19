import { MAX_ENHANCE_LEVEL, type ItemTemplate } from '@inksnow/shared';

export interface EnhancedStatSnapshot {
  level: number;
  atkMin: number;
  atkMax: number;
  def: number;
  hp: number;
  mp: number;
  hit: number;
  milestones: string[];
}

export interface ForgeStatPreviewRow {
  label: string;
  currentText: string;
  nextText: string | null;
  deltaText: string | null;
}

export interface ForgeStatPreview {
  currentLevel: number;
  nextLevel: number | null;
  rows: ForgeStatPreviewRow[];
  currentMilestones: string[];
  newlyUnlockedMilestones: string[];
}

/**
 * 与 packages/shared/src/formulas.ts 第 259-299 行保持严格同口径：
 * 计算指定强化等级下装备的基础成长属性与突破节点词条。
 */
export function computeEnhancedStatsAtLevel(
  tpl: ItemTemplate,
  level: number,
): EnhancedStatSnapshot {
  const enh = Math.max(
    0,
    Math.min(MAX_ENHANCE_LEVEL, tpl.enhanceable ? Math.floor(level) : 0),
  );
  const scaleAtkDef = 1 + 0.12 * enh;
  const scaleHpMp = 1 + 0.08 * enh;

  const baseMin = tpl.atkMin ?? 0;
  const baseMax = tpl.atkMax ?? 0;
  const baseDef = tpl.def ?? 0;
  const baseHp = tpl.hpBonus ?? 0;
  const baseMp = tpl.mpBonus ?? 0;
  const baseHit = tpl.hitBonus ?? 0;

  let atkMin = 0;
  let atkMax = 0;
  let def = 0;
  let hp = 0;
  let mp = 0;
  let hit = baseHit;
  const milestones: string[] = [];

  if (tpl.category === 'weapon') {
    atkMin = Math.round(baseMin * scaleAtkDef) + 2 * enh;
    atkMax = Math.round(baseMax * scaleAtkDef) + 3 * enh;
    hit = baseHit + enh;
    if (enh >= 7) milestones.push('暴击率 +2%');
    if (enh >= 10) milestones.push('武器攻击 +5%');
    if (enh >= 12) milestones.push('暴击伤害 +12%');
    if (enh >= 15) milestones.push('最终攻击 ×1.12');
  } else {
    atkMin = Math.round(baseMin * scaleAtkDef);
    atkMax = Math.round(baseMax * scaleAtkDef);
    def = Math.round(baseDef * scaleAtkDef) + Math.round(1.5 * enh);
    hp = Math.round(baseHp * scaleHpMp);
    mp = Math.round(baseMp * scaleHpMp);
    hit = baseHit + (tpl.enhanceable ? enh : 0);
    if (tpl.enhanceable) {
      if (enh >= 7) milestones.push('防具气血 +4%');
      if (enh >= 10) {
        milestones.push('伤害减免 +3%');
        milestones.push('防具防御 +5%');
      }
      if (enh >= 15) milestones.push('最终气血/防御 ×1.10');
    }
  }

  return {
    level: enh,
    atkMin,
    atkMax,
    def,
    hp,
    mp,
    hit,
    milestones,
  };
}

/**
 * 构建百炼坊淬锋面板的「当前属性 → 下一级属性」对比视图数据。
 */
export function buildForgeStatPreview(
  tpl: ItemTemplate,
  currentLevel: number,
): ForgeStatPreview {
  const cur = computeEnhancedStatsAtLevel(tpl, currentLevel);
  const nextLevel =
    tpl.enhanceable && cur.level < MAX_ENHANCE_LEVEL ? cur.level + 1 : null;
  const nxt = nextLevel !== null ? computeEnhancedStatsAtLevel(tpl, nextLevel) : null;

  const rows: ForgeStatPreviewRow[] = [];

  const isWeapon = tpl.category === 'weapon';
  if (isWeapon || (tpl.atkMin ?? 0) > 0 || (tpl.atkMax ?? 0) > 0) {
    const dMin = nxt ? nxt.atkMin - cur.atkMin : 0;
    const dMax = nxt ? nxt.atkMax - cur.atkMax : 0;
    rows.push({
      label: '攻击力',
      currentText: `${cur.atkMin}–${cur.atkMax}`,
      nextText: nxt ? `${nxt.atkMin}–${nxt.atkMax}` : null,
      deltaText: nxt && (dMin > 0 || dMax > 0) ? `+${dMin}/+${dMax}` : null,
    });
  }

  if (!isWeapon || (tpl.def ?? 0) > 0) {
    const dDef = nxt ? nxt.def - cur.def : 0;
    rows.push({
      label: '防御力',
      currentText: `${cur.def}`,
      nextText: nxt ? `${nxt.def}` : null,
      deltaText: nxt && dDef > 0 ? `+${dDef}` : null,
    });
  }

  if ((tpl.hpBonus ?? 0) > 0) {
    const dHp = nxt ? nxt.hp - cur.hp : 0;
    rows.push({
      label: '气血上限',
      currentText: `${cur.hp}`,
      nextText: nxt ? `${nxt.hp}` : null,
      deltaText: nxt && dHp > 0 ? `+${dHp}` : null,
    });
  }

  if ((tpl.mpBonus ?? 0) > 0) {
    const dMp = nxt ? nxt.mp - cur.mp : 0;
    rows.push({
      label: '内力上限',
      currentText: `${cur.mp}`,
      nextText: nxt ? `${nxt.mp}` : null,
      deltaText: nxt && dMp > 0 ? `+${dMp}` : null,
    });
  }

  if (isWeapon || tpl.enhanceable || (tpl.hitBonus ?? 0) > 0) {
    const dHit = nxt ? nxt.hit - cur.hit : 0;
    rows.push({
      label: '命中',
      currentText: `${cur.hit}`,
      nextText: nxt ? `${nxt.hit}` : null,
      deltaText: nxt && dHit > 0 ? `+${dHit}` : null,
    });
  }

  const curSet = new Set(cur.milestones);
  const newlyUnlockedMilestones = nxt
    ? nxt.milestones.filter((m) => !curSet.has(m))
    : [];

  return {
    currentLevel: cur.level,
    nextLevel,
    rows,
    currentMilestones: cur.milestones,
    newlyUnlockedMilestones,
  };
}
