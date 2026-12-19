import { afterEach, describe, expect, it } from 'vitest';
import { Client } from 'colyseus.js';
import {
  ITEM_TEMPLATES,
  isBatchSellableJunkItem,
  type PlayerSelfSnapshot,
} from '@inksnow/shared';
import { createGameServer, type GameServerHandle } from './app.js';

describe('NPC shop batch junk sell safety & atomic persistence', () => {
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
      jwtSecret: 'shop-test-secret',
      enableGmCommands: true,
    });
    await handle.start(0);
    handles.push(handle);
    return handle;
  }

  function waitForSelfSnapshot(
    room: { onMessage: (type: string, cb: (snap: PlayerSelfSnapshot) => void) => unknown },
    predicate: (snap: PlayerSelfSnapshot) => boolean,
  ): Promise<PlayerSelfSnapshot> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error('Timed out waiting for player_self snapshot')),
        3000,
      );
      room.onMessage('player_self', (snap) => {
        if (predicate(snap)) {
          clearTimeout(timer);
          resolve(snap);
        }
      });
    });
  }

  it('classifies only unenhanced common gear and zero-buyPrice common loot as batch-sellable junk', () => {
    expect(
      isBatchSellableJunkItem({
        itemId: 'toad_leg',
        equippedSlot: null,
        rarity: 'common',
        enhanceLevel: 0,
        legendaryAffixId: null,
      }),
    ).toBe(true);
    expect(
      isBatchSellableJunkItem({
        itemId: 'cloth_robe',
        equippedSlot: null,
        rarity: 'common',
        enhanceLevel: 0,
        legendaryAffixId: null,
      }),
    ).toBe(true);

    // Strictly protected items
    expect(
      isBatchSellableJunkItem({
        itemId: 'enhance_stone',
        equippedSlot: null,
        rarity: 'rare',
        enhanceLevel: 0,
        legendaryAffixId: null,
      }),
    ).toBe(false);
    expect(
      isBatchSellableJunkItem({
        itemId: 'enhance_fragment',
        equippedSlot: null,
        rarity: 'uncommon',
        enhanceLevel: 0,
        legendaryAffixId: null,
      }),
    ).toBe(false);
    expect(
      isBatchSellableJunkItem({
        itemId: 'cloth_robe',
        equippedSlot: null,
        rarity: 'rare',
        enhanceLevel: 0,
        legendaryAffixId: null,
      }),
    ).toBe(false);
    expect(
      isBatchSellableJunkItem({
        itemId: 'cloth_robe',
        equippedSlot: null,
        rarity: 'common',
        enhanceLevel: 1,
        legendaryAffixId: null,
      }),
    ).toBe(false);
    expect(
      isBatchSellableJunkItem({
        itemId: 'cloth_robe',
        equippedSlot: null,
        rarity: 'common',
        enhanceLevel: 0,
        legendaryAffixId: 'kuanglan_juanxue',
      }),
    ).toBe(false);
    expect(
      isBatchSellableJunkItem({
        itemId: 'cloth_robe',
        equippedSlot: 'armor',
        rarity: 'common',
        enhanceLevel: 0,
        legendaryAffixId: null,
      }),
    ).toBe(false);
    expect(
      isBatchSellableJunkItem({
        itemId: 'hp_potion_small',
        equippedSlot: null,
        rarity: 'common',
        enhanceLevel: 0,
        legendaryAffixId: null,
      }),
    ).toBe(false);
    expect(
      isBatchSellableJunkItem(
        {
          itemId: 'cat_pelt',
          equippedSlot: null,
          rarity: 'common',
          enhanceLevel: 0,
          legendaryAffixId: null,
        },
        new Set(['cat_pelt']),
      ),
    ).toBe(false);
  });

  it('sells only junk stacks atomically over WebSocket, protects valuable items, and rejects empty repeats', async () => {
    const server = await bootTestServer();
    const baseUrl = `http://127.0.0.1:${server.port}`;

    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'shop_tester', password: 'password123' }),
    });
    const { token } = (await regRes.json()) as { token: string };

    const charRes = await fetch(`${baseUrl}/api/characters`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ name: '聚宝鉴客', sect: 'blade' }),
    });
    const { character } = (await charRes.json()) as { character: { id: string } };

    const sdk = new Client(`ws://127.0.0.1:${server.port}/ws`);
    const room = await sdk.joinOrCreate('zone', {
      token,
      characterId: character.id,
      mapId: 'starter_village',
    });

    const initialPromise = waitForSelfSnapshot(room, (s) => s.id === character.id);
    room.send('client_ready', {});
    await initialPromise;

    const grant = async (cmd: string, check: (s: PlayerSelfSnapshot) => boolean) => {
      const p = waitForSelfSnapshot(room, check);
      room.send('chat', { channel: 'world', content: cmd });
      return p;
    };

    await grant('/gm item toad_leg 3', (s) => s.inventory.some((i) => i.itemId === 'toad_leg'));
    await grant('/gm item cat_pelt 2', (s) => s.inventory.some((i) => i.itemId === 'cat_pelt'));
    await grant('/gm item enhance_stone 2', (s) =>
      s.inventory.some((i) => i.itemId === 'enhance_stone'),
    );
    await grant('/gm item cloth_robe 1', (s) =>
      s.inventory.some((i) => i.itemId === 'cloth_robe' && i.rarity === 'common'),
    );
    const beforeSell = await grant('/gm item wood_blade 1 rare', (s) =>
      s.inventory.some((i) => i.itemId === 'wood_blade' && i.rarity === 'rare'),
    );

    const expectedGain =
      ITEM_TEMPLATES.toad_leg!.sellPrice * 3 +
      ITEM_TEMPLATES.cat_pelt!.sellPrice * 2 +
      ITEM_TEMPLATES.cloth_robe!.sellPrice;

    const afterSellPromise = waitForSelfSnapshot(
      room,
      (s) => s.gold === beforeSell.gold + expectedGain,
    );
    room.send('sell_junk_items', {});
    const afterSell = await afterSellPromise;

    expect(afterSell.gold).toBe(beforeSell.gold + expectedGain);
    expect(afterSell.inventory.some((i) => i.itemId === 'toad_leg')).toBe(false);
    expect(afterSell.inventory.some((i) => i.itemId === 'cat_pelt')).toBe(false);
    expect(
      afterSell.inventory.some((i) => i.itemId === 'cloth_robe' && i.rarity === 'common'),
    ).toBe(false);
    expect(afterSell.inventory.some((i) => i.itemId === 'enhance_stone')).toBe(true);
    expect(
      afterSell.inventory.some((i) => i.itemId === 'wood_blade' && i.rarity === 'rare'),
    ).toBe(true);

    // Repeating with no junk left returns an error notice and preserves gold
    const errPromise = new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out waiting for error notice')), 3000);
      room.onMessage('system_notice', (msg: { level: string; message: string }) => {
        if (msg.level === 'error') {
          clearTimeout(timer);
          resolve(msg.message);
        }
      });
    });
    room.send('sell_junk_items', {});
    const errMsg = await errPromise;
    expect(errMsg).toContain('没有可一键出售');

    await room.leave();
  });

  it('allows non-blade players to buy sect-adapted gear from qian_manguan and rejects blade-only cloth_robe', async () => {
    const server = await bootTestServer();
    const baseUrl = `http://127.0.0.1:${server.port}`;

    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'sword_shop', password: 'password123' }),
    });
    expect(regRes.status).toBe(201);
    const { token } = (await regRes.json()) as { token: string };

    const charRes = await fetch(`${baseUrl}/api/characters`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ name: '流云采买', sect: 'sword' }),
    });
    expect(charRes.status).toBe(201);
    const { character } = (await charRes.json()) as { character: { id: string } };

    const sdk = new Client(`ws://127.0.0.1:${server.port}/ws`);
    const room = await sdk.joinOrCreate('zone', {
      token,
      characterId: character.id,
      mapId: 'starter_village',
    });

    const initialPromise = waitForSelfSnapshot(room, (s) => s.id === character.id);
    room.send('client_ready', {});
    await initialPromise;

    const goldReady = waitForSelfSnapshot(room, (s) => s.gold >= 5000);
    room.send('chat', { channel: 'world', content: '/gm gold 5000' });
    await goldReady;

    // 拒绝购买断雪门专属 cloth_robe
    const rejectNotice = new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out waiting for reject notice')), 3000);
      room.onMessage('system_notice', (msg: { level: string; message: string }) => {
        if (msg.level === 'error' && msg.message.includes('未出售')) {
          clearTimeout(timer);
          resolve(msg.message);
        }
      });
    });
    room.send('buy_item', { npcId: 'qian_manguan', itemId: 'cloth_robe', quantity: 1 });
    expect(await rejectNotice).toContain('未出售');

    // 允许购买流云阁适配的新手衣甲与兵器
    const afterArmorPromise = waitForSelfSnapshot(room, (s) =>
      s.inventory.some((i) => i.itemId === 'sword_ar_lv4'),
    );
    room.send('buy_item', { npcId: 'qian_manguan', itemId: 'sword_ar_lv4', quantity: 1 });
    const afterArmor = await afterArmorPromise;
    expect(afterArmor.inventory.some((i) => i.itemId === 'sword_ar_lv4')).toBe(true);

    const afterWeaponPromise = waitForSelfSnapshot(room, (s) =>
      s.inventory.some((i) => i.itemId === 'sword_wp_lv1'),
    );
    room.send('buy_item', { npcId: 'qian_manguan', itemId: 'sword_wp_lv1', quantity: 1 });
    const afterWeapon = await afterWeaponPromise;
    expect(afterWeapon.inventory.some((i) => i.itemId === 'sword_wp_lv1')).toBe(true);

    await room.leave();
  });
});
