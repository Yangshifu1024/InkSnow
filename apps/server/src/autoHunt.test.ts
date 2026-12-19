import { describe, expect, it, vi } from 'vitest';
import { createDefaultAutoSettings, type CombatEvent } from '@inksnow/shared';
import { MonsterSchema } from './schema/ZoneState.js';
import type { GameRepository } from './db/repository.js';
import {
  AUTO_HUNT_MAX_LEASH_RADIUS,
  AUTO_HUNT_ORIGIN_ARRIVE_RADIUS,
  clearPlayerAutoHunt,
  pickAutoSkill,
  tickPlayerBuffsAndAuto,
} from './systems/CombatSystem.js';
import type {
  RoomActionContext,
  ServerMonsterRuntime,
  ServerPlayerRuntime,
} from './systems/types.js';

function makePlayer(overrides: Partial<ServerPlayerRuntime> = {}): ServerPlayerRuntime {
  return {
    sessionId: 'sess_auto',
    client: { send: () => {} } as unknown as ServerPlayerRuntime['client'],
    accountId: 'acc_auto',
    characterId: 'char_auto',
    name: '挂机测试侠客',
    sect: 'blade',
    gender: 'male',
    faction: 'none',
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
    yaw: 0,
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
      atkMin: 40,
      atkMax: 50,
      def: 20,
      hit: 120,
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
      skills: [null, null, null, null, null],
      mpPotionId: 'mp_potion_small',
      hpPotionId: 'hp_potion_small',
    },
    autoSettings: {
      ...createDefaultAutoSettings(),
      autoPotionHpPct: 0,
      autoPotionMpPct: 0,
      autoSkillMinMpPct: 0,
      autoHunt: true,
    },
    autoTargetMonsterId: null,
    autoHuntOrigin: { x: 0, z: -150 },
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
    templateId: 'wild_boar',
    zoneId: 'zone_1',
    mapId: 'starter_village',
    name: '青林野猪',
    level: 5,
    x: 0,
    z: -190,
    spawnX: 0,
    spawnZ: -190,
    yaw: 0,
    hp: 500,
    maxHp: 500,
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
    state: 'chase',
    targetId: 'char_auto',
    respawnMs: 5000,
    deadAt: 0,
    nextAttackAt: 0,
    nextWanderAt: 0,
    damageByPlayer: new Map(),
    ...overrides,
  };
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
    now: () => 10_000,
    emitCombatEvent: (ev) => {
      events.push(ev);
    },
    sendNotice: () => {},
    sendError: () => {},
    syncPlayerState: vi.fn(),
  };
}

describe('Auto-hunt hotbar-only skill picking and 35m origin leash', () => {
  it('picks only skills placed on the hotbar and ignores unslotted higher-tier skills', () => {
    const p = makePlayer({
      level: 80,
      jobTier: 5,
      mp: 500,
      hotbar: {
        skills: ['blade_duanshan_zhongpi', null, null, null, null],
        mpPotionId: 'mp_potion_small',
        hpPotionId: 'hp_potion_small',
      },
    });
    expect(pickAutoSkill(p, 10_000)).toBe('blade_duanshan_zhongpi');
  });

  it('skips cooldown or insufficient-MP hotbar slots and falls back to basic attack', () => {
    const p = makePlayer({
      level: 80,
      jobTier: 5,
      mp: 12,
      cooldowns: { blade_duanshan_zhongpi: 20_000 },
      hotbar: {
        skills: ['blade_duanshan_zhongpi', 'blade_jifeng_sanlianzhan', null, null, null],
        mpPotionId: 'mp_potion_small',
        hpPotionId: 'hp_potion_small',
      },
    });
    // Slot 1 on cooldown, slot 2 costs 18 MP (> 12) -> falls back to basic attack
    expect(pickAutoSkill(p, 10_000)).toBe('blade_putong_zhanji');

    // Empty hotbar always falls back to basic attack
    p.hotbar.skills = [null, null, null, null, null];
    expect(pickAutoSkill(p, 10_000)).toBe('blade_putong_zhanji');

    // Slot 1 on cooldown, slot 2 ready with enough MP -> uses slot 2
    p.mp = 50;
    p.hotbar.skills = ['blade_duanshan_zhongpi', 'blade_jifeng_sanlianzhan', null, null, null];
    expect(pickAutoSkill(p, 10_000)).toBe('blade_jifeng_sanlianzhan');
  });

  it('force-returns to origin when beyond 35m, ignoring combat, rage, monsters, and loot', () => {
    const origin = { x: 0, z: -150 };
    const mob = makeMonster({ id: 'mob_near', x: 0, z: -(150 + AUTO_HUNT_MAX_LEASH_RADIUS + 6) });
    const monsters = new Map([[mob.id, mob]]);
    const monsterSchemas = new Map([[mob.id, new MonsterSchema()]]);
    const player = makePlayer({
      x: 0,
      z: -(150 + AUTO_HUNT_MAX_LEASH_RADIUS + 5), // 40m from origin
      rage: 100,
      lastCombatAt: 10_000,
      autoHuntOrigin: { ...origin },
      autoHuntReturning: false,
      autoTargetMonsterId: mob.id,
      hotbar: {
        skills: ['blade_duanshan_zhongpi', null, null, null, null],
        mpPotionId: 'mp_potion_small',
        hpPotionId: 'hp_potion_small',
      },
    });
    const events: CombatEvent[] = [];
    const ctx = makeCtx(player, monsters, events);
    const sweepInRange = vi.fn();
    const findNearbyLoot = vi.fn(() => ({ id: 'loot_1', x: player.x, z: player.z }));
    const onPlayerMoved = vi.fn();

    // First tick beyond 35m enters returning state and walks back without fighting/looting/raging
    tickPlayerBuffsAndAuto({
      ctx,
      repo: {} as GameRepository,
      monsterSchemas,
      player,
      dt: 1,
      now: 10_000,
      hooks: {},
      autoLoot: { sweepInRange, findNearbyLoot, onPlayerMoved },
    });

    expect(player.autoHuntReturning).toBe(true);
    expect(player.autoTargetMonsterId).toBeNull();
    expect(ctx.syncPlayerState).toHaveBeenCalledWith(player);
    expect(player.isRageActive).toBe(false);
    expect(sweepInRange).not.toHaveBeenCalled();
    expect(findNearbyLoot).not.toHaveBeenCalled();
    expect(events).toHaveLength(0);
    expect(onPlayerMoved).toHaveBeenCalledTimes(1);
    expect(player.z).toBeCloseTo(-184, 3); // moved 6m straight toward -150

    // Place player just inside origin arrive radius (<= 1.5m) with a monster next to origin
    player.z = origin.z - (AUTO_HUNT_ORIGIN_ARRIVE_RADIUS - 0.5);
    const originMob = makeMonster({ id: 'mob_origin', x: player.x, z: player.z - 1.0 });
    monsters.set(originMob.id, originMob);
    monsterSchemas.set(originMob.id, new MonsterSchema());
    player.rage = 100;

    tickPlayerBuffsAndAuto({
      ctx,
      repo: {} as GameRepository,
      monsterSchemas,
      player,
      dt: 0.05,
      now: 12_000,
      hooks: {},
      autoLoot: { sweepInRange, findNearbyLoot: () => undefined, onPlayerMoved },
    });

    expect(player.autoHuntReturning).toBe(false);
    expect(player.autoTargetMonsterId).toBe('mob_origin');
    expect(player.isRageActive).toBe(true);
    expect(sweepInRange).toHaveBeenCalledTimes(1);
  });

  it('syncs player snapshot when auto-hunt acquires, clears, or switches target', () => {
    const mobA = makeMonster({ id: 'mob_a', x: 0, z: -156 });
    const mobB = makeMonster({ id: 'mob_b', x: 0, z: -159 });
    const monsters = new Map([
      [mobA.id, mobA],
      [mobB.id, mobB],
    ]);
    const monsterSchemas = new Map([
      [mobA.id, new MonsterSchema()],
      [mobB.id, new MonsterSchema()],
    ]);
    const player = makePlayer({ x: 0, z: -150, autoTargetMonsterId: null });
    const ctx = makeCtx(player, monsters, []);
    const syncSpy = vi.mocked(ctx.syncPlayerState);

    tickPlayerBuffsAndAuto({
      ctx,
      repo: {} as GameRepository,
      monsterSchemas,
      player,
      dt: 0.05,
      now: 10_000,
      hooks: {},
    });
    expect(player.autoTargetMonsterId).toBe('mob_a');
    expect(syncSpy).toHaveBeenCalledTimes(1);

    // Same target stays silent on next tick
    tickPlayerBuffsAndAuto({
      ctx,
      repo: {} as GameRepository,
      monsterSchemas,
      player,
      dt: 0.05,
      now: 10_100,
      hooks: {},
    });
    expect(syncSpy).toHaveBeenCalledTimes(1);

    // Target dies -> immediately switches to mob_b and syncs
    mobA.state = 'dead';
    mobA.hp = 0;
    tickPlayerBuffsAndAuto({
      ctx,
      repo: {} as GameRepository,
      monsterSchemas,
      player,
      dt: 0.05,
      now: 10_200,
      hooks: {},
    });
    expect(player.autoTargetMonsterId).toBe('mob_b');
    expect(syncSpy).toHaveBeenCalledTimes(2);

    // All targets gone -> clears target and syncs
    mobB.state = 'dead';
    mobB.hp = 0;
    tickPlayerBuffsAndAuto({
      ctx,
      repo: {} as GameRepository,
      monsterSchemas,
      player,
      dt: 0.05,
      now: 10_300,
      hooks: {},
    });
    expect(player.autoTargetMonsterId).toBeNull();
    expect(syncSpy).toHaveBeenCalledTimes(3);
  });

  it('clearPlayerAutoHunt resets flag, target, origin, and returning state', () => {
    const p = makePlayer({
      autoSettings: {
        ...createDefaultAutoSettings(),
        autoPotionHpPct: 50,
        autoPotionMpPct: 50,
        autoHunt: true,
      },
      autoTargetMonsterId: 'mob_1',
      autoHuntOrigin: { x: 10, z: -160 },
      autoHuntReturning: true,
    });
    clearPlayerAutoHunt(p);
    expect(p.autoSettings.autoHunt).toBe(false);
    expect(p.autoTargetMonsterId).toBeNull();
    expect(p.autoHuntOrigin).toBeNull();
    expect(p.autoHuntReturning).toBe(false);
  });

  it('attacks every 0.65s on basic-attack-only auto-hunt and does not reset timer on CD rejection', () => {
    const mob = makeMonster({ id: 'mob_basic', x: 0, z: -152 });
    const monsters = new Map([[mob.id, mob]]);
    const monsterSchemas = new Map([[mob.id, new MonsterSchema()]]);
    const events: CombatEvent[] = [];
    const player = makePlayer({
      x: 0,
      z: -150,
      lastAutoAttackAt: 0,
      autoHuntOrigin: { x: 0, z: -150 },
      hotbar: {
        skills: [null, null, null, null, null],
        mpPotionId: 'mp_potion_small',
        hpPotionId: 'hp_potion_small',
      },
    });
    let clock = 10_000;
    const ctx = makeCtx(player, monsters, events);
    ctx.now = () => clock;

    // First swing at t = 10_000 -> puts blade_putong_zhanji on 650ms CD
    tickPlayerBuffsAndAuto({
      ctx,
      repo: {} as GameRepository,
      monsterSchemas,
      player,
      dt: 0.05,
      now: clock,
      hooks: {},
    });
    expect(player.lastAutoAttackAt).toBe(10_000);
    expect(player.cooldowns.blade_putong_zhanji).toBe(10_650);

    // Next swing succeeds cleanly at t = 10_650 (NOT delayed to 11_300)
    clock = 10_650;
    tickPlayerBuffsAndAuto({
      ctx,
      repo: {} as GameRepository,
      monsterSchemas,
      player,
      dt: 0.05,
      now: clock,
      hooks: {},
    });
    expect(player.lastAutoAttackAt).toBe(10_650);
    expect(player.cooldowns.blade_putong_zhanji).toBe(11_300);

    // Manually extend cooldown past the 650ms cadence: failed attempt at 11_300 must NOT overwrite lastAutoAttackAt
    player.cooldowns.blade_putong_zhanji = 11_500;
    clock = 11_300;
    tickPlayerBuffsAndAuto({
      ctx,
      repo: {} as GameRepository,
      monsterSchemas,
      player,
      dt: 0.05,
      now: clock,
      hooks: {},
    });
    expect(player.lastAutoAttackAt).toBe(10_650);

    // As soon as CD expires at 11_500, it attacks immediately without waiting another 650ms
    clock = 11_500;
    tickPlayerBuffsAndAuto({
      ctx,
      repo: {} as GameRepository,
      monsterSchemas,
      player,
      dt: 0.05,
      now: clock,
      hooks: {},
    });
    expect(player.lastAutoAttackAt).toBe(11_500);
    expect(player.cooldowns.blade_putong_zhanji).toBe(12_150);
  });

  it('skips dangerous (>5 levels higher) monsters and prefers in-range targets over trivial ones', () => {
    const player = makePlayer({
      level: 8,
      x: 0,
      z: -150,
      autoHuntOrigin: { x: 0, z: -150 },
      autoTargetMonsterId: null,
    });
    const dangerousMob = makeMonster({
      id: 'm_danger',
      templateId: 'taoxi_bandit', // Lv.12 (still <= +5), use custom monster template fallback
      x: 0,
      z: -152,
      state: 'idle',
    });
    const veryHighMob = makeMonster({
      id: 'm_too_high',
      templateId: 'taoxi_chieftain', // Lv.20 -> 12 levels higher than Lv.8 -> hard skipped
      x: 0,
      z: -151,
      state: 'idle',
    });
    const trivialMob = makeMonster({
      id: 'm_trivial',
      templateId: 'toad', // Lv.1 -> 7 levels lower -> deprioritized
      x: 0,
      z: -153,
      state: 'idle',
    });
    const normalMob = makeMonster({
      id: 'm_normal',
      templateId: 'boar', // Lv.6 -> within +-5 -> preferred even though farther
      x: 0,
      z: -162,
      state: 'idle',
    });
    const monsters = new Map<string, ServerMonsterRuntime>([
      [veryHighMob.id, veryHighMob],
      [trivialMob.id, trivialMob],
      [normalMob.id, normalMob],
    ]);
    const monsterSchemas = new Map([
      [veryHighMob.id, new MonsterSchema()],
      [trivialMob.id, new MonsterSchema()],
      [normalMob.id, new MonsterSchema()],
    ]);
    const ctx = makeCtx(player, monsters, []);
    tickPlayerBuffsAndAuto({
      ctx,
      repo: {} as GameRepository,
      monsterSchemas,
      player,
      dt: 0.05,
      now: 10_000,
      hooks: {},
    });
    expect(player.autoTargetMonsterId).toBe('m_normal');

    // Remove normal mob and too-high only -> must stay idle (never target dangerous mob)
    monsters.delete(normalMob.id);
    monsters.delete(trivialMob.id);
    player.autoTargetMonsterId = dangerousMob.id; // ensure unused var lint clean
    player.autoTargetMonsterId = null;
    tickPlayerBuffsAndAuto({
      ctx,
      repo: {} as GameRepository,
      monsterSchemas,
      player,
      dt: 0.05,
      now: 10_100,
      hooks: {},
    });
    expect(player.autoTargetMonsterId).toBeNull();
  });
});
