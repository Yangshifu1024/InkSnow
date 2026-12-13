import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client as ColyseusClient } from 'colyseus.js';
import type { ChatMessageDTO, FriendEntryDTO, GuildInfoDTO } from '@inksnow/shared';
import { createGameServer, type GameServerHandle } from './app.js';

describe('P5-1 & P5-2 social friends, whisper, blacklist & guilds', () => {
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

  it('supports mutual friends, cross-room whisper and blacklist muting', async () => {
    const p1 = await registerAndCreateChar('p5_soc_a', '青霜侠');
    const p2 = await registerAndCreateChar('p5_soc_b', '落梅客');

    const c1 = new ColyseusClient(wsUrl);
    const c2 = new ColyseusClient(wsUrl);

    const r1 = await c1.joinOrCreate('zone', {
      token: p1.token,
      characterId: p1.characterId,
      mapId: 'starter_village',
    });
    r1.send('chat', { content: '/gm transfer 1 zheng' });
    await new Promise((r) => setTimeout(r, 80));

    const r2 = await c2.joinOrCreate('zone', {
      token: p2.token,
      characterId: p2.characterId,
      mapId: 'taoxi_road',
    });

    const msgs1: ChatMessageDTO[] = [];
    const msgs2: ChatMessageDTO[] = [];
    const notices1: string[] = [];
    let friends1: FriendEntryDTO[] = [];

    r1.onMessage('chat_message', (p: { message: ChatMessageDTO }) => msgs1.push(p.message));
    r2.onMessage('chat_message', (p: { message: ChatMessageDTO }) => msgs2.push(p.message));
    r1.onMessage('system_notice', (n: { message: string }) => notices1.push(n.message));
    r1.onMessage('social_state', (s: { friends: FriendEntryDTO[] }) => {
      friends1 = s.friends;
    });

    r1.send('friend_add', { targetName: '落梅客' });
    await new Promise((r) => setTimeout(r, 120));
    expect(friends1.some((f) => f.name === '落梅客' && f.online)).toBe(true);

    // Cross-map whisper from starter_village to taoxi_road
    r1.send('whisper_send', { targetName: '落梅客', content: '桃溪可曾见过三当家？' });
    await new Promise((r) => setTimeout(r, 100));
    expect(msgs2.some((m) => m.channel === 'whisper' && m.content.includes('三当家'))).toBe(true);
    expect(msgs1.some((m) => m.channel === 'whisper' && m.recipientName === '落梅客')).toBe(true);

    // p2 blacklists p1 -> removes friendship & blocks whisper + world chat from p1
    r2.send('blacklist_add', { targetName: '青霜侠' });
    await new Promise((r) => setTimeout(r, 100));
    r1.send('social_sync');
    await new Promise((r) => setTimeout(r, 80));
    expect(friends1.length).toBe(0);

    const beforeCount = msgs2.length;
    r1.send('whisper_send', { targetName: '落梅客', content: '不应收到此条私聊' });
    r1.send('chat', { channel: 'world', content: '不应收到此条世界消息' });
    await new Promise((r) => setTimeout(r, 120));
    expect(msgs2.length).toBe(beforeCount);
    expect(notices1.some((m) => m.includes('黑名单屏蔽'))).toBe(true);

    await r1.leave();
    await r2.leave();
  });

  it('supports guild creation, join, guild chat, daily checkin, notice and kick', async () => {
    const p1 = await registerAndCreateChar('p5_g_a', '墨雪帮主');
    const p2 = await registerAndCreateChar('p5_g_b', '青云长老');

    const c1 = new ColyseusClient(wsUrl);
    const c2 = new ColyseusClient(wsUrl);

    const r1 = await c1.joinOrCreate('zone', {
      token: p1.token,
      characterId: p1.characterId,
      mapId: 'starter_village',
    });
    const r2 = await c2.joinOrCreate('zone', {
      token: p2.token,
      characterId: p2.characterId,
      mapId: 'starter_village',
    });

    let guild1: GuildInfoDTO | null = null;
    let guild2: GuildInfoDTO | null = null;
    const gMsgs2: ChatMessageDTO[] = [];
    const notices1: string[] = [];

    r1.onMessage('guild_state', (p: { guild: GuildInfoDTO | null }) => {
      guild1 = p.guild;
    });
    r2.onMessage('guild_state', (p: { guild: GuildInfoDTO | null }) => {
      guild2 = p.guild;
    });
    r2.onMessage('chat_message', (p: { message: ChatMessageDTO }) => gMsgs2.push(p.message));
    r1.onMessage('system_notice', (n: { message: string }) => notices1.push(n.message));

    r1.send('chat', { content: '/gm transfer 1 zheng' });
    r1.send('chat', { content: '/gm gold 2000' });
    r2.send('chat', { content: '/gm transfer 1 zheng' });
    await new Promise((r) => setTimeout(r, 120));

    r1.send('guild_create', { name: '墨雪青云盟' });
    await new Promise((r) => setTimeout(r, 150));
    expect(guild1).not.toBeNull();
    expect(guild1!.name).toBe('墨雪青云盟');

    r2.send('guild_join', { guildId: guild1!.id });
    await new Promise((r) => setTimeout(r, 150));
    expect(guild2?.name).toBe('墨雪青云盟');
    expect(guild1!.members.length).toBe(2);

    r1.send('chat', { channel: 'guild', content: '同门兄弟集合刷野！' });
    await new Promise((r) => setTimeout(r, 100));
    expect(gMsgs2.some((m) => m.channel === 'guild' && m.content.includes('集合刷野'))).toBe(true);

    // Daily checkin & duplicate guard
    r1.send('guild_checkin');
    await new Promise((r) => setTimeout(r, 120));
    expect(guild1!.totalContribution).toBe(50);
    r1.send('guild_checkin');
    await new Promise((r) => setTimeout(r, 100));
    expect(notices1.some((m) => m.includes('今日已完成'))).toBe(true);

    // Update notice & kick member
    r1.send('guild_notice', { notice: '每晚八点准时赴无极雪境五层！' });
    await new Promise((r) => setTimeout(r, 100));
    expect(guild2!.notice).toContain('无极雪境五层');

    r1.send('guild_kick', { characterId: p2.characterId });
    await new Promise((r) => setTimeout(r, 120));
    expect(guild2).toBeNull();
    expect(guild1!.members.length).toBe(1);

    await r1.leave();
    await r2.leave();
  });
});
