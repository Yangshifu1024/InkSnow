import { describe, expect, it } from 'vitest';
import { totalQigongPointsForLevel, type CombatEvent } from '@inksnow/shared';
import { createDatabase } from './db/client.js';
import { GameRepository } from './db/repository.js';
import { MonsterSchema } from './schema/ZoneState.js';
import { executePlayerAttack } from './systems/CombatSystem.js';
import { addInventoryById } from './systems/InventoryHelper.js';
import { resetQigong } from './systems/ProgressionSystem.js';
import { acceptQuest, advanceKillQuest, completeQuest } from './systems/QuestSystem.js';
import type {
  RoomActionContext,
  ServerMonsterRuntime,
  ServerPlayerRuntime,
} from './systems/types.js';

function makeBladePlayer(overrides: Partial<ServerPlayerRuntime> = {}): ServerPlayerRuntime {
  return {
    sessionId: 'sess_blade',
    client: { send: () => {} } as unknown as ServerPlayerRuntime['client'],
    accountId: 'acc_blade',
    characterId: 'char_blade',
    name: '刀客测试',
    sect: 'blade',
    gender: 'male',
    faction: 'righteous',
    jobTier: 5,
    level: 80,
    exp: 0,
    paragonLevel: 0,
    paragonExp: 0,
    paragonPoints: 0,
    paragon: {
      might: 0,
      vitality: 0,
      agility: 0,
      focus: 0,
      fortune: 0,
    },
    qigongPoints: 0,
    qigong: {},
    gold: 0,
    mapId: 'starter_village',
    x: 0,
    z: -150,
    yaw: 1.25,
    hp: 2000,
    mp: 500,
    rage: 0,
    isRageActive: false,
    rageEndsAt: 0,
    isQinggongActive: false,
    lastQinggongDrainAt: 0,
    isMeditating: false,
    isDancing: false,
    lastMeditateTickAt: 0,
    lastCombatAt: 0,
    battleShoutBuffEndsAt: 0,
    shieldHp: 0,
    shieldEndsAt: 0,
    guaranteedCritEndsAt: 0,
    dodgeCounterEndsAt: 0,
    pkMode: false,
    pkEnabledAt: 0,
    cloakDye: 'default',
    hideCloak: false,
    cosmeticOverrides: {},
    activeTitle: '初入青墨',
    equipped: {},
    inventory: [],
    quests: [],
    cooldowns: {},
    stats: {
      maxHp: 2000,
      maxMp: 500,
      atkMin: 120,
      atkMax: 140,
      def: 20,
      hit: 200,
      dodge: 10,
      critRate: 10,
      critDamage: 1.65,
      moveSpeed: 6,
      comboChance: 0,
      rageGainMult: 1,
      rageDurationBonusSec: 0,
      reflectChance: 0,
      armorPenChance: 0,
      skillDamageBonus: 0,
      lifestealPct: 0,
      damageReduction: 0,
      cooldownReduction: 0,
      goldBonusPct: 0,
      dropBonusPct: 0,
      aoeRadiusBonus: 0,
      extraQigongLevels: 0,
    },
    hotbar: {
      skills: [
        'blade_duanshan_zhongpi',
        'blade_zhenyue_zhanhou',
        'blade_moxue_xuanfengzhan',
        'blade_duanxue_liedizhan',
        null,
      ],
      mpPotionId: 'mp_potion_small',
      hpPotionId: 'hp_potion_small',
    },
    autoSettings: { autoPotionHpPct: 0, autoPotionMpPct: 0, autoHunt: false },
    autoTargetMonsterId: null,
    autoHuntOrigin: null,
    autoHuntReturning: false,
    lastAutoAttackAt: 0,
    lastAutoPotionAt: 0,
    partyId: null,
    pendingMove: null,
    stall: null,
    activeCast: null,
    dirty: false,
    isDead: false,
    ...overrides,
  };
}

function makeMonster(overrides: Partial<ServerMonsterRuntime> = {}): ServerMonsterRuntime {
  return {
    id: 'mob_1',
    templateId: 'toad',
    zoneId: 'zone_1',
    mapId: 'starter_village',
    name: '蛤蟆',
    level: 1,
    x: 0,
    z: -154,
    spawnX: 0,
    spawnZ: -154,
    yaw: 0,
    hp: 5000,
    maxHp: 5000,
    atkMin: 5,
    atkMax: 8,
    def: 1,
    hit: 50,
    dodge: 0,
    isBoss: false,
    aggroRange: 0,
    leashRange: 25,
    attackRange: 2.5,
    moveSpeed: 3,
    state: 'idle',
    targetId: null,
    respawnMs: 5000,
    deadAt: 0,
    nextAttackAt: 0,
    nextWanderAt: 0,
    damageByPlayerId: new Map(),
    damageByPartyId: new Map(),
    firstHitPlayerId: null,
    debuffDefUntil: 0,
    ...overrides,
  } as ServerMonsterRuntime;
}

function makeCtx(
  player: ServerPlayerRuntime,
  monsters: Map<string, ServerMonsterRuntime>,
  events: CombatEvent[],
): RoomActionContext {
  return {
    mapId: 'starter_village',
    paragonTier: 0,
    players: new Map([[player.sessionId, player]]),
    monsters,
    loots: new Map(),
    now: () => 50_000,
    emitCombatEvent: (ev) => {
      events.push(ev);
    },
    sendNotice: () => {},
    sendError: () => {},
    syncPlayerState: () => {},
    syncMonsterState: () => {},
    sendSelfSnapshot: () => {},
    partyBonusForPlayer: () => ({ expMult: 1, dropMult: 1 }),
  } as unknown as RoomActionContext;
}

describe('Blade self-centered AoE empty-cast & targeting', () => {
  it('allows casting all 3 Blade AoE skills in place with empty targetId and preserves yaw', () => {
    for (const skillId of [
      'blade_zhenyue_zhanhou',
      'blade_moxue_xuanfengzhan',
      'blade_duanxue_liedizhan',
    ] as const) {
      const player = makeBladePlayer({ yaw: 1.25 });
      const events: CombatEvent[] = [];
      const ctx = makeCtx(player, new Map(), events);
      const mpBefore = player.mp;

      const res = executePlayerAttack({
        ctx,
        monsterSchemas: new Map(),
        attacker: player,
        targetType: 'monster',
        targetId: '',
        skillId,
        hooks: { onMonsterKilled: () => {} },
        rng: () => 0.5,
      });

      expect(res.ok).toBe(true);
      expect(player.mp).toBeLessThan(mpBefore);
      expect(player.cooldowns[skillId]).toBeGreaterThan(50_000);
      expect(player.yaw).toBeCloseTo(1.25, 5);

      const skillEv = events.find((e) => e.kind === 'skill');
      expect(skillEv).toBeDefined();
      expect(skillEv?.skillId).toBe(skillId);
      expect(skillEv?.targetId).toBeUndefined();
      expect(skillEv?.x).toBe(player.x);
      expect(skillEv?.z).toBe(player.z);

      if (skillId === 'blade_zhenyue_zhanhou') {
        expect(player.battleShoutBuffEndsAt).toBeGreaterThan(50_000);
      }
    }
  });

  it('centers blade_duanxue_liedizhan strictly on the caster rather than a distant target', () => {
    const player = makeBladePlayer({ x: 0, z: -150 });
    const nearby = makeMonster({ id: 'mob_near', x: 4, z: -150, hp: 5000 });
    const distant = makeMonster({ id: 'mob_far', x: 12, z: -150, hp: 5000 });
    const monsters = new Map<string, ServerMonsterRuntime>([
      [nearby.id, nearby],
      [distant.id, distant],
    ]);
    const monsterSchemas = new Map<string, MonsterSchema>([
      [nearby.id, new MonsterSchema()],
      [distant.id, new MonsterSchema()],
    ]);
    const events: CombatEvent[] = [];
    const ctx = makeCtx(player, monsters, events);

    const res = executePlayerAttack({
      ctx,
      monsterSchemas,
      attacker: player,
      targetType: 'monster',
      targetId: distant.id,
      skillId: 'blade_duanxue_liedizhan',
      hooks: { onMonsterKilled: () => {} },
      rng: () => 0.5,
    });

    expect(res.ok).toBe(true);
    expect(nearby.hp).toBeLessThan(5000);
    expect(distant.hp).toBe(5000);

    const skillEv = events.find((e) => e.kind === 'skill');
    expect(skillEv?.targetId).toBeUndefined();
    expect(skillEv?.x).toBe(player.x);
    expect(skillEv?.z).toBe(player.z);
  });

  it('does not grant extra qigong points on T1, auto-fills unlocked hotbar skills, and tracks B0 starter_any kills', () => {
    const repo = new GameRepository(createDatabase(':memory:'));
    const acc = repo.createAccount('t1_audit', 'h', 's');
    const summary = repo.createCharacter(acc.id, '一转测试', 'blade', 'male');
    const player = makeBladePlayer({
      accountId: acc.id,
      characterId: summary.id,
      level: 10,
      jobTier: 0,
      qigongPoints: 0,
      qigong: { bl_liba_qianjun: 10 },
      faction: 'righteous',
      hotbar: {
        skills: ['blade_duanshan_zhongpi', null, null, null, null],
        mpPotionId: 'mp_potion_small',
        hpPotionId: 'hp_potion_small',
      },
      quests: [
        {
          questId: 'T1',
          status: 'active',
          counts: [1, 1, 1],
          completedCount: 0,
        },
      ],
    });
    addInventoryById(player, 'bull_horn', 1);

    const t1Res = completeQuest({
      repo,
      player,
      questId: 'T1',
      npcId: 'gu_qingchuan',
    });
    expect(t1Res.ok).toBe(true);
    expect(player.jobTier).toBe(1);
    expect(player.qigongPoints).toBe(0);
    expect(player.hotbar.skills).toEqual([
      'blade_duanshan_zhongpi',
      'blade_jifeng_sanlianzhan',
      'blade_jingxue_tucizhan',
      null,
      null,
    ]);
    const resetRes = resetQigong(player);
    expect(resetRes.ok).toBe(true);
    expect(player.qigongPoints).toBe(totalQigongPointsForLevel(10, 1));

    // Verify B0 starter_any wildcard counts Qingmo Town monsters
    player.quests.push({
      questId: 'Q5',
      status: 'completed',
      counts: [10, 8],
      completedCount: 1,
    });
    expect(acceptQuest(repo, player, 'B0').ok).toBe(true);
    expect(advanceKillQuest(player, 'toad')).toBe(true);
    expect(advanceKillQuest(player, 'boar')).toBe(true);
    expect(advanceKillQuest(player, 'mad_bull')).toBe(true);
    expect(player.quests.find((q) => q.questId === 'B0')?.counts[0]).toBe(3);
  });
});
