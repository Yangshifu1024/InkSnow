import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { Client } from 'colyseus.js';
import { afterEach, describe, expect, it } from 'vitest';
import type { PlayerSelfSnapshot } from '@inksnow/shared';
import { createGameServer, type GameServerHandle } from './app.js';
import { createDatabase } from './db/client.js';

describe('Character appearance, gender, 11-color dye, hideCloak, and armorEnhance sync', () => {
  const handles: GameServerHandle[] = [];
  const tempDirs: string[] = [];

  afterEach(async () => {
    while (handles.length > 0) {
      const h = handles.pop();
      if (h) await h.stop();
    }
    while (tempDirs.length > 0) {
      const d = tempDirs.pop();
      if (d) fs.rmSync(d, { recursive: true, force: true });
    }
  });

  async function bootTestServer(): Promise<GameServerHandle> {
    const handle = createGameServer({
      port: 0,
      databasePath: ':memory:',
      jwtSecret: 'test-appearance-secret',
      enableGmCommands: true,
    });
    await handle.start(0);
    handles.push(handle);
    return handle;
  }

  it('auto-migrates legacy SQLite characters table missing gender, hide_cloak, cosmetic_overrides_json', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inksnow-legacy-db-'));
    tempDirs.push(dir);
    const dbFile = path.join(dir, 'legacy.db');

    const raw = new Database(dbFile);
    raw.exec(`
      CREATE TABLE accounts (
        id TEXT PRIMARY KEY NOT NULL,
        username TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        salt TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE characters (
        id TEXT PRIMARY KEY NOT NULL,
        account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        name TEXT NOT NULL UNIQUE,
        sect TEXT NOT NULL,
        faction TEXT NOT NULL,
        job_tier INTEGER NOT NULL,
        level INTEGER NOT NULL,
        exp INTEGER NOT NULL,
        paragon_level INTEGER NOT NULL,
        paragon_exp INTEGER NOT NULL,
        paragon_points INTEGER NOT NULL,
        paragon_json TEXT NOT NULL,
        qigong_points INTEGER NOT NULL,
        qigong_json TEXT NOT NULL,
        gold INTEGER NOT NULL,
        map_id TEXT NOT NULL,
        x REAL NOT NULL,
        z REAL NOT NULL,
        hp INTEGER NOT NULL,
        mp INTEGER NOT NULL,
        rage INTEGER NOT NULL,
        pk_mode INTEGER NOT NULL,
        pk_enabled_at INTEGER NOT NULL,
        cloak_dye TEXT NOT NULL,
        active_title TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `);
    raw.close();

    const ctx = createDatabase(dbFile);
    const cols = (
      ctx.sqlite.prepare('PRAGMA table_info(characters)').all() as Array<{ name: string }>
    ).map((c) => c.name);
    expect(cols).toContain('gender');
    expect(cols).toContain('hide_cloak');
    expect(cols).toContain('cosmetic_overrides_json');
    expect(cols).toContain('hotbar_json');
    ctx.sqlite.close();
  });

  it('supports dual-gender creation, validates faction dyes, persists hideCloak, and broadcasts armorEnhance', async () => {
    const server = await bootTestServer();
    const baseUrl = `http://127.0.0.1:${server.port}`;

    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'style_tester', password: 'password123' }),
    });
    const { token } = (await regRes.json()) as { token: string };

    // Reject invalid gender
    const badGenderRes = await fetch(`${baseUrl}/api/characters`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ name: '错性侠', sect: 'sword', gender: 'unknown' }),
    });
    expect(badGenderRes.status).toBe(400);

    // Create female sword character
    const createRes = await fetch(`${baseUrl}/api/characters`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ name: '墨雪剑侠', sect: 'sword', gender: 'female' }),
    });
    expect(createRes.status).toBe(201);
    const { character } = (await createRes.json()) as {
      character: { id: string; gender: string; hideCloak: boolean; sect: string };
    };
    expect(character.gender).toBe('female');
    expect(character.sect).toBe('sword');
    expect(character.hideCloak).toBe(false);

    const sdk = new Client(`ws://127.0.0.1:${server.port}`);
    let latestSelf: PlayerSelfSnapshot | null = null;
    const room = await sdk.joinOrCreate('zone', {
      token,
      characterId: character.id,
      mapId: 'starter_village',
    });

    const selfWaiters = new Set<{
      predicate: (snap: PlayerSelfSnapshot) => boolean;
      resolve: (snap: PlayerSelfSnapshot) => void;
      reject: (err: Error) => void;
    }>();
    room.onMessage('player_self', (snap: PlayerSelfSnapshot) => {
      latestSelf = snap;
      for (const w of Array.from(selfWaiters)) {
        if (w.predicate(snap)) {
          selfWaiters.delete(w);
          w.resolve(snap);
        }
      }
    });

    const waitSelf = (
      predicate: (snap: PlayerSelfSnapshot) => boolean,
      timeoutMs = 2000,
    ) =>
      new Promise<PlayerSelfSnapshot>((resolve, reject) => {
        if (latestSelf && predicate(latestSelf)) {
          resolve(latestSelf);
          return;
        }
        const entry = {
          predicate,
          resolve: (snap: PlayerSelfSnapshot) => {
            clearTimeout(timer);
            resolve(snap);
          },
          reject: (err: Error) => {
            clearTimeout(timer);
            reject(err);
          },
        };
        const timer = setTimeout(() => {
          selfWaiters.delete(entry);
          reject(
            new Error(
              `Timed out waiting for player_self predicate (last=${JSON.stringify({
                level: latestSelf?.level,
                faction: latestSelf?.faction,
                jobTier: latestSelf?.jobTier,
                hideCloak: latestSelf?.hideCloak,
                cloakDye: latestSelf?.cloakDye,
              })})`,
            ),
          );
        }, timeoutMs);
        selfWaiters.add(entry);
      });

    const firstSnapPromise = waitSelf((s) => s.gender === 'female');
    room.send('client_ready', {});
    const snap1 = await firstSnapPromise;
    expect(snap1.gender).toBe('female');
    expect(snap1.hideCloak).toBe(false);

    // Toggle hideCloak
    const hidePromise = waitSelf((s) => s.hideCloak === true);
    room.send('set_hide_cloak', { hide: true });
    const snapHidden = await hidePromise;
    expect(snapHidden.hideCloak).toBe(true);

    // GM advance to Lv.20 transfer 1 righteous + enhance armor to +8
    const gmPromise = waitSelf((s) => s.level === 20);
    room.send('chat', { channel: 'world', content: '/gm level 20' });
    await gmPromise;

    const trPromise = waitSelf((s) => s.faction === 'righteous' && s.jobTier === 1);
    room.send('chat', { channel: 'world', content: '/gm transfer 1 zheng' });
    const snapTransferred = await trPromise;
    expect(snapTransferred.faction).toBe('righteous');
    expect(snapTransferred.jobTier).toBe(1);

    // Righteous player cannot dye an evil exclusive color
    let lastErr = '';
    room.onMessage('system_notice', (n: { level: string; message: string }) => {
      if (n.level === 'error') lastErr = n.message;
    });
    room.send('dye_cloak', { dye: 'chixiao_sovereign' });
    await new Promise((r) => setTimeout(r, 80));
    expect(lastErr).toContain('赤霄豪盟');

    // Righteous player can dye qingyun_starlight
    const dyePromise = waitSelf((s) => s.cloakDye === 'qingyun_starlight');
    room.send('dye_cloak', { dye: 'qingyun_starlight' });
    const snapDyed = await dyePromise;
    expect(snapDyed.cloakDye).toBe('qingyun_starlight');

    // Enhance equipped armor to +8 and verify PlayerSchema.armorEnhance sync
    const armorUid = snapDyed.equipped.armor?.uid;
    expect(armorUid).toBeTruthy();
    const enhPromise = waitSelf((s) => (s.equipped.armor?.enhanceLevel ?? 0) === 8);
    room.send('chat', { channel: 'world', content: `/gm enhance armor 8` });
    await enhPromise;
    await new Promise((r) => setTimeout(r, 120));

    const schemaPlayer = (
      room.state as {
        players: Map<
          string,
          { gender: string; hideCloak: boolean; armorEnhance: number; cloakDye: string; jobTier: number; faction: string }
        >;
      }
    ).players.get(room.sessionId);

    expect(schemaPlayer?.gender).toBe('female');
    expect(schemaPlayer?.hideCloak).toBe(true);
    expect(schemaPlayer?.cloakDye).toBe('qingyun_starlight');
    expect(schemaPlayer?.jobTier).toBe(1);
    expect(schemaPlayer?.faction).toBe('righteous');
    expect(schemaPlayer?.armorEnhance).toBe(8);

    await room.leave(true);
  });
});
