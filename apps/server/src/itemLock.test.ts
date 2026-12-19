import { afterEach, describe, expect, it } from 'vitest';
import { Client } from 'colyseus.js';
import {
  FRAGMENTS_PER_STONE,
  isBatchSellableJunkItem,
  type PlayerSelfSnapshot,
} from '@inksnow/shared';
import { createGameServer, type GameServerHandle } from './app.js';
import {
  craftEnhanceStoneFromFragments,
  enhanceEquipment,
  inheritEnhancement,
  persistFullPlayer,
  rerollEquipmentAffix,
  salvageEquipment,
} from './systems/ForgeSystem.js';
import { addInventoryById, countInventoryItem, createItemInstance } from './systems/InventoryHelper.js';
import {
  equipInventoryItem,
  sellInventoryItem,
  sellJunkInventoryItems,
  toggleItemLock,
  unequipSlot,
} from './systems/ShopAndDyeSystem.js';
import { addStallItem, openStall } from './systems/StallSystem.js';
import type { ServerPlayerRuntime } from './systems/types.js';

describe('Inventory item lock & unlock protection', () => {
  const handles: GameServerHandle[] = [];

  afterEach(async () => {
    while (handles.length > 0) {
      const h = handles.pop();
      if (h) await h.stop();
    }
  });

  async function bootTestServer(): Promise<GameServerHandle> {
    const handle = createGameServer({
      port: 0,
      databasePath: ':memory:',
      jwtSecret: 'item-lock-test-secret',
      enableGmCommands: true,
    });
    await handle.start(0);
    handles.push(handle);
    return handle;
  }

  function makeMockPlayer(handle: GameServerHandle): ServerPlayerRuntime {
    const acc = handle.repo.createAccount('lock_tester', 'hash', 'salt');
    const summary = handle.repo.createCharacter(acc.id, '锁剑测试', 'blade', 'male');
    const loaded = handle.repo.loadFullCharacter(summary.id)!;
    const equipped: ServerPlayerRuntime['equipped'] = {};
    const inventory: ServerPlayerRuntime['inventory'] = [];
    for (const it of loaded.items) {
      if (it.equippedSlot) equipped[it.equippedSlot] = it;
      else inventory.push(it);
    }
    return {
      sessionId: 'sess-lock',
      accountId: acc.id,
      characterId: summary.id,
      name: summary.name,
      sect: 'blade',
      gender: 'male',
      faction: 'none',
      jobTier: 0,
      level: 20,
      exp: 0,
      paragonLevel: 0,
      paragonExp: 0,
      paragonPoints: 0,
      paragon: loaded.paragon,
      qigongPoints: 0,
      qigong: loaded.qigong,
      gold: 50000,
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
      qinggongEndsAt: 0,
      isMeditating: false,
      isDancing: false,
      activeCast: null,
      recallCooldownEndsAt: 0,
      lastCombatAt: 0,
      pkMode: false,
      pkEnabledAt: 0,
      cloakDye: 'default',
      hideCloak: false,
      cosmeticOverrides: {},
      activeTitle: '',
      equipped,
      inventory,
      quests: loaded.quests,
      hotbar: { skills: [], hpPotionId: 'hp_potion_small', mpPotionId: 'mp_potion_small' },
      autoSettings: {
        autoHunt: false,
        autoHpPercent: 50,
        autoMpPercent: 30,
        autoRage: false,
        autoLoot: false,
      },
      partyId: null,
      stall: null,
      dirty: false,
      isDead: false,
      pendingMove: null,
      cooldowns: {},
      buffs: {},
      shieldHp: 0,
      stats: {
        atkMin: 10,
        atkMax: 20,
        def: 10,
        maxHp: 500,
        maxMp: 200,
        critRate: 0.05,
        critDmg: 1.5,
        hitRate: 0.9,
        dodgeRate: 0.05,
        moveSpeed: 6,
      },
      client: { send: () => undefined } as unknown as ServerPlayerRuntime['client'],
    };
  }

  it('excludes locked common items from batch junk sell helper', () => {
    expect(
      isBatchSellableJunkItem({
        itemId: 'toad_leg',
        equippedSlot: null,
        rarity: 'common',
        enhanceLevel: 0,
        legendaryAffixId: null,
        locked: true,
      }),
    ).toBe(false);
  });

  it('blocks sell, junk sell, enhance, inherit, salvage, reroll, stall list, and material consumption while locked', async () => {
    const handle = await bootTestServer();
    const player = makeMockPlayer(handle);

    const blade = createItemInstance({ itemId: 'blade_wp_lv10', rarity: 'rare', enhanceLevel: 3, sect: 'blade' });
    const otherBlade = createItemInstance({ itemId: 'blade_wp_lv10', rarity: 'uncommon', enhanceLevel: 0, sect: 'blade' });
    const junk = createItemInstance({ itemId: 'toad_leg', quantity: 2, rarity: 'common' });
    const lockedStone = createItemInstance({ itemId: 'enhance_stone', quantity: 5, rarity: 'rare' });
    player.inventory.push(blade, otherBlade, junk, lockedStone);
    persistFullPlayer(handle.repo, player);

    // Lock blade, junk, and stone stack
    expect(toggleItemLock({ repo: handle.repo, player, itemUid: blade.uid, locked: true }).ok).toBe(true);
    expect(toggleItemLock({ repo: handle.repo, player, itemUid: junk.uid, locked: true }).ok).toBe(true);
    expect(toggleItemLock({ repo: handle.repo, player, itemUid: lockedStone.uid, locked: true }).ok).toBe(true);

    // Confirm SQLite persistence
    const reloaded = handle.repo.loadFullCharacter(player.characterId)!;
    expect(reloaded.items.find((i) => i.uid === blade.uid)?.locked).toBe(true);
    expect(reloaded.items.find((i) => i.uid === lockedStone.uid)?.locked).toBe(true);

    const goldBefore = player.gold;

    // 1) Direct sell blocked
    expect(sellInventoryItem({ repo: handle.repo, player, itemUid: blade.uid }).ok).toBe(false);
    expect(sellInventoryItem({ repo: handle.repo, player, itemUid: junk.uid }).ok).toBe(false);
    expect(player.gold).toBe(goldBefore);

    // 2) Batch junk sell skips locked junk
    const junkRes = sellJunkInventoryItems({ repo: handle.repo, player });
    expect(junkRes.ok).toBe(false);
    expect(player.inventory.some((i) => i.uid === junk.uid)).toBe(true);

    // 3) Enhance blocked on locked item
    expect(
      enhanceEquipment({ repo: handle.repo, player, itemUid: blade.uid, rng: () => 0 }).success,
    ).toBe(false);
    expect(blade.enhanceLevel).toBe(3);

    // 4) Locked material stack is NOT counted/consumed when enhancing another unlocked blade
    expect(countInventoryItem(player, 'enhance_stone')).toBe(0);
    expect(countInventoryItem(player, 'enhance_stone', true)).toBe(5);
    expect(
      enhanceEquipment({ repo: handle.repo, player, itemUid: otherBlade.uid, rng: () => 0 }).success,
    ).toBe(false);
    expect(lockedStone.quantity).toBe(5);

    // 5) Inherit blocked when source or target is locked
    expect(
      inheritEnhancement({ repo: handle.repo, player, sourceUid: blade.uid, targetUid: otherBlade.uid }).ok,
    ).toBe(false);
    expect(blade.enhanceLevel).toBe(3);
    expect(otherBlade.enhanceLevel).toBe(0);

    // 6) Salvage blocked
    expect(salvageEquipment({ repo: handle.repo, player, itemUid: blade.uid }).ok).toBe(false);
    expect(player.inventory.some((i) => i.uid === blade.uid)).toBe(true);

    // 7) Reroll blocked
    if (blade.affixes.length > 0) {
      addInventoryById(player, 'reroll_stone', 5);
      expect(rerollEquipmentAffix({ repo: handle.repo, player, itemUid: blade.uid, slotIndex: 0 }).ok).toBe(false);
    }

    // 8) Stall listing blocked
    expect(openStall(player, '锁测试摊').ok).toBe(true);
    expect(addStallItem({ repo: handle.repo, player, itemUid: blade.uid, price: 100 }).ok).toBe(false);
    expect(player.stall?.slots.length).toBe(0);

    // 9) Equip & unequip still allowed and preserve lock state
    expect(equipInventoryItem({ repo: handle.repo, player, itemUid: blade.uid }).ok).toBe(true);
    expect(player.equipped.weapon?.uid).toBe(blade.uid);
    expect(player.equipped.weapon?.locked).toBe(true);
    expect(unequipSlot({ repo: handle.repo, player, slot: 'weapon' }).ok).toBe(true);
    expect(player.inventory.find((i) => i.uid === blade.uid)?.locked).toBe(true);

    // 10) Unlocking restores operations
    expect(toggleItemLock({ repo: handle.repo, player, itemUid: blade.uid, locked: false }).ok).toBe(true);
    expect(toggleItemLock({ repo: handle.repo, player, itemUid: lockedStone.uid, locked: false }).ok).toBe(true);
    expect(countInventoryItem(player, 'enhance_stone')).toBe(5);
    expect(
      enhanceEquipment({ repo: handle.repo, player, itemUid: blade.uid, rng: () => 0 }).success,
    ).toBe(true);
    expect(blade.enhanceLevel).toBe(4);
    expect(
      inheritEnhancement({ repo: handle.repo, player, sourceUid: blade.uid, targetUid: otherBlade.uid }).ok,
    ).toBe(true);
    expect(otherBlade.enhanceLevel).toBe(4);
    expect(salvageEquipment({ repo: handle.repo, player, itemUid: blade.uid }).ok).toBe(true);
  });

  it('persists toggle_item_lock over WebSocket across reconnect', async () => {
    const handle = await bootTestServer();
    const baseUrl = `http://127.0.0.1:${handle.port}`;
    const reg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'wslockuser', password: 'Password123!' }),
    });
    const { token } = (await reg.json()) as { token: string };
    const charRes = await fetch(`${baseUrl}/api/characters`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ name: '锁魂少侠', sect: 'blade', gender: 'male' }),
    });
    const { character } = (await charRes.json()) as { character: { id: string } };

    const client = new Client(`ws://127.0.0.1:${handle.port}`);
    const room = await client.joinOrCreate('zone', {
      token,
      characterId: character.id,
      mapId: 'starter_village',
    });

    const waitSnap = (pred: (s: PlayerSelfSnapshot) => boolean) =>
      new Promise<PlayerSelfSnapshot>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('timeout')), 3000);
        room.onMessage('player_self', (snap: PlayerSelfSnapshot) => {
          if (pred(snap)) {
            clearTimeout(timer);
            resolve(snap);
          }
        });
      });

    const firstSnap = await waitSnap((s) => s.inventory.length > 0);
    const targetUid = firstSnap.inventory[0].uid;

    const lockedPromise = waitSnap((s) =>
      s.inventory.some((i) => i.uid === targetUid && i.locked === true),
    );
    room.send('toggle_item_lock', { itemUid: targetUid, locked: true });
    await lockedPromise;

    await room.leave();

    // Reconnect and confirm locked persisted
    const room2 = await client.joinOrCreate('zone', {
      token,
      characterId: character.id,
      mapId: 'starter_village',
    });
    const snap2 = await new Promise<PlayerSelfSnapshot>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timeout')), 3000);
      room2.onMessage('player_self', (snap: PlayerSelfSnapshot) => {
        clearTimeout(timer);
        resolve(snap);
      });
    });
    expect(snap2.inventory.find((i) => i.uid === targetUid)?.locked).toBe(true);
    await room2.leave();
  });

  it('crafts enhance stones in batch while skipping locked fragment stacks', async () => {
    const handle = await bootTestServer();
    const player = makeMockPlayer(handle);

    const lockedFrag = createItemInstance({
      itemId: 'enhance_fragment',
      quantity: FRAGMENTS_PER_STONE * 2,
      rarity: 'common',
    });
    const freeFrag = createItemInstance({
      itemId: 'enhance_fragment',
      quantity: FRAGMENTS_PER_STONE * 3 + 1,
      rarity: 'common',
    });
    player.inventory.push(lockedFrag, freeFrag);
    persistFullPlayer(handle.repo, player);

    expect(
      toggleItemLock({ repo: handle.repo, player, itemUid: lockedFrag.uid, locked: true }).ok,
    ).toBe(true);

    // Locked fragments are excluded from craftable count
    expect(countInventoryItem(player, 'enhance_fragment')).toBe(FRAGMENTS_PER_STONE * 3 + 1);
    expect(countInventoryItem(player, 'enhance_fragment', true)).toBe(FRAGMENTS_PER_STONE * 5 + 1);

    // Asking for 4 stones (consuming locked stack) fails without touching either stack
    expect(craftEnhanceStoneFromFragments(handle.repo, player, 4).ok).toBe(false);
    expect(lockedFrag.quantity).toBe(FRAGMENTS_PER_STONE * 2);
    expect(freeFrag.quantity).toBe(FRAGMENTS_PER_STONE * 3 + 1);

    // Asking for all 3 unlocked craftable stones succeeds and leaves locked stack untouched
    const res = craftEnhanceStoneFromFragments(handle.repo, player, 3);
    expect(res.ok).toBe(true);
    expect(countInventoryItem(player, 'enhance_stone')).toBe(3);
    expect(lockedFrag.quantity).toBe(FRAGMENTS_PER_STONE * 2);
    expect(freeFrag.quantity).toBe(1);
  });
});
