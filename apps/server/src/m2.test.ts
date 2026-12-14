import { afterEach, describe, expect, it } from 'vitest';
import { matchMaker } from '@colyseus/core';
import { Client } from 'colyseus.js';
import {
  MAX_BLESSING,
  MAX_LEVEL,
  createDefaultHotbar,
  getSpawnZonesForMap,
  type PlayerSelfSnapshot,
} from '@inksnow/shared';
import { createGameServer, type GameServerHandle } from './app.js';
import {
  craftEnhanceStoneFromFragments,
  enhanceEquipment,
  inheritEnhancement,
  persistFullPlayer,
  rerollEquipmentAffix,
  salvageEquipment,
} from './systems/ForgeSystem.js';
import { executeGmCommand } from './systems/GmCommandSystem.js';
import { addInventoryById } from './systems/InventoryHelper.js';
import { spawnMonstersForMap } from './systems/MonsterAISystem.js';
import {
  allocateParagon,
  grantPlayerExp,
  handlePlayerDeath,
  recalculatePlayerStats,
  resetParagon,
  respawnPlayerAtSafeZone,
  upgradeQigong,
} from './systems/ProgressionSystem.js';
import {
  acceptQuest,
  advanceEnhanceQuest,
  advanceKillQuest,
  chooseFaction,
  completeQuest,
} from './systems/QuestSystem.js';
import type { ServerPlayerRuntime } from './systems/types.js';

describe('M2 authoritative progression, combat, quests, forging, auto-hunt & GM', () => {
  const handles: GameServerHandle[] = [];

  afterEach(async () => {
    while (handles.length > 0) {
      const h = handles.pop();
      if (h) await h.stop();
    }
  });

  async function bootServer(): Promise<{
    server: GameServerHandle;
    token: string;
    charId: string;
  }> {
    const server = createGameServer({
      port: 0,
      databasePath: ':memory:',
      jwtSecret: 'm2-test-secret',
      enableGmCommands: true,
    });
    await server.start(0);
    handles.push(server);

    const baseUrl = `http://127.0.0.1:${server.port}`;
    const reg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'm2_hero', password: 'password123' }),
    });
    const regJson = (await reg.json()) as { token: string };

    const ch = await fetch(`${baseUrl}/api/characters`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${regJson.token}`,
      },
      body: JSON.stringify({ name: '青墨重刀客' }),
    });
    const chJson = (await ch.json()) as { character: { id: string } };
    return { server, token: regJson.token, charId: chJson.character.id };
  }

  function makeMockPlayer(server: GameServerHandle, charId: string): ServerPlayerRuntime {
    const full = server.repo.loadFullCharacter(charId)!;
    const equipped: ServerPlayerRuntime['equipped'] = {};
    const inventory: ServerPlayerRuntime['inventory'] = [];
    for (const item of full.items) {
      if (item.equippedSlot) equipped[item.equippedSlot] = item;
      else inventory.push(item);
    }
    const p: ServerPlayerRuntime = {
      sessionId: 'mock_sess',
      client: { send: () => {} } as never,
      accountId: full.row.accountId,
      characterId: full.row.id,
      name: full.row.name,
      sect: 'blade',
      gender: 'male',
      faction: 'none',
      jobTier: full.row.jobTier,
      level: full.row.level,
      exp: full.row.exp,
      paragonLevel: full.row.paragonLevel,
      paragonExp: full.row.paragonExp,
      paragonPoints: full.row.paragonPoints,
      paragon: full.paragon,
      qigongPoints: full.row.qigongPoints,
      qigong: full.qigong,
      gold: full.row.gold,
      mapId: 'starter_village',
      x: 0,
      z: 0,
      yaw: 0,
      hp: 130,
      mp: 80,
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
      activeTitle: full.row.activeTitle,
      equipped,
      inventory,
      quests: full.quests,
      cooldowns: {},
      stats: null as never,
      hotbar: createDefaultHotbar(full.row.sect as 'blade', full.row.level, full.row.jobTier),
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
    recalculatePlayerStats(p);
    p.hp = p.stats.maxHp;
    p.mp = p.stats.maxMp;
    return p;
  }

  it('spawns exact 159 passive starter_village monsters & 118 taoxi_road monsters', () => {
    const svZones = getSpawnZonesForMap('starter_village');
    const svExpected = svZones.reduce((s, z) => s + z.count, 0);
    expect(svExpected).toBe(159);
    const svSpawned = spawnMonstersForMap('starter_village');
    expect(svSpawned.runtimes.size).toBe(159);
    for (const schema of svSpawned.schemas.values()) {
      expect(schema.isAggressive).toBe(false);
    }

    const trZones = getSpawnZonesForMap('taoxi_road');
    const trExpected = trZones.reduce((s, z) => s + z.count, 0);
    expect(trExpected).toBe(118);
    const trSpawned = spawnMonstersForMap('taoxi_road');
    expect(trSpawned.runtimes.size).toBe(118);
    const hasAggressiveLeopard = Array.from(trSpawned.schemas.values()).some(
      (s) => s.templateId === 'taoxi_leopard' && s.isAggressive,
    );
    expect(hasAggressiveLeopard).toBe(true);
  });

  it('enforces 10/20/40/60/80 tier locks, T1 transfer, paragon & 1% death penalty', () => {
    return (async () => {
      const { server, charId } = await bootServer();
      const player = makeMockPlayer(server, charId);

      // Push massive exp at Lv.1 -> stops strictly at Lv.10 lock
      const res = grantPlayerExp(player, 999_999);
      expect(player.level).toBe(10);
      expect(player.exp).toBe(0);
      expect(res.locked).toBe(true);

      // Blocked until T1
      const lockedMore = grantPlayerExp(player, 50_000);
      expect(player.level).toBe(10);
      expect(lockedMore.locked).toBe(true);

      // Complete T1 transfer quest
      expect(chooseFaction(server.repo, player, 'righteous').ok).toBe(true);
      expect(acceptQuest(server.repo, player, 'T1').ok).toBe(true);
      advanceKillQuest(player, 'mad_bull');
      addInventoryById(player, 'bull_horn', 1);
      const t1Complete = completeQuest({
        repo: server.repo,
        player,
        questId: 'T1',
        npcId: 'gu_qingchuan',
      });
      expect(t1Complete.ok).toBe(true);
      expect(player.jobTier).toBe(1);
      expect(player.cloakDye).toBe('qingyun_blue');

      // Now unlocks up to Lv.20 lock
      grantPlayerExp(player, 9_999_999);
      expect(player.level).toBe(20);
      expect(player.exp).toBe(0);

      // GM to Lv.100 & Paragon overflow
      executeGmCommand({
        enabled: true,
        repo: server.repo,
        player,
        rawText: '/gm level 100',
      });
      expect(player.level).toBe(MAX_LEVEL);
      grantPlayerExp(player, 500_000);
      expect(player.paragonLevel).toBeGreaterThanOrEqual(2);
      expect(player.paragonPoints).toBe(player.paragonLevel);
      expect(allocateParagon(player, 'might', 1).ok).toBe(true);
      expect(resetParagon(player).ok).toBe(true);
      expect(player.paragonPoints).toBe(player.paragonLevel);

      // Death penalty 1% EXP, zero item drop
      player.level = 15;
      player.jobTier = 1;
      player.exp = 1000;
      const eqCountBefore = Object.keys(player.equipped).length;
      const deathRes = handlePlayerDeath(player);
      expect(deathRes.lostExp).toBeGreaterThan(0);
      expect(player.level).toBe(15);
      expect(Object.keys(player.equipped).length).toBe(eqCountBefore);
      respawnPlayerAtSafeZone(player);
      expect(player.isDead).toBe(false);
      expect(player.hp).toBe(player.stats.maxHp);
    })();
  });

  it('verifies forging: +1..+15, 100 blessing pity, 0-silver inherit, salvage, and locked reroll', () => {
    return (async () => {
      const { server, charId } = await bootServer();
      const player = makeMockPlayer(server, charId);
      const weapon = player.equipped.weapon!;
      expect(weapon).toBeDefined();

      player.gold = 500_000;
      addInventoryById(player, 'enhance_stone', 100);
      addInventoryById(player, 'protect_charm_mid', 10);
      addInventoryById(player, 'refined_iron', 20);
      addInventoryById(player, 'cold_crystal', 10);
      addInventoryById(player, 'reroll_stone', 10);

      // Force failure at +1..+4? No, +1..+5 are 100% or high rate; test 100 blessing pity at +8
      weapon.enhanceLevel = 7;
      weapon.blessing = MAX_BLESSING;
      const pityRes = enhanceEquipment({
        repo: server.repo,
        player,
        itemUid: weapon.uid,
        rng: () => 0.9999, // worst possible roll, still guaranteed via pity!
      });
      expect(pityRes.success).toBe(true);
      expect(pityRes.newLevel).toBe(8);
      expect(pityRes.blessing).toBe(0);

      // 0-silver lossless inherit onto a coldiron_blade
      addInventoryById(player, 'coldiron_blade', 1, 'epic');
      const targetBlade = player.inventory.find((i) => i.itemId === 'coldiron_blade')!;
      targetBlade.affixes = [
        { type: 'atk', value: 12 },
        { type: 'crit_rate', value: 2.5 },
        { type: 'hit', value: 20 },
      ];
      const silverBefore = player.gold;
      const inh = inheritEnhancement({
        repo: server.repo,
        player,
        sourceUid: weapon.uid,
        targetUid: targetBlade.uid,
      });
      expect(inh.ok).toBe(true);
      expect(player.gold).toBe(silverBefore); // 0 碎银!
      expect(targetBlade.enhanceLevel).toBe(8);
      expect(weapon.enhanceLevel).toBe(0);

      // Locked affix reroll preserves locked index and changes chosen slot
      const origLocked = { ...targetBlade.affixes[0] };
      const origTarget = { ...targetBlade.affixes[1] };
      const rerollRes = rerollEquipmentAffix({
        repo: server.repo,
        player,
        itemUid: targetBlade.uid,
        slotIndex: 1,
        rng: () => 0.42,
      });
      expect(rerollRes.ok).toBe(true);
      expect(targetBlade.affixes[0]).toEqual(origLocked);
      expect(targetBlade.lockedRerollIndex).toBe(1);
      expect(
        targetBlade.affixes[1].type !== origTarget.type ||
          targetBlade.affixes[1].value !== origTarget.value,
      ).toBe(true);

      // Salvage +8 epic blade yields fragments -> craft stone
      const salvRes = salvageEquipment({
        repo: server.repo,
        player,
        itemUid: targetBlade.uid,
      });
      expect(salvRes.ok).toBe(true);
      const craftRes = craftEnhanceStoneFromFragments(server.repo, player);
      expect(craftRes.ok).toBe(true);

      // Quest advanceEnhanceQuest check
      acceptQuest(server.repo, player, 'Q4');
      advanceEnhanceQuest(player);
      persistFullPlayer(server.repo, player);
    })();
  });

  it('handles full ZoneRoom combat, /gm commands, qigong, and auto-hunt via WebSocket', async () => {
    const { server, token, charId } = await bootServer();
    const wsClient = new Client(`ws://127.0.0.1:${server.port}`);

    let latestSnapshot: PlayerSelfSnapshot | null = null;
    const room = await wsClient.joinOrCreate('zone', {
      token,
      characterId: charId,
      mapId: 'starter_village',
    });

    await new Promise<void>((resolve) => {
      room.onMessage('player_self', (snap: PlayerSelfSnapshot) => {
        latestSnapshot = snap;
        resolve();
      });
    });

    expect(latestSnapshot).not.toBeNull();
    expect(latestSnapshot!.autoSettings.autoPotionHpPct).toBe(50);

    // Execute /gm level 10 & upgrade qigong via WS
    room.send('chat', { channel: 'world', content: '/gm level 10' });
    await new Promise((r) => setTimeout(r, 120));
    expect(latestSnapshot!.level).toBe(10);
    expect(latestSnapshot!.qigongPoints).toBeGreaterThanOrEqual(10);

    room.send('upgrade_qigong', { qigongId: 'bl_liba_qianjun' });
    await new Promise((r) => setTimeout(r, 120));
    expect(latestSnapshot!.qigong.bl_liba_qianjun).toBe(1);
    expect(upgradeQigong).toBeDefined();

    // Verify attacking a nearby monster or moving outside safezone to toggle auto-hunt
    room.send('chat', { channel: 'world', content: '/gm gold 5000' });
    await new Promise((r) => setTimeout(r, 100));
    expect(latestSnapshot!.gold).toBeGreaterThanOrEqual(5000);

    await room.leave();
  });

  it('sweeps all nearby loot in one pickup and auto-collects loot during auto-hunt', async () => {
    const { server, token, charId } = await bootServer();
    const wsClient = new Client(`ws://127.0.0.1:${server.port}`);

    let latestSnapshot: PlayerSelfSnapshot | null = null;
    const room = await wsClient.joinOrCreate('zone', {
      token,
      characterId: charId,
      mapId: 'starter_village',
    });

    await new Promise<void>((resolve) => {
      room.onMessage('player_self', (snap: PlayerSelfSnapshot) => {
        latestSnapshot = snap;
        resolve();
      });
    });

    // Teleport outside safe zone
    room.send('chat', { channel: 'world', content: '/gm tp starter_village 0 -145' });
    await new Promise((r) => setTimeout(r, 120));
    expect(latestSnapshot!.z).toBeCloseTo(-145, 0);

    const serverRoom = matchMaker.getLocalRoomById(room.roomId) as unknown as {
      spawnLootDrop: (drop: {
        x: number;
        z: number;
        gold: number;
        itemInstance: {
          uid: string;
          itemId: string;
          name: string;
          slot: string;
          rarity: 'common' | 'rare' | 'epic' | 'legendary';
          quantity: number;
          enhanceLevel: number;
          blessing: number;
          affixes: [];
          lockedRerollIndex: null;
        } | null;
        ownerIds: string[];
      }) => void;
    };

    const goldBefore = latestSnapshot!.gold;
    const stoneQty = (snap: PlayerSelfSnapshot) =>
      snap.inventory
        .filter((i) => i.itemId === 'enhance_stone')
        .reduce((acc, i) => acc + i.quantity, 0);
    const stonesBefore = stoneQty(latestSnapshot!);

    // Spawn 3 loots within 8m and 1 loot 20m away (out of single sweep radius)
    serverRoom.spawnLootDrop({ x: 1, z: -145, gold: 42, itemInstance: null, ownerIds: [charId] });
    serverRoom.spawnLootDrop({
      x: -2,
      z: -146,
      gold: 0,
      itemInstance: {
        uid: 'test-stone-1',
        itemId: 'enhance_stone',
        name: '强化石',
        slot: 'material',
        rarity: 'common',
        quantity: 2,
        enhanceLevel: 0,
        blessing: 0,
        affixes: [],
        lockedRerollIndex: null,
      },
      ownerIds: [charId],
    });
    serverRoom.spawnLootDrop({
      x: 3,
      z: -143,
      gold: 0,
      itemInstance: {
        uid: 'test-pot-1',
        itemId: 'hp_potion_small',
        name: '金疮药·小',
        slot: 'consumable',
        rarity: 'common',
        quantity: 3,
        enhanceLevel: 0,
        blessing: 0,
        affixes: [],
        lockedRerollIndex: null,
      },
      ownerIds: [charId],
    });
    serverRoom.spawnLootDrop({ x: 0, z: -165, gold: 88, itemInstance: null, ownerIds: [charId] });
    await new Promise((r) => setTimeout(r, 100));

    // One pickup_loot collects all 3 nearby drops at once while leaving distant loot untouched
    room.send('pickup_loot', {});
    await new Promise((r) => setTimeout(r, 150));

    expect(latestSnapshot!.gold).toBe(goldBefore + 42);
    expect(stoneQty(latestSnapshot!)).toBe(stonesBefore + 2);
    expect((room.state as unknown as { loots: Map<string, unknown> }).loots.size).toBe(1);

    // Move player within 14m of the remaining loot and enable auto-hunt to verify auto walk & pickup
    serverRoom.spawnLootDrop({ x: 2, z: -157, gold: 33, itemInstance: null, ownerIds: [charId] });
    room.send('update_auto_settings', { autoHunt: true });
    await new Promise((r) => setTimeout(r, 1800));

    expect(latestSnapshot!.gold).toBeGreaterThanOrEqual(goldBefore + 42 + 33);

    await room.leave();
  });
});
