import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client as ColyseusClient } from 'colyseus.js';
import type { LeaderboardSnapshotDTO, MailDTO, PlayerSelfSnapshot } from '@inksnow/shared';
import { createGameServer, type GameServerHandle } from './app.js';

describe('P5-3 & P5-4 leaderboards, titles & atomic mail attachments', () => {
  let server: GameServerHandle;
  let baseUrl: string;
  let wsUrl: string;

  beforeAll(async () => {
    server = createGameServer({
      databasePath: ':memory:',
      port: 0,
      enableGmCommands: true,
    });
    const port = await server.start(0);
    baseUrl = `http://127.0.0.1:${port}`;
    wsUrl = `ws://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await server.stop();
  });

  async function registerAndCreateChar(username: string, name: string) {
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
      body: JSON.stringify({ name, sect: 'blade' }),
    });
    const { character } = (await charRes.json()) as { character: { id: string } };
    return { token, characterId: character.id };
  }

  it('ranks characters across leaderboards and syncs equipped titles live', async () => {
    const a = await registerAndCreateChar('p5e_a', '榜首宗师');
    const b = await registerAndCreateChar('p5e_b', '初入少侠');

    const c = new ColyseusClient(wsUrl);
    const rA = await c.joinOrCreate('zone', {
      token: a.token,
      characterId: a.characterId,
      mapId: 'starter_village',
    });

    let latestSelf: PlayerSelfSnapshot | null = null;
    let unlockedTitles: string[] = [];
    let latestBoard: LeaderboardSnapshotDTO | null = null;

    rA.onMessage('player_self', (s: PlayerSelfSnapshot) => {
      latestSelf = s;
    });
    rA.onMessage('titles_data', (p: { unlocked: string[] }) => {
      unlockedTitles = p.unlocked;
    });
    rA.onMessage('leaderboard_data', (d: LeaderboardSnapshotDTO) => {
      latestBoard = d;
    });

    rA.send('chat', { content: '/gm transfer 5 zheng' });
    rA.send('chat', { content: '/gm paragon 3' });
    rA.send('chat', { content: '/gm enhance weapon 12' });
    await new Promise((r) => setTimeout(r, 150));

    rA.send('title_list');
    await new Promise((r) => setTimeout(r, 100));
    expect(unlockedTitles).toContain('五转 · 墨雪大宗师');
    expect(unlockedTitles).toContain('无极雪境破界者');
    expect(unlockedTitles).toContain('千锤神芒宗匠');

    rA.send('title_equip', { title: '无极雪境破界者' });
    await new Promise((r) => setTimeout(r, 120));
    expect(latestSelf!.activeTitle).toBe('无极雪境破界者');

    // Force refresh leaderboard & verify rank #1
    rA.send('leaderboard_get', { category: 'level', forceRefresh: true });
    await new Promise((r) => setTimeout(r, 100));
    expect(latestBoard).not.toBeNull();
    expect(latestBoard!.entries[0].name).toBe('榜首宗师');

    rA.send('leaderboard_get', { category: 'enhance', forceRefresh: true });
    await new Promise((r) => setTimeout(r, 100));
    expect(latestBoard!.entries[0].name).toBe('榜首宗师');
    expect(latestBoard!.entries[0].detail).toContain('+12');

    await rA.leave();
  });

  it('delivers welcome mail, claims attachments atomically without duplication and purges expired mails', async () => {
    const p = await registerAndCreateChar('p5e_mail', '收信少侠');
    const c = new ColyseusClient(wsUrl);
    const room = await c.joinOrCreate('zone', {
      token: p.token,
      characterId: p.characterId,
      mapId: 'starter_village',
    });

    let latestMails: MailDTO[] = [];
    let latestSelf: PlayerSelfSnapshot | null = null;
    const notices: string[] = [];

    room.onMessage('mail_list_data', (d: { mails: MailDTO[] }) => {
      latestMails = d.mails;
    });
    room.onMessage('player_self', (s: PlayerSelfSnapshot) => {
      latestSelf = s;
    });
    room.onMessage('system_notice', (n: { message: string }) => {
      notices.push(n.message);
    });

    room.send('client_ready');
    await new Promise((r) => setTimeout(r, 150));

    expect(latestMails.length).toBeGreaterThanOrEqual(1);
    const welcome = latestMails[0];
    expect(welcome.claimed).toBe(false);
    expect(welcome.gold).toBe(188);

    const goldBefore = latestSelf!.gold;
    room.send('mail_claim', { mailId: welcome.id });
    await new Promise((r) => setTimeout(r, 150));
    expect(latestSelf!.gold).toBe(goldBefore + 188);
    expect(latestMails.find((m) => m.id === welcome.id)?.claimed).toBe(true);

    // Duplicate claim must be rejected and gold must not change
    room.send('mail_claim', { mailId: welcome.id });
    await new Promise((r) => setTimeout(r, 100));
    expect(latestSelf!.gold).toBe(goldBefore + 188);
    expect(notices.some((msg) => msg.includes('已领取'))).toBe(true);

    // Expired mail should auto-purge
    server.endgame.sendMail({
      characterId: p.characterId,
      title: '已过期测试信',
      content: '不应再可见',
      gold: 999,
      expiresAt: Date.now() - 1000,
    });
    room.send('mail_list');
    await new Promise((r) => setTimeout(r, 100));
    expect(latestMails.some((m) => m.title === '已过期测试信')).toBe(false);

    await room.leave();
  });
});
