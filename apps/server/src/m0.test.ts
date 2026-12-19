import { afterEach, describe, expect, it } from 'vitest';
import { Client } from 'colyseus.js';
import { MAX_CHARACTERS_PER_ACCOUNT } from '@inksnow/shared';
import { createGameServer, type GameServerHandle } from './app.js';

describe('M0 foundation (Auth, SQLite WAL, 4-char limit, Colyseus ZoneRoom)', () => {
  const handles: GameServerHandle[] = [];

  afterEach(async () => {
    while (handles.length > 0) {
      const handle = handles.pop();
      if (handle) {
        await handle.stop();
      }
    }
  });

  async function bootTestServer(): Promise<GameServerHandle> {
    const handle = createGameServer({
      port: 0,
      databasePath: ':memory:',
      jwtSecret: 'test-secret',
    });
    await handle.start(0);
    handles.push(handle);
    return handle;
  }

  it('registers, logs in, and enforces 4-character limit per account', async () => {
    const server = await bootTestServer();
    const baseUrl = `http://127.0.0.1:${server.port}`;

    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'qingmo_tester', password: 'secret123' }),
    });
    expect(regRes.status).toBe(201);
    const regBody = (await regRes.json()) as {
      token: string;
      account: { id: string; username: string };
    };
    expect(regBody.token).toBeTruthy();
    expect(regBody.account.username).toBe('qingmo_tester');

    // Duplicate registration should fail with 409
    const dupRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'qingmo_tester', password: 'secret123' }),
    });
    expect(dupRes.status).toBe(409);

    // Wrong password rejected
    const badLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'qingmo_tester', password: 'wrongpass' }),
    });
    expect(badLogin.status).toBe(401);

    // Create up to MAX_CHARACTERS_PER_ACCOUNT (6) characters; the next should be rejected
    for (let i = 1; i <= MAX_CHARACTERS_PER_ACCOUNT; i++) {
      const createRes = await fetch(`${baseUrl}/api/characters`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${regBody.token}`,
        },
        body: JSON.stringify({ name: `墨雪刀客${i}` }),
      });
      expect(createRes.status).toBe(201);
    }

    const fifthRes = await fetch(`${baseUrl}/api/characters`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${regBody.token}`,
      },
      body: JSON.stringify({ name: `墨雪刀客${MAX_CHARACTERS_PER_ACCOUNT + 1}` }),
    });
    expect(fifthRes.status).toBe(400);

    const listRes = await fetch(`${baseUrl}/api/characters`, {
      headers: { Authorization: `Bearer ${regBody.token}` },
    });
    const listBody = (await listRes.json()) as { characters: Array<{ id: string }> };
    expect(listBody.characters).toHaveLength(MAX_CHARACTERS_PER_ACCOUNT);
  });

  it('authenticates ZoneRoom connections, syncs movement, and kicks duplicate logins', async () => {
    const server = await bootTestServer();
    const baseUrl = `http://127.0.0.1:${server.port}`;

    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'blade_hero', password: 'password123' }),
    });
    const { token } = (await regRes.json()) as { token: string };

    const charRes = await fetch(`${baseUrl}/api/characters`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ name: '青墨少侠' }),
    });
    const { character } = (await charRes.json()) as {
      character: { id: string; name: string };
    };

    const sdk = new Client(`ws://127.0.0.1:${server.port}`);

    // Invalid token must fail
    await expect(
      sdk.joinOrCreate('zone', {
        token: 'invalid-jwt',
        characterId: character.id,
        mapId: 'starter_village',
      }),
    ).rejects.toThrow();

    // Valid join
    const room1 = await sdk.joinOrCreate('zone', {
      token,
      characterId: character.id,
      mapId: 'starter_village',
    });

    let selfReceived = false;
    room1.onMessage('player_self', (snap: { name: string }) => {
      if (snap.name === '青墨少侠') selfReceived = true;
    });

    // Send movement input and verify server updates position
    room1.send('move_input', { dx: 1, dz: 0, yaw: 1.57, seq: 1 });
    await new Promise((r) => setTimeout(r, 150));

    const playerState = room1.state.players.get(room1.sessionId);
    expect(playerState).toBeDefined();
    expect(playerState.x).toBeGreaterThan(0);
    expect(selfReceived).toBe(true);

    // Health endpoint reports 1 player online
    const healthRes = await fetch(`${baseUrl}/api/health`);
    const health = (await healthRes.json()) as { ok: boolean; playersOnline: number };
    expect(health.ok).toBe(true);
    expect(health.playersOnline).toBe(1);

    // Duplicate login from another socket should kick room1 with 4001
    let kickedCode = 0;
    room1.onLeave((code) => {
      kickedCode = code;
    });

    const room2 = await sdk.joinOrCreate('zone', {
      token,
      characterId: character.id,
      mapId: 'starter_village',
    });
    await new Promise((r) => setTimeout(r, 150));
    expect(kickedCode).toBe(4001);

    const player2State = room2.state.players.get(room2.sessionId);
    expect(player2State).toBeDefined();
    expect(player2State.x).toBeGreaterThan(0);

    const healthAfterKickRes = await fetch(`${baseUrl}/api/health`);
    const healthAfterKick = (await healthAfterKickRes.json()) as {
      ok: boolean;
      playersOnline: number;
    };
    expect(healthAfterKick.ok).toBe(true);
    expect(healthAfterKick.playersOnline).toBe(1);

    const chatDelivered = new Promise<{ content: string; channel: string }>(
      (resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error('ChatBus did not deliver message to room2 after duplicate kick')),
          1000,
        );
        room2.onMessage('chat_message', (payload: { message?: { content: string; channel: string } }) => {
          if (payload?.message?.content === '顶号后发言测试') {
            clearTimeout(timer);
            resolve(payload.message);
          }
        });
      },
    );
    room2.send('chat', { channel: 'world', content: '顶号后发言测试' });
    const receivedChat = await chatDelivered;
    expect(receivedChat.channel).toBe('world');
    expect(receivedChat.content).toBe('顶号后发言测试');

    // Character moved position should persist on leave
    await room2.leave(true);
    await new Promise((r) => setTimeout(r, 100));

    const saved = server.repo.findCharacterById(character.id);
    expect(saved).toBeDefined();
    expect(saved!.x).toBeGreaterThan(0);
  });

  it('supports joining ZoneRoom via /ws path prefix', async () => {
    const server = await bootTestServer();
    const baseUrl = `http://127.0.0.1:${server.port}`;

    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'ws_prefix_tester', password: 'password123' }),
    });
    expect(regRes.status).toBe(201);
    const { token } = (await regRes.json()) as { token: string };

    const charRes = await fetch(`${baseUrl}/api/characters`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ name: '青墨行者' }),
    });
    expect(charRes.status).toBe(201);
    const { character } = (await charRes.json()) as {
      character: { id: string; name: string };
    };

    const sdk = new Client(`ws://127.0.0.1:${server.port}/ws`);
    const room = await sdk.joinOrCreate('zone', {
      token,
      characterId: character.id,
      mapId: 'starter_village',
    });

    const selfSnapshot = await new Promise<{ id: string; name: string }>(
      (resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error('Timed out waiting for player_self over /ws prefix')),
          2000,
        );
        room.onMessage('player_self', (snap: { id: string; name: string }) => {
          if (snap?.id === character.id) {
            clearTimeout(timer);
            resolve(snap);
          }
        });
        room.send('client_ready', {});
      },
    );

    expect(selfSnapshot.id).toBe(character.id);
    expect(selfSnapshot.name).toBe('青墨行者');

    await room.leave(true);
  });
});
