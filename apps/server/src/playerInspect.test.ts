import { afterEach, describe, expect, it } from 'vitest';
import { Client } from 'colyseus.js';
import type { PlayerInspectDTO, PlayerSelfSnapshot } from '@inksnow/shared';
import { createGameServer, type GameServerHandle } from './app.js';

describe('Player inspect & target party invite over WebSocket', () => {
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
      jwtSecret: 'player-inspect-test-secret',
      enableGmCommands: false,
    });
    await handle.start(0);
    handles.push(handle);
    return handle;
  }

  async function registerAndCreate(
    baseUrl: string,
    username: string,
    charName: string,
    sect: 'blade' | 'sword' = 'blade',
  ) {
    const reg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password: 'Password123!' }),
    });
    const { token } = (await reg.json()) as { token: string };
    const charRes = await fetch(`${baseUrl}/api/characters`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ name: charName, sect, gender: 'male' }),
    });
    const { character } = (await charRes.json()) as { character: { id: string; name: string } };
    return { token, character };
  }

  it('returns public PlayerInspectDTO without private fields, rejects unknown id, and supports party invite by charId', async () => {
    const handle = await bootTestServer();
    const baseUrl = `http://127.0.0.1:${handle.port}`;
    const userA = await registerAndCreate(baseUrl, 'inspect_a', '青衫客', 'blade');
    const userB = await registerAndCreate(baseUrl, 'inspect_b', '白衣侠', 'sword');

    const clientA = new Client(`ws://127.0.0.1:${handle.port}`);
    const clientB = new Client(`ws://127.0.0.1:${handle.port}`);

    const roomA = await clientA.joinOrCreate('zone', {
      token: userA.token,
      characterId: userA.character.id,
      mapId: 'starter_village',
    });
    const roomB = await clientB.joinOrCreate('zone', {
      token: userB.token,
      characterId: userB.character.id,
      mapId: 'starter_village',
    });

    const waitSelf = (room: typeof roomA) =>
      new Promise<PlayerSelfSnapshot>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('self timeout')), 3000);
        room.onMessage('player_self', (snap: PlayerSelfSnapshot) => {
          clearTimeout(timer);
          resolve(snap);
        });
      });

    await Promise.all([waitSelf(roomA), waitSelf(roomB)]);

    // 1) Inspect Player B
    const inspectPromise = new Promise<{ profile: PlayerInspectDTO }>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('inspect timeout')), 3000);
      roomA.onMessage('player_inspect', (payload: { profile: PlayerInspectDTO }) => {
        clearTimeout(timer);
        resolve(payload);
      });
    });
    roomA.send('inspect_player', { characterId: userB.character.id });
    const { profile } = await inspectPromise;

    expect(profile.characterId).toBe(userB.character.id);
    expect(profile.name).toBe('白衣侠');
    expect(profile.sect).toBe('sword');
    expect(profile.level).toBeGreaterThanOrEqual(1);
    expect(profile.stats.maxHp).toBeGreaterThan(0);
    expect(profile.equipped.weapon).toBeDefined();
    expect('inventory' in profile).toBe(false);
    expect('gold' in profile).toBe(false);
    expect('quests' in profile).toBe(false);
    expect('accountId' in profile).toBe(false);

    // 2) Inspect unknown character returns error notice
    const errorNoticePromise = new Promise<{ level: string; message: string }>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('error notice timeout')), 3000);
      roomA.onMessage('system_notice', (notice: { level: string; message: string }) => {
        if (notice.level === 'error') {
          clearTimeout(timer);
          resolve(notice);
        }
      });
    });
    roomA.send('inspect_player', { characterId: 'nonexistent-id' });
    const errNotice = await errorNoticePromise;
    expect(errNotice.level).toBe('error');

    // 3) Invite Player B by characterId without creating a party beforehand
    const invitePromise = new Promise<{ partyId: string; inviterName: string }>(
      (resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('invite timeout')), 3000);
        roomB.onMessage('party_invite', (inv: { partyId: string; inviterName: string }) => {
          clearTimeout(timer);
          resolve(inv);
        });
      },
    );
    roomA.send('party_invite', { target: userB.character.id });
    const invite = await invitePromise;
    expect(invite.partyId).toBeTruthy();
    expect(invite.inviterName).toBe('青衫客');

    await roomA.leave();
    await roomB.leave();
  });
});
