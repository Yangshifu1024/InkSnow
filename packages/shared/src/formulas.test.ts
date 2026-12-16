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
  createDefaultParagon,
  createDefaultQigong,
  expRequiredForParagon,
  expToNextLevel,
  getSpawnZonesForMap,
  isLevelLockedByTier,
  isZeroRewardDelta,
  levelDeltaExpMultiplier,
  partyPoolMultiplier,
  rollItemAffixes,
  rollSingleAffix,
  totalQigongPointsForLevel,
} from './index.js';

describe('@inksnow/shared formulas & tables', () => {
  it('matches spawn counts: 159 in starter_village and 118 in taoxi_road', () => {
    const svTotal = getSpawnZonesForMap('starter_village').reduce(
      (sum, z) => sum + z.count,
      0,
    );
    const txTotal = getSpawnZonesForMap('taoxi_road').reduce(
      (sum, z) => sum + z.count,
      0,
    );
    expect(svTotal).toBe(159);
    expect(txTotal).toBe(118);
    expect(
      getSpawnZonesForMap('starter_village').length +
        getSpawnZonesForMap('taoxi_road').length,
    ).toBe(22);
    expect(SPAWN_ZONES.length).toBe(80);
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

    expect(sumRange(1, 9)).toBeGreaterThan(15000);
    expect(sumRange(1, 9)).toBeLessThan(22000);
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

    expect(isZeroRewardDelta(12, 1)).toBe(true);
    expect(levelDeltaExpMultiplier(12, 1)).toBe(0);
    expect(levelDeltaExpMultiplier(11, 1)).toBe(1);
    expect(levelDeltaExpMultiplier(5, 10)).toBeCloseTo(1.15);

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
      canPlayerAttackPlayer({ mapId: 'starter_village', attacker: base, target: enemy }).allowed,
    ).toBe(false);
    expect(
      canPlayerAttackPlayer({
        mapId: 'taoxi_road',
        attacker: { ...base, x: 5, z: 5 },
        target: enemy,
      }).allowed,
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
      blade_wp_t0: './assets/models/weapons/blade/blade_wp_t0.glb',
      blade_wp_t1_righteous: './assets/models/weapons/blade/blade_wp_t1_righteous.glb',
      blade_wp_t1_evil: './assets/models/weapons/blade/blade_wp_t1_evil.glb',
      blade_wp_t2_righteous: './assets/models/weapons/blade/blade_wp_t2_righteous.glb',
      blade_wp_t2_evil: './assets/models/weapons/blade/blade_wp_t2_evil.glb',
      blade_wp_t3_righteous: './assets/models/weapons/blade/blade_wp_t3_righteous.glb',
      blade_wp_t3_evil: './assets/models/weapons/blade/blade_wp_t3_evil.glb',
      blade_wp_t4_righteous: './assets/models/weapons/blade/blade_wp_t4_righteous.glb',
      blade_wp_t4_evil: './assets/models/weapons/blade/blade_wp_t4_evil.glb',
      blade_wp_t5_righteous: './assets/models/weapons/blade/blade_wp_t5_righteous.glb',
      blade_wp_t5_evil: './assets/models/weapons/blade/blade_wp_t5_evil.glb',
    });
    expect(typeof OPTIONAL_ASSET_MANIFEST.cloaks).toBe('object');
  });
});
