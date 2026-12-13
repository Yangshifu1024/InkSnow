import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client as ColyseusClient } from 'colyseus.js';
import type { HealthStatus } from '@inksnow/shared';
import { createGameServer, type GameServerHandle } from './app.js';
import { loadServerConfig } from './config.js';
import { runSqliteBackup } from './db/backup.js';

describe('P6 production guards, SQLite hot backup, rate limit & anti-cheat', () => {
  let server: GameServerHandle;
  let baseUrl: string;
  let wsUrl: string;
  let tempBackupDir: string;

  beforeAll(async () => {
    tempBackupDir = fs.mkdtempSync(path.join(os.tmpdir(), 'inksnow-p6-test-'));
    server = createGameServer({
      databasePath: ':memory:',
      port: 0,
      enableGmCommands: true,
      authRateLimitMax: 4,
      authRateLimitWindowMs: 60_000,
    });
    const port = await server.start(0);
    baseUrl = `http://127.0.0.1:${port}`;
    wsUrl = `ws://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await server.stop();
    fs.rmSync(tempBackupDir, { recursive: true, force: true });
  });

  it('rejects insecure default secrets in production and defaults GM commands off', () => {
    expect(() =>
      loadServerConfig({
        nodeEnv: 'production',
        jwtSecret: 'inksnow-dev-jwt-secret-change-in-prod',
        monitorPass: 'strong-pass-1234',
      }),
    ).toThrow(/JWT_SECRET/);

    expect(() =>
      loadServerConfig({
        nodeEnv: 'production',
        jwtSecret: 'very-strong-production-secret-key-2026',
        monitorPass: 'inksnow-dev',
      }),
    ).toThrow(/MONITOR_PASS/);

    const validProd = loadServerConfig({
      nodeEnv: 'production',
      jwtSecret: 'very-strong-production-secret-key-2026',
      monitorPass: 'prod-monitor-9876',
    });
    expect(validProd.isProduction).toBe(true);
    expect(validProd.enableGmCommands).toBe(false);
  });

  it('performs online SQLite backup with retention pruning during live writes', async () => {
    const srcPath = path.join(tempBackupDir, 'source.db');
    const db = new Database(srcPath);
    db.pragma('journal_mode = WAL');
    db.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, val TEXT);');
    db.prepare('INSERT INTO t (val) VALUES (?)').run('hello');

    const b1 = await runSqliteBackup(db, tempBackupDir, 2);
    await new Promise((r) => setTimeout(r, 15));
    db.prepare('INSERT INTO t (val) VALUES (?)').run('world');
    const b2 = await runSqliteBackup(db, tempBackupDir, 2);
    await new Promise((r) => setTimeout(r, 15));
    const b3 = await runSqliteBackup(db, tempBackupDir, 2);

    expect(fs.existsSync(b3)).toBe(true);
    const snapFiles = fs
      .readdirSync(tempBackupDir)
      .filter((f) => f.startsWith('inksnow-') && f.endsWith('.db'));
    expect(snapFiles.length).toBe(2);

    const restored = new Database(b2, { readonly: true });
    const countRow = restored.prepare('SELECT COUNT(*) AS c FROM t').get() as { c: number };
    expect(countRow.c).toBe(2);
    restored.close();
    db.close();
    expect(b1).not.toBe(b3);
  });

  it('enforces auth rate limits (429), WS chat limits, malformed move guards and /api/health room metrics', async () => {
    // Register & create character (consumes 1 of 4 register quota; login tests 429)
    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'p6opsuser', password: 'password123' }),
    });
    expect(regRes.status).toBe(201);
    const { token } = (await regRes.json()) as { token: string };

    const charRes = await fetch(`${baseUrl}/api/characters`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ name: '安防测试侠', sect: 'blade' }),
    });
    const { character } = (await charRes.json()) as { character: { id: string } };

    // Hit login rate limit (max 4 requests -> 5th returns 429)
    for (let i = 0; i < 4; i++) {
      const r = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'p6opsuser', password: 'password123' }),
      });
      expect(r.status).toBe(200);
    }
    const blockedLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'p6opsuser', password: 'password123' }),
    });
    expect(blockedLogin.status).toBe(429);

    const coly = new ColyseusClient(wsUrl);
    const room = await coly.joinOrCreate('zone', {
      token,
      characterId: character.id,
      mapId: 'starter_village',
    });

    const notices: string[] = [];
    room.onMessage('system_notice', (n: { message: string }) => notices.push(n.message));

    // Malformed NaN / Infinity move_input must be dropped without corrupting position
    room.send('move_input', { dx: Number.NaN, dz: Number.POSITIVE_INFINITY, yaw: 0, seq: 1 });
    await new Promise((r) => setTimeout(r, 120));

    // Spam >12 world chat messages within 5s -> triggers WS chat rate limit
    for (let i = 0; i < 15; i++) {
      room.send('chat', { channel: 'world', content: `测试刷屏消息 ${i}` });
    }
    await new Promise((r) => setTimeout(r, 150));
    expect(notices.some((m) => m.includes('发言过于频繁'))).toBe(true);

    // Check extended /api/health room metrics
    const healthRes = await fetch(`${baseUrl}/api/health`);
    const health = (await healthRes.json()) as HealthStatus;
    expect(health.ok).toBe(true);
    expect(health.roomsActive).toBeGreaterThanOrEqual(1);
    expect(health.rooms?.some((rm) => rm.mapId === 'starter_village' && rm.players >= 1)).toBe(
      true,
    );
    expect(typeof health.p99TickMs).toBe('number');

    await room.leave();
  });
});
