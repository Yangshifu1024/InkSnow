import { describe, expect, it } from 'vitest';
import {
  BLADE_QIGONGS,
  BLADE_SKILLS,
  HUMANOID_MOUNT_CALIBRATION,
  MAX_LEVEL,
  OPTIONAL_ASSET_MANIFEST,
  SPAWN_ZONES,
  WORLD_MAPS,
  calculateDamage,
  canPlayerAttackPlayer,
  computeDeathExpPenalty,
  computeDerivedStats,
  computeSalvageYield,
  computeUnderlevelSuppression,
  createDefaultParagon,
  createDefaultQigong,
  expRequiredForParagon,
  expToNextLevel,
  getSpawnZonesForMap,
  getZeroRewardReason,
  isBatchSalvageableEquipment,
  isLevelLockedByTier,
  isZeroRewardDelta,
  levelDeltaExpMultiplier,
  partyPoolMultiplier,
  previewBatchSalvage,
  resolveMonsterLevelThreat,
  rollItemAffixes,
  rollSingleAffix,
  totalQigongPointsForLevel,
} from './index.js';

describe('@inksnow/shared formulas & tables', () => {
  it('matches spawn counts: 617 in starter_village and 354 in taoxi_road', () => {
    const svTotal = getSpawnZonesForMap('starter_village').reduce(
      (sum, z) => sum + z.count,
      0,
    );
    const txTotal = getSpawnZonesForMap('taoxi_road').reduce(
      (sum, z) => sum + z.count,
      0,
    );
    expect(svTotal).toBe(617);
    expect(txTotal).toBe(354);
    expect(
      getSpawnZonesForMap('starter_village').length +
        getSpawnZonesForMap('taoxi_road').length,
    ).toBe(25);
    expect(SPAWN_ZONES.length).toBe(83);
    expect(WORLD_MAPS.starter_village.allMonstersPassive).toBe(true);
    expect(WORLD_MAPS.starter_village.pkAllowed).toBe(false);
    expect(WORLD_MAPS.taoxi_road.pkAllowed).toBe(true);
  });

  it('matches 6-tier exp totals and 390 cumulative qigong points at Lv.100', () => {
    const sumRange = (from: number, to: number) => {
      let s = 0;
      for (let lv = from; lv <= to; lv++) s += expToNextLevel(lv);
      return s;
    };

    expect(sumRange(1, 9)).toBeGreaterThan(18000);
    expect(sumRange(1, 9)).toBeLessThan(26000);
    expect(sumRange(10, 19)).toBeGreaterThan(140000);
    expect(sumRange(10, 19)).toBeLessThan(180000);
    expect(sumRange(80, 99)).toBeGreaterThan(55000000);
    expect(expToNextLevel(MAX_LEVEL)).toBe(0);
    expect(expRequiredForParagon(0)).toBe(120000);

    // 1 + 9*1 + 10*2 + 20*3 + 20*4 + 20*5 + 20*6 = 390
    expect(totalQigongPointsForLevel(100, 5)).toBe(390);
    expect(totalQigongPointsForLevel(10, 0)).toBe(10);
    expect(Object.keys(BLADE_QIGONGS)).toHaveLength(12);
    expect(Object.keys(BLADE_SKILLS)).toHaveLength(9);
  });

  it('enforces tier locks, >10 zero-reward rule, party pool, and 1% death loss', () => {
    expect(isLevelLockedByTier(10, 0)).toBe(true);
    expect(isLevelLockedByTier(10, 1)).toBe(false);
    expect(isLevelLockedByTier(20, 1)).toBe(true);
    expect(isLevelLockedByTier(40, 2)).toBe(true);
    expect(isLevelLockedByTier(60, 3)).toBe(true);
    expect(isLevelLockedByTier(80, 4)).toBe(true);
    expect(isLevelLockedByTier(80, 5)).toBe(false);

    expect(isZeroRewardDelta(7, 1)).toBe(true);
    expect(isZeroRewardDelta(6, 1)).toBe(false);
    expect(isZeroRewardDelta(4, 10)).toBe(true);
    expect(isZeroRewardDelta(5, 10)).toBe(false);
    expect(getZeroRewardReason(7, 1)).toBe('overleveled');
    expect(getZeroRewardReason(4, 10)).toBe('underleveled');
    expect(getZeroRewardReason(5, 10)).toBeNull();
    expect(levelDeltaExpMultiplier(7, 1)).toBe(0);
    expect(levelDeltaExpMultiplier(6, 1)).toBe(1);
    expect(levelDeltaExpMultiplier(4, 10)).toBe(0);
    expect(levelDeltaExpMultiplier(5, 10)).toBe(1);
    expect(levelDeltaExpMultiplier(6, 10)).toBe(1);
    expect(levelDeltaExpMultiplier(7, 10)).toBeCloseTo(1.09);

    expect(resolveMonsterLevelThreat(10, 4)).toBe('trivial');
    expect(resolveMonsterLevelThreat(10, 10)).toBe('normal');
    expect(resolveMonsterLevelThreat(10, 14)).toBe('elevated');
    expect(resolveMonsterLevelThreat(10, 16)).toBe('dangerous');

    const supMild = computeUnderlevelSuppression(10, 14);
    expect(supMild.playerDamageMult).toBeCloseTo(0.88);
    expect(supMild.monsterDamageMult).toBeCloseTo(1.15);
    const supExtreme = computeUnderlevelSuppression(1, 15);
    expect(supExtreme.playerMinHitChance).toBeCloseTo(0.15);
    expect(supExtreme.playerDamageMult).toBeCloseTo(0.05);
    expect(supExtreme.monsterDamageMult).toBeCloseTo(3.0);

    expect(partyPoolMultiplier(1)).toBe(1);
    expect(partyPoolMultiplier(2)).toBeCloseTo(1.1);
    expect(partyPoolMultiplier(6)).toBeCloseTo(1.5);

    const req10 = expToNextLevel(10);
    const death = computeDeathExpPenalty(10, 1000, 0, 0);
    expect(death.lost).toBe(Math.floor(req10 * 0.01));
    expect(death.newExp).toBe(1000 - death.lost);
  });

  it('computes linear paragon crit overflow 1:2, moveSpeed +60% cap, and PVP 0.45x', () => {
    const qigong = createDefaultQigong();
    const paragon = { vitality: 10, might: 300, fortune: 150 };
    const stats = computeDerivedStats({
      level: 100,
      jobTier: 5,
      qigong,
      paragon,
      equipped: {},
    });

    // 6% base + 300 * 0.4% = 126% -> capped at 100%, +52% critDamage -> 1.65 + 0.52 = 2.17
    expect(stats.critRate).toBe(100);
    expect(stats.critDamage).toBeCloseTo(2.17, 2);
    // 150 fortune * 0.6 = 90%, capped at +60%
    expect(stats.moveSpeed).toBeCloseTo(8.5 * 1.6, 2);

    const pve = calculateDamage({
      attacker: stats,
      targetDef: 100,
      rng: () => 0.5,
    });
    const pvp = calculateDamage({
      attacker: stats,
      targetDef: 100,
      isPvp: true,
      rng: () => 0.5,
    });
    expect(pvp.damage).toBe(Math.max(1, Math.round(pve.damage * 0.45)));

    // Underlevel suppression: finalDamageMult applies AFTER crit/armorPen, and minHitChance opens below 0.72
    const suppressed = calculateDamage({
      attacker: stats,
      targetDef: 100,
      forceCrit: true,
      forceArmorPen: true,
      finalDamageMult: 0.05,
      rng: () => 0.1,
    });
    const unsuppressed = calculateDamage({
      attacker: stats,
      targetDef: 100,
      forceCrit: true,
      forceArmorPen: true,
      rng: () => 0.1,
    });
    expect(suppressed.damage).toBe(Math.max(1, Math.round(unsuppressed.damage * 0.05)));

    const missed = calculateDamage({
      attacker: { ...stats, hit: 50 },
      targetDef: 10,
      targetDodge: 50,
      hitChanceBonus: -0.78,
      minHitChance: 0.15,
      rng: () => 0.25,
    });
    expect(missed.isMiss).toBe(true);
  });

  it('validates 7-step voluntary PK matrix and item affix/salvage formulas', () => {
    const base = {
      id: 'a',
      x: 100,
      z: 100,
      faction: 'righteous' as const,
      pkMode: true,
      partyId: null,
    };
    const enemy = {
      id: 'b',
      x: 105,
      z: 100,
      faction: 'evil' as const,
      pkMode: true,
      partyId: null,
    };

    expect(
      canPlayerAttackPlayer({
        mapId: 'starter_village',
        attacker: { ...base, pkMode: false, x: 0, z: 0 },
        target: { ...enemy, pkMode: false, x: 0, z: 0 },
      }),
    ).toEqual({
      allowed: false,
      reason: '您尚未开启 PK 模式，无法发起攻击',
    });
    expect(
      canPlayerAttackPlayer({
        mapId: 'starter_village',
        attacker: { ...base, x: 0, z: 0 },
        target: { ...enemy, pkMode: false, x: 0, z: 0 },
      }),
    ).toEqual({
      allowed: false,
      reason: '对方未开启 PK 模式，无法攻击',
    });
    expect(
      canPlayerAttackPlayer({
        mapId: 'taoxi_road',
        attacker: { ...base, x: 5, z: 5 },
        target: enemy,
      }),
    ).toEqual({
      allowed: false,
      reason: '当前处于安全区内，无法发起攻击',
    });
    expect(
      canPlayerAttackPlayer({
        mapId: 'starter_village',
        attacker: { ...base, x: 150, z: 0 },
        target: { ...enemy, x: 152, z: 0 },
      }),
    ).toEqual({
      allowed: false,
      reason: '当前地图为安全区域，严禁切磋与争斗',
    });
    expect(
      canPlayerAttackPlayer({ mapId: 'starter_village', attacker: base, target: enemy }).allowed,
    ).toBe(false);
    expect(
      canPlayerAttackPlayer({
        mapId: 'taoxi_road',
        attacker: { ...base, faction: 'none' },
        target: enemy,
      }).allowed,
    ).toBe(false);
    expect(
      canPlayerAttackPlayer({
        mapId: 'taoxi_road',
        attacker: base,
        target: { ...enemy, pkMode: false },
      }).allowed,
    ).toBe(false);
    expect(
      canPlayerAttackPlayer({
        mapId: 'taoxi_road',
        attacker: { ...base, partyId: 'p1' },
        target: { ...enemy, partyId: 'p1' },
      }).allowed,
    ).toBe(false);
    expect(
      canPlayerAttackPlayer({
        mapId: 'taoxi_road',
        attacker: base,
        target: { ...enemy, faction: 'righteous' },
      }).allowed,
    ).toBe(false);
    expect(
      canPlayerAttackPlayer({ mapId: 'taoxi_road', attacker: base, target: enemy }).allowed,
    ).toBe(true);

    const affixes = rollItemAffixes({
      slot: 'weapon',
      rarity: 'epic',
      levelReq: 20,
      rng: () => 0.4,
    });
    expect(affixes).toHaveLength(3);
    const rerolled = rollSingleAffix({
      slot: 'weapon',
      levelReq: 20,
      notEqualTo: affixes[0],
      rng: () => 0.4,
    });
    expect(
      rerolled.type !== affixes[0].type || rerolled.value !== affixes[0].value,
    ).toBe(true);

    const salvage = computeSalvageYield({
      uid: 'u1',
      itemId: 'blade_wp_lv20',
      slotType: 'weapon',
      equippedSlot: null,
      quantity: 1,
      rarity: 'rare',
      enhanceLevel: 5,
      blessing: 0,
      affixes: [],
      legendaryAffixId: null,
      lockedRerollIndex: null,
    });
    expect(salvage.fragments).toBe(6 + 5 * 2);
    expect(salvage.rerollStones).toBe(2);
    expect(createDefaultParagon()).toEqual({ vitality: 0, might: 0, fortune: 0 });
    expect(HUMANOID_MOUNT_CALIBRATION.blade.weapon.boneName).toBe('R_Hand');
    expect(HUMANOID_MOUNT_CALIBRATION.blade.cloak.boneName).toBe('Spine02');
    expect(OPTIONAL_ASSET_MANIFEST.weapons).toMatchObject({
      blade_wp_lv1: './assets/models/weapons/blade/blade_wp_lv1.glb',
      blade_wp_lv10_righteous: './assets/models/weapons/blade/blade_wp_lv10_righteous.glb',
      blade_wp_lv10_evil: './assets/models/weapons/blade/blade_wp_lv10_evil.glb',
      blade_wp_lv30_righteous: './assets/models/weapons/blade/blade_wp_lv30_righteous.glb',
      blade_wp_lv30_evil: './assets/models/weapons/blade/blade_wp_lv30_evil.glb',
      blade_wp_lv100_righteous: './assets/models/weapons/blade/blade_wp_lv100_righteous.glb',
      blade_wp_lv100_evil: './assets/models/weapons/blade/blade_wp_lv100_evil.glb',
    });
    expect(Object.keys(OPTIONAL_ASSET_MANIFEST.weapons)).toHaveLength(21);
    expect(typeof OPTIONAL_ASSET_MANIFEST.cloaks).toBe('object');
  });

  it('filters and previews batch salvageable equipment with strict safety guards', () => {
    const mk = (
      uid: string,
      itemId: string,
      slotType: 'weapon' | 'armor' | 'gloves' | 'boots' | 'accessory' | 'cloak' | 'material',
      rarity: 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary',
      extra: Partial<{
        equippedSlot: 'weapon' | 'armor' | null;
        locked: boolean;
        enhanceLevel: number;
        legendaryAffixId: string | null;
      }> = {},
    ) => ({
      uid,
      itemId,
      slotType,
      equippedSlot: extra.equippedSlot ?? null,
      quantity: 1,
      rarity,
      enhanceLevel: extra.enhanceLevel ?? 0,
      blessing: 0,
      affixes: [],
      legendaryAffixId: (extra.legendaryAffixId ?? null) as never,
      lockedRerollIndex: null,
      ...(extra.locked ? { locked: true } : {}),
    });

    const items = [
      mk('w_common', 'straw_boots', 'boots', 'common'),
      mk('h_gl_uncommon', 'heavy_gl_lv10', 'gloves', 'uncommon'),
      mk('h_bt_rare', 'heavy_bt_lv10', 'boots', 'rare'),
      mk('l_gl_rare', 'light_gl_lv10', 'gloves', 'rare'),
      mk('sw_wp_uncommon', 'sword_wp_lv10', 'weapon', 'uncommon'),
      mk('bl_wp_rare', 'blade_wp_lv10', 'weapon', 'rare'),
      mk('locked_rare', 'heavy_gl_lv10', 'gloves', 'rare', { locked: true }),
      mk('enh_rare', 'heavy_bt_lv10', 'boots', 'rare', { enhanceLevel: 2 }),
      mk('eq_rare', 'blade_wp_lv10', 'weapon', 'rare', { equippedSlot: 'weapon' }),
      mk('affix_rare', 'blade_wp_lv10', 'weapon', 'rare', { legendaryAffixId: 'xuezhan_bafang' }),
      mk('epic_gl', 'heavy_gl_lv10', 'gloves', 'epic'),
      mk('leg_bt', 'heavy_bt_lv10', 'boots', 'legendary'),
      mk('mat_iron', 'refined_iron', 'material', 'common'),
    ];

    expect(isBatchSalvageableEquipment(items[1]!, 'common')).toBe(false);
    expect(isBatchSalvageableEquipment(items[1]!, 'uncommon')).toBe(true);
    expect(isBatchSalvageableEquipment(items[2]!, 'uncommon')).toBe(false);
    expect(isBatchSalvageableEquipment(items[2]!, 'rare')).toBe(true);

    // 永远排除锁定、强化、已穿戴、绝世词缀、紫装、橙装、材料
    for (const guarded of items.slice(6)) {
      expect(isBatchSalvageableEquipment(guarded, 'rare')).toBe(false);
    }

    // 默认包含本系重甲护腕/战靴在内的全部未锁定未强化白/绿/蓝装备
    const allRare = previewBatchSalvage(items, 'rare', { sect: 'blade', otherSectOnly: false });
    expect(allRare.uids).toEqual([
      'w_common',
      'h_gl_uncommon',
      'h_bt_rare',
      'l_gl_rare',
      'sw_wp_uncommon',
      'bl_wp_rare',
    ]);
    expect(allRare.count).toBe(6);
    expect(allRare.fragments).toBeGreaterThan(0);
    expect(allRare.silver).toBeGreaterThan(0);

    // 开启 otherSectOnly 时跳过本门派刀与重甲系护腕/战靴
    const otherOnly = previewBatchSalvage(items, 'rare', { sect: 'blade', otherSectOnly: true });
    expect(otherOnly.uids).toEqual(['l_gl_rare', 'sw_wp_uncommon']);
    expect(otherOnly.count).toBe(2);
  });
});
