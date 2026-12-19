import { afterEach, describe, expect, it } from 'vitest';
import { Client } from 'colyseus.js';
import type { PartyStateDTO, PlayerSelfSnapshot } from '@inksnow/shared';
import { createGameServer, type GameServerHandle } from './app.js';

describe('Party 1Hz live sync (hp/mp/coords/sect) & leader operations', () => {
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
      jwtSecret: 'party-sync-test-secret',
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

  it('syncs sect, mp, maxMp, and updated coordinates at ~1Hz, plus transfer & kick', async () => {
    const handle = await bootTestServer();
    const baseUrl = `http://127.0.0.1:${handle.port}`;
    const userA = await registerAndCreate(baseUrl, 'psync_a', '队长甲', 'blade');
    const userB = await registerAndCreate(baseUrl, 'psync_b', '队员乙', 'sword');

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

    const partyUpdatesA: Array<PartyStateDTO | null> = [];
    roomA.onMessage('party_update', (p: { party: PartyStateDTO | null }) => {
      partyUpdatesA.push(p.party);
    });

    const invitePromise = new Promise<{ partyId: string }>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('invite timeout')), 3000);
      roomB.onMessage('party_invite', (inv: { partyId: string }) => {
        clearTimeout(timer);
        resolve(inv);
      });
    });

    roomA.send('party_invite', { target: userB.character.id });
    const inv = await invitePromise;

    const joinedPromise = new Promise<PartyStateDTO>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('join timeout')), 3000);
      roomA.onMessage('party_update', (p: { party: PartyStateDTO | null }) => {
        if (p.party && p.party.members.length === 2) {
          clearTimeout(timer);
          resolve(p.party);
        }
      });
    });
    roomB.send('party_accept', { partyId: inv.partyId });
    const joinedParty = await joinedPromise;

    const memberBInit = joinedParty.members.find((m) => m.characterId === userB.character.id)!;
    expect(memberBInit.sect).toBe('sword');
    expect(typeof memberBInit.mp).toBe('number');
    expect(memberBInit.maxMp).toBeGreaterThan(0);
    expect(typeof memberBInit.x).toBe('number');
    expect(typeof memberBInit.z).toBe('number');
    const initX = memberBInit.x!;

    // Move Player B for ~450ms and verify Player A receives throttled coordinate update
    roomB.send('move_input', { dx: 1, dz: 0, yaw: Math.PI / 2, seq: 1 });
    await new Promise((r) => setTimeout(r, 200));
    roomB.send('move_input', { dx: 1, dz: 0, yaw: Math.PI / 2, seq: 2 });
    await new Promise((r) => setTimeout(r, 250));
    roomB.send('move_input', { dx: 0, dz: 0, yaw: Math.PI / 2, seq: 3 });

    const movedPromise = new Promise<PartyStateDTO>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('coord sync timeout')), 2500);
      const check = () => {
        for (const p of partyUpdatesA) {
          const mb = p?.members.find((m) => m.characterId === userB.character.id);
          if (mb && typeof mb.x === 'number' && Math.abs(mb.x - initX) >= 0.8) {
            clearTimeout(timer);
            resolve(p!);
            return true;
          }
        }
        return false;
      };
      if (check()) return;
      const interval = setInterval(() => {
        if (check()) clearInterval(interval);
      }, 100);
      setTimeout(() => clearInterval(interval), 2600);
    });
    const movedParty = await movedPromise;
    expect(movedParty.members.find((m) => m.characterId === userB.character.id)!.x!).toBeGreaterThan(
      initX + 0.7,
    );

    // Transfer leader to B
    const transferredPromise = new Promise<PartyStateDTO>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('transfer timeout')), 3000);
      roomA.onMessage('party_update', (p: { party: PartyStateDTO | null }) => {
        if (p.party?.leaderId === userB.character.id) {
          clearTimeout(timer);
          resolve(p.party);
        }
      });
    });
    roomA.send('party_transfer', { characterId: userB.character.id });
    const transferred = await transferredPromise;
    expect(transferred.leaderId).toBe(userB.character.id);

    // B kicks A
    const kickedPromise = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('kick timeout')), 3000);
      roomA.onMessage('party_update', (p: { party: PartyStateDTO | null }) => {
        if (p.party === null) {
          clearTimeout(timer);
          resolve();
        }
      });
    });
    roomB.send('party_kick', { characterId: userA.character.id });
    await kickedPromise;

    await roomA.leave();
    await roomB.leave();
  });
});
