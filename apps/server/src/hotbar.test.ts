import { afterEach, describe, expect, it } from 'vitest';
import { matchMaker } from '@colyseus/core';
import { Client } from 'colyseus.js';
import type { PlayerSelfSnapshot } from '@inksnow/shared';
import { createGameServer, type GameServerHandle } from './app.js';

describe('Action bar hotbar persistence, validation, and auto-rage', () => {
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
      jwtSecret: 'hotbar-test-secret',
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

  it('initializes default Lv.1 hotbar, sanitizes invalid skills, and persists updates across reconnect', async () => {
    const server = await bootTestServer();
    const baseUrl = `http://127.0.0.1:${server.port}`;

    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'hotbar_hero', password: 'password123' }),
    });
    const { token } = (await regRes.json()) as { token: string };

    const charRes = await fetch(`${baseUrl}/api/characters`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ name: '墨雪侠影', sect: 'blade' }),
    });
    const { character } = (await charRes.json()) as { character: { id: string } };

    const sdk = new Client(`ws://127.0.0.1:${server.port}/ws`);
    const room1 = await sdk.joinOrCreate('zone', {
      token,
      characterId: character.id,
      mapId: 'starter_village',
    });

    const initialPromise = waitForSelfSnapshot(room1, (s) => s.id === character.id);
    room1.send('client_ready', {});
    const initialSnap = await initialPromise;
    expect(initialSnap.hotbar).toEqual({
      skills: ['blade_duanshan_zhongpi', null, null, null, null],
      mpPotionId: 'mp_potion_small',
      hpPotionId: 'hp_potion_small',
    });

    // Attempt to put basic attack, qinggong, burst, locked skill, duplicate, and invalid/locked potion
    const invalidPromise = waitForSelfSnapshot(
      room1,
      (s) => s.hotbar.hpPotionId === 'hp_pool_1m',
    );
    room1.send('update_hotbar', {
      skills: [
        'blade_putong_zhanji',
        'blade_duanshan_zhongpi',
        'blade_duanshan_zhongpi',
        'blade_jifeng_sanlianzhan',
        'sword_feihong',
      ],
      mpPotionId: 'mp_potion_mid', // Lv.15 locked at Lv.1 -> falls back to small
      hpPotionId: 'hp_pool_1m', // Lv.1 usable
    });
    const sanitizedSnap = await invalidPromise;
    expect(sanitizedSnap.hotbar).toEqual({
      skills: [null, 'blade_duanshan_zhongpi', null, null, null],
      mpPotionId: 'mp_potion_small',
      hpPotionId: 'hp_pool_1m',
    });

    // Level up via GM to Lv.15 so 2nd active skill and mid potions unlock, then move & customize hotbar
    const gmPromise = waitForSelfSnapshot(room1, (s) => s.level >= 15);
    room1.send('chat', { channel: 'world', content: '/gm level 15' });
    await gmPromise;

    const tier1Promise = waitForSelfSnapshot(room1, (s) => s.jobTier === 1);
    room1.send('chat', { channel: 'world', content: '/gm transfer 1 zheng' });
    await tier1Promise;

    const customPromise = waitForSelfSnapshot(
      room1,
      (s) =>
        s.hotbar.skills[4] === 'blade_jifeng_sanlianzhan' &&
        s.hotbar.mpPotionId === 'mp_potion_mid',
    );
    room1.send('update_hotbar', {
      skills: [
        null,
        null,
        'blade_duanshan_zhongpi',
        null,
        'blade_jifeng_sanlianzhan',
      ],
      mpPotionId: 'mp_potion_mid',
      hpPotionId: 'hp_potion_mid',
    });
    await customPromise;

    await room1.leave(true);
    await new Promise((r) => setTimeout(r, 80));

    // Reconnect and verify SQLite persisted the hotbar configuration
    const room2 = await sdk.joinOrCreate('zone', {
      token,
      characterId: character.id,
      mapId: 'starter_village',
    });
    const reconnectPromise = waitForSelfSnapshot(room2, (s) => s.id === character.id);
    room2.send('client_ready', {});
    const reconnectSnap = await reconnectPromise;
    expect(reconnectSnap.hotbar).toEqual({
      skills: [
        null,
        null,
        'blade_duanshan_zhongpi',
        null,
        'blade_jifeng_sanlianzhan',
      ],
      mpPotionId: 'mp_potion_mid',
      hpPotionId: 'hp_potion_mid',
    });

    await room2.leave(true);
  });

  it('auto-triggers rage burst when a monster hit fills rage to 100%', async () => {
    const server = await bootTestServer();
    const baseUrl = `http://127.0.0.1:${server.port}`;

    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'autorage_hero', password: 'password123' }),
    });
    const { token } = (await regRes.json()) as { token: string };

    const charRes = await fetch(`${baseUrl}/api/characters`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ name: '怒焰刀客', sect: 'blade' }),
    });
    const { character } = (await charRes.json()) as { character: { id: string } };

    const sdk = new Client(`ws://127.0.0.1:${server.port}/ws`);
    const room = await sdk.joinOrCreate('zone', {
      token,
      characterId: character.id,
      mapId: 'starter_village',
    });

    const readyPromise = waitForSelfSnapshot(room, (s) => s.id === character.id);
    room.send('client_ready', {});
    await readyPromise;

    const serverRoom = matchMaker.getLocalRoomById(room.roomId) as unknown as {
      runtimes: Map<
        string,
        {
          rage: number;
          isRageActive: boolean;
          x: number;
          z: number;
          stats: { hit: number };
        }
      >;
      monsters: Map<string, { id: string; x: number; z: number; hp: number }>;
    };
    const runtimePlayer = serverRoom.runtimes.get(room.sessionId)!;
    const monster = Array.from(serverRoom.monsters.values()).find((m) => m.hp > 0)!;

    // Position player right next to monster and pre-fill rage to 95
    runtimePlayer.x = monster.x + 1.5;
    runtimePlayer.z = monster.z;
    runtimePlayer.rage = 95;
    runtimePlayer.isRageActive = false;
    runtimePlayer.stats.hit = 9999;

    const rageActivatedPromise = waitForSelfSnapshot(
      room,
      (s) => s.isRageActive === true && s.rage === 0,
    );
    room.send('attack', {
      targetType: 'monster',
      targetId: monster.id,
      skillId: 'blade_duanshan_zhongpi',
    });

    const snap = await rageActivatedPromise;
    expect(snap.isRageActive).toBe(true);
    expect(snap.rage).toBe(0);

    await room.leave(true);
  });
});
