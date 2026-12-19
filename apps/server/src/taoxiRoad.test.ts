import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client as ColyseusClient } from 'colyseus.js';
import {
  TAOXI_BRIDGES,
  TAOXI_CREEK_HALF_WIDTH,
  canPlayerAttackPlayer,
  createDefaultHotbar,
  getTaoxiCreekNearest,
  isInsideSafeZone,
  resolveMapMovement,
  type PlayerSelfSnapshot,
} from '@inksnow/shared';
import { createGameServer, type GameServerHandle } from './app.js';
import { recalculatePlayerStats } from './systems/ProgressionSystem.js';
import {
  acceptQuest,
  advanceKillQuest,
  completeQuest,
  isQuestReadyToTurnIn,
} from './systems/QuestSystem.js';
import { buyShopItem } from './systems/ShopAndDyeSystem.js';
import { togglePkMode } from './systems/PkSystem.js';
import type { ServerPlayerRuntime } from './systems/types.js';

describe('02 桃溪古道 · 青峰寨 (taoxi_road) integration', () => {
  let server: GameServerHandle;
  let baseUrl: string;
  let wsUrl: string;

  beforeAll(async () => {
    server = createGameServer({
      databasePath: ':memory:',
      port: 0,
      jwtSecret: 'taoxi-road-test-secret',
      enableGmCommands: true,
    });
    const port = await server.start(0);
    baseUrl = `http://127.0.0.1:${port}`;
    wsUrl = `ws://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await server.stop();
  });

  async function registerAndCreateChar(
    username: string,
    name: string,
    sect: 'blade' | 'sword' = 'blade',
  ) {
    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password: 'password123' }),
    });
    const { token } = (await regRes.json()) as { token: string };

    const charRes = await fetch(`${baseUrl}/api/characters`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ name, sect, gender: 'male' }),
    });
    const { character } = (await charRes.json()) as {
      character: { id: string };
    };
    return { token, characterId: character.id };
  }

  function onceMsg<T>(
    room: { onMessage: (type: string, cb: (p: T) => void) => void },
    type: string,
    timeoutMs = 3000,
  ): Promise<T> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${type}`)), timeoutMs);
      room.onMessage(type, (payload) => {
        clearTimeout(timer);
        resolve(payload);
      });
    });
  }

  function waitSelfMatching(
    room: { onMessage: (type: string, cb: (snap: PlayerSelfSnapshot) => void) => void },
    predicate: (snap: PlayerSelfSnapshot) => boolean,
    timeoutMs = 3000,
  ): Promise<PlayerSelfSnapshot> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out waiting for player_self')), timeoutMs);
      room.onMessage('player_self', (snap) => {
        if (predicate(snap)) {
          clearTimeout(timer);
          resolve(snap);
        }
      });
    });
  }

  it('supports transfer-1 entry, camp safe zone, voluntary PK outside camp, creek/bridge collision, and return teleport', async () => {
    const hero = await registerAndCreateChar('tx_hero_a', '桃溪刀客A', 'blade');
    const rival = await registerAndCreateChar('tx_rival_b', '桃溪剑客B', 'sword');
    const coly = new ColyseusClient(wsUrl);

    const roomStart = await coly.joinOrCreate('zone', {
      token: hero.token,
      characterId: hero.characterId,
      mapId: 'starter_village',
    });
    await onceMsg<PlayerSelfSnapshot>(roomStart, 'player_self');

    const promoted = waitSelfMatching(
      roomStart,
      (s) => s.level >= 11 && s.jobTier >= 1 && s.faction === 'righteous',
    );
    roomStart.send('chat', { content: '/gm transfer 1 zheng' });
    roomStart.send('chat', { content: '/gm level 11' });
    await promoted;

    const tpToTaoxi = onceMsg<{ mapId: string }>(roomStart, 'map_transfer');
    roomStart.send('switch_map', { targetMapId: 'taoxi_road' });
    expect((await tpToTaoxi).mapId).toBe('taoxi_road');
    await roomStart.leave();

    const roomRivalStart = await coly.joinOrCreate('zone', {
      token: rival.token,
      characterId: rival.characterId,
      mapId: 'starter_village',
    });
    await onceMsg<PlayerSelfSnapshot>(roomRivalStart, 'player_self');
    const rivalPromoted = waitSelfMatching(
      roomRivalStart,
      (s) => s.level >= 11 && s.jobTier >= 1 && s.faction === 'evil',
    );
    roomRivalStart.send('chat', { content: '/gm transfer 1 xie' });
    roomRivalStart.send('chat', { content: '/gm level 11' });
    await rivalPromoted;
    await roomRivalStart.leave();

    const roomTxA = await coly.joinOrCreate('zone', {
      token: hero.token,
      characterId: hero.characterId,
      mapId: 'taoxi_road',
    });
    const snapA = await onceMsg<PlayerSelfSnapshot>(roomTxA, 'player_self');
    expect(snapA.mapId).toBe('taoxi_road');

    // Camp safe zone radius = 32m
    expect(isInsideSafeZone('taoxi_road', 0, 0)).toBe(true);
    expect(isInsideSafeZone('taoxi_road', 24, 0)).toBe(true);
    expect(isInsideSafeZone('taoxi_road', 42, 0)).toBe(false);

    // Voluntary PK matrix: blocked inside camp safe zone & when off; allowed outside camp when both on & opposing factions
    expect(
      canPlayerAttackPlayer({
        mapId: 'taoxi_road',
        attacker: { id: 'a', x: 0, z: 0, faction: 'righteous', pkMode: true, partyId: null },
        target: { id: 'b', x: 5, z: 0, faction: 'evil', pkMode: true, partyId: null },
      }).allowed,
    ).toBe(false);
    expect(
      canPlayerAttackPlayer({
        mapId: 'taoxi_road',
        attacker: { id: 'a', x: 50, z: 0, faction: 'righteous', pkMode: false, partyId: null },
        target: { id: 'b', x: 52, z: 0, faction: 'evil', pkMode: true, partyId: null },
      }).allowed,
    ).toBe(false);
    expect(
      canPlayerAttackPlayer({
        mapId: 'taoxi_road',
        attacker: { id: 'a', x: 50, z: 0, faction: 'righteous', pkMode: true, partyId: null },
        target: { id: 'b', x: 52, z: 0, faction: 'evil', pkMode: true, partyId: null },
      }).allowed,
    ).toBe(true);

    // S-curve creek blocks stepping into water while all 3 bridges permit crossing
    for (const [wx, wz] of [
      [-166, 56],
      [-108, 152],
    ] as const) {
      const n = getTaoxiCreekNearest(wx, wz);
      const sx = n.cx + n.nx * (TAOXI_CREEK_HALF_WIDTH + 4);
      const sz = n.cz + n.nz * (TAOXI_CREEK_HALF_WIDTH + 4);
      const blocked = resolveMapMovement('taoxi_road', sx, sz, n.cx, n.cz);
      expect(getTaoxiCreekNearest(blocked.x, blocked.z).dist).toBeGreaterThanOrEqual(
        TAOXI_CREEK_HALF_WIDTH + 0.3,
      );
    }
    for (const br of TAOXI_BRIDGES) {
      if (br.axis === 'ew') {
        const crossed = resolveMapMovement('taoxi_road', br.x - 3, br.z, br.x + 3, br.z);
        expect(crossed.x).toBeCloseTo(br.x + 3, 2);
        expect(Math.abs(crossed.z - br.z)).toBeLessThanOrEqual(br.deckHalfAcross);
      } else {
        const crossed = resolveMapMovement('taoxi_road', br.x, br.z - 3, br.x, br.z + 3);
        expect(crossed.z).toBeCloseTo(br.z + 3, 2);
        expect(Math.abs(crossed.x - br.x)).toBeLessThanOrEqual(br.deckHalfAcross);
      }
    }

    // Buy mid HP potion at hua_xiaoman in taoxi_road
    const goldSet = waitSelfMatching(roomTxA, (s) => s.gold >= 5000);
    roomTxA.send('chat', { content: '/gm gold 10000' });
    await goldSet;

    const bought = waitSelfMatching(
      roomTxA,
      (s) => s.inventory.some((it) => it.itemId === 'hp_potion_mid' && it.quantity >= 1),
    );
    roomTxA.send('buy_item', { npcId: 'hua_xiaoman', itemId: 'hp_potion_mid', quantity: 2 });
    const afterBuy = await bought;
    expect(afterBuy.inventory.find((i) => i.itemId === 'hp_potion_mid')?.quantity).toBeGreaterThanOrEqual(2);

    // Enable PK mode inside taoxi_road succeeds
    const pkOn = waitSelfMatching(roomTxA, (s) => s.pkMode === true);
    roomTxA.send('toggle_pk', { enable: true });
    expect((await pkOn).pkMode).toBe(true);

    // Return teleport back to starter_village
    const tpBack = onceMsg<{ mapId: string }>(roomTxA, 'map_transfer');
    roomTxA.send('switch_map', { targetMapId: 'starter_village' });
    expect((await tpBack).mapId).toBe('starter_village');
    await roomTxA.leave();
  });

  it('completes Q7 kill/turn-in loop, enforces PK cooldown outside camp, and serves sect-adapted hua_xiaoman gear', async () => {
    const repo = server.repo;
    const { characterId } = await registerAndCreateChar('tx_sys_user', '桃溪测试侠', 'sword');
    const full = repo.loadFullCharacter(characterId);
    expect(full).toBeDefined();
    const ch = full!;
    const row = ch.row;
    row.level = 11;
    row.jobTier = 1;
    row.faction = 'righteous';
    row.mapId = 'taoxi_road';
    row.gold = 20000;
    row.x = 0;
    row.z = 0;

    const player: ServerPlayerRuntime = {
      sessionId: 'tx_sys_sess',
      client: { send: () => {} } as never,
      accountId: row.accountId,
      characterId: row.id,
      name: row.name,
      sect: row.sect as ServerPlayerRuntime['sect'],
      gender: (row.gender === 'female' ? 'female' : 'male'),
      faction: row.faction as ServerPlayerRuntime['faction'],
      jobTier: row.jobTier,
      level: row.level,
      exp: row.exp,
      paragonLevel: row.paragonLevel,
      paragonExp: row.paragonExp,
      paragonPoints: row.paragonPoints,
      paragon: ch.paragon,
      qigongPoints: row.qigongPoints,
      qigong: ch.qigong,
      gold: row.gold,
      mapId: row.mapId as ServerPlayerRuntime['mapId'],
      x: row.x,
      z: row.z,
      yaw: row.yaw,
      hp: 1000,
      mp: 300,
      rage: 0,
      isRageActive: false,
      rageEndsAt: 0,
      isQinggongActive: false,
      lastQinggongDrainAt: 0,
      isMeditating: false,
      isDancing: false,
      lastMeditateTickAt: 0,
      battleShoutBuffEndsAt: 0,
      shieldHp: 0,
      shieldEndsAt: 0,
      guaranteedCritEndsAt: 0,
      dodgeCounterEndsAt: 0,
      pkMode: false,
      pkEnabledAt: 0,
      cloakDye: row.cloakDye as ServerPlayerRuntime['cloakDye'],
      hideCloak: row.hideCloak === 1,
      cosmeticOverrides: {},
      activeTitle: row.activeTitle,
      equipped: {},
      inventory: ch.items,
      quests: ch.quests,
      cooldowns: {},
      stats: null as never,
      hotbar: createDefaultHotbar(row.sect as ServerPlayerRuntime['sect'], row.level, row.jobTier),
      autoSettings: { autoPotionHpPct: 50, autoPotionMpPct: 50, autoHunt: false },
      autoTargetMonsterId: null,
      lastAutoAttackAt: 0,
      lastAutoPotionAt: 0,
      partyId: null,
      pendingMove: null,
      stall: null,
      dirty: false,
      isDead: false,
    };
    recalculatePlayerStats(player);

    // Q7 accept -> kill 8 taoxi_bandit -> turn in to zhou_butou
    expect(acceptQuest(repo, player, 'Q7').ok).toBe(true);
    for (let i = 0; i < 8; i++) {
      advanceKillQuest(player, 'taoxi_bandit');
    }
    expect(isQuestReadyToTurnIn(player, 'Q7')).toBe(true);
    const done = completeQuest({ repo, player, questId: 'Q7', npcId: 'zhou_butou' });
    expect(done.ok).toBe(true);
    expect(player.quests.find((q) => q.questId === 'Q7')?.status).toBe('completed');

    // Sword player buying sect-adapted gear at hua_xiaoman receives sword_ar_lv10 cleanly
    const shopRes = buyShopItem({
      repo,
      player,
      npcId: 'hua_xiaoman',
      itemId: 'sword_ar_lv10',
      quantity: 1,
    });
    expect(shopRes.ok).toBe(true);
    expect(player.inventory.some((i) => i.itemId === 'sword_ar_lv10')).toBe(true);

    // PK toggle off allowed immediately inside camp, blocked outside camp during cooldown
    const now = Date.now();
    expect(togglePkMode({ repo, player, enable: true, now }).ok).toBe(true);
    player.x = 60;
    expect(togglePkMode({ repo, player, enable: false, now: now + 1000 }).ok).toBe(false);
    player.x = 0;
    expect(togglePkMode({ repo, player, enable: false, now: now + 1000 }).ok).toBe(true);
  });
});
