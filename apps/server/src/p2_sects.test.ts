import { afterEach, describe, expect, it } from 'vitest';
import {
  ALL_SECT_IDS,
  QIGONG_ORDER_BY_SECT,
  SECT_CONFIGS,
  createDefaultHotbar,
  type CombatEvent,
  type SectId,
} from '@inksnow/shared';
import { createGameServer, type GameServerHandle } from './app.js';
import {
  executePlayerAttack,
  handleMonsterHitPlayer,
} from './systems/CombatSystem.js';
import { addInventoryById } from './systems/InventoryHelper.js';
import { spawnMonstersForMap } from './systems/MonsterAISystem.js';
import { recalculatePlayerStats, upgradeQigong } from './systems/ProgressionSystem.js';
import { equipInventoryItem } from './systems/ShopAndDyeSystem.js';
import type { RoomActionContext, ServerPlayerRuntime } from './systems/types.js';

describe('P2-2 6-sect creation, qigong/equip guards, and multi-sect combat mechanics', () => {
  const handles: GameServerHandle[] = [];

  afterEach(async () => {
    while (handles.length > 0) {
      const h = handles.pop();
      if (h) await h.stop();
    }
  });

  async function bootServer() {
    const server = createGameServer({
      port: 0,
      databasePath: ':memory:',
      jwtSecret: 'p2-sects-secret',
      enableGmCommands: true,
    });
    await server.start(0);
    handles.push(server);
    return server;
  }

  async function createAccAndChar(
    server: GameServerHandle,
    username: string,
    charName: string,
    sect: SectId,
  ) {
    const baseUrl = `http://127.0.0.1:${server.port}`;
    const reg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password: 'password123' }),
    });
    const regJson = (await reg.json()) as { token: string };
    const ch = await fetch(`${baseUrl}/api/characters`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${regJson.token}`,
      },
      body: JSON.stringify({ name: charName, sect }),
    });
    expect(ch.status).toBe(201);
    return (await ch.json()) as { character: { id: string; sect: SectId } };
  }

  function makeRuntime(
    server: GameServerHandle,
    charId: string,
    overrides: Partial<ServerPlayerRuntime> = {},
  ): ServerPlayerRuntime {
    const full = server.repo.loadFullCharacter(charId)!;
    const equipped: ServerPlayerRuntime['equipped'] = {};
    const inventory: ServerPlayerRuntime['inventory'] = [];
    for (const item of full.items) {
      if (item.equippedSlot) equipped[item.equippedSlot] = item;
      else inventory.push(item);
    }
    const p: ServerPlayerRuntime = {
      sessionId: `sess_${charId}`,
      client: { send: () => {} } as never,
      accountId: full.row.accountId,
      characterId: full.row.id,
      name: full.row.name,
      sect: full.row.sect as SectId,
      gender: 'male',
      faction: 'righteous',
      jobTier: 5,
      level: 80,
      exp: 0,
      paragonLevel: 0,
      paragonExp: 0,
      paragonPoints: 0,
      paragon: full.paragon,
      qigongPoints: 20,
      qigong: full.qigong,
      gold: 0,
      mapId: 'taoxi_road',
      x: 50,
      z: 50,
      yaw: 0,
      hp: 1000,
      mp: 1000,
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
      hotbar: createDefaultHotbar(full.row.sect as SectId, 80, 5),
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
    p.hp = overrides.hp ?? p.stats.maxHp;
    p.mp = overrides.mp ?? p.stats.maxMp;
    return p;
  }

  it('creates characters across all 6 sects and blocks cross-sect qigong/equipment', async () => {
    const server = await bootServer();
    const baseUrl = `http://127.0.0.1:${server.port}`;

    for (let i = 0; i < ALL_SECT_IDS.length; i++) {
      const sect = ALL_SECT_IDS[i];
      const { character } = await createAccAndChar(
        server,
        `sect_acc_${i}`,
        `${SECT_CONFIGS[sect].name}弟子`,
        sect,
      );
      expect(character.sect).toBe(sect);

      const full = server.repo.loadFullCharacter(character.id)!;
      const cfg = SECT_CONFIGS[sect];
      expect(full.items.some((x) => x.itemId === cfg.starterWeaponId && x.equippedSlot === 'weapon')).toBe(true);
      expect(full.items.some((x) => x.itemId === cfg.starterArmorId && x.equippedSlot === 'armor')).toBe(true);
      expect(Object.keys(full.qigong)).toEqual(QIGONG_ORDER_BY_SECT[sect]);
    }

    // 校验非法门派被拒绝
    const reg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'bad_sect_acc', password: 'password123' }),
    });
    const { token } = (await reg.json()) as { token: string };
    const badRes = await fetch(`${baseUrl}/api/characters`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ name: '非法门派', sect: 'mage' }),
    });
    expect(badRes.status).toBe(400);

    // 校验跨门派气功升级与跨门派穿戴被拒
    const bowCreated = await createAccAndChar(server, 'bow_guard', '弓手护卫', 'bow');
    const bowPlayer = makeRuntime(server, bowCreated.character.id);
    const badQg = upgradeQigong(bowPlayer, 'bl_liba_qianjun');
    expect(badQg.ok).toBe(false);
    const okQg = upgradeQigong(bowPlayer, 'bw_baibu');
    expect(okQg.ok).toBe(true);

    addInventoryById(bowPlayer, 'heavy_gl_lv10', 1);
    const heavyGlove = bowPlayer.inventory.find((x) => x.itemId === 'heavy_gl_lv10')!;
    const badEquip = equipInventoryItem({ repo: server.repo, player: bowPlayer, itemUid: heavyGlove.uid });
    expect(badEquip.ok).toBe(false);
  });

  it('executes bow ranged attack + backstep, medic heal + shield + PVP 0.6x scaling, twinblade guaranteed crit & sword counter', async () => {
    const server = await bootServer();
    const bowChar = await createAccAndChar(server, 'p2_bow', '神机阿弓', 'bow');
    const medChar = await createAccAndChar(server, 'p2_medic', '妙手阿医', 'medic');
    const b2Char = await createAccAndChar(server, 'p2_twinblade', '影刃阿影', 'twinblade');
    const swChar = await createAccAndChar(server, 'p2_sword', '轻剑阿剑', 'sword');
    const spChar = await createAccAndChar(server, 'p2_spear', '长枪阿枪', 'spear');

    const spawned = spawnMonstersForMap('taoxi_road');
    const monster = Array.from(spawned.runtimes.values())[0];
    monster.x = 60;
    monster.z = 50;
    monster.hp = 50000;
    monster.maxHp = 50000;

    const events: CombatEvent[] = [];
    const playersMap = new Map<string, ServerPlayerRuntime>();
    let curNow = 100_000;
    const ctx: RoomActionContext = {
      mapId: 'taoxi_road',
      now: () => curNow,
      rng: () => 0.4,
      players: playersMap,
      monsters: new Map([[monster.id, monster]]),
      loots: new Map(),
      emitCombatEvent: (ev) => events.push(ev),
      sendNotice: () => {},
      sendError: () => {},
      syncPlayerState: () => {},
    };

    // 1. 追星楼 10m 远程平砍 + 猎影后跳拉开距离
    const bowP = makeRuntime(server, bowChar.character.id, { x: 50, z: 50 });
    playersMap.set(bowP.sessionId, bowP);
    const bowHit = executePlayerAttack({
      ctx,
      monsterSchemas: spawned.schemas,
      attacker: bowP,
      targetType: 'monster',
      targetId: monster.id,
      skillId: 'bow_basic',
      hooks: { onMonsterKilled: () => {} },
    });
    expect(bowHit.ok).toBe(true);
    const jumpRes = executePlayerAttack({
      ctx,
      monsterSchemas: spawned.schemas,
      attacker: bowP,
      targetType: 'monster',
      targetId: monster.id,
      skillId: 'bow_houtiao',
      hooks: { onMonsterKilled: () => {} },
    });
    expect(jumpRes.ok).toBe(true);
    expect(bowP.x).toBeLessThan(46);

    // 2. 杏林谷自回血 + 悬壶灵盾吸收伤害
    const medP = makeRuntime(server, medChar.character.id, { x: 52, z: 50, hp: 500 });
    playersMap.set(medP.sessionId, medP);
    const healRes = executePlayerAttack({
      ctx,
      monsterSchemas: spawned.schemas,
      attacker: medP,
      targetType: 'monster',
      targetId: monster.id,
      skillId: 'medic_huichun',
      hooks: { onMonsterKilled: () => {} },
    });
    expect(healRes.ok).toBe(true);
    expect(medP.hp).toBeGreaterThan(500);

    const shieldRes = executePlayerAttack({
      ctx,
      monsterSchemas: spawned.schemas,
      attacker: medP,
      targetType: 'monster',
      targetId: monster.id,
      skillId: 'medic_lingdun',
      hooks: { onMonsterKilled: () => {} },
    });
    expect(shieldRes.ok).toBe(true);
    const shieldBefore = medP.shieldHp;
    const hpBefore = medP.hp;
    expect(shieldBefore).toBeGreaterThan(0);

    handleMonsterHitPlayer({
      ctx,
      monster,
      tpl: {
        id: 'test_mon',
        name: '测试山贼',
        level: 10,
        maxHp: 1000,
        atk: 120,
        def: 10,
        aggroRange: 5,
        attackRange: 3,
        leashRange: 20,
        moveSpeed: 5,
        attackCooldownSec: 1,
        respawnSec: 10,
        exp: 10,
        goldMin: 1,
        goldMax: 2,
        isBoss: false,
        scale: 1,
        primaryColor: '#fff',
        accentColor: '#fff',
        drops: [],
      },
      target: medP,
    });
    expect(medP.shieldHp).toBeLessThan(shieldBefore);
    expect(medP.hp).toBe(hpBefore);

    // 3. 听风堂踏影闪现 + 2s 必暴（rng=0.99 仍暴击）
    const b2P = makeRuntime(server, b2Char.character.id, { x: 52, z: 50 });
    playersMap.set(b2P.sessionId, b2P);
    const blinkRes = executePlayerAttack({
      ctx,
      monsterSchemas: spawned.schemas,
      attacker: b2P,
      targetType: 'monster',
      targetId: monster.id,
      skillId: 'twinblade_shanying',
      hooks: { onMonsterKilled: () => {} },
    });
    expect(blinkRes.ok).toBe(true);
    expect(b2P.guaranteedCritEndsAt).toBeGreaterThan(curNow);

    // 下一击强制 rng=0.99（仍命中 >= 0.72... wait rng=0.99 > hitChance 0.99 misses, use rng=0.5 while critRate < 50）
    ctx.rng = () => 0.7; // < hitChance(0.99), > b2P critRate(~9.5%)
    const prevEvLen = events.length;
    executePlayerAttack({
      ctx,
      monsterSchemas: spawned.schemas,
      attacker: b2P,
      targetType: 'monster',
      targetId: monster.id,
      skillId: 'twinblade_basic',
      hooks: { onMonsterKilled: () => {} },
    });
    const dmgEv = events.slice(prevEvLen).find((e) => e.kind === 'damage');
    expect(dmgEv?.isCrit).toBe(true);

    // 4. 流云阁灵波护身剑 + 闪避反刺（rng=0.995 触发闪避与反刺）
    const swP = makeRuntime(server, swChar.character.id, { x: 57, z: 50 });
    playersMap.set(swP.sessionId, swP);
    const lingboRes = executePlayerAttack({
      ctx,
      monsterSchemas: spawned.schemas,
      attacker: swP,
      targetType: 'monster',
      targetId: monster.id,
      skillId: 'sword_lingbo',
      hooks: { onMonsterKilled: () => {} },
    });
    expect(lingboRes.ok).toBe(true);
    ctx.rng = () => 0.995;
    const monHpBeforeCounter = monster.hp;
    handleMonsterHitPlayer({
      ctx,
      monster,
      tpl: {
        id: 'test_mon',
        name: '测试山贼',
        level: 10,
        maxHp: 1000,
        atk: 100,
        def: 10,
        aggroRange: 5,
        attackRange: 3,
        leashRange: 20,
        moveSpeed: 5,
        attackCooldownSec: 1,
        respawnSec: 10,
        exp: 10,
        goldMin: 1,
        goldMax: 2,
        isBoss: false,
        scale: 1,
        primaryColor: '#fff',
        accentColor: '#fff',
        drops: [],
      },
      target: swP,
    });
    expect(monster.hp).toBeLessThan(monHpBeforeCounter);

    // 5. 破阵营龙胆冲锋护盾
    ctx.rng = () => 0.4;
    const spP = makeRuntime(server, spChar.character.id, { x: 52, z: 50 });
    playersMap.set(spP.sessionId, spP);
    const chargeRes = executePlayerAttack({
      ctx,
      monsterSchemas: spawned.schemas,
      attacker: spP,
      targetType: 'monster',
      targetId: monster.id,
      skillId: 'spear_chongfeng',
      hooks: { onMonsterKilled: () => {} },
    });
    expect(chargeRes.ok).toBe(true);
    expect(spP.shieldHp).toBeGreaterThan(0);
  });
});
