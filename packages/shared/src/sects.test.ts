import { describe, expect, it } from 'vitest';
import {
  ALL_LEGENDARY_AFFIXES,
  ALL_QIGONGS,
  ALL_SECT_IDS,
  ALL_SKILLS,
  ITEM_TEMPLATES,
  LEGENDARY_AFFIXES_BY_SECT,
  NPC_SHOPS,
  QIGONG_ORDER_BY_SECT,
  SECT_CONFIGS,
  SECT_LABELS,
  SKILL_ORDER_BY_SECT,
  computeDerivedStats,
  createDefaultParagon,
  createDefaultQigongForSect,
  getItemDisplayName,
  getNpcShopItems,
} from './index.js';

describe('P2-1 complete 6-sect tables (skills, 72 qigong, Lv.1-100 equipment & 24 legendary affixes)', () => {
  it('covers all 6 sects with complete skill sets & 72 qigong definitions', () => {
    expect(ALL_SECT_IDS).toEqual(['blade', 'sword', 'spear', 'medic', 'bow', 'twinblade']);
    let totalQigong = 0;
    let totalSkills = 0;

    for (const sect of ALL_SECT_IDS) {
      expect(SECT_LABELS[sect]).toBeTruthy();
      expect(SECT_CONFIGS[sect].id).toBe(sect);
      expect(SECT_CONFIGS[sect].basicIntervalSec).toBe(0.65);

      const skills = SKILL_ORDER_BY_SECT[sect];
      expect(skills.length).toBe(sect === 'blade' ? 9 : 8);
      for (const skId of skills) {
        const def = ALL_SKILLS[skId];
        expect(def).toBeDefined();
        expect(def.sect).toBe(sect);
        expect(def.name.length).toBeGreaterThan(0);
        expect(def.cooldownSec).toBe(def.hotkey === 'A' ? 0.65 : 1);
        totalSkills++;
      }

      const qgs = QIGONG_ORDER_BY_SECT[sect];
      expect(qgs).toHaveLength(12);
      for (const qId of qgs) {
        const qDef = ALL_QIGONGS[qId];
        expect(qDef).toBeDefined();
        expect(qDef.sect).toBe(sect);
        expect(qDef.maxLevel).toBe(40);
        totalQigong++;
      }
    }

    expect(totalSkills).toBe(49);
    expect(totalQigong).toBe(72);
    expect(Object.keys(ALL_QIGONGS)).toHaveLength(72);
  });

  it('contains all 24 legendary affixes (4 per sect) and full Lv.1-100 equipment per sect', () => {
    expect(Object.keys(ALL_LEGENDARY_AFFIXES)).toHaveLength(24);
    for (const sect of ALL_SECT_IDS) {
      const affixes = LEGENDARY_AFFIXES_BY_SECT[sect];
      expect(affixes).toHaveLength(4);
      for (const id of affixes) {
        expect(ALL_LEGENDARY_AFFIXES[id].sect).toBe(sect);
        expect(ALL_LEGENDARY_AFFIXES[id].name.length).toBeGreaterThan(0);
      }

      const cfg = SECT_CONFIGS[sect];
      expect(ITEM_TEMPLATES[cfg.starterWeaponId]).toBeDefined();
      expect(ITEM_TEMPLATES[cfg.starterArmorId]).toBeDefined();

      // 重刀仅保留 Lv.1 新手木刀，其余门派新手 1/3/5/7/9 兵器 + 1/4/7 衣甲 + 10..100 十阶兵器与衣甲
      const starterWeaponLevels = sect === 'blade' ? [1] : [1, 3, 5, 7, 9];
      for (const lv of starterWeaponLevels) {
        const wpId = sect === 'blade' ? 'wood_blade' : `${sect}_wp_lv${lv}`;
        expect(ITEM_TEMPLATES[wpId]).toBeDefined();
      }
      for (const lv of [1, 4, 7]) {
        const arId =
          sect === 'blade'
            ? ({ 1: 'cloth_robe', 4: 'blue_armor', 7: 'iron_armor' }[lv]!)
            : `${sect}_ar_lv${lv}`;
        expect(ITEM_TEMPLATES[arId]).toBeDefined();
      }
      for (let lv = 10; lv <= 100; lv += 10) {
        expect(ITEM_TEMPLATES[`${sect}_wp_lv${lv}`]).toBeDefined();
        expect(ITEM_TEMPLATES[`${sect}_ar_lv${lv}`]).toBeDefined();
      }
    }

    for (const cls of ['heavy', 'light', 'robe'] as const) {
      for (let lv = 10; lv <= 100; lv += 10) {
        expect(ITEM_TEMPLATES[`${cls}_gl_lv${lv}`]).toBeDefined();
        expect(ITEM_TEMPLATES[`${cls}_bt_lv${lv}`]).toBeDefined();
      }
    }
  });

  it('computes monotonic Lv.1 -> Lv.100 derived stats for all 6 sects', () => {
    for (const sect of ALL_SECT_IDS) {
      const cfg = SECT_CONFIGS[sect];
      const qgEmpty = createDefaultQigongForSect(sect);
      const lv1 = computeDerivedStats({
        sect,
        level: 1,
        jobTier: 0,
        qigong: qgEmpty,
        paragon: createDefaultParagon(),
        equipped: {},
      });

      const qgMax = { ...qgEmpty };
      for (const qId of QIGONG_ORDER_BY_SECT[sect]) {
        qgMax[qId] = 40;
      }
      const lv100 = computeDerivedStats({
        sect,
        level: 100,
        jobTier: 5,
        qigong: qgMax,
        paragon: createDefaultParagon(),
        equipped: {},
        isRageActive: true,
        isQinggongActive: true,
      });

      expect(lv1.maxHp).toBeGreaterThan(0);
      expect(lv100.maxHp).toBeGreaterThan(lv1.maxHp);
      expect(lv100.atkMax).toBeGreaterThan(lv1.atkMax);
      expect(lv100.def).toBeGreaterThan(lv1.def);
      expect(lv100.cooldownReduction).toBeLessThanOrEqual(0.4);
      expect(Number.isFinite(lv100.moveSpeed)).toBe(true);
      expect(cfg.basicRange).toBeGreaterThan(0);
    }
  });

  it('resolves blade Lv.1-100 faction dual display names for neutral, righteous, and evil players', () => {
    expect(getItemDisplayName(ITEM_TEMPLATES.wood_blade)).toBe('新手木刀');
    expect(getItemDisplayName(ITEM_TEMPLATES.wood_blade, 'righteous')).toBe('新手木刀');
    expect(getItemDisplayName(ITEM_TEMPLATES.wood_blade, 'evil')).toBe('新手木刀');

    expect(getItemDisplayName(ITEM_TEMPLATES.blade_wp_lv10)).toBe('破风重刀');
    expect(getItemDisplayName(ITEM_TEMPLATES.blade_wp_lv10, 'none')).toBe('破风重刀');
    expect(getItemDisplayName(ITEM_TEMPLATES.blade_wp_lv10, 'righteous')).toBe('映雪破风刀');
    expect(getItemDisplayName(ITEM_TEMPLATES.blade_wp_lv10, 'evil')).toBe('玄铁烈风刀');

    expect(getItemDisplayName(ITEM_TEMPLATES.blade_wp_lv100)).toBe('绝世 · 断苍神刀');
    expect(getItemDisplayName(ITEM_TEMPLATES.blade_wp_lv100, 'righteous')).toBe('绝世 · 墨雪断苍刀');
    expect(getItemDisplayName(ITEM_TEMPLATES.blade_wp_lv100, 'evil')).toBe('绝世 · 赤霄断苍刀');

    for (let lv = 10; lv <= 100; lv += 10) {
      const tpl = ITEM_TEMPLATES[`blade_wp_lv${lv}`];
      expect(tpl).toBeDefined();
      expect(tpl.factionNames?.righteous).toBeTruthy();
      expect(tpl.factionNames?.evil).toBeTruthy();
      expect(tpl.factionNames?.righteous).not.toBe(tpl.factionNames?.evil);
      expect(tpl.factionNames?.righteous).not.toBe(tpl.name);
      expect(tpl.factionNames?.evil).not.toBe(tpl.name);
    }
  });

  it('adapts NPC shop weapons, armors, and armor-class gear per player sect without duplicating multi-sect shops', () => {
    for (const sect of ALL_SECT_IDS) {
      const qmItems = getNpcShopItems('qian_manguan', sect);
      expect(qmItems.length).toBeGreaterThan(0);
      expect(new Set(qmItems).size).toBe(qmItems.length);
      for (const itemId of qmItems) {
        const tpl = ITEM_TEMPLATES[itemId];
        expect(tpl, `missing item template ${itemId} for ${sect}`).toBeDefined();
        expect(tpl.buyPrice).toBeGreaterThan(0);
        if (tpl.sectReq) {
          expect(tpl.sectReq).toBe(sect);
        }
      }

      if (sect === 'blade') {
        expect(qmItems).toEqual(
          expect.arrayContaining(['wood_blade', 'cloth_robe', 'blue_armor', 'iron_armor']),
        );
      } else {
        expect(qmItems).toEqual(
          expect.arrayContaining([
            `${sect}_wp_lv1`,
            `${sect}_ar_lv1`,
            `${sect}_ar_lv4`,
            `${sect}_ar_lv7`,
          ]),
        );
        expect(qmItems).not.toContain('wood_blade');
        expect(qmItems).not.toContain('cloth_robe');
        expect(qmItems).not.toContain('blue_armor');
        expect(qmItems).not.toContain('iron_armor');
      }

      const hxmItems = getNpcShopItems('hua_xiaoman', sect);
      expect(new Set(hxmItems).size).toBe(hxmItems.length);
      const armorClass = SECT_CONFIGS[sect].armorClass;
      expect(hxmItems).toEqual(
        expect.arrayContaining([
          `${sect}_wp_lv10`,
          `${sect}_wp_lv20`,
          `${sect}_ar_lv10`,
          `${sect}_ar_lv20`,
          `${armorClass}_gl_lv10`,
          `${armorClass}_gl_lv20`,
          `${armorClass}_bt_lv10`,
          `${armorClass}_bt_lv20`,
        ]),
      );
      for (const itemId of hxmItems) {
        const tpl = ITEM_TEMPLATES[itemId];
        expect(tpl).toBeDefined();
        if (tpl.sectReq) expect(tpl.sectReq).toBe(sect);
        if (tpl.armorClassReq) expect(tpl.armorClassReq).toBe(armorClass);
      }
    }

    // 多门派全列商店保持原样不重复
    expect(getNpcShopItems('song_renbo', 'sword')).toEqual(NPC_SHOPS.song_renbo);
  });
});
