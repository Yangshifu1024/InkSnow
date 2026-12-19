import { describe, expect, it, vi } from 'vitest';
import {
  ITEM_TEMPLATES,
  computeItemUnitSellPrice,
  createDefaultHotbar,
  formatPoolAmount,
} from '@inksnow/shared';
import { createDatabase } from './db/client.js';
import { GameRepository } from './db/repository.js';
import { persistFullPlayer } from './systems/ForgeSystem.js';
import { createItemInstance, addInventoryItem } from './systems/InventoryHelper.js';
import {
  buyShopItem,
  sellInventoryItem,
  useConsumableItem,
} from './systems/ShopAndDyeSystem.js';
import { tickPlayerBuffsAndAuto } from './systems/CombatSystem.js';
import type { RoomActionContext, ServerPlayerRuntime } from './systems/types.js';
import { hashPassword } from './auth/password.js';

function createTestRepo() {
  const ctx = createDatabase(':memory:');
  const repo = new GameRepository(ctx);
  const { hash, salt } = hashPassword('pass123456');
  const acc = repo.createAccount('potion_tester', hash, salt);
  const char = repo.createCharacter(acc.id, '药神测试员', 'blade', 'male');
  return { ctx, repo, char };
}

function makeRuntime(
  repo: GameRepository,
  charId: string,
  overrides: Partial<ServerPlayerRuntime> = {},
): ServerPlayerRuntime {
  const rec = repo.loadFullCharacter(charId)!;
  return {
    sessionId: 'sess_pot',
    characterId: rec.row.id,
    accountId: rec.row.accountId,
    name: rec.row.name,
    sect: 'blade',
    gender: 'male',
    faction: 'none',
    jobTier: 5,
    level: 80,
    exp: 0,
    paragonLevel: 0,
    paragonExp: 0,
    paragonPoints: 0,
    paragon: rec.paragon,
    qigongPoints: 0,
    qigong: {},
    gold: 5_000_000,
    mapId: 'starter_village',
    x: 0,
    z: 0,
    yaw: 0,
    hp: 2000,
    mp: 300,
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
    hotbar: createDefaultHotbar('blade', 80, 5),
    autoSettings: {
      autoPotionHpPct: 50,
      autoPotionMpPct: 50,
      autoHunt: false,
    },
    autoTargetMonsterId: null,
    autoHuntOrigin: null,
    autoHuntReturning: false,
    lastAutoAttackAt: 0,
    lastAutoPotionAt: 0,
    lastAutoLootFullAt: 0,
    lastAttackAt: 0,
    lastSaveAt: 0,
    partyId: null,
    stall: null,
    dirty: false,
    isDead: false,
    stats: {
      maxHp: 10000,
      maxMp: 3000,
      atkMin: 100,
      atkMax: 150,
      def: 50,
      hit: 100,
      dodge: 20,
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
      dropBonusPct: 0,
      goldBonusPct: 0,
      aoeRadiusBonus: 0,
      extraQigongLevels: 0,
    },
    pendingMove: null,
    client: { sessionId: 'sess_pot', send: () => {} } as unknown as ServerPlayerRuntime['client'],
    ...overrides,
  };
}

describe('Redesigned potion system & pool vessels', () => {
  it('enforces level requirements on standard potions and heals exact fixed amounts', () => {
    const { repo, char } = createTestRepo();
    const lowPlayer = makeRuntime(repo, char.id, { level: 10, hp: 500, mp: 100 });
    addInventoryItem(lowPlayer, createItemInstance({ itemId: 'hp_potion_mid', quantity: 2 }));
    addInventoryItem(lowPlayer, createItemInstance({ itemId: 'hp_potion_small', quantity: 2 }));
    addInventoryItem(lowPlayer, createItemInstance({ itemId: 'mp_potion_small', quantity: 2 }));

    // Lv.10 cannot drink Lv.15 mid potion
    const blocked = useConsumableItem({ repo, player: lowPlayer, itemId: 'hp_potion_mid' });
    expect(blocked.ok).toBe(false);
    expect(blocked.message).toContain('Lv.15');

    // Lv.10 can drink Lv.1 small potions with updated fixed amounts (+150 HP / +100 MP)
    expect(useConsumableItem({ repo, player: lowPlayer, itemId: 'hp_potion_small' }).ok).toBe(true);
    expect(lowPlayer.hp).toBe(650);
    expect(useConsumableItem({ repo, player: lowPlayer, itemId: 'mp_potion_small' }).ok).toBe(true);
    expect(lowPlayer.mp).toBe(200);
  });

  it('fills HP/MP pools to full by exact deficit, persists remaining reserve, destroys when empty, and prorates sell price', () => {
    const { repo, char } = createTestRepo();
    const player = makeRuntime(repo, char.id, { hp: 2500, mp: 1000 });

    // Buy 1M HP pool and 10M MP pool from starter village shop
    const buyHp = buyShopItem({
      repo,
      player,
      npcId: 'qian_manguan',
      itemId: 'hp_pool_1m',
      quantity: 1,
    });
    expect(buyHp.ok).toBe(true);
    expect(player.gold).toBe(5_000_000 - 160_000);
    const hpPool = player.inventory.find((x) => x.itemId === 'hp_pool_1m')!;
    expect(hpPool.poolRemaining).toBe(1_000_000);

    // First drink fills exact deficit (7,500)
    const drink1 = useConsumableItem({ repo, player, itemId: 'hp_pool_1m' });
    expect(drink1.ok).toBe(true);
    expect(player.hp).toBe(10_000);
    expect(hpPool.poolRemaining).toBe(992_500);

    // Drinking at full HP rejects without wasting pool reserve
    const drinkFull = useConsumableItem({ repo, player, itemId: 'hp_pool_1m' });
    expect(drinkFull.ok).toBe(false);
    expect(hpPool.poolRemaining).toBe(992_500);

    // Persist to SQLite and verify pool_remaining round-trips faithfully
    persistFullPlayer(repo, player);
    const reloaded = repo.loadFullCharacter(char.id)!;
    const reloadedPool = reloaded.items.find((x) => x.itemId === 'hp_pool_1m')!;
    expect(reloadedPool.poolRemaining).toBe(992_500);

    // Prorated sell price matches remaining ratio
    const expectedSell = computeItemUnitSellPrice(hpPool, ITEM_TEMPLATES.hp_pool_1m!);
    expect(expectedSell).toBe(Math.floor((48_000 * 992_500) / 1_000_000));
    const goldBeforeSell = player.gold;
    const sellRes = sellInventoryItem({ repo, player, itemUid: hpPool.uid, quantity: 1 });
    expect(sellRes.ok).toBe(true);
    expect(player.gold).toBe(goldBeforeSell + expectedSell);

    // Drain remaining reserve to 0 -> vessel is destroyed cleanly
    const nearlyEmpty = createItemInstance({ itemId: 'mp_pool_1m', quantity: 1 });
    nearlyEmpty.poolRemaining = 500;
    addInventoryItem(player, nearlyEmpty);
    player.mp = 1000;
    const drainRes = useConsumableItem({ repo, player, itemId: 'mp_pool_1m' });
    expect(drainRes.ok).toBe(true);
    expect(player.mp).toBe(1500);
    expect(player.inventory.some((x) => x.uid === nearlyEmpty.uid)).toBe(false);
    expect(formatPoolAmount(992_500)).toBe('99.3万');
    expect(formatPoolAmount(10_000_000)).toBe('1000万');
  });

  it('auto-potion prioritizes bound hotbar potion (including pools) before falling back', () => {
    const { repo, char } = createTestRepo();
    const player = makeRuntime(repo, char.id, {
      hp: 1000,
      mp: 200,
      hotbar: {
        skills: [null, null, null, null, null],
        hpPotionId: 'hp_pool_1m',
        mpPotionId: 'mp_potion_small',
      },
    });
    addInventoryItem(player, createItemInstance({ itemId: 'hp_potion_supreme', quantity: 5 }));
    addInventoryItem(player, createItemInstance({ itemId: 'hp_pool_1m', quantity: 1 }));
    addInventoryItem(player, createItemInstance({ itemId: 'mp_potion_supreme', quantity: 5 }));

    const syncPlayerState = vi.fn();
    const ctx: RoomActionContext = {
      mapId: 'starter_village',
      paragonTier: 0,
      now: () => 20_000,
      players: new Map([[player.sessionId, player]]),
      monsters: new Map(),
      loots: new Map(),
      emitCombatEvent: () => {},
      sendNotice: () => {},
      sendError: () => {},
      syncPlayerState,
    };

    tickPlayerBuffsAndAuto({
      ctx,
      repo,
      monsterSchemas: new Map(),
      player,
      dt: 0.05,
      now: 20_000,
      hooks: {},
    });

    // Bound hp_pool_1m used first instead of supreme potion -> filled to 10,000
    expect(player.hp).toBe(10_000);
    const pool = player.inventory.find((x) => x.itemId === 'hp_pool_1m')!;
    expect(pool.poolRemaining).toBe(991_000);
    // Bound mp_potion_small is missing, so falls back to mp_potion_supreme (+3,600 clamped to maxMp 3,000)
    expect(player.mp).toBe(3000);
    expect(syncPlayerState).toHaveBeenCalledWith(player);
  });

  it('auto-drinks mp_potion_mid at Lv.15 and skips it below Lv.15', () => {
    const { repo, char } = createTestRepo();
    const lowPlayer = makeRuntime(repo, char.id, {
      level: 10,
      hp: 10_000,
      mp: 100,
      hotbar: {
        skills: [null, null, null, null, null],
        hpPotionId: 'hp_potion_small',
        mpPotionId: 'mp_potion_mid',
      },
    });
    addInventoryItem(lowPlayer, createItemInstance({ itemId: 'mp_potion_mid', quantity: 5 }));

    const lowSync = vi.fn();
    tickPlayerBuffsAndAuto({
      ctx: {
        mapId: 'starter_village',
        paragonTier: 0,
        now: () => 30_000,
        players: new Map([[lowPlayer.sessionId, lowPlayer]]),
        monsters: new Map(),
        loots: new Map(),
        emitCombatEvent: () => {},
        sendNotice: () => {},
        sendError: () => {},
        syncPlayerState: lowSync,
      },
      repo,
      monsterSchemas: new Map(),
      player: lowPlayer,
      dt: 0.05,
      now: 30_000,
      hooks: {},
    });
    expect(lowPlayer.mp).toBe(100);
    expect(lowSync).not.toHaveBeenCalled();

    const midPlayer = makeRuntime(repo, char.id, {
      level: 15,
      hp: 10_000,
      mp: 100,
      hotbar: {
        skills: [null, null, null, null, null],
        hpPotionId: 'hp_potion_small',
        mpPotionId: 'mp_potion_mid',
      },
    });
    addInventoryItem(midPlayer, createItemInstance({ itemId: 'mp_potion_mid', quantity: 5 }));

    const midSync = vi.fn();
    tickPlayerBuffsAndAuto({
      ctx: {
        mapId: 'starter_village',
        paragonTier: 0,
        now: () => 30_000,
        players: new Map([[midPlayer.sessionId, midPlayer]]),
        monsters: new Map(),
        loots: new Map(),
        emitCombatEvent: () => {},
        sendNotice: () => {},
        sendError: () => {},
        syncPlayerState: midSync,
      },
      repo,
      monsterSchemas: new Map(),
      player: midPlayer,
      dt: 0.05,
      now: 30_000,
      hooks: {},
    });
    expect(midPlayer.mp).toBe(420);
    expect(midPlayer.inventory.find((x) => x.itemId === 'mp_potion_mid')?.quantity).toBe(4);
    expect(midSync).toHaveBeenCalledWith(midPlayer);
  });
});
