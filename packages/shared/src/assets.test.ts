import { describe, expect, it } from 'vitest';
import {
  ALL_CLOAK_DYES,
  ALL_SECT_IDS,
  CLOAK_DYE_PALETTE,
  ENHANCE_VFX_TIERS,
  HUMANOID_MOUNT_CALIBRATION,
  buildCharacterModelKey,
  getEnhanceVfxSpec,
  resolveCharacterModelUrl,
  resolveCloakVisual,
  resolveSceneAssetUrl,
  resolveWeaponVisual,
} from './index.js';

describe('character & equipment visual resolvers', () => {
  it('builds exact keys for tier 0 and tier 1..5 factions', () => {
    expect(buildCharacterModelKey('blade', 'male', 0, 'none')).toBe('blade_male_t0');
    expect(buildCharacterModelKey('sword', 'female', 0, 'righteous')).toBe('sword_female_t0');
    expect(buildCharacterModelKey('sword', 'female', 1, 'righteous')).toBe(
      'sword_female_t1_righteous',
    );
    expect(buildCharacterModelKey('twinblade', 'male', 5, 'evil')).toBe('twinblade_male_t5_evil');
  });

  it('resolves character models across all 5 fallback tiers cleanly', () => {
    const mockManifest = {
      blade_male_t0: './assets/models/characters/blade.glb',
      sword_male_t0: './assets/models/characters/sword_male_t0.glb',
      sword_female_t0: './assets/models/characters/sword_female_t0.glb',
      sword_female_t1_righteous: './assets/models/characters/sword_female_t1_righteous.glb',
      sword_female_t3_righteous: './assets/models/characters/sword_female_t3_righteous.glb',
    };

    // 1. Exact match
    const exact = resolveCharacterModelUrl({
      sect: 'sword',
      gender: 'female',
      jobTier: 3,
      faction: 'righteous',
      manifest: mockManifest,
    });
    expect(exact).toEqual({
      key: 'sword_female_t3_righteous',
      requestedKey: 'sword_female_t3_righteous',
      url: './assets/models/characters/sword_female_t3_righteous.glb',
      isFallback: false,
    });

    // 2. Same faction downward step (t2 -> t1)
    const stepDown = resolveCharacterModelUrl({
      sect: 'sword',
      gender: 'female',
      jobTier: 2,
      faction: 'righteous',
      manifest: mockManifest,
    });
    expect(stepDown.key).toBe('sword_female_t1_righteous');
    expect(stepDown.isFallback).toBe(true);

    // 3. Fall back to same-sect same-gender t0 when evil faction models do not exist yet
    const toBase = resolveCharacterModelUrl({
      sect: 'sword',
      gender: 'female',
      jobTier: 4,
      faction: 'evil',
      manifest: mockManifest,
    });
    expect(toBase.key).toBe('sword_female_t0');
    expect(toBase.isFallback).toBe(true);

    // 4. Fall back to opposite-gender t0 in same sect
    const crossGender = resolveCharacterModelUrl({
      sect: 'sword',
      gender: 'female',
      jobTier: 1,
      faction: 'evil',
      manifest: {
        blade_male_t0: './assets/models/characters/blade.glb',
        sword_male_t0: './assets/models/characters/sword_male_t0.glb',
      },
    });
    expect(crossGender.key).toBe('sword_male_t0');
    expect(crossGender.isFallback).toBe(true);

    // 5. Final fallback to blade_male_t0
    const ultimate = resolveCharacterModelUrl({
      sect: 'bow',
      gender: 'female',
      jobTier: 5,
      faction: 'evil',
      manifest: {
        blade_male_t0: './assets/models/characters/blade.glb',
      },
    });
    expect(ultimate.key).toBe('blade_male_t0');
    expect(ultimate.url).toBe('./assets/models/characters/blade.glb');
    expect(ultimate.isFallback).toBe(true);
  });

  it('calibrates mounts for all 6 sects including bow left-hand and twinblade dual-wield', () => {
    for (const sect of ALL_SECT_IDS) {
      expect(HUMANOID_MOUNT_CALIBRATION[sect]).toBeDefined();
      expect(HUMANOID_MOUNT_CALIBRATION[sect].cloak.boneName).toBe('Spine02');
    }
    expect(HUMANOID_MOUNT_CALIBRATION.bow.weapon.boneName).toBe('L_Hand');
    expect(HUMANOID_MOUNT_CALIBRATION.twinblade.weapon.boneName).toBe('R_Hand');
    expect(HUMANOID_MOUNT_CALIBRATION.twinblade.offhandWeapon?.boneName).toBe('L_Hand');
  });

  it('maps weapons across 6 visual tiers (t0..t5) and cloaks across 6 tiers', () => {
    const mockWeapons = {
      blade_wp_t0: './assets/models/weapons/blade/blade_wp_t0.glb',
      blade_wp_t1: './assets/models/weapons/blade/blade_wp_t1.glb',
      bow_wp_t1: './assets/models/weapons/bow/bow_wp_t1.glb',
      bow_wp_t5: './assets/models/weapons/bow/bow_wp_t5.glb',
    };
    const mockCloaks: Record<string, string> = {
      cloak_t1_righteous: './assets/models/cloaks/cloak_t1_righteous.glb',
      cloak_t3_evil: './assets/models/cloaks/cloak_t3_evil.glb',
      cloak_t5_righteous: './assets/models/cloaks/cloak_t5_righteous.glb',
      cloak_t5_evil: './assets/models/cloaks/cloak_t5_evil.glb',
      cloak_t6_righteous: './assets/models/cloaks/cloak_t6_righteous.glb',
      cloak_t6_evil: './assets/models/cloaks/cloak_t6_evil.glb',
    };

    expect(resolveWeaponVisual('wood_blade', 'blade', mockWeapons)).toMatchObject({
      tier: 0,
      modelKey: 'blade_wp_t0',
      url: './assets/models/weapons/blade/blade_wp_t0.glb',
      metallicBoost: 0,
    });
    expect(resolveWeaponVisual('', 'bow', mockWeapons)).toMatchObject({
      tier: 0,
      modelKey: 'bow_wp_t0',
      url: './assets/models/weapons/bow/bow_wp_t1.glb',
    });
    expect(resolveWeaponVisual('blade_wp_lv10', 'blade', mockWeapons)).toMatchObject({
      tier: 1,
      modelKey: 'blade_wp_t1',
      url: './assets/models/weapons/blade/blade_wp_t1.glb',
    });
    expect(resolveWeaponVisual('blade_wp_lv20', 'blade', mockWeapons).tier).toBe(2);
    expect(resolveWeaponVisual('blade_wp_lv40', 'blade', mockWeapons).tier).toBe(3);
    expect(resolveWeaponVisual('blade_wp_lv60', 'blade', mockWeapons).tier).toBe(4);
    expect(resolveWeaponVisual('blade_wp_lv80', 'blade', mockWeapons).tier).toBe(5);
    expect(resolveWeaponVisual('bow_wp_lv100', 'bow', mockWeapons)).toMatchObject({
      tier: 5,
      modelKey: 'bow_wp_t5',
      url: './assets/models/weapons/bow/bow_wp_t5.glb',
    });

    expect(resolveCloakVisual('cloak_lv10', 'righteous', mockCloaks)).toMatchObject({
      tier: 1,
      modelKey: 'cloak_t1_righteous',
      url: './assets/models/cloaks/cloak_t1_righteous.glb',
    });
    expect(resolveCloakVisual('cloak_lv20', 'righteous', mockCloaks).tier).toBe(2);
    expect(resolveCloakVisual('cloak_lv40', 'evil', mockCloaks)).toMatchObject({
      tier: 3,
      modelKey: 'cloak_t3_evil',
      url: './assets/models/cloaks/cloak_t3_evil.glb',
    });
    expect(resolveCloakVisual('cloak_lv60', 'righteous', mockCloaks).tier).toBe(4);
    expect(resolveCloakVisual('cloak_lv80', 'evil', mockCloaks)).toMatchObject({
      tier: 5,
      modelKey: 'cloak_t5_evil',
      url: './assets/models/cloaks/cloak_t5_evil.glb',
    });
    expect(resolveCloakVisual('cloak_lv100', 'evil', mockCloaks)).toMatchObject({
      tier: 6,
      modelKey: 'cloak_t6_evil',
      url: './assets/models/cloaks/cloak_t6_evil.glb',
    });
    expect(resolveCloakVisual('', 'righteous', mockCloaks).url).toBeNull();
  });

  it('resolves live blade weapons across Lv.1 and Lv.10..100 with righteous/evil/none factions', () => {
    expect(resolveWeaponVisual('wood_blade', 'blade', undefined, 'none')).toMatchObject({
      tier: 0,
      modelKey: 'blade_wp_lv1',
      url: './assets/models/weapons/blade/blade_wp_lv1.glb',
    });

    const tierItems: Array<[number, number, string]> = [
      [1, 10, 'blade_wp_lv10'],
      [2, 20, 'blade_wp_lv20'],
      [2, 30, 'blade_wp_lv30'],
      [3, 40, 'blade_wp_lv40'],
      [3, 50, 'blade_wp_lv50'],
      [4, 60, 'blade_wp_lv60'],
      [4, 70, 'blade_wp_lv70'],
      [5, 80, 'blade_wp_lv80'],
      [5, 90, 'blade_wp_lv90'],
      [5, 100, 'blade_wp_lv100'],
    ];

    for (const [tier, lv, itemId] of tierItems) {
      expect(resolveWeaponVisual(itemId, 'blade', undefined, 'righteous')).toMatchObject({
        tier,
        modelKey: `blade_wp_lv${lv}_righteous`,
        url: `./assets/models/weapons/blade/blade_wp_lv${lv}_righteous.glb`,
      });
      expect(resolveWeaponVisual(itemId, 'blade', undefined, 'evil')).toMatchObject({
        tier,
        modelKey: `blade_wp_lv${lv}_evil`,
        url: `./assets/models/weapons/blade/blade_wp_lv${lv}_evil.glb`,
      });
      expect(resolveWeaponVisual(itemId, 'blade', undefined, 'none')).toMatchObject({
        tier,
        modelKey: `blade_wp_lv${lv}_righteous`,
        url: `./assets/models/weapons/blade/blade_wp_lv${lv}_righteous.glb`,
      });
    }
  });

  it('provides 11 dual-faction cloak dyes and 7 enhancement VFX tiers', () => {
    expect(ALL_CLOAK_DYES).toHaveLength(11);
    expect(CLOAK_DYE_PALETTE.default.faction).toBe('any');
    expect(CLOAK_DYE_PALETTE.qingyun_blue.faction).toBe('righteous');
    expect(CLOAK_DYE_PALETTE.chixiao_red.faction).toBe('evil');

    expect(ENHANCE_VFX_TIERS).toHaveLength(8);
    expect(getEnhanceVfxSpec(0).tier).toBe(0);
    expect(getEnhanceVfxSpec(3).tier).toBe(1);
    expect(getEnhanceVfxSpec(5).tier).toBe(2);
    expect(getEnhanceVfxSpec(7).tier).toBe(3);
    expect(getEnhanceVfxSpec(9).tier).toBe(4);
    expect(getEnhanceVfxSpec(10).auraRing).toBe('double');
    expect(getEnhanceVfxSpec(12, 'righteous').primaryHex).toBe('#7dd3fc');
    expect(getEnhanceVfxSpec(12, 'evil').primaryHex).toBe('#f43f5e');
    expect(getEnhanceVfxSpec(15).rainbowCycle).toBe(true);
  });

  it('resolves optional scene GLB assets cleanly without 404 defaults', () => {
    expect(resolveSceneAssetUrl('sv_wood_bridge')).toBeNull();
    expect(resolveSceneAssetUrl('sv_moxue_hall')).toBeNull();
    expect(resolveSceneAssetUrl('sv_town_gate')).toBeNull();
    expect(
      resolveSceneAssetUrl('sv_town_gate', {
        sv_town_gate: './assets/models/env/sv_town_gate.glb',
      }),
    ).toBe('./assets/models/env/sv_town_gate.glb');
  });
});
