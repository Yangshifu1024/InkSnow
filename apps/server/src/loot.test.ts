import { describe, expect, it, vi } from 'vitest';
import {
  ALL_SECT_IDS,
  ITEM_TEMPLATES,
  MONSTER_TEMPLATES,
  createDefaultHotbar,
  type DropEntry,
  type SectId,
} from '@inksnow/shared';
import { hashPassword } from './auth/password.js';
import { createDatabase } from './db/client.js';
import { GameRepository } from './db/repository.js';
import { addInventoryById } from './systems/InventoryHelper.js';
import {
  distributeMonsterKillRewards,
  resolveDropItemId,
} from './systems/LootSystem.js';
import {
  getBossChest10EquipPool,
  useConsumableItem,
} from './systems/ShopAndDyeSystem.js';
import type {
  RoomActionContext,
  ServerMonsterRuntime,
  ServerPlayerRuntime,
} from './systems/types.js';

function createTestRepo(sect: SectId = 'blade') {
  const ctx = createDatabase(':memory:');
  const repo = new GameRepository(ctx);
  const { hash, salt } = hashPassword('pass123456');
  const acc = repo.createAccount(`loot_tester_${sect}`, hash, salt);
  const char = repo.createCharacter(acc.id, '掉落测试员', sect, 'male');
  return { ctx, repo, char };
}

function makeRuntime(
  repo: GameRepository,
  charId: string,
  sect: SectId,
  level = 8,
): ServerPlayerRuntime {
  const rec = repo.loadFullCharacter(charId)!;
  return {
    sessionId: `sess_${charId}`,
    characterId: rec.row.id,
    accountId: rec.row.accountId,
    name: rec.row.name,
    sect,
    gender: 'male',
    faction: 'none',
    jobTier: 0,
    level,
    exp: 0,
    paragonLevel: 0,
    paragonExp: 0,
    paragonPoints: 0,
    paragon: rec.paragon,
    qigongPoints: 0,
    qigong: {},
    gold: 1000,
    mapId: 'starter_village',
    x: 0,
    z: 0,
    yaw: 0,
    hp: 500,
    mp: 200,
    rage: 0,
    isRageActive: false,
    rageEndsAt: 0,
    isQinggongActive: false,
    isMeditating: false,
    isDancing: false,
    activeCast: null,
    lastQinggongDrainAt: 0,
    lastRegenTickAt: 0,
    lastCombatAt: 0,
    battleShoutBuffEndsAt: 0,
    dodgeCounterEndsAt: 0,
    guaranteedCritEndsAt: 0,
    shieldHp: 0,
    shieldEndsAt: 0,
    pkMode: false,
    pkEnabledAt: 0,
    cloakDye: 'default',
    hideCloak: false,
    cosmeticOverrides: {},
    activeTitle: '',
    equipped: {},
    inventory: [],
    quests: [],
    cooldowns: {},
    hotbar: createDefaultHotbar(sect, level, 0),
    autoSettings: {
      autoPotionHpPct: 50,
      autoPotionMpPct: 50,
      autoHunt: false,
    },
    isDead: false,
    partyId: null,
    stats: {
      maxHp: 500,
      maxMp: 200,
      atkMin: 30,
      atkMax: 50,
      def: 10,
      hit: 20,
      dodge: 10,
      critRate: 10,
      critDmg: 1.5,
      moveSpeed: 6,
      dropBonusPct: 0,
      goldBonusPct: 0,
      damageReductionPct: 0,
    },
    dirty: false,
    lastPersistAt: 0,
  };
}

function makeMonster(templateId: string, ownerId: string): ServerMonsterRuntime {
  const tpl = MONSTER_TEMPLATES[templateId];
  return {
    id: `m_${templateId}`,
    templateId,
    zoneId: 'z_test',
    mapId: 'starter_village',
    spawnX: 10,
    spawnZ: 10,
    x: 10,
    z: 10,
    yaw: 0,
    hp: 0,
    maxHp: tpl.maxHp,
    state: 'dead',
    targetPlayerSessionId: null,
    patrolTargetX: 10,
    patrolTargetZ: 10,
    nextPatrolAt: 0,
    lastAttackAt: 0,
    respawnAt: 0,
    debuffDefUntil: 0,
    damageByPlayerId: new Map([[ownerId, tpl.maxHp]]),
  };
}

describe('6-sect starter_village loot pools & boss_chest_10 adaptation', () => {
  it('resolveDropItemId selects uniformly from itemPool and respects edge rng values', () => {
    const drop: DropEntry = {
      itemId: 'blade_wp_lv10',
      itemPool: [
        'blade_wp_lv10',
        'sword_wp_lv10',
        'spear_wp_lv10',
        'medic_wp_lv10',
        'bow_wp_lv10',
        'twinblade_wp_lv10',
      ],
      chance: 0.14,
    };

    expect(resolveDropItemId(drop, () => 0)).toBe('blade_wp_lv10');
    expect(resolveDropItemId(drop, () => 1 / 6 + 0.01)).toBe('sword_wp_lv10');
    expect(resolveDropItemId(drop, () => 2 / 6 + 0.01)).toBe('spear_wp_lv10');
    expect(resolveDropItemId(drop, () => 3 / 6 + 0.01)).toBe('medic_wp_lv10');
    expect(resolveDropItemId(drop, () => 4 / 6 + 0.01)).toBe('bow_wp_lv10');
    expect(resolveDropItemId(drop, () => 0.999999)).toBe('twinblade_wp_lv10');
    expect(resolveDropItemId(drop, () => 1)).toBe('twinblade_wp_lv10');

    const singleDrop: DropEntry = { itemId: 'toad_leg', chance: 0.6 };
    expect(resolveDropItemId(singleDrop, () => 0.5)).toBe('toad_leg');
  });

  it('spawns non-blade sect equipment from boar, grey_wolf, and mad_bull itemPools', () => {
    const { repo, char } = createTestRepo('blade');
    const player = makeRuntime(repo, char.id, 'blade', 8);
    const ctx: RoomActionContext = {
      mapId: 'starter_village',
      now: () => Date.now(),
      players: new Map([[player.sessionId, player]]),
      monsters: new Map(),
      loots: new Map(),
      emitCombatEvent: () => {},
      sendNotice: () => {},
      sendError: () => {},
      syncPlayerState: () => {},
    };

    const runWithPoolPick = (templateId: string, targetItemId: string) => {
      const tpl = MONSTER_TEMPLATES[templateId];
      const poolDrop = tpl.drops.find((d) => d.itemPool?.includes(targetItemId))!;
      const poolIndex = poolDrop.itemPool!.indexOf(targetItemId);
      const pickRng = (poolIndex + 0.5) / poolDrop.itemPool!.length;
      const spawned: string[] = [];

      // Each drop check consumes 1 call to rng() for chance; when chance <= 0.01 passes,
      // resolveDropItemId consumes the next rng() call.
      let nextIsPoolPick = false;
      const rng = () => {
        if (nextIsPoolPick) {
          nextIsPoolPick = false;
          return pickRng;
        }
        return 0;
      };

      // Queue exact sequence: gold roll (3), then for each drop chance roll + pool pick + drop coords + rarity.
      const calls: number[] = [0.5, 0.5, 0.5];
      for (const d of tpl.drops) {
        calls.push(d === poolDrop ? 0.01 : 0.99);
        if (d === poolDrop) {
          calls.push(pickRng); // resolveDropItemId
          if (d.minQty && d.maxQty) calls.push(0.5);
          calls.push(0.5); // rarity roll
          calls.push(0.5, 0.5); // x, z offset
        }
      }
      let cursor = 0;
      const scriptedRng = () => {
        const val = calls[cursor++];
        return val !== undefined ? val : rng();
      };

      distributeMonsterKillRewards({
        ctx,
        repo,
        monster: makeMonster(templateId, player.characterId),
        tpl,
        killer: player,
        rng: scriptedRng,
        spawnLootDrop: (d) => {
          if (d.itemInstance) spawned.push(d.itemInstance.itemId);
        },
      });
      return spawned;
    };

    expect(runWithPoolPick('boar', 'sword_ar_lv4')).toContain('sword_ar_lv4');
    expect(runWithPoolPick('grey_wolf', 'medic_ar_lv7')).toContain('medic_ar_lv7');
    expect(runWithPoolPick('mad_bull', 'bow_wp_lv10')).toContain('bow_wp_lv10');
  });

  it('returns valid sect-compatible boss_chest_10 pools for all 6 sects', () => {
    for (const sect of ALL_SECT_IDS) {
      const pool = getBossChest10EquipPool(sect);
      expect(pool).toHaveLength(3);
      for (const id of pool) {
        const tpl = ITEM_TEMPLATES[id];
        expect(tpl, `missing item ${id} for sect ${sect}`).toBeDefined();
        if (tpl.sectReq) {
          expect(tpl.sectReq).toBe(sect);
        }
      }
    }
  });

  it('adapts boss_chest_10 bonus gear to opening player sect', () => {
    const { repo, char } = createTestRepo('sword');
    const player = makeRuntime(repo, char.id, 'sword', 10);
    const spy = vi.spyOn(Math, 'random');

    try {
      // Weapon roll (index 0)
      addInventoryById(player, 'boss_chest_10', 1);
      spy.mockReturnValueOnce(0.05).mockReturnValueOnce(0.0).mockReturnValue(0.5);
      expect(useConsumableItem({ repo, player, itemId: 'boss_chest_10' }).ok).toBe(true);
      expect(player.inventory.some((i) => i.itemId === 'sword_wp_lv10')).toBe(true);
      expect(player.inventory.some((i) => i.itemId === 'blade_wp_lv10')).toBe(false);

      // Armor roll (index 1)
      addInventoryById(player, 'boss_chest_10', 1);
      spy.mockReturnValueOnce(0.05).mockReturnValueOnce(0.4).mockReturnValue(0.5);
      expect(useConsumableItem({ repo, player, itemId: 'boss_chest_10' }).ok).toBe(true);
      expect(player.inventory.some((i) => i.itemId === 'sword_ar_lv7')).toBe(true);
      expect(player.inventory.some((i) => i.itemId === 'iron_armor')).toBe(false);

      // Universal boots roll (index 2)
      addInventoryById(player, 'boss_chest_10', 1);
      spy.mockReturnValueOnce(0.05).mockReturnValueOnce(0.9).mockReturnValue(0.5);
      expect(useConsumableItem({ repo, player, itemId: 'boss_chest_10' }).ok).toBe(true);
      expect(player.inventory.some((i) => i.itemId === 'wind_boots')).toBe(true);
    } finally {
      spy.mockRestore();
    }
  });

  it('denies rewards and notifies player once when level exceeds monster by more than 5', () => {
    const { repo, char } = createTestRepo('blade');

    const runKill = (playerLevel: number, templateId: string) => {
      const player = makeRuntime(repo, char.id, 'blade', playerLevel);
      const sendNotice = vi.fn();
      const spawned: Array<{ gold: number; itemId?: string }> = [];
      distributeMonsterKillRewards({
        ctx: {
          mapId: 'starter_village',
          now: () => Date.now(),
          players: new Map([[player.sessionId, player]]),
          monsters: new Map(),
          loots: new Map(),
          emitCombatEvent: () => {},
          sendNotice,
          sendError: () => {},
          syncPlayerState: () => {},
        },
        repo,
        monster: makeMonster(templateId, player.characterId),
        tpl: MONSTER_TEMPLATES[templateId],
        killer: player,
        rng: () => 0.01,
        spawnLootDrop: (d) => {
          spawned.push({ gold: d.gold, itemId: d.itemInstance?.itemId });
        },
      });
      return { player, sendNotice, spawned };
    };

    // Lv.7 vs Lv.1 toad (Δ=6 > 5): zero exp, zero drops, single notice
    const overToad = runKill(7, 'toad');
    expect(overToad.player.exp).toBe(0);
    expect(overToad.spawned).toHaveLength(0);
    expect(overToad.sendNotice).toHaveBeenCalledTimes(1);
    expect(overToad.sendNotice.mock.calls[0]?.[1]).toContain('超过 5 级');
    expect(overToad.sendNotice.mock.calls[0]?.[1]).toContain('无经验与掉落');

    // Lv.6 vs Lv.1 toad (Δ=5 <= 5): receives exp & loot, no overlevel notice
    const exactToad = runKill(6, 'toad');
    expect(exactToad.player.exp).toBeGreaterThan(0);
    expect(exactToad.spawned.length).toBeGreaterThan(0);
    expect(
      exactToad.sendNotice.mock.calls.some((c) => String(c[1]).includes('无经验与掉落')),
    ).toBe(false);

    // Lv.16 vs Lv.10 mad_bull boss (Δ=6 > 5): zero exp, zero drops, zero chest, deduplicated notice
    const overBoss = runKill(16, 'mad_bull');
    expect(overBoss.player.exp).toBe(0);
    expect(overBoss.spawned).toHaveLength(0);
    expect(overBoss.player.inventory.some((i) => i.itemId === 'boss_chest_10')).toBe(false);
    expect(overBoss.sendNotice).toHaveBeenCalledTimes(1);
    expect(overBoss.sendNotice.mock.calls[0]?.[1]).toContain('超过 5 级');

    // Lv.1 vs Lv.8 grey_wolf (monster 7 levels higher > 5): zero exp, zero drops, underleveled notice
    const underWolf = runKill(1, 'grey_wolf');
    expect(underWolf.player.exp).toBe(0);
    expect(underWolf.spawned).toHaveLength(0);
    expect(underWolf.sendNotice).toHaveBeenCalledTimes(1);
    expect(underWolf.sendNotice.mock.calls[0]?.[1]).toContain('高出你超过 5 级');

    // Lv.4 vs Lv.10 mad_bull boss (monster 6 levels higher > 5): zero exp, zero drops, zero chest
    const underBoss = runKill(4, 'mad_bull');
    expect(underBoss.player.exp).toBe(0);
    expect(underBoss.spawned).toHaveLength(0);
    expect(underBoss.player.inventory.some((i) => i.itemId === 'boss_chest_10')).toBe(false);
    expect(underBoss.sendNotice).toHaveBeenCalledTimes(1);
    expect(underBoss.sendNotice.mock.calls[0]?.[1]).toContain('高出你超过 5 级');

    // Lv.5 vs Lv.10 mad_bull boss (exact boundary +5 <= 5): receives exp & drops & chest
    const boundaryBoss = runKill(5, 'mad_bull');
    expect(boundaryBoss.player.exp).toBeGreaterThan(0);
    expect(boundaryBoss.spawned.length).toBeGreaterThan(0);
    expect(boundaryBoss.player.inventory.some((i) => i.itemId === 'boss_chest_10')).toBe(true);
  });
});
