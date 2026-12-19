import { describe, expect, it } from 'vitest';
import { ITEM_TEMPLATES } from '@inksnow/shared';
import { buildForgeStatPreview, computeEnhancedStatsAtLevel } from './forgeHelpers.js';

describe('forgeHelpers', () => {
  it('computes weapon current and next level stats and milestones matching formulas.ts', () => {
    const wp = ITEM_TEMPLATES.blade_wp_lv20!;
    const s0 = computeEnhancedStatsAtLevel(wp, 0);
    const s1 = computeEnhancedStatsAtLevel(wp, 1);

    expect(s0.atkMin).toBe(wp.atkMin ?? 0);
    expect(s0.atkMax).toBe(wp.atkMax ?? 0);
    expect(s1.atkMin).toBe(Math.round((wp.atkMin ?? 0) * 1.12) + 2);
    expect(s1.atkMax).toBe(Math.round((wp.atkMax ?? 0) * 1.12) + 3);
    expect(s1.hit - s0.hit).toBe(1);

    const preview0 = buildForgeStatPreview(wp, 0);
    expect(preview0.currentLevel).toBe(0);
    expect(preview0.nextLevel).toBe(1);
    expect(preview0.rows[0]).toMatchObject({
      label: '攻击力',
      currentText: `${s0.atkMin}–${s0.atkMax}`,
      nextText: `${s1.atkMin}–${s1.atkMax}`,
      deltaText: `+${s1.atkMin - s0.atkMin}/+${s1.atkMax - s0.atkMax}`,
    });
    expect(preview0.newlyUnlockedMilestones).toEqual([]);

    const preview6 = buildForgeStatPreview(wp, 6);
    expect(preview6.newlyUnlockedMilestones).toEqual(['暴击率 +2%']);

    const preview14 = buildForgeStatPreview(wp, 14);
    expect(preview14.newlyUnlockedMilestones).toEqual(['最终攻击 ×1.12']);

    const preview15 = buildForgeStatPreview(wp, 15);
    expect(preview15.nextLevel).toBeNull();
    expect(preview15.rows[0]!.nextText).toBeNull();
    expect(preview15.currentMilestones).toContain('最终攻击 ×1.12');
  });

  it('computes armor current and next level stats and milestones accurately', () => {
    const ar = ITEM_TEMPLATES.blade_ar_lv20!;
    const s6 = computeEnhancedStatsAtLevel(ar, 6);
    const s7 = computeEnhancedStatsAtLevel(ar, 7);

    expect(s7.def).toBe(Math.round((ar.def ?? 0) * (1 + 0.12 * 7)) + Math.round(1.5 * 7));
    expect(s7.hp).toBe(Math.round((ar.hpBonus ?? 0) * (1 + 0.08 * 7)));
    expect(s7.def).toBeGreaterThan(s6.def);
    expect(s7.hp).toBeGreaterThan(s6.hp);

    const preview6 = buildForgeStatPreview(ar, 6);
    expect(preview6.newlyUnlockedMilestones).toEqual(['防具气血 +4%']);

    const preview9 = buildForgeStatPreview(ar, 9);
    expect(preview9.newlyUnlockedMilestones).toEqual(['伤害减免 +3%', '防具防御 +5%']);
  });
});
