import { afterEach, describe, expect, it, vi } from 'vitest';
import { Client } from 'colyseus.js';
import {
  ITEM_TEMPLATES,
  createDefaultAutoSettings,
  createDefaultHotbar,
  type CombatEvent,
  type PlayerSelfSnapshot,
} from '@inksnow/shared';
import { createGameServer, type GameServerHandle } from './app.js';
import { createDatabase } from './db/client.js';
import { GameRepository } from './db/repository.js';
import { hashPassword } from './auth/password.js';
import {
  AUTO_BUY_COOLDOWN_MS,
  AUTO_BUY_WARN_COOLDOWN_MS,
  processAutoDisposeItem,
  tryAutoBuyPotions,
} from './systems/AutoHuntSystem.js';
import { pickAutoSkill, tickPlayerBuffsAndAuto } from './systems/CombatSystem.js';
import { batchSalvageEquipment } from './systems/ForgeSystem.js';
import { addInventoryItem, countInventoryItem, createItemInstance } from './systems/InventoryHelper.js';
import type { RoomActionContext, ServerPlayerRuntime } from './systems/types.js';

function createUnitRepo() {
  const ctx = createDatabase(':memory:');
  const repo = new GameRepository(ctx);
  const { hash, salt } = hashPassword('pass123456');
  const acc = repo.createAccount('autohunt_unit', hash, salt);
  const char = repo.createCharacter(acc.id, '挂机验证侠', 'blade', 'male');
  return { ctx, repo, char };
}

function makeRuntime(
  repo: GameRepository,
  charId: string,
  overrides: Partial<ServerPlayerRuntime> = {},
): ServerPlayerRuntime {
  const rec = repo.loadFullCharacter(charId)!;
  return {
    sessionId: 'sess_unit',
    client: { send: () => {} } as unknown as ServerPlayerRuntime['client'],
    accountId: rec.row.accountId,
    characterId: rec.row.id,
    name: rec.row.name,
    sect: rec.row.sect as ServerPlayerRuntime['sect'],
    gender: rec.row.gender as ServerPlayerRuntime['gender'],
    faction: rec.row.faction as ServerPlayerRuntime['faction'],
    jobTier: rec.row.jobTier,
    level: rec.row.level,
    exp: rec.row.exp,
    paragonLevel: 0,
    paragonExp: 0,
    paragonPoints: 0,
    paragon: { might: 0, vitality: 0, agility: 0, focus: 0, fortune: 0 },
    qigongPoints: 0,
    qigong: {},
    gold: 5000,
    mapId: 'starter_village',
    x: 0,
    z: -150,
    yaw: 0,
    hp: 500,
    mp: 200,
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
      maxHp: 1000,
      maxMp: 400,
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
    hotbar: createDefaultHotbar('blade', 10, 1),
    autoSettings: createDefaultAutoSettings(),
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

function makeCtx(): RoomActionContext {
  return {
    mapId: 'starter_village',
    now: () => 100_000,
    syncPlayerState: vi.fn(),
    sendNotice: vi.fn(),
    sendError: vi.fn(),
    emitCombatEvent: vi.fn<(ev: CombatEvent) => void>(),
    recalculateStats: vi.fn(),
    onPlayerPositionChanged: vi.fn(),
    broadcastSystemChat: vi.fn(),
  } as unknown as RoomActionContext;
}

describe('Auto-hunt settings persistence, remote buy, instant dispose & safety', () => {
  const handles: GameServerHandle[] = [];

  afterEach(async () => {
    while (handles.length > 0) {
      const h = handles.pop();
      if (h) await h.stop();
    }
  });

  it('persists customized autoSettings across WebSocket reconnect while forcing autoHunt=false', async () => {
    const handle = createGameServer({
      port: 0,
      databasePath: ':memory:',
      jwtSecret: 'auto-settings-ws-secret',
      enableGmCommands: true,
    });
    await handle.start(0);
    handles.push(handle);

    const baseUrl = `http://127.0.0.1:${handle.port}`;
    const reg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'auto_ws_user', password: 'Password123!' }),
    });
    const { token } = (await reg.json()) as { token: string };
    const charRes = await fetch(`${baseUrl}/api/characters`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ name: '挂机持久侠', sect: 'blade', gender: 'male' }),
    });
    const { character } = (await charRes.json()) as { character: { id: string } };

    const waitSelf = (room: Awaited<ReturnType<Client['joinOrCreate']>>) =>
      new Promise<PlayerSelfSnapshot>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('player_self timeout')), 3000);
        room.onMessage('player_self', (snap: PlayerSelfSnapshot) => {
          clearTimeout(timer);
          resolve(snap);
        });
      });

    const client1 = new Client(`ws://127.0.0.1:${handle.port}`);
    const room1 = await client1.joinOrCreate('zone', {
      token,
      characterId: character.id,
      mapId: 'starter_village',
    });
    await waitSelf(room1);

    const updatedPromise = new Promise<PlayerSelfSnapshot>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('updated player_self timeout')), 3000);
      room1.onMessage('player_self', (snap: PlayerSelfSnapshot) => {
        if (snap.autoSettings.autoBuyHpPotion && snap.autoSettings.autoHuntRadius === 50) {
          clearTimeout(timer);
          resolve(snap);
        }
      });
    });

    room1.send('update_auto_settings', {
      autoPotionHpPct: 65,
      autoPotionMpPct: 40,
      autoBuyHpPotion: true,
      autoBuyHpTier: 'mid',
      autoBuyHpMinQty: 8,
      autoBuyHpTargetQty: 45,
      autoEquipPolicy: { common: 'salvage', uncommon: 'sell', rare: 'keep' },
      autoProcessOtherSectOnly: true,
      autoSellJunk: true,
      autoLootMinRarity: 'uncommon',
      autoHuntRadius: 50,
      autoUseSkills: false,
      autoSkillMinMpPct: 35,
      autoOutOfSupplyAction: 'recall',
      autoHunt: false,
    });

    const updatedSnap = await updatedPromise;
    expect(updatedSnap.autoSettings.autoEquipPolicy).toEqual({
      common: 'salvage',
      uncommon: 'sell',
      rare: 'keep',
    });
    await room1.leave();

    // Reconnect and verify persistence + autoHunt forced false
    const client2 = new Client(`ws://127.0.0.1:${handle.port}`);
    const room2 = await client2.joinOrCreate('zone', {
      token,
      characterId: character.id,
      mapId: 'starter_village',
    });
    const reconnectedSnap = await waitSelf(room2);
    expect(reconnectedSnap.autoSettings).toEqual({
      ...createDefaultAutoSettings(),
      autoPotionHpPct: 65,
      autoPotionMpPct: 40,
      autoBuyHpPotion: true,
      autoBuyHpTier: 'mid',
      autoBuyHpMinQty: 8,
      autoBuyHpTargetQty: 45,
      autoEquipPolicy: { common: 'salvage', uncommon: 'sell', rare: 'keep' },
      autoProcessOtherSectOnly: true,
      autoSellJunk: true,
      autoLootEnabled: true,
      autoLootMinRarity: 'uncommon',
      autoHuntRadius: 50,
      autoUseSkills: false,
      autoSkillMinMpPct: 35,
      autoOutOfSupplyAction: 'recall',
      autoHunt: false,
    });
    await room2.leave();
  });

  it('tryAutoBuyPotions buys at NPC original price, partial-buys, respects cooldown, and throttles out-of-gold warnings', () => {
    const { ctx, repo, char } = createUnitRepo();
    try {
      const unitPrice = ITEM_TEMPLATES.hp_potion_small.buyPrice;
      const player = makeRuntime(repo, char.id, {
        level: 1,
        gold: unitPrice * 50,
        autoSettings: {
          ...createDefaultAutoSettings(),
          autoBuyHpPotion: true,
          autoBuyHpTier: 'small',
          autoBuyHpMinQty: 5,
          autoBuyHpTargetQty: 20,
        },
      });
      const onNotice = vi.fn();
      const onError = vi.fn();

      const res1 = tryAutoBuyPotions({
        repo,
        player,
        kind: 'hp',
        now: 10_000,
        onNotice,
        onError,
      });
      expect(res1.bought).toBe(true);
      expect(res1.qty).toBe(20);
      expect(res1.spentGold).toBe(unitPrice * 20);
      expect(player.gold).toBe(unitPrice * 30);
      expect(countInventoryItem(player, 'hp_potion_small', true)).toBe(20);
      expect(onNotice).toHaveBeenCalledTimes(1);

      // Persisted immediately to DB
      const reloaded = repo.loadFullCharacter(char.id)!;
      expect(reloaded.row.gold).toBe(unitPrice * 30);

      // Cooldown blocks immediate re-buy even if inventory empties
      player.inventory = [];
      const cdRes = tryAutoBuyPotions({
        repo,
        player,
        kind: 'hp',
        now: 10_000 + AUTO_BUY_COOLDOWN_MS - 100,
      });
      expect(cdRes.bought).toBe(false);

      // Partial buy when gold only covers 3 bottles
      player.gold = unitPrice * 3 + 1;
      const partialRes = tryAutoBuyPotions({
        repo,
        player,
        kind: 'hp',
        now: 10_000 + AUTO_BUY_COOLDOWN_MS + 100,
      });
      expect(partialRes.bought).toBe(true);
      expect(partialRes.qty).toBe(3);
      expect(player.gold).toBe(1);

      // Out of gold warning is throttled to 30s
      player.inventory = [];
      const o1 = tryAutoBuyPotions({
        repo,
        player,
        kind: 'hp',
        now: 50_000,
        onError,
      });
      const o2 = tryAutoBuyPotions({
        repo,
        player,
        kind: 'hp',
        now: 50_000 + AUTO_BUY_WARN_COOLDOWN_MS - 1000,
        onError,
      });
      const o3 = tryAutoBuyPotions({
        repo,
        player,
        kind: 'hp',
        now: 50_000 + AUTO_BUY_WARN_COOLDOWN_MS + 100,
        onError,
      });
      expect(o1.outOfGold).toBe(true);
      expect(o2.outOfGold).toBe(true);
      expect(o3.outOfGold).toBe(true);
      expect(onError).toHaveBeenCalledTimes(2);
    } finally {
      ctx.sqlite.close();
    }
  });

  it('processAutoDisposeItem enforces mutually exclusive policy, other-sect-only, safety protections, and stackable maxQty', () => {
    const { ctx, repo, char } = createUnitRepo();
    try {
      const swordTpl = Object.values(ITEM_TEMPLATES).find(
        (t) => t.sectReq === 'sword' && t.category === 'weapon',
      );
      expect(swordTpl).toBeDefined();

      const player = makeRuntime(repo, char.id, {
        sect: 'blade',
        gold: 100,
        autoSettings: {
          ...createDefaultAutoSettings(),
          autoEquipPolicy: { common: 'salvage', uncommon: 'sell', rare: 'keep' },
          autoSellJunk: true,
        },
      });

      // 1. Common equipment => salvage
      const commonBlade = createItemInstance({ itemId: 'wood_blade', rarity: 'common' });
      addInventoryItem(player, commonBlade);
      const r1 = processAutoDisposeItem({ player, itemUid: commonBlade.uid, activeCollectItemIds: new Set() });
      expect(r1.action).toBe('salvage');
      expect(player.inventory.some((x) => x.uid === commonBlade.uid)).toBe(false);

      // 2. Uncommon equipment => sell
      const uncommonBlade = createItemInstance({ itemId: 'blade_wp_lv10', rarity: 'uncommon' });
      addInventoryItem(player, uncommonBlade);
      const goldBeforeSell = player.gold;
      const r2 = processAutoDisposeItem({ player, itemUid: uncommonBlade.uid, activeCollectItemIds: new Set() });
      expect(r2.action).toBe('sell');
      expect(player.gold).toBeGreaterThan(goldBeforeSell);

      // 3. Rare equipment => keep
      const rareBlade = createItemInstance({ itemId: 'blade_wp_lv20', rarity: 'rare' });
      addInventoryItem(player, rareBlade);
      expect(
        processAutoDisposeItem({ player, itemUid: rareBlade.uid, activeCollectItemIds: new Set() }).action,
      ).toBe('keep');

      // 4. Other-sect-only preserves blade, disposes sword
      player.autoSettings.autoProcessOtherSectOnly = true;
      player.autoSettings.autoEquipPolicy.uncommon = 'sell';
      const ownBlade = createItemInstance({ itemId: 'blade_wp_lv10', rarity: 'uncommon' });
      const otherSword = createItemInstance({ itemId: swordTpl!.id, rarity: 'uncommon' });
      addInventoryItem(player, ownBlade);
      addInventoryItem(player, otherSword);
      expect(
        processAutoDisposeItem({ player, itemUid: ownBlade.uid, activeCollectItemIds: new Set() }).action,
      ).toBe('keep');
      expect(
        processAutoDisposeItem({ player, itemUid: otherSword.uid, activeCollectItemIds: new Set() }).action,
      ).toBe('sell');
      player.autoSettings.autoProcessOtherSectOnly = false;

      // 5. Strict protections: locked / equipped / enhanced / legendaryAffix / epic / legendary / quest collect
      const lockedItem = { ...createItemInstance({ itemId: 'wood_blade', rarity: 'common' }), locked: true };
      const equippedItem = { ...createItemInstance({ itemId: 'wood_blade', rarity: 'common' }), equippedSlot: 'weapon' as const };
      const enhancedItem = { ...createItemInstance({ itemId: 'wood_blade', rarity: 'common' }), enhanceLevel: 2 };
      const affixItem = { ...createItemInstance({ itemId: 'wood_blade', rarity: 'common' }), legendaryAffixId: 'kuanglan_juanxue' as const };
      const epicItem = createItemInstance({ itemId: 'blade_wp_lv60', rarity: 'epic' });
      const legendItem = createItemInstance({ itemId: 'blade_wp_lv100', rarity: 'legendary' });
      const questJunk = createItemInstance({ itemId: 'toad_leg', quantity: 2, rarity: 'common' });

      for (const it of [lockedItem, equippedItem, enhancedItem, affixItem, epicItem, legendItem, questJunk]) {
        addInventoryItem(player, it);
      }
      // addInventoryItem 按设计会清空 equippedSlot；此处直接标记以验证防御式保护分支
      const addedEquipped = player.inventory.find((x) => x.uid === equippedItem.uid);
      if (addedEquipped) addedEquipped.equippedSlot = 'weapon';
      const activeCollect = new Set(['toad_leg']);
      for (const it of [lockedItem, equippedItem, enhancedItem, affixItem, epicItem, legendItem, questJunk]) {
        const res = processAutoDisposeItem({
          player,
          itemUid: it.uid,
          activeCollectItemIds: activeCollect,
        });
        expect(res.action).toBe('keep');
      }

      // 6. Merged stackable junk with maxQty ONLY sells newly looted delta, preserving old bag items
      const goldBeforeJunk = player.gold;
      const resDelta = processAutoDisposeItem({
        player,
        itemUid: questJunk.uid,
        activeCollectItemIds: new Set(),
        maxQty: 1,
      });
      expect(resDelta.action).toBe('sell');
      expect(resDelta.soldQty).toBe(1);
      expect(resDelta.goldGained).toBe(ITEM_TEMPLATES.toad_leg.sellPrice);
      expect(player.gold).toBe(goldBeforeJunk + ITEM_TEMPLATES.toad_leg.sellPrice);
      expect(player.inventory.find((x) => x.uid === questJunk.uid)?.quantity).toBe(1);
    } finally {
      ctx.sqlite.close();
    }
  });

  it('pickAutoSkill respects autoUseSkills=false and autoSkillMinMpPct threshold', () => {
    const { ctx, repo, char } = createUnitRepo();
    try {
      const player = makeRuntime(repo, char.id, {
        level: 20,
        jobTier: 1,
        mp: 200,
        hotbar: {
          skills: ['blade_jifeng_sanlianzhan', 'blade_duanshan_zhongpi', null, null, null],
          hpPotionId: 'hp_potion_small',
          mpPotionId: 'mp_potion_small',
        },
        autoSettings: {
          ...createDefaultAutoSettings(),
          autoUseSkills: true,
          autoSkillMinMpPct: 30,
        },
      });
      expect(pickAutoSkill(player, 10_000)).toBe('blade_jifeng_sanlianzhan');

      // MP below threshold => fallback to basic attack (order[0] = blade_putong_zhanji)
      player.mp = 100; // 100 / 400 = 25% < 30%
      expect(pickAutoSkill(player, 10_000)).toBe('blade_putong_zhanji');

      // autoUseSkills=false => always fallback to basic attack even with full MP
      player.mp = 400;
      player.autoSettings.autoUseSkills = false;
      expect(pickAutoSkill(player, 10_000)).toBe('blade_putong_zhanji');
    } finally {
      ctx.sqlite.close();
    }
  });

  it('tickPlayerBuffsAndAuto enforces autoOutOfSupplyAction stop and recall when potions are exhausted', () => {
    const { ctx, repo, char } = createUnitRepo();
    try {
      const actionCtx = makeCtx();
      const onRecall = vi.fn();

      // Case 1: stop
      const stopPlayer = makeRuntime(repo, char.id, {
        hp: 100,
        autoSettings: {
          ...createDefaultAutoSettings(),
          autoHunt: true,
          autoPotionHpPct: 50,
          autoBuyHpPotion: false,
          autoOutOfSupplyAction: 'stop',
        },
      });
      tickPlayerBuffsAndAuto({
        ctx: actionCtx,
        repo,
        monsterSchemas: new Map(),
        player: stopPlayer,
        dt: 0.05,
        now: 100_000,
        hooks: {},
        onOutOfSupplyRecall: onRecall,
      });
      expect(stopPlayer.autoSettings.autoHunt).toBe(false);
      expect(onRecall).not.toHaveBeenCalled();
      expect(actionCtx.sendError).toHaveBeenCalled();

      // Case 2: recall
      const recallPlayer = makeRuntime(repo, char.id, {
        hp: 100,
        autoSettings: {
          ...createDefaultAutoSettings(),
          autoHunt: true,
          autoPotionHpPct: 50,
          autoBuyHpPotion: false,
          autoOutOfSupplyAction: 'recall',
        },
      });
      tickPlayerBuffsAndAuto({
        ctx: actionCtx,
        repo,
        monsterSchemas: new Map(),
        player: recallPlayer,
        dt: 0.05,
        now: 100_000,
        hooks: {},
        onOutOfSupplyRecall: onRecall,
      });
      expect(recallPlayer.autoSettings.autoHunt).toBe(false);
      expect(onRecall).toHaveBeenCalledTimes(1);
    } finally {
      ctx.sqlite.close();
    }
  });

  it('batchSalvageEquipment dismantles eligible gloves/boots while protecting locked, enhanced, epic and full-bag overflow', () => {
    const { ctx, repo, char } = createUnitRepo();
    try {
      const player = makeRuntime(repo, char.id, { gold: 100 });
      const g1 = createItemInstance({ itemId: 'heavy_gl_lv10', rarity: 'uncommon', sect: 'blade' });
      const b1 = createItemInstance({ itemId: 'heavy_bt_lv10', rarity: 'uncommon', sect: 'blade' });
      const b2 = createItemInstance({ itemId: 'heavy_bt_lv10', rarity: 'rare', sect: 'blade' });
      const locked = createItemInstance({ itemId: 'heavy_gl_lv10', rarity: 'rare', sect: 'blade' });
      locked.locked = true;
      const enhanced = createItemInstance({ itemId: 'heavy_bt_lv10', rarity: 'rare', enhanceLevel: 3, sect: 'blade' });
      const epic = createItemInstance({ itemId: 'heavy_gl_lv10', rarity: 'epic', sect: 'blade' });

      for (const it of [g1, b1, b2, locked, enhanced, epic]) {
        expect(addInventoryItem(player, it)).toBe(true);
      }

      const res = batchSalvageEquipment({
        repo,
        player,
        maxRarity: 'rare',
        otherSectOnly: false,
      });
      expect(res.ok).toBe(true);
      expect(res.count).toBe(3);
      expect(player.gold).toBeGreaterThan(100);
      expect(countInventoryItem(player, 'enhance_fragment')).toBeGreaterThan(0);
      expect(countInventoryItem(player, 'reroll_stone')).toBeGreaterThan(0);

      // 保护项全部完好保留
      expect(player.inventory.some((x) => x.uid === locked.uid)).toBe(true);
      expect(player.inventory.some((x) => x.uid === enhanced.uid)).toBe(true);
      expect(player.inventory.some((x) => x.uid === epic.uid)).toBe(true);
      expect(player.inventory.some((x) => x.uid === g1.uid)).toBe(false);
      expect(player.inventory.some((x) => x.uid === b1.uid)).toBe(false);
      expect(player.inventory.some((x) => x.uid === b2.uid)).toBe(false);

      // 满包溢出拦截：60 格已满且全是不可堆叠/锁定装备，仅 1 件白装拆出碎片但无空格接收两种材料
      const fullPlayer = makeRuntime(repo, char.id, { gold: 0 });
      const oneRare = createItemInstance({ itemId: 'heavy_bt_lv10', rarity: 'rare', sect: 'blade' });
      expect(addInventoryItem(fullPlayer, oneRare)).toBe(true);
      while (fullPlayer.inventory.length < 60) {
        const blocker = createItemInstance({ itemId: 'heavy_gl_lv10', rarity: 'epic', sect: 'blade' });
        expect(addInventoryItem(fullPlayer, blocker)).toBe(true);
      }
      // 拆掉 1 件只腾出 1 格，但 rare 同时产出 enhance_fragment + reroll_stone（需 2 格），必须安全拒绝且不丢物品
      const overflowRes = batchSalvageEquipment({
        repo,
        player: fullPlayer,
        maxRarity: 'rare',
        otherSectOnly: false,
      });
      expect(overflowRes.ok).toBe(false);
      expect(overflowRes.count).toBe(0);
      expect(fullPlayer.inventory).toHaveLength(60);
      expect(fullPlayer.inventory.some((x) => x.uid === oneRare.uid)).toBe(true);
    } finally {
      ctx.sqlite.close();
    }
  });
});
