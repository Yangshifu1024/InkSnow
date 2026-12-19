import { afterEach, describe, expect, it } from 'vitest';
import { Client } from 'colyseus.js';
import {
  STALL_MAX_SLOTS,
  type PlayerSelfSnapshot,
  type StallSnapshotDTO,
} from '@inksnow/shared';
import { createGameServer, type GameServerHandle } from './app.js';

describe('P1-1 starter_village personal stall trading & atomic concurrency', () => {
  const handles: GameServerHandle[] = [];

  afterEach(async () => {
    while (handles.length > 0) {
      const h = handles.pop();
      if (h) await h.stop();
    }
  });

  async function registerAndCreate(
    baseUrl: string,
    username: string,
    charName: string,
  ): Promise<{ token: string; charId: string }> {
    const reg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password: 'password123' }),
    });
    const regJson = (await reg.json()) as { token: string };

    const ch = await fetch(`${baseUrl}/api/characters`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${regJson.token}`,
      },
      body: JSON.stringify({ name: charName }),
    });
    const chJson = (await ch.json()) as { character: { id: string } };
    return { token: regJson.token, charId: chJson.character.id };
  }

  async function joinRoomWithSnapshots(
    sdk: Client,
    token: string,
    characterId: string,
    mapId: 'starter_village' | 'taoxi_road' = 'starter_village',
  ) {
    const snapshots: PlayerSelfSnapshot[] = [];
    const notices: Array<{ level: 'info' | 'error'; message: string }> = [];
    const stalls: Array<StallSnapshotDTO | null> = [];

    const room = await sdk.joinOrCreate('zone', { token, characterId, mapId });
    room.onMessage('player_self', (snap: PlayerSelfSnapshot) => {
      snapshots.push(snap);
    });
    room.onMessage('system_notice', (n: { level: 'info' | 'error'; message: string }) => {
      notices.push(n);
    });
    room.onMessage('stall_data', (p: { stall: StallSnapshotDTO | null }) => {
      stalls.push(p?.stall ?? null);
    });
    room.send('client_ready', {});

    const waitUntil = async (cond: () => boolean, timeoutMs = 4000) => {
      const start = Date.now();
      while (!cond()) {
        if (Date.now() - start > timeoutMs) {
          throw new Error('Timed out waiting for WS condition');
        }
        await new Promise((r) => setTimeout(r, 25));
      }
    };

    await waitUntil(() => snapshots.length > 0);

    return {
      room,
      snapshots,
      notices,
      stalls,
      latest: () => snapshots[snapshots.length - 1],
      waitUntil,
    };
  }

  it('enforces safe-zone rule, 12-slot limit, item escrow, 3% tax atomic trade & disconnect return', async () => {
    const server = createGameServer({
      port: 0,
      databasePath: ':memory:',
      jwtSecret: 'p1-stall-secret',
      enableGmCommands: true,
    });
    await server.start(0);
    handles.push(server);

    const baseUrl = `http://127.0.0.1:${server.port}`;
    const sellerAuth = await registerAndCreate(baseUrl, 'stall_seller', '墨雪商贾');
    const buyerAuth = await registerAndCreate(baseUrl, 'stall_buyer', '墨雪买家');

    const sdk = new Client(`ws://127.0.0.1:${server.port}`);
    const seller = await joinRoomWithSnapshots(sdk, sellerAuth.token, sellerAuth.charId);
    const buyer = await joinRoomWithSnapshots(sdk, buyerAuth.token, buyerAuth.charId);

    // 1. 安全区外拒绝摆摊
    seller.room.send('chat', { channel: 'world', content: '/gm tp starter_village 145 0' });
    await seller.waitUntil(() => seller.latest().x > 130);

    const prevNoticeLen = seller.notices.length;
    seller.room.send('stall_open', { title: '野外黑店' });
    await seller.waitUntil(() => seller.notices.length > prevNoticeLen);
    expect(seller.notices[seller.notices.length - 1].level).toBe('error');
    expect(seller.latest().stall).toBeNull();

    // 回到安全区广场
    seller.room.send('chat', { channel: 'world', content: '/gm tp starter_village 0 0' });
    await seller.waitUntil(() => Math.abs(seller.latest().x) < 20);

    // 给卖家发 14 件不叠加装备，测 12 格上限 & 托管防重复操作
    for (let i = 0; i < 14; i++) {
      seller.room.send('chat', { channel: 'world', content: '/gm item wood_blade 1' });
    }
    await seller.waitUntil(() => seller.latest().inventory.length >= 15);

    seller.room.send('stall_open', { title: '百炼精品小摊' });
    await seller.waitUntil(() => seller.latest().stall !== null);
    expect(seller.latest().stall?.title).toBe('百炼精品小摊');

    const bagBlades = seller.latest().inventory.filter((x) => x.itemId === 'wood_blade');
    const firstBladeUid = bagBlades[0].uid;

    for (let i = 0; i < STALL_MAX_SLOTS; i++) {
      const targetUid = bagBlades[i].uid;
      seller.room.send('stall_add_item', {
        itemUid: targetUid,
        price: i === 0 ? 1000 : 200 + i,
      });
    }
    await seller.waitUntil(() => seller.latest().stall?.slots.length === STALL_MAX_SLOTS);

    // 托管检查：已上架的 firstBladeUid 已被移出背包，不能穿戴/卖店/重复上架
    expect(seller.latest().inventory.some((x) => x.uid === firstBladeUid)).toBe(false);
    const errBefore = seller.notices.filter((n) => n.level === 'error').length;
    seller.room.send('equip_item', { itemUid: firstBladeUid });
    seller.room.send('stall_add_item', { itemUid: bagBlades[12].uid, price: 300 });
    await seller.waitUntil(
      () => seller.notices.filter((n) => n.level === 'error').length >= errBefore + 2,
    );
    expect(seller.latest().stall?.slots.length).toBe(STALL_MAX_SLOTS);

    // 2. 买家带碎银购买第 0 格（1000 两 -> 税 30，卖家实得 970）
    buyer.room.send('chat', { channel: 'world', content: '/gm gold 2000' });
    await buyer.waitUntil(() => buyer.latest().gold >= 2000);

    const sellerGoldBefore = seller.latest().gold;
    const buyerSnapBefore = buyer.snapshots.length;
    const sellerSnapBefore = seller.snapshots.length;

    buyer.room.send('stall_buy', {
      ownerCharacterId: sellerAuth.charId,
      slotIndex: 0,
    });

    await buyer.waitUntil(
      () =>
        buyer.snapshots.length > buyerSnapBefore &&
        buyer.latest().inventory.some((x) => x.uid === firstBladeUid),
    );
    await seller.waitUntil(
      () =>
        seller.snapshots.length > sellerSnapBefore &&
        seller.latest().stall?.slots.length === STALL_MAX_SLOTS - 1,
    );

    expect(buyer.latest().gold).toBe(1050); // starter 50 + gm 2000 - price 1000
    expect(seller.latest().gold).toBe(sellerGoldBefore + 970);

    // 校验 SQLite 持久化 & 审计日志
    const buyerDb = server.repo.loadFullCharacter(buyerAuth.charId)!;
    const sellerDb = server.repo.loadFullCharacter(sellerAuth.charId)!;
    expect(buyerDb.row.gold).toBe(1050);
    expect(sellerDb.row.gold).toBe(sellerGoldBefore + 970);
    expect(buyerDb.items.some((x) => x.uid === firstBladeUid)).toBe(true);
    expect(sellerDb.items.some((x) => x.uid === firstBladeUid)).toBe(false);
    const auditRow = server.repo.sqlite
      .prepare("SELECT action, payload_json FROM audit_logs WHERE action = 'stall_trade'")
      .get() as { action: string; payload_json: string } | undefined;
    expect(auditRow).toBeDefined();
    expect(JSON.parse(auditRow!.payload_json)).toMatchObject({
      price: 1000,
      tax: 30,
      sellerNet: 970,
    });

    // 3. 卖家离线自动收摊，剩余 11 件货品退回卖家背包并持久化
    await seller.room.leave(true);
    await new Promise((r) => setTimeout(r, 120));
    const sellerAfterLeave = server.repo.loadFullCharacter(sellerAuth.charId)!;
    const totalWoodBlades = sellerAfterLeave.items.filter(
      (x) => x.itemId === 'wood_blade' && !x.equippedSlot,
    ).length;
    expect(totalWoodBlades).toBe(13);

    await buyer.room.leave(true);
  });

  it('prevents double-spend / item duplication on concurrent stall_buy race', async () => {
    const server = createGameServer({
      port: 0,
      databasePath: ':memory:',
      jwtSecret: 'p1-stall-race-secret',
      enableGmCommands: true,
    });
    await server.start(0);
    handles.push(server);

    const baseUrl = `http://127.0.0.1:${server.port}`;
    const sellerAuth = await registerAndCreate(baseUrl, 'race_seller', '竞拍摊主');
    const buyer1Auth = await registerAndCreate(baseUrl, 'race_buyer1', '侠客甲');
    const buyer2Auth = await registerAndCreate(baseUrl, 'race_buyer2', '侠客乙');

    const sdk = new Client(`ws://127.0.0.1:${server.port}`);
    const seller = await joinRoomWithSnapshots(sdk, sellerAuth.token, sellerAuth.charId);
    const buyer1 = await joinRoomWithSnapshots(sdk, buyer1Auth.token, buyer1Auth.charId);
    const buyer2 = await joinRoomWithSnapshots(sdk, buyer2Auth.token, buyer2Auth.charId);

    seller.room.send('chat', { channel: 'world', content: '/gm item blade_wp_lv10 1 rare' });
    await seller.waitUntil(() =>
      seller.latest().inventory.some((x) => x.itemId === 'blade_wp_lv10'),
    );
    const targetItem = seller.latest().inventory.find((x) => x.itemId === 'blade_wp_lv10')!;

    seller.room.send('stall_open', { title: '孤品抢购摊' });
    await seller.waitUntil(() => seller.latest().stall !== null);
    seller.room.send('stall_add_item', { itemUid: targetItem.uid, price: 500 });
    await seller.waitUntil(() => seller.latest().stall?.slots.length === 1);

    buyer1.room.send('chat', { channel: 'world', content: '/gm gold 1000' });
    buyer2.room.send('chat', { channel: 'world', content: '/gm gold 1000' });
    await buyer1.waitUntil(() => buyer1.latest().gold >= 1000);
    await buyer2.waitUntil(() => buyer2.latest().gold >= 1000);

    // 双买家同时发出抢购同一货架槽位请求
    buyer1.room.send('stall_buy', {
      ownerCharacterId: sellerAuth.charId,
      slotIndex: 0,
    });
    buyer2.room.send('stall_buy', {
      ownerCharacterId: sellerAuth.charId,
      slotIndex: 0,
    });

    await seller.waitUntil(() => seller.latest().stall?.slots.length === 0);
    await new Promise((r) => setTimeout(r, 120));

    const b1Has = buyer1.latest().inventory.some((x) => x.uid === targetItem.uid);
    const b2Has = buyer2.latest().inventory.some((x) => x.uid === targetItem.uid);
    expect(Number(b1Has) + Number(b2Has)).toBe(1);
    expect(buyer1.latest().gold + buyer2.latest().gold).toBe(1600); // 2 * (starter 50 + gm 1000) - 500
    expect(seller.latest().gold).toBe(535); // starter 50 + 500 - floor(500 * 0.03)

    await seller.room.leave(true);
    await buyer1.room.leave(true);
    await buyer2.room.leave(true);
  });
});
