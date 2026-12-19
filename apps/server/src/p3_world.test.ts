import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client as ColyseusClient } from 'colyseus.js';
import { createDefaultHotbar } from '@inksnow/shared';
import { createGameServer, type GameServerHandle } from './app.js';
import { spawnMonstersForMap } from './systems/MonsterAISystem.js';
import { recalculatePlayerStats } from './systems/ProgressionSystem.js';
import {
  acceptQuest,
  advanceKillQuest,
  completeQuest,
  isQuestReadyToTurnIn,
} from './systems/QuestSystem.js';
import type { ServerPlayerRuntime } from './systems/types.js';

describe('P3 03-10 domains, level gates & paragon_realm layering', () => {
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
    const { character } = (await charRes.json()) as {
      character: { id: string };
    };
    return { token, characterId: character.id };
  }

  function onceMsg<T>(room: { onMessage: (type: string, cb: (p: T) => void) => void }, type: string) {
    return new Promise<T>((resolve) => {
      room.onMessage(type, (payload) => resolve(payload));
    });
  }

  it('enforces level gates on new domains and spawns exact domain monster counts', async () => {
    const low = await registerAndCreateChar('p3_low_user', '低级测试侠');
    const coly = new ColyseusClient(wsUrl);
    const roomStart = await coly.joinOrCreate('zone', {
      token: low.token,
      characterId: low.characterId,
      mapId: 'starter_village',
    });

    const errPromise = onceMsg<{ level: string; message: string }>(roomStart, 'system_notice');
    roomStart.send('switch_map', { targetMapId: 'cuisong_forest' });
    const errNotice = await errPromise;
    expect(errNotice.level).toBe('error');
    expect(errNotice.message).toContain('Lv.20');

    // GM promote to Lv.100 & transfer 5, then test snow_summit spawn count
    roomStart.send('chat', { content: '/gm transfer 5 zheng' });
    roomStart.send('chat', { content: '/gm level 100' });
    await new Promise((r) => setTimeout(r, 120));

    const transferPromise = onceMsg<{ mapId: string }>(roomStart, 'map_transfer');
    roomStart.send('switch_map', { targetMapId: 'snow_summit' });
    const tp = await transferPromise;
    expect(tp.mapId).toBe('snow_summit');
    await roomStart.leave();

    const roomSummit = await coly.joinOrCreate('zone', {
      token: low.token,
      characterId: low.characterId,
      mapId: 'snow_summit',
    });
    await new Promise((r) => setTimeout(r, 150));
    expect((roomSummit.state as { mapId: string; paragonTier: number }).mapId).toBe('snow_summit');
    expect((roomSummit.state as { paragonTier: number }).paragonTier).toBe(0);
    await roomSummit.leave();

    // Also join cuisong_forest room directly and confirm monster count on server spawn & client AOI
    const roomForest = await coly.joinOrCreate('zone', {
      token: low.token,
      characterId: low.characterId,
      mapId: 'cuisong_forest',
    });
    const forestSelfPromise = onceMsg<{ mapId: string; paragonTier?: number }>(
      roomForest,
      'player_self',
    );
    roomForest.send('client_ready');
    const forestSelf = await forestSelfPromise;
    expect(forestSelf.mapId).toBe('cuisong_forest');
    expect(forestSelf.paragonTier).toBe(0);
    await new Promise((r) => setTimeout(r, 150));
    expect((roomForest.state as { monsters: Map<string, unknown> }).monsters.size).toBeGreaterThan(
      0,
    );
    expect(spawnMonstersForMap('cuisong_forest').runtimes.size).toBe(360);
    await roomForest.leave();
  });

  it('isolates paragon_realm rooms by paragonTier while sharing same tier publicly', async () => {
    const p1 = await registerAndCreateChar('p3_para_1', '巅峰一层侠');
    const p2 = await registerAndCreateChar('p3_para_2', '巅峰五层甲');
    const p3 = await registerAndCreateChar('p3_para_3', '巅峰五层乙');

    const coly = new ColyseusClient(wsUrl);
    const r1 = await coly.joinOrCreate('zone', {
      token: p1.token,
      characterId: p1.characterId,
      mapId: 'paragon_realm',
      paragonTier: 1,
    });
    const r2 = await coly.joinOrCreate('zone', {
      token: p2.token,
      characterId: p2.characterId,
      mapId: 'paragon_realm',
      paragonTier: 5,
    });
    const r3 = await coly.joinOrCreate('zone', {
      token: p3.token,
      characterId: p3.characterId,
      mapId: 'paragon_realm',
      paragonTier: 5,
    });

    const s1Promise = onceMsg<{ paragonTier?: number }>(r1, 'player_self');
    const s2Promise = onceMsg<{ paragonTier?: number }>(r2, 'player_self');
    r1.send('client_ready');
    r2.send('client_ready');
    const [self1, self2] = await Promise.all([s1Promise, s2Promise]);

    await new Promise((r) => setTimeout(r, 180));

    expect(r1.roomId).not.toBe(r2.roomId);
    expect(r2.roomId).toBe(r3.roomId);

    expect(self1.paragonTier).toBe(1);
    expect(self2.paragonTier).toBe(5);
    expect((r1.state as { paragonTier: number }).paragonTier).toBe(1);
    expect((r2.state as { paragonTier: number }).paragonTier).toBe(5);

    const spawned1 = spawnMonstersForMap('paragon_realm', Math.random, 1);
    const spawned5 = spawnMonstersForMap('paragon_realm', Math.random, 5);
    expect(spawned1.runtimes.size).toBe(255);
    expect(spawned5.runtimes.size).toBe(255);

    const m1 =
      (r1.state as { monsters: Map<string, { level: number; maxHp: number }> }).monsters.get(
        'pr_boss_n_0',
      ) ?? spawned1.schemas.get('pr_boss_n_0');
    const m5 =
      (r2.state as { monsters: Map<string, { level: number; maxHp: number }> }).monsters.get(
        'pr_boss_n_0',
      ) ?? spawned5.schemas.get('pr_boss_n_0');
    expect(m1?.level).toBe(100);
    expect(m5?.level).toBe(140);
    expect(m5!.maxHp).toBeGreaterThan(m1!.maxHp * 2.5);

    // Check switch_map carries paragonTier
    r1.send('chat', { content: '/gm level 100' });
    r1.send('chat', { content: '/gm transfer 5 zheng' });
    await new Promise((r) => setTimeout(r, 100));
    const tpPromise = onceMsg<{ mapId: string; paragonTier?: number }>(r1, 'map_transfer');
    r1.send('switch_map', { targetMapId: 'paragon_realm', paragonTier: 7 });
    const tp = await tpPromise;
    expect(tp.mapId).toBe('paragon_realm');
    expect(tp.paragonTier).toBe(7);

    await r1.leave();
    await r2.leave();
    await r3.leave();
  });

  it('progresses 03-10 *_any bounties (B2/B10), exposes quests on wuji_jieyinshi, and links Q14 -> T3', async () => {
    const { token, characterId } = await registerAndCreateChar('p3_quest_hero', '全域悬赏侠');
    const coly = new ColyseusClient(wsUrl);
    const roomPara = await coly.joinOrCreate('zone', {
      token,
      characterId,
      mapId: 'paragon_realm',
      paragonTier: 1,
    });
    const dlgPromise = onceMsg<{ npcId: string; services: string[] }>(roomPara, 'npc_dialogue');
    roomPara.send('npc_interact', { npcId: 'wuji_jieyinshi' });
    const dlg = await dlgPromise;
    expect(dlg.npcId).toBe('wuji_jieyinshi');
    expect(dlg.services).toContain('quests');
    await roomPara.leave();

    const full = server.repo.loadFullCharacter(characterId)!;
    const player: ServerPlayerRuntime = {
      sessionId: 'p3_quest_mock',
      client: { send: () => {} } as never,
      accountId: full.row.accountId,
      characterId: full.row.id,
      name: full.row.name,
      sect: 'blade',
      faction: 'righteous',
      jobTier: 2,
      level: 40,
      exp: 0,
      paragonLevel: 0,
      paragonExp: 0,
      paragonPoints: 0,
      paragon: full.paragon,
      qigongPoints: 0,
      qigong: full.qigong,
      gold: 50_000,
      mapId: 'cuisong_forest',
      x: 0,
      z: 0,
      yaw: 0,
      hp: 500,
      mp: 200,
      rage: 0,
      isRageActive: false,
      rageEndsAt: 0,
      isQinggongActive: false,
      lastQinggongDrainAt: 0,
      isMeditating: false,
      lastMeditateTickAt: 0,
      battleShoutBuffEndsAt: 0,
      shieldHp: 0,
      shieldEndsAt: 0,
      guaranteedCritEndsAt: 0,
      dodgeCounterEndsAt: 0,
      pkMode: false,
      pkEnabledAt: 0,
      cloakDye: 'qingyun_blue',
      activeTitle: full.row.activeTitle,
      equipped: {},
      inventory: [],
      quests: full.quests,
      cooldowns: {},
      stats: null as never,
      hotbar: createDefaultHotbar('blade', 40, 2),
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

    // 1. B2 (cuisong_any) advances on cuisong_ape kills, turns in at wei_changqing, and repeats
    expect(acceptQuest(server.repo, player, 'B2').ok).toBe(true);
    for (let i = 0; i < 15; i++) {
      expect(advanceKillQuest(player, 'cuisong_ape')).toBe(true);
    }
    expect(isQuestReadyToTurnIn(player, 'B2')).toBe(true);
    expect(
      completeQuest({ repo: server.repo, player, questId: 'B2', npcId: 'wei_changqing' }).ok,
    ).toBe(true);
    expect(acceptQuest(server.repo, player, 'B2').ok).toBe(true);

    // 2. Q13 -> Q14 awards transfer_token_3 satisfying T3
    expect(acceptQuest(server.repo, player, 'Q13').ok).toBe(true);
    for (let i = 0; i < 8; i++) {
      advanceKillQuest(player, 'redmaple_disciple');
      advanceKillQuest(player, 'redmaple_swordsman');
    }
    expect(
      completeQuest({ repo: server.repo, player, questId: 'Q13', npcId: 'situ_jian' }).ok,
    ).toBe(true);
    expect(acceptQuest(server.repo, player, 'Q14').ok).toBe(true);
    for (let i = 0; i < 8; i++) advanceKillQuest(player, 'redmaple_puppet');
    advanceKillQuest(player, 'redmaple_guardian');
    expect(
      completeQuest({ repo: server.repo, player, questId: 'Q14', npcId: 'situ_jian' }).ok,
    ).toBe(true);
    expect(player.inventory.some((it) => it.itemId === 'transfer_token_3')).toBe(true);

    expect(acceptQuest(server.repo, player, 'T3').ok).toBe(true);
    expect(isQuestReadyToTurnIn(player, 'T3')).toBe(true);
    expect(
      completeQuest({ repo: server.repo, player, questId: 'T3', npcId: 'gu_qingchuan' }).ok,
    ).toBe(true);
    expect(player.jobTier).toBe(3);

    // 3. B10 (paragon_any) advances on paragon_swordshadow kills and turns in at wuji_jieyinshi
    player.level = 100;
    player.jobTier = 5;
    expect(acceptQuest(server.repo, player, 'B10').ok).toBe(true);
    for (let i = 0; i < 15; i++) {
      expect(advanceKillQuest(player, 'paragon_swordshadow')).toBe(true);
    }
    expect(
      completeQuest({ repo: server.repo, player, questId: 'B10', npcId: 'wuji_jieyinshi' }).ok,
    ).toBe(true);
  });
});
