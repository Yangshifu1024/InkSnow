import { describe, expect, it } from 'vitest';
import {
  ALL_SECT_IDS,
  ENTITY_ASSET_MANIFEST,
  HUMANOID_MOUNT_CALIBRATION,
  ITEM_TEMPLATES,
  MAP_ORDER,
  MONSTER_TEMPLATES,
  NPC_SHOPS,
  QUEST_DEFS,
  QUEST_ORDER,
  SPAWN_ZONES,
  WORLD_MAPS,
  WORLD_NPCS,
  getStarterVillageCreekCenterX,
  getTerrainHeight,
  scaleMonsterTemplateForParagonTier,
  type MapId,
} from './index.js';

describe('P3 full world roster, spawns & terrain height', () => {
  it('defines all 11 maps and 56 NPCs within valid map bounds', () => {
    expect(MAP_ORDER.length).toBe(11);
    expect(Object.keys(WORLD_MAPS).length).toBe(11);
    expect(Object.keys(WORLD_NPCS).length).toBe(56);

    for (const npc of Object.values(WORLD_NPCS)) {
      const map = WORLD_MAPS[npc.mapId];
      expect(map).toBeDefined();
      expect(Math.abs(npc.x)).toBeLessThanOrEqual(map.halfExtent);
      expect(Math.abs(npc.z)).toBeLessThanOrEqual(map.halfExtent);
    }
  });

  it('spawns exact 4,124 monsters and 165 bosses across all 11 domains', () => {
    const expectedByMap: Record<MapId, { total: number; bosses: number }> = {
      starter_village: { total: 617, bosses: 48 },
      taoxi_road: { total: 354, bosses: 12 },
      cuisong_forest: { total: 360, bosses: 12 },
      redmaple_valley: { total: 354, bosses: 12 },
      waterfall_plank: { total: 354, bosses: 12 },
      bamboo_mist: { total: 366, bosses: 12 },
      herb_marsh: { total: 366, bosses: 12 },
      crimson_forge: { total: 366, bosses: 12 },
      snowlisten_pass: { total: 366, bosses: 12 },
      snow_summit: { total: 366, bosses: 12 },
      paragon_realm: { total: 255, bosses: 9 },
    };

    const counts: Record<string, { total: number; bosses: number }> = {};
    let grandTotal = 0;
    let grandBosses = 0;

    for (const zone of SPAWN_ZONES) {
      const tpl = MONSTER_TEMPLATES[zone.monsterId];
      expect(tpl, `missing template ${zone.monsterId}`).toBeDefined();
      counts[zone.mapId] ??= { total: 0, bosses: 0 };
      counts[zone.mapId].total += zone.count;
      grandTotal += zone.count;
      if (tpl.isBoss) {
        counts[zone.mapId].bosses += zone.count;
        grandBosses += zone.count;
      }
    }

    for (const mapId of MAP_ORDER) {
      expect(counts[mapId]).toEqual(expectedByMap[mapId]);
    }
    expect(grandTotal).toBe(4124);
    expect(grandBosses).toBe(165);
  });

  it('keeps every monster drop and merchant shop item valid in ITEM_TEMPLATES', () => {
    for (const tpl of Object.values(MONSTER_TEMPLATES)) {
      for (const drop of tpl.drops) {
        expect(ITEM_TEMPLATES[drop.itemId], `bad drop ${drop.itemId} on ${tpl.id}`).toBeDefined();
        for (const poolId of drop.itemPool ?? []) {
          expect(ITEM_TEMPLATES[poolId], `bad drop pool item ${poolId} on ${tpl.id}`).toBeDefined();
        }
      }
    }
    for (const [npcId, items] of Object.entries(NPC_SHOPS)) {
      expect(WORLD_NPCS[npcId], `unknown shop npc ${npcId}`).toBeDefined();
      for (const itemId of items) {
        expect(ITEM_TEMPLATES[itemId], `bad shop item ${itemId} on ${npcId}`).toBeDefined();
      }
    }
  });

  it('covers all 6 sects in Qingmo Town sect-restricted drop pools', () => {
    const boarArmorPool = MONSTER_TEMPLATES.boar.drops.find((d) => d.itemId === 'blue_armor')?.itemPool ?? [];
    const wolfArmorPool = MONSTER_TEMPLATES.grey_wolf.drops.find((d) => d.itemId === 'iron_armor')?.itemPool ?? [];
    const bullWeaponPool = MONSTER_TEMPLATES.mad_bull.drops.find((d) => d.itemId === 'blade_wp_lv10')?.itemPool ?? [];
    const bullArmorPool = MONSTER_TEMPLATES.mad_bull.drops.find((d) => d.itemId === 'iron_armor')?.itemPool ?? [];

    for (const pool of [boarArmorPool, wolfArmorPool, bullWeaponPool, bullArmorPool]) {
      expect(pool).toHaveLength(ALL_SECT_IDS.length);
      const sects = new Set(pool.map((id) => ITEM_TEMPLATES[id].sectReq));
      expect(sects).toEqual(new Set(ALL_SECT_IDS));
    }
  });

  it('covers all 6 sects & armor classes in taoxi_road drop pools and scales stats above grey_wolf', () => {
    const banditArmorPool = MONSTER_TEMPLATES.taoxi_bandit.drops.find((d) => d.itemId === 'blade_ar_lv10')?.itemPool ?? [];
    const leopardWeaponPool = MONSTER_TEMPLATES.taoxi_leopard.drops.find((d) => d.itemId === 'blade_wp_lv10')?.itemPool ?? [];
    const chieftainWeaponPool = MONSTER_TEMPLATES.taoxi_chieftain.drops.find((d) => d.itemId === 'blade_wp_lv20')?.itemPool ?? [];
    const chieftainArmorPool = MONSTER_TEMPLATES.taoxi_chieftain.drops.find((d) => d.itemId === 'blade_ar_lv20')?.itemPool ?? [];
    for (const pool of [banditArmorPool, leopardWeaponPool, chieftainWeaponPool, chieftainArmorPool]) {
      expect(pool).toHaveLength(ALL_SECT_IDS.length);
      const sects = new Set(pool.map((id) => ITEM_TEMPLATES[id].sectReq));
      expect(sects).toEqual(new Set(ALL_SECT_IDS));
    }

    const patrolGlovesPool = MONSTER_TEMPLATES.taoxi_patrol.drops.find((d) => d.itemId === 'heavy_gl_lv10')?.itemPool ?? [];
    const patrolBootsPool = MONSTER_TEMPLATES.taoxi_patrol.drops.find((d) => d.itemId === 'heavy_bt_lv10')?.itemPool ?? [];
    for (const pool of [patrolGlovesPool, patrolBootsPool]) {
      expect(pool).toHaveLength(3);
      const classes = new Set(pool.map((id) => ITEM_TEMPLATES[id].armorClassReq));
      expect(classes).toEqual(new Set(['heavy', 'light', 'robe']));
    }

    const wolf = MONSTER_TEMPLATES.grey_wolf;
    const bandit = MONSTER_TEMPLATES.taoxi_bandit;
    const patrol = MONSTER_TEMPLATES.taoxi_patrol;
    const leopard = MONSTER_TEMPLATES.taoxi_leopard;
    const chieftain = MONSTER_TEMPLATES.taoxi_chieftain;
    expect(bandit.maxHp).toBeGreaterThan(wolf.maxHp);
    expect(bandit.atk).toBeGreaterThan(wolf.atk);
    expect(patrol.maxHp).toBeGreaterThan(bandit.maxHp);
    expect(leopard.maxHp).toBeGreaterThan(patrol.maxHp);
    expect(chieftain.maxHp).toBeGreaterThan(leopard.maxHp);
    expect(patrol.atk).toBeGreaterThan(bandit.atk);
    expect(leopard.atk).toBeGreaterThan(patrol.atk);
    expect(chieftain.atk).toBeGreaterThan(leopard.atk);
  });

  it('scales paragon_realm templates smoothly across tiers and lifts snow_summit terrain northwards', () => {
    const base = MONSTER_TEMPLATES.paragon_wujixuezun;
    const t1 = scaleMonsterTemplateForParagonTier(base, 1);
    const t5 = scaleMonsterTemplateForParagonTier(base, 5);
    expect(t1.level).toBe(100);
    expect(t5.level).toBe(140);
    expect(t5.maxHp).toBeGreaterThan(t1.maxHp * 2.5);
    expect(t5.atk).toBeGreaterThan(t1.atk * 2);

    expect(getTerrainHeight('snow_summit', 0, 195)).toBe(0);
    expect(getTerrainHeight('snow_summit', -150, -195)).toBeGreaterThan(8);
  });

  it('defines all 44 quests across 01-10 domains and paragon_realm with valid refs', () => {
    expect(QUEST_ORDER.length).toBe(44);
    expect(Object.keys(QUEST_DEFS).length).toBe(44);
    expect(WORLD_NPCS.wuji_jieyinshi.services).toContain('quests');

    const monsterIds = Object.keys(MONSTER_TEMPLATES);
    for (const qId of QUEST_ORDER) {
      const q = QUEST_DEFS[qId];
      expect(q, `missing quest ${qId}`).toBeDefined();
      expect(WORLD_NPCS[q.giverNpcId], `bad giver ${q.giverNpcId} on ${q.id}`).toBeDefined();
      expect(WORLD_NPCS[q.turnInNpcId], `bad turnIn ${q.turnInNpcId} on ${q.id}`).toBeDefined();
      expect(WORLD_NPCS[q.giverNpcId].services).toContain('quests');
      if (q.prereqQuestId) {
        expect(QUEST_DEFS[q.prereqQuestId], `bad prereq ${q.prereqQuestId}`).toBeDefined();
      }
      for (const reward of q.rewardItems ?? []) {
        expect(ITEM_TEMPLATES[reward.itemId], `bad reward item ${reward.itemId} on ${q.id}`).toBeDefined();
      }
      for (const obj of q.objectives) {
        if (obj.type === 'kill') {
          if (obj.targetId === 'starter_any') {
            expect(MONSTER_TEMPLATES.toad).toBeDefined();
          } else if (obj.targetId.endsWith('_any')) {
            const prefix = obj.targetId.slice(0, -3);
            expect(
              monsterIds.some((id) => id.startsWith(prefix)),
              `no monster matches wildcard ${obj.targetId}`,
            ).toBe(true);
          } else {
            expect(MONSTER_TEMPLATES[obj.targetId], `bad kill target ${obj.targetId}`).toBeDefined();
          }
        } else if (obj.type === 'collect') {
          expect(ITEM_TEMPLATES[obj.targetId], `bad collect target ${obj.targetId}`).toBeDefined();
        } else if (obj.type === 'talk') {
          expect(WORLD_NPCS[obj.targetId], `bad talk target ${obj.targetId}`).toBeDefined();
        }
      }
    }
  });

  it('provides mount calibrations for all 6 sects and multi-entity asset manifest', () => {
    for (const sect of ALL_SECT_IDS) {
      const cal = HUMANOID_MOUNT_CALIBRATION[sect];
      expect(cal).toBeDefined();
      expect(cal.weapon.boneName.length).toBeGreaterThan(0);
      expect(cal.cloak.boneName).toBe('Spine02');
    }
    expect(ENTITY_ASSET_MANIFEST).toEqual({
      characters: {},
      npcs: {},
      monsters: {},
    });
  });

  it('keeps starter_village town flat, carves meandering east creek, arches bridges, and lifts highlands', () => {
    let minCx = Infinity;
    let maxCx = -Infinity;
    for (let z = -300; z <= 300; z += 10) {
      const cx = getStarterVillageCreekCenterX(z);
      expect(cx).toBeGreaterThanOrEqual(120);
      expect(cx).toBeLessThanOrEqual(262);
      if (cx < minCx) minCx = cx;
      if (cx > maxCx) maxCx = cx;
    }
    expect(maxCx - minCx).toBeGreaterThanOrEqual(80);

    // 城内 110m 安全区绝对平坦
    expect(getTerrainHeight('starter_village', 0, 0)).toBe(0);
    expect(getTerrainHeight('starter_village', -46, 44)).toBe(0);
    expect(getTerrainHeight('starter_village', 48, -44)).toBe(0);
    expect(getTerrainHeight('starter_village', 96, 0)).toBe(0);

    // 东清溪河槽下沉（避开桥位）
    expect(getTerrainHeight('starter_village', getStarterVillageCreekCenterX(60), 60)).toBeLessThan(-0.25);

    // 三座石拱桥桥冠抬升
    for (const bz of [-166, -10, 174]) {
      expect(getTerrainHeight('starter_village', getStarterVillageCreekCenterX(bz), bz)).toBeGreaterThan(0.15);
    }

    // 北境与西北远郊高坡平滑抬升，无陡崖
    const northSlope = getTerrainHeight('starter_village', 0, -250);
    const nwHighland = getTerrainHeight('starter_village', -240, -240);
    expect(northSlope).toBeGreaterThan(0.8);
    expect(nwHighland).toBeGreaterThan(1.0);
    expect(nwHighland).toBeLessThanOrEqual(3.0);
  });
});
