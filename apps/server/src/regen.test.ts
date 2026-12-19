import { describe, expect, it } from 'vitest';
import { MONSTER_TEMPLATES } from '@inksnow/shared';
import { handleMonsterHitPlayer } from './systems/CombatSystem.js';
import {
  OUT_OF_COMBAT_DELAY_MS,
  tickMeditationAndSafeRegen,
} from './systems/ShopAndDyeSystem.js';
import type {
  RoomActionContext,
  ServerMonsterRuntime,
  ServerPlayerRuntime,
} from './systems/types.js';

function makePlayer(overrides: Partial<ServerPlayerRuntime> = {}): ServerPlayerRuntime {
  return {
    sessionId: 'sess_1',
    client: { send: () => {} } as unknown as ServerPlayerRuntime['client'],
    accountId: 'acc_1',
    characterId: 'char_1',
    name: '测试侠客',
    sect: 'blade',
    gender: 'male',
    faction: 'none',
    jobTier: 0,
    level: 10,
    exp: 0,
    paragonLevel: 0,
    paragonExp: 0,
    paragonPoints: 0,
    paragonAllocation: { vitality: 0, might: 0, fortune: 0 },
    qigongPoints: 0,
    qigong: {},
    gold: 0,
    mapId: 'starter_village',
    x: 0,
    z: 0,
    yaw: 0,
    hp: 200,
    mp: 100,
    rage: 0,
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
      maxHp: 1000,
      maxMp: 500,
      atkMin: 10,
      atkMax: 12,
      def: 10,
      hit: 100,
      dodge: 0,
      critRate: 5,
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
    hotbar: { skills: [null, null, null, null, null] },
    autoSettings: { autoPotionHpPct: 50, autoPotionMpPct: 50, autoHunt: false },
    autoTargetMonsterId: null,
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

describe('HP & MP natural regeneration and meditation rules', () => {
  it('recovers 10% HP and MP per second in safe zone (even while meditating)', () => {
    const p = makePlayer({ x: 0, z: 0, hp: 200, mp: 100, isMeditating: false });
    expect(tickMeditationAndSafeRegen(p, 20_000)).toBe(true);
    expect(p.hp).toBe(300);
    expect(p.mp).toBe(150);

    // Cadence gate: < 1000ms does not recover again
    expect(tickMeditationAndSafeRegen(p, 20_500)).toBe(false);
    expect(p.hp).toBe(300);
    expect(p.mp).toBe(150);

    // Meditating inside safe zone keeps 10%/s rate (not lowered to 5%)
    p.isMeditating = true;
    expect(tickMeditationAndSafeRegen(p, 21_000)).toBe(true);
    expect(p.hp).toBe(400);
    expect(p.mp).toBe(200);
  });

  it('recovers 5% HP and MP per second when meditating in the wild', () => {
    const p = makePlayer({
      x: 150,
      z: 150,
      hp: 200,
      mp: 100,
      isMeditating: true,
      lastCombatAt: 19_000,
    });
    expect(tickMeditationAndSafeRegen(p, 20_000)).toBe(true);
    expect(p.hp).toBe(250);
    expect(p.mp).toBe(125);
  });

  it('recovers 1% HP and MP per second in the wild only after 10s out of combat', () => {
    const p = makePlayer({
      x: 150,
      z: 150,
      hp: 200,
      mp: 100,
      isMeditating: false,
      lastCombatAt: 10_000,
    });

    // 9.999s after combat -> no regen
    expect(tickMeditationAndSafeRegen(p, 10_000 + OUT_OF_COMBAT_DELAY_MS - 1)).toBe(false);
    expect(p.hp).toBe(200);
    expect(p.mp).toBe(100);

    // Exactly 10s after combat -> +1% HP (+10) and +1% MP (+5)
    expect(tickMeditationAndSafeRegen(p, 10_000 + OUT_OF_COMBAT_DELAY_MS)).toBe(true);
    expect(p.hp).toBe(210);
    expect(p.mp).toBe(105);
  });

  it('interrupts meditation and resets out-of-combat timer when hit by a monster', () => {
    const target = makePlayer({
      x: 150,
      z: 150,
      hp: 500,
      mp: 200,
      isMeditating: true,
      lastCombatAt: 0,
      lastMeditateTickAt: 0,
    });
    const monsterTpl = MONSTER_TEMPLATES.boar;
    const monster: ServerMonsterRuntime = {
      id: 'm_boar_1',
      templateId: 'boar',
      spawnZoneId: 'z1',
      spawnX: 150,
      spawnZ: 150,
      x: 151,
      z: 150,
      yaw: 0,
      hp: monsterTpl.maxHp,
      maxHp: monsterTpl.maxHp,
      state: 'attack',
      targetCharacterId: target.characterId,
      lastAttackAt: 0,
      respawnAt: 0,
      patrolTargetX: 150,
      patrolTargetZ: 150,
      patrolWaitUntil: 0,
      threatMap: new Map(),
      damageMap: new Map(),
    };
    const ctx = {
      mapId: 'starter_village',
      now: () => 30_000,
      rng: () => 0.99,
      emitCombatEvent: () => {},
      syncPlayerState: () => {},
      sendNotice: () => {},
    } as unknown as RoomActionContext;

    handleMonsterHitPlayer({ ctx, monster, tpl: monsterTpl, target });
    expect(target.lastCombatAt).toBe(30_000);
    expect(target.isMeditating).toBe(false);

    const hpAfterHit = target.hp;
    // 5 seconds later -> still in combat, no wild regen
    expect(tickMeditationAndSafeRegen(target, 35_000)).toBe(false);
    expect(target.hp).toBe(hpAfterHit);

    // 10 seconds later -> resumes 1%/s wild regen
    expect(tickMeditationAndSafeRegen(target, 40_000)).toBe(true);
    expect(target.hp).toBe(hpAfterHit + 10);
    expect(target.mp).toBe(205);
  });

  it('does not regenerate dead players', () => {
    const p = makePlayer({ x: 0, z: 0, hp: 0, mp: 0, isDead: true });
    expect(tickMeditationAndSafeRegen(p, 20_000)).toBe(false);
    expect(p.hp).toBe(0);
    expect(p.mp).toBe(0);
  });
});
