import { describe, expect, it } from 'vitest';
import { ALL_SECT_IDS } from './constants.js';
import { ALL_SKILLS } from './constants/sect_skills.js';
import {
  assignSkillToHotbarSlot,
  autoFillUnlockedHotbarSkills,
  createDefaultHotbar,
  getActiveMartialSkillsForSect,
  getBurstSkillForSect,
  getQinggongSkillForSect,
  getUsableHpPotionIds,
  getUsableMpPotionIds,
  sanitizeHotbarConfig,
  swapHotbarSlots,
} from './hotbar.js';

describe('hotbar configuration & validation', () => {
  it('excludes basic attacks, qinggong, and burst skills from active martial skills for all 6 sects', () => {
    for (const sect of ALL_SECT_IDS) {
      const actives = getActiveMartialSkillsForSect(sect);
      expect(actives.length).toBeGreaterThanOrEqual(5);
      for (const id of actives) {
        const sk = ALL_SKILLS[id];
        expect(sk).toBeDefined();
        expect(sk.isToggle).not.toBe(true);
        expect(sk.isBurst).not.toBe(true);
        expect(sk.hotkey).not.toBe('A');
      }
      expect(getQinggongSkillForSect(sect)).toBeDefined();
      expect(getBurstSkillForSect(sect)).toBeDefined();
    }
  });

  it('creates Lv.1 default hotbar with only the starter active skill in slot A and nulls in S..G', () => {
    const lv1 = createDefaultHotbar('blade', 1, 0);
    expect(lv1).toEqual({
      skills: ['blade_duanshan_zhongpi', null, null, null, null],
      mpPotionId: 'mp_potion_small',
      hpPotionId: 'hp_potion_small',
    });

    const lv80 = createDefaultHotbar('blade', 80, 5);
    expect(lv80.skills).toEqual([
      'blade_duanshan_zhongpi',
      'blade_jifeng_sanlianzhan',
      'blade_jingxue_tucizhan',
      'blade_zhenyue_zhanhou',
      'blade_moxue_xuanfengzhan',
    ]);
  });

  it('sanitizes malformed, locked, duplicate, cross-sect, and non-active skills', () => {
    expect(sanitizeHotbarConfig(null, 'blade', 1, 0)).toEqual(
      createDefaultHotbar('blade', 1, 0),
    );
    expect(sanitizeHotbarConfig({}, 'blade', 1, 0)).toEqual(
      createDefaultHotbar('blade', 1, 0),
    );

    const sanitized = sanitizeHotbarConfig(
      {
        skills: [
          'blade_putong_zhanji', // basic attack -> rejected
          'blade_duanshan_zhongpi', // valid Lv.1 active -> kept at index 1
          'blade_duanshan_zhongpi', // duplicate -> rejected
          'blade_jifeng_sanlianzhan', // locked Lv.10 -> rejected at Lv.1
          'sword_feihong', // cross-sect -> rejected
        ],
        mpPotionId: 'invalid_mp',
        hpPotionId: 'hp_potion_large', // locked Lv.35 -> rejected at Lv.1
      },
      'blade',
      1,
      0,
    );

    expect(sanitized).toEqual({
      skills: [null, 'blade_duanshan_zhongpi', null, null, null],
      mpPotionId: 'mp_potion_small',
      hpPotionId: 'hp_potion_small',
    });

    const usablePoolAtLv1 = sanitizeHotbarConfig(
      {
        skills: ['blade_duanshan_zhongpi', null, null, null, null],
        mpPotionId: 'mp_pool_1m',
        hpPotionId: 'hp_pool_1m',
      },
      'blade',
      1,
      0,
    );
    expect(usablePoolAtLv1.mpPotionId).toBe('mp_pool_1m');
    expect(usablePoolAtLv1.hpPotionId).toBe('hp_pool_1m');

    const nonActive = sanitizeHotbarConfig(
      {
        skills: ['blade_taxue_qinggong', 'blade_moyan_feixue', null, null, null],
        mpPotionId: 'mp_potion_mid',
        hpPotionId: 'hp_potion_mid',
      },
      'blade',
      80,
      5,
    );
    expect(nonActive).toEqual({
      skills: [null, null, null, null, null],
      mpPotionId: 'mp_potion_mid',
      hpPotionId: 'hp_potion_mid',
    });
  });

  it('assigns without duplicates and swaps slots cleanly', () => {
    const start: [
      'blade_duanshan_zhongpi',
      null,
      'blade_jifeng_sanlianzhan',
      null,
      null,
    ] = ['blade_duanshan_zhongpi', null, 'blade_jifeng_sanlianzhan', null, null];

    const moved = assignSkillToHotbarSlot(start, 4, 'blade_duanshan_zhongpi');
    expect(moved).toEqual([
      null,
      null,
      'blade_jifeng_sanlianzhan',
      null,
      'blade_duanshan_zhongpi',
    ]);

    const swapped = swapHotbarSlots(moved, 2, 4);
    expect(swapped).toEqual([
      null,
      null,
      'blade_duanshan_zhongpi',
      null,
      'blade_jifeng_sanlianzhan',
    ]);
  });

  it('filters HP/MP potion lists strictly by player levelReq', () => {
    expect(getUsableHpPotionIds(1)).toEqual(['hp_potion_small', 'hp_pool_1m', 'hp_pool_10m']);
    expect(getUsableHpPotionIds(5)).toEqual(['hp_potion_small', 'hp_pool_1m', 'hp_pool_10m']);
    expect(getUsableHpPotionIds(6)).toEqual([
      'hp_potion_small',
      'hp_potion_mid',
      'hp_pool_1m',
      'hp_pool_10m',
    ]);
    expect(getUsableHpPotionIds(15)).toEqual([
      'hp_potion_small',
      'hp_potion_mid',
      'hp_pool_1m',
      'hp_pool_10m',
    ]);
    expect(getUsableHpPotionIds(35)).toContain('hp_potion_large');
    expect(getUsableHpPotionIds(35)).not.toContain('hp_potion_xlarge');
    expect(getUsableHpPotionIds(60)).toContain('hp_potion_xlarge');
    expect(getUsableHpPotionIds(60)).not.toContain('hp_potion_supreme');
    expect(getUsableHpPotionIds(80)).toHaveLength(7);

    expect(getUsableMpPotionIds(1)).toEqual(['mp_potion_small', 'mp_pool_1m', 'mp_pool_10m']);
    expect(getUsableMpPotionIds(15)).toContain('mp_potion_mid');
    expect(getUsableMpPotionIds(35)).toContain('mp_potion_large');
    expect(getUsableMpPotionIds(60)).toContain('mp_potion_xlarge');
    expect(getUsableMpPotionIds(80)).toHaveLength(7);
  });

  it('accepts all 5 potion tiers and 4 pool vessels in hotbar potion slots when level allows', () => {
    for (const hpId of [
      'hp_potion_small',
      'hp_potion_mid',
      'hp_potion_large',
      'hp_potion_xlarge',
      'hp_potion_supreme',
      'hp_pool_1m',
      'hp_pool_10m',
    ]) {
      const cfg = sanitizeHotbarConfig(
        { skills: [], hpPotionId: hpId, mpPotionId: 'mp_pool_10m' },
        'blade',
        80,
        0,
      );
      expect(cfg.hpPotionId).toBe(hpId);
      expect(cfg.mpPotionId).toBe('mp_pool_10m');
    }

    for (const mpId of [
      'mp_potion_small',
      'mp_potion_mid',
      'mp_potion_large',
      'mp_potion_xlarge',
      'mp_potion_supreme',
      'mp_pool_1m',
      'mp_pool_10m',
    ]) {
      const cfg = sanitizeHotbarConfig(
        { skills: [], hpPotionId: 'hp_pool_1m', mpPotionId: mpId },
        'blade',
        80,
        0,
      );
      expect(cfg.mpPotionId).toBe(mpId);
      expect(cfg.hpPotionId).toBe('hp_pool_1m');
    }
  });

  it('auto-fills newly unlocked active skills into empty hotbar slots without overwriting existing slots', () => {
    const hotbar = createDefaultHotbar('blade', 1, 0);
    expect(hotbar.skills).toEqual(['blade_duanshan_zhongpi', null, null, null, null]);

    // Lv.10 T1 unlocks jifeng_sanlianzhan and jingxue_tucizhan (never puts basic/toggle/burst on bar)
    const changed = autoFillUnlockedHotbarSkills(hotbar, 'blade', 10, 1);
    expect(changed).toBe(true);
    expect(hotbar.skills).toEqual([
      'blade_duanshan_zhongpi',
      'blade_jifeng_sanlianzhan',
      'blade_jingxue_tucizhan',
      null,
      null,
    ]);

    // Calling again is a no-op and never overwrites player-assigned slot 0
    expect(autoFillUnlockedHotbarSkills(hotbar, 'blade', 10, 1)).toBe(false);
    expect(hotbar.skills[0]).toBe('blade_duanshan_zhongpi');
  });
});
