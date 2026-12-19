import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ALL_SECT_IDS,
  ITEM_TEMPLATES,
  MONSTER_TEMPLATES,
  QUEST_DEFS,
  getNpcShopItems,
  getSpawnZonesForMap,
} from '@inksnow/shared';
import { getItemIconUrl } from './itemIcons.js';
import { ACTION_SKILL_ICON_URLS } from './skillIcons.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '../../public');

function assetExists(url: string): boolean {
  const rel = url.replace(/^\//, '');
  return fs.existsSync(path.join(PUBLIC_DIR, rel));
}

describe('Qingmo Town drop item icons & action skill icons coverage', () => {
  it('provides existing PNG icons for every starter_village monster drop and boss_chest_10 pool', () => {
    const itemIds = new Set<string>(['boss_chest_10', 'cloth_robe', 'wind_boots']);
    for (const zone of getSpawnZonesForMap('starter_village')) {
      const tpl = MONSTER_TEMPLATES[zone.monsterId];
      if (!tpl) continue;
      for (const drop of tpl.drops) {
        itemIds.add(drop.itemId);
        for (const poolId of drop.itemPool ?? []) {
          itemIds.add(poolId);
        }
      }
    }
    for (const sect of ALL_SECT_IDS) {
      itemIds.add(`${sect}_wp_lv10`);
      itemIds.add(sect === 'blade' ? 'iron_armor' : `${sect}_ar_lv7`);
    }

    for (const itemId of itemIds) {
      for (const faction of ['righteous', 'evil'] as const) {
        const url = getItemIconUrl(itemId, faction);
        expect(url, `missing icon mapping for ${itemId} (${faction})`).not.toBeNull();
        expect(assetExists(url!), `missing icon file ${url} for ${itemId}`).toBe(true);
      }
    }
  });

  it('provides existing PNG icons for meditate, recall, and pickup action buttons', () => {
    for (const [key, url] of Object.entries(ACTION_SKILL_ICON_URLS)) {
      expect(assetExists(url), `missing action skill icon ${key}: ${url}`).toBe(true);
    }
  });

  it('provides existing PNG icons for 100% of materials, consumables, quests, and accessories', () => {
    const coveredCategories = new Set(['material', 'consumable', 'quest', 'accessory']);
    const checked = Object.values(ITEM_TEMPLATES).filter((tpl) =>
      coveredCategories.has(tpl.category),
    );
    expect(checked.length).toBeGreaterThan(0);

    for (const tpl of checked) {
      for (const faction of ['righteous', 'evil'] as const) {
        const url = getItemIconUrl(tpl.id, faction);
        expect(url, `missing icon mapping for ${tpl.id} (${tpl.category}, ${faction})`).not.toBeNull();
        expect(assetExists(url!), `missing icon file ${url} for ${tpl.id}`).toBe(true);
      }
    }
  });

  it('provides existing PNG icons for qian_manguan shop, Q1-Q6/T1 rewards, and all Lv.1-9 starter equipment', () => {
    const itemIds = new Set<string>();
    for (const sect of ALL_SECT_IDS) {
      for (const entry of getNpcShopItems('qian_manguan', sect)) {
        itemIds.add(entry);
      }
    }
    for (const quest of Object.values(QUEST_DEFS)) {
      if (!/^(Q[1-6]|T1)$/.test(quest.id)) continue;
      for (const reward of quest.rewardItems ?? []) {
        itemIds.add(reward.itemId);
      }
    }
    for (const tpl of Object.values(ITEM_TEMPLATES)) {
      if (tpl.levelReq <= 9) {
        itemIds.add(tpl.id);
      }
    }

    for (const itemId of itemIds) {
      for (const faction of ['righteous', 'evil'] as const) {
        const url = getItemIconUrl(itemId, faction);
        expect(url, `missing icon mapping for ${itemId} (${faction})`).not.toBeNull();
        expect(assetExists(url!), `missing icon file ${url} for ${itemId}`).toBe(true);
      }
    }
  });

  it('provides existing PNG icons for 100% of ALL ITEM_TEMPLATES (279/279) across both factions', () => {
    const allItems = Object.values(ITEM_TEMPLATES);
    expect(allItems.length).toBeGreaterThanOrEqual(279);
    for (const tpl of allItems) {
      for (const faction of ['righteous', 'evil'] as const) {
        const url = getItemIconUrl(tpl.id, faction);
        expect(url, `missing icon mapping for ${tpl.id} (${tpl.category}, ${faction})`).not.toBeNull();
        expect(assetExists(url!), `missing icon file ${url} for ${tpl.id}`).toBe(true);
      }
    }
  });
});
