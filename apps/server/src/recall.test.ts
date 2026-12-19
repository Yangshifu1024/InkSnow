import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  ITEM_TEMPLATES,
  MONSTER_TEMPLATES,
  NPC_SHOPS,
  OUT_OF_COMBAT_DELAY_MS,
  RECALL_SKILL_CAST_MS,
  RECALL_SKILL_COOLDOWN_MS,
  WORLD_MAPS,
  createDefaultHotbar,
  type MapId,
} from '@inksnow/shared';
import { hashPassword } from './auth/password.js';
import { createDatabase } from './db/client.js';
import { GameRepository } from './db/repository.js';
import { handleMonsterHitPlayer } from './systems/CombatSystem.js';
import {
  canStartRecallSkill,
  completeRecallSkill,
} from './systems/ShopAndDyeSystem.js';
import type {
  RoomActionContext,
  ServerMonsterRuntime,
  ServerPlayerRuntime,
} from './systems/types.js';

function createTestRepo() {
  const ctx = createDatabase(':memory:');
  const repo = new GameRepository(ctx);
  const { hash, salt } = hashPassword('pass123456');
  const acc = repo.createAccount('recall_tester', hash, salt);
  const char = repo.createCharacter(acc.id, '回城测试员', 'blade', 'male');
  return { ctx, repo, char };
}

function makeRuntime(
  repo: GameRepository,
  charId: string,
  overrides: Partial<ServerPlayerRuntime> = {},
): ServerPlayerRuntime {
  const rec = repo.loadFullCharacter(charId)!;
  return {
    sessionId: 'sess_recall',
    characterId: rec.row.id,
    accountId: rec.row.accountId,
    name: rec.row.name,
    sect: 'blade',
    gender: 'male',
    faction: 'righteous',
    jobTier: 2,
    level: 35,
    exp: 0,
    paragonLevel: 0,
    paragonExp: 0,
    paragonPoints: 0,
    paragon: rec.paragon,
    qigongPoints: 0,
    qigong: {},
    gold: 1000,
    mapId: 'starter_village',
    x: 150,
    z: 150,
    yaw: 0,
    hp: 1000,
    mp: 300,
    rage: 0,
    isRageActive: false,
    rageEndsAt: 0,
    isQinggongActive: false,
    isMeditating: false,
    isDancing: false,
    activeCast: null,
    recallCooldownEndsAt: 0,
    lastMeditateTickAt: 0,
    lastCombatAt: 0,
    battleShoutBuffEndsAt: 0,
    dodgeCounterEndsAt: 0,
    guaranteedCritEndsAt: 0,
    shieldHp: 0,
    shieldEndsAt: 0,
    pkMode: true,
    pkEnabledAt: 0,
    cloakDye: 'default',
    hideCloak: false,
    cosmeticOverrides: {},
    activeTitle: '',
    equipped: {},
    inventory: [],
    quests: [],
    cooldowns: {},
    hotbar: createDefaultHotbar('blade', 35, 2),
    autoSettings: {
      autoPotionHpPct: 50,
      autoPotionMpPct: 50,
      autoHunt: false,
    },
    isDead: false,
    partyId: null,
    pendingMove: null,
    stall: null,
    dirty: false,
    isDeadAt: 0,
    autoHuntOriginX: undefined,
    autoHuntOriginZ: undefined,
    autoHuntReturning: false,
    lastAutoAttackAt: 0,
    lastAutoPotionAt: 0,
    stats: {
      maxHp: 1000,
      maxMp: 300,
      atkMin: 40,
      atkMax: 60,
      def: 15,
      hit: 30,
      dodge: 5,
      critRate: 10,
      critDamage: 1.5,
      moveSpeed: 8.5,
      dropBonusPct: 0,
      goldBonusPct: 0,
      damageReductionPct: 0,
      lifestealPct: 0,
    },
    ...overrides,
  } as ServerPlayerRuntime;
}

describe('recall skill refactor & return_scroll removal', () => {
  it('removes return_scroll from templates, shops, and cleans up legacy DB rows', () => {
    expect(ITEM_TEMPLATES.return_scroll).toBeUndefined();
    for (const items of Object.values(NPC_SHOPS)) {
      expect(items).not.toContain('return_scroll');
    }

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'inksnow-recall-'));
    const dbPath = path.join(tmpDir, 'legacy.db');
    try {
      const ctx1 = createDatabase(dbPath);
      const repo1 = new GameRepository(ctx1);
      const { hash, salt } = hashPassword('pass123456');
      const acc = repo1.createAccount('legacy_user', hash, salt);
      const char = repo1.createCharacter(acc.id, '旧档侠客', 'blade', 'male');
      ctx1.sqlite
        .prepare(
          `INSERT INTO character_items (uid, character_id, item_id, slot_type, equipped_slot, quantity, rarity, enhance_level, blessing, affixes_json, legendary_affix_id, locked_reroll_index, created_at)
           VALUES (?, ?, 'return_scroll', 'consumable', NULL, 5, 'uncommon', 0, 0, '[]', NULL, NULL, ?)`,
        )
        .run('legacy_scroll_uid', char.id, Date.now());
      ctx1.sqlite.close();

      // Re-opening database runs startup cleanup migration
      const ctx2 = createDatabase(dbPath);
      const row = ctx2.sqlite
        .prepare(`SELECT COUNT(*) AS cnt FROM character_items WHERE item_id = 'return_scroll'`)
        .get() as { cnt: number };
      expect(row.cnt).toBe(0);
      ctx2.sqlite.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('enforces combat check, dead/stall checks, and 60s cooldown on canStartRecallSkill', () => {
    const { repo, char } = createTestRepo();
    const now = 1_000_000;
    const player = makeRuntime(repo, char.id, { lastCombatAt: 0, recallCooldownEndsAt: 0 });

    expect(canStartRecallSkill(player, now).ok).toBe(true);

    // Dead
    player.isDead = true;
    expect(canStartRecallSkill(player, now).ok).toBe(false);
    player.isDead = false;

    // Stalling
    player.stall = { title: '测试摊位', slots: [] };
    expect(canStartRecallSkill(player, now).ok).toBe(false);
    player.stall = null;

    // Recently in combat
    player.lastCombatAt = now - OUT_OF_COMBAT_DELAY_MS + 500;
    const combatCheck = canStartRecallSkill(player, now);
    expect(combatCheck.ok).toBe(false);
    expect(combatCheck.message).toContain('战斗');

    // Out of combat via elapsed time, but living monster aggroing player
    player.lastCombatAt = now - OUT_OF_COMBAT_DELAY_MS - 1000;
    const aggroMonster: ServerMonsterRuntime = {
      id: 'm_aggro',
      templateId: 'boar',
      zoneId: 'z',
      mapId: 'starter_village',
      spawnX: 150,
      spawnZ: 150,
      x: 152,
      z: 150,
      yaw: 0,
      hp: 100,
      maxHp: 340,
      state: 'chase',
      targetPlayerSessionId: player.sessionId,
      patrolTargetX: 150,
      patrolTargetZ: 150,
      nextPatrolAt: 0,
      lastAttackAt: 0,
      respawnAt: 0,
      debuffDefUntil: 0,
      damageByPlayerId: new Map(),
    };
    expect(canStartRecallSkill(player, now, [aggroMonster]).ok).toBe(false);
    aggroMonster.state = 'dead';
    expect(canStartRecallSkill(player, now, [aggroMonster]).ok).toBe(true);

    // On 60s cooldown
    player.recallCooldownEndsAt = now + 25_000;
    const cdCheck = canStartRecallSkill(player, now);
    expect(cdCheck.ok).toBe(false);
    expect(cdCheck.message).toContain('25');
  });

  it('teleports to the current map main town spawnPoint and applies 60s cooldown', () => {
    const { repo, char } = createTestRepo();
    const cases: MapId[] = ['starter_village', 'taoxi_road', 'redmaple_valley'];

    for (let i = 0; i < cases.length; i++) {
      const mapId = cases[i]!;
      const now = 2_000_000 + i * 100_000;
      const player = makeRuntime(repo, char.id, {
        mapId,
        x: 160,
        z: -160,
        pkMode: true,
        recallCooldownEndsAt: 0,
      });

      const res = completeRecallSkill({ repo, player, now });
      expect(res.ok).toBe(true);
      expect(player.mapId).toBe(mapId);
      expect(player.x).toBe(WORLD_MAPS[mapId].spawnPoint.x);
      expect(player.z).toBe(WORLD_MAPS[mapId].spawnPoint.z);
      expect(player.pkMode).toBe(false);
      expect(player.recallCooldownEndsAt).toBe(now + RECALL_SKILL_COOLDOWN_MS);
    }
  });

  it('interrupts active recall cast on monster hit without triggering cooldown', () => {
    const { repo, char } = createTestRepo();
    const now = 3_000_000;
    const player = makeRuntime(repo, char.id, {
      mapId: 'taoxi_road',
      x: 120,
      z: 120,
      activeCast: {
        kind: 'recall',
        label: '回城吟唱中',
        startedAt: now - 1000,
        endsAt: now + RECALL_SKILL_CAST_MS - 1000,
      },
      recallCooldownEndsAt: 0,
    });
    const sendError = vi.fn();
    const syncPlayerState = vi.fn();
    const ctx: RoomActionContext = {
      mapId: 'taoxi_road',
      now: () => now,
      rng: () => 0.99, // miss
      players: new Map([[player.sessionId, player]]),
      monsters: new Map(),
      loots: new Map(),
      emitCombatEvent: () => {},
      sendNotice: () => {},
      sendError,
      syncPlayerState,
    };
    const tpl = MONSTER_TEMPLATES.taoxi_bandit;
    const monster: ServerMonsterRuntime = {
      id: 'm_hit',
      templateId: 'taoxi_bandit',
      zoneId: 'z',
      mapId: 'taoxi_road',
      spawnX: 120,
      spawnZ: 120,
      x: 121,
      z: 120,
      yaw: 0,
      hp: tpl.maxHp,
      maxHp: tpl.maxHp,
      state: 'attack',
      targetPlayerSessionId: player.sessionId,
      patrolTargetX: 120,
      patrolTargetZ: 120,
      nextPatrolAt: 0,
      lastAttackAt: 0,
      respawnAt: 0,
      debuffDefUntil: 0,
      damageByPlayerId: new Map(),
    };

    handleMonsterHitPlayer({ ctx, monster, tpl, target: player });

    expect(player.activeCast).toBeNull();
    expect(player.recallCooldownEndsAt).toBe(0);
    expect(sendError).toHaveBeenCalledWith(player, '受到攻击，回城吟唱被打断');
    expect(syncPlayerState).toHaveBeenCalledWith(player);
  });
});
