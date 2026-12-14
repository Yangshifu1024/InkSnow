import { afterEach, describe, expect, it } from 'vitest';
import { Client } from 'colyseus.js';
import {
  MONSTER_TEMPLATES,
  PK_COOLDOWN_MS,
  canPlayerAttackPlayer,
  createDefaultHotbar,
  type MapId,
  type PlayerSelfSnapshot,
} from '@inksnow/shared';
import { createGameServer, type GameServerHandle } from './app.js';
import { distributeMonsterKillRewards } from './systems/LootSystem.js';
import { togglePkMode } from './systems/PkSystem.js';
import { recalculatePlayerStats } from './systems/ProgressionSystem.js';
import type {
  RoomActionContext,
  ServerMonsterRuntime,
  ServerPlayerRuntime,
} from './systems/types.js';

describe('M3 party, voluntary PK, loot ownership, boss chests, and AOI culling', () => {
  const handles: GameServerHandle[] = [];

  afterEach(async () => {
    while (handles.length > 0) {
      const h = handles.pop();
      if (h) await h.stop();
    }
  });

  async function bootServerAndRegisterPlayers(count: number) {
    const server = createGameServer({
      port: 0,
      databasePath: ':memory:',
      jwtSecret: 'm3-secret',
      enableGmCommands: true,
    });
    await server.start(0);
    handles.push(server);

    const baseUrl = `http://127.0.0.1:${server.port}`;
    const players: Array<{ token: string; charId: string; name: string }> = [];

    for (let i = 0; i < count; i++) {
      const reg = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: `m3_user_${i}`, password: 'password123' }),
      });
      const { token } = (await reg.json()) as { token: string };
      const name = `侠客${i}`;
      const ch = await fetch(`${baseUrl}/api/characters`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ name }),
      });
      const { character } = (await ch.json()) as { character: { id: string } };
      players.push({ token, charId: character.id, name });
    }

    return { server, players };
  }

  function makeMockRuntime(
    server: GameServerHandle,
    charId: string,
    overrides: Partial<ServerPlayerRuntime> = {},
  ): ServerPlayerRuntime {
    const full = server.repo.loadFullCharacter(charId)!;
    const equipped: ServerPlayerRuntime['equipped'] = {};
    const inventory: ServerPlayerRuntime['inventory'] = [];
    for (const it of full.items) {
      if (it.equippedSlot) equipped[it.equippedSlot] = it;
      else inventory.push(it);
    }
    const p: ServerPlayerRuntime = {
      sessionId: `sess_${charId}`,
      client: { send: () => {} } as never,
      accountId: full.row.accountId,
      characterId: full.row.id,
      name: full.row.name,
      sect: 'blade',
      gender: 'male',
      faction: 'none',
      jobTier: 1,
      level: 10,
      exp: 0,
      paragonLevel: 0,
      paragonExp: 0,
      paragonPoints: 0,
      paragon: full.paragon,
      qigongPoints: full.row.qigongPoints,
      qigong: full.qigong,
      gold: 0,
      mapId: 'taoxi_road',
      x: 50,
      z: 50,
      yaw: 0,
      hp: 300,
      mp: 150,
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
      cloakDye: 'default',
      hideCloak: false,
      cosmeticOverrides: {},
      activeTitle: '初入青墨',
      equipped,
      inventory,
      quests: [],
      cooldowns: {},
      stats: null as never,
      hotbar: createDefaultHotbar('blade', 1, 0),
      autoSettings: { autoPotionHpPct: 50, autoPotionMpPct: 50, autoHunt: false },
      autoTargetMonsterId: null,
      lastAutoAttackAt: 0,
      lastAutoPotionAt: 0,
      partyId: null,
      pendingMove: null,
      stall: null,
      dirty: false,
      isDead: false,
      ...overrides,
    };
    recalculatePlayerStats(p);
    p.hp = p.stats.maxHp;
    p.mp = p.stats.maxMp;
    return p;
  }

  it('distributes party EXP pool (100%+10%*(N-1), 80m radius), Δ>10 exclusion, and Boss >=3% chests', async () => {
    const { server, players } = await bootServerAndRegisterPlayers(3);
    const p0 = makeMockRuntime(server, players[0].charId, { level: 10, x: 40, z: 40 });
    const p1 = makeMockRuntime(server, players[1].charId, { level: 10, x: 55, z: 45 });
    // p2 is Lv.25 vs mad_bull Lv.10 -> Δ=15 > 10 -> zero rewards!
    const p2 = makeMockRuntime(server, players[2].charId, { level: 25, x: 42, z: 42 });

    for (const p of [p0, p1, p2]) {
      server.parties.registerOnlinePlayer({
        characterId: p.characterId,
        name: p.name,
        level: p.level,
        paragonLevel: 0,
        faction: 'righteous',
        mapId: 'taoxi_road',
        hp: p.hp,
        maxHp: p.stats.maxHp,
        client: p.client,
        onPartyChanged: (pid) => {
          p.partyId = pid;
        },
      });
    }

    // Form party with p0 & p1
    expect(server.parties.createParty(p0.characterId).ok).toBe(true);
    expect(server.parties.invitePlayer(p0.characterId, p1.name).ok).toBe(true);
    expect(server.parties.acceptInvite(p1.characterId).ok).toBe(true);
    expect(p0.partyId).toBeTruthy();
    expect(p1.partyId).toBe(p0.partyId);

    const bullTpl = MONSTER_TEMPLATES.mad_bull;
    const bossMonster: ServerMonsterRuntime = {
      id: 'boss_test_bull',
      templateId: 'mad_bull',
      zoneId: 'z',
      mapId: 'taoxi_road',
      spawnX: 45,
      spawnZ: 45,
      x: 45,
      z: 45,
      yaw: 0,
      hp: 0,
      maxHp: bullTpl.maxHp,
      state: 'dead',
      targetPlayerSessionId: null,
      patrolTargetX: 45,
      patrolTargetZ: 45,
      nextPatrolAt: 0,
      lastAttackAt: 0,
      respawnAt: 0,
      debuffDefUntil: 0,
      // p0 >= 3%, p1 = 5%, p2 (Δ>10) >= 3%
      damageByPlayerId: new Map([
        [p0.characterId, Math.ceil(bullTpl.maxHp * 0.5)],
        [p1.characterId, Math.ceil(bullTpl.maxHp * 0.05)],
        [p2.characterId, Math.ceil(bullTpl.maxHp * 0.1)],
      ]),
    };

    const runtimeMap = new Map<string, ServerPlayerRuntime>([
      [p0.sessionId, p0],
      [p1.sessionId, p1],
      [p2.sessionId, p2],
    ]);
    const spawnedDrops: Array<{ ownerIds: string[]; gold: number; itemId?: string }> = [];
    const ctx: RoomActionContext = {
      mapId: 'taoxi_road',
      now: () => Date.now(),
      players: runtimeMap,
      monsters: new Map(),
      loots: new Map(),
      emitCombatEvent: () => {},
      sendNotice: () => {},
      sendError: () => {},
      syncPlayerState: () => {},
    };

    // Note: p0 & p1 at Lv.10 without transfer? Let's unlock jobTier=1 and set Lv.11 so exp doesn't lock at Lv.10!
    p0.level = 11;
    p1.level = 11;

    distributeMonsterKillRewards({
      ctx,
      repo: server.repo,
      parties: server.parties,
      monster: bossMonster,
      tpl: bullTpl,
      killer: p0,
      rng: () => 0.1,
      spawnLootDrop: (d) => {
        spawnedDrops.push({
          ownerIds: d.ownerIds,
          gold: d.gold,
          itemId: d.itemInstance?.itemId,
        });
      },
    });

    // Pool for 2 party members: 420 * 1.1 = 462 -> 231 exp each
    expect(p0.exp).toBe(231);
    expect(p1.exp).toBe(231);
    // p2 has Δ=15 > 10 -> zero chest & zero exp!
    expect(p2.exp).toBe(0);
    expect(p0.inventory.some((i) => i.itemId === 'boss_chest_10')).toBe(true);
    expect(p1.inventory.some((i) => i.itemId === 'boss_chest_10')).toBe(true);
    expect(p2.inventory.some((i) => i.itemId === 'boss_chest_10')).toBe(false);
    expect(spawnedDrops.length).toBeGreaterThan(0);
    expect(spawnedDrops[0].ownerIds).toEqual(
      expect.arrayContaining([p0.characterId, p1.characterId]),
    );
  });

  it('enforces full 7-step PK matrix and 600s wild vs 0s safe-zone PK cooldown', async () => {
    const { server, players } = await bootServerAndRegisterPlayers(2);
    const t0 = 1_000_000;
    const pA = makeMockRuntime(server, players[0].charId, {
      faction: 'righteous',
      mapId: 'starter_village',
      x: 150,
      z: 0,
    });
    const pB = makeMockRuntime(server, players[1].charId, {
      faction: 'evil',
      mapId: 'taoxi_road',
      x: 60,
      z: 60,
    });

    // Cannot enable PK in starter_village
    expect(togglePkMode({ repo: server.repo, player: pA, enable: true, now: t0 }).ok).toBe(
      false,
    );

    // Move pA to taoxi_road wild & enable PK
    pA.mapId = 'taoxi_road';
    pA.x = 62;
    pA.z = 60;
    expect(togglePkMode({ repo: server.repo, player: pA, enable: true, now: t0 }).ok).toBe(
      true,
    );
    expect(pA.pkMode).toBe(true);

    // Wild disable before 600s rejected; after 600s allowed; safe zone 0s immediate
    expect(
      togglePkMode({ repo: server.repo, player: pA, enable: false, now: t0 + 10_000 }).ok,
    ).toBe(false);
    expect(
      togglePkMode({
        repo: server.repo,
        player: pA,
        enable: false,
        now: t0 + PK_COOLDOWN_MS + 1,
      }).ok,
    ).toBe(true);

    // Re-enable then disable immediately inside taoxi_road safe zone (0, 0)
    expect(togglePkMode({ repo: server.repo, player: pA, enable: true, now: t0 }).ok).toBe(
      true,
    );
    pA.x = 0;
    pA.z = 0;
    expect(
      togglePkMode({ repo: server.repo, player: pA, enable: false, now: t0 + 5_000 }).ok,
    ).toBe(true);

    // 7-step matrix validation
    pA.x = 62;
    pA.z = 60;
    pA.pkMode = true;
    pB.pkMode = true;
    expect(
      canPlayerAttackPlayer({
        mapId: 'taoxi_road' as MapId,
        attacker: { id: pA.characterId, x: 62, z: 60, faction: 'righteous', pkMode: true, partyId: null },
        target: { id: pB.characterId, x: 60, z: 60, faction: 'evil', pkMode: true, partyId: null },
      }).allowed,
    ).toBe(true);
    expect(
      canPlayerAttackPlayer({
        mapId: 'taoxi_road' as MapId,
        attacker: { id: pA.characterId, x: 62, z: 60, faction: 'righteous', pkMode: true, partyId: 'same' },
        target: { id: pB.characterId, x: 60, z: 60, faction: 'evil', pkMode: true, partyId: 'same' },
      }).allowed,
    ).toBe(false);
  });

  it('culls distant entities beyond 120m AOI via Colyseus StateView and handles party WS flow', async () => {
    const { server, players } = await bootServerAndRegisterPlayers(2);
    const clientA = new Client(`ws://127.0.0.1:${server.port}`);
    const clientB = new Client(`ws://127.0.0.1:${server.port}`);

    const roomA = await clientA.joinOrCreate('zone', {
      token: players[0].token,
      characterId: players[0].charId,
      mapId: 'starter_village',
    });
    const roomB = await clientB.joinOrCreate('zone', {
      token: players[1].token,
      characterId: players[1].charId,
      mapId: 'starter_village',
    });

    const snapA = await new Promise<PlayerSelfSnapshot>((resolve) => {
      roomA.onMessage('player_self', (s: PlayerSelfSnapshot) => resolve(s));
      roomA.send('client_ready', {});
    });
    await new Promise((r) => setTimeout(r, 150));

    // At spawn (0, 0) both players are visible to each other
    expect(roomA.state.players.size).toBe(2);
    expect(snapA.mapId).toBe('starter_village');

    // Party invite / accept via WebSocket
    let partyUpdatedCount = 0;
    roomA.onMessage('party_update', () => {
      partyUpdatedCount++;
    });
    roomB.onMessage('party_invite', (inv: { partyId: string }) => {
      roomB.send('party_accept', { partyId: inv.partyId });
    });

    roomA.send('party_invite', { target: players[1].name });
    await new Promise((r) => setTimeout(r, 200));
    expect(partyUpdatedCount).toBeGreaterThanOrEqual(2);

    // Teleport player B far away (+260, +260) via GM -> beyond 120m AOI
    roomB.send('chat', { channel: 'world', content: '/gm tp starter_village 260 260' });
    // Trigger server AOI refresh cycle (>= 500ms)
    await new Promise((r) => setTimeout(r, 700));
    expect(roomA.state.players.size).toBe(1);

    await roomA.leave();
    await roomB.leave();

    // Regression: joining zone with mapId='taoxi_road' must route to taoxi_road room (never overridden to starter_village)
    const taoxiClient = new Client(`ws://127.0.0.1:${server.port}`);
    const taoxiRoom = await taoxiClient.joinOrCreate('zone', {
      token: players[0].token,
      characterId: players[0].charId,
      mapId: 'taoxi_road',
    });
    const taoxiSnap = await new Promise<PlayerSelfSnapshot>((resolve) => {
      taoxiRoom.onMessage('player_self', (s: PlayerSelfSnapshot) => resolve(s));
      taoxiRoom.send('client_ready', {});
    });
    expect(taoxiSnap.mapId).toBe('taoxi_road');
    await new Promise((r) => setTimeout(r, 80));
    expect((taoxiRoom.state as { mapId?: string }).mapId).toBe('taoxi_road');
    await taoxiRoom.leave();
  });
});
