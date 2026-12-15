import { createRequire } from 'node:module';

const require = createRequire(new URL('../apps/server/package.json', import.meta.url));
const { Client } = require('colyseus.js');

const TARGET_URL = process.env.TARGET_URL ?? 'http://127.0.0.1:3099';
const WS_URL = TARGET_URL.replace(/^http/, 'ws');
const BOT_COUNT = Number(process.env.BOT_COUNT ?? 100);
const DURATION_MS = Number(process.env.LOAD_DURATION_MS ?? 8_000);
const RUN_TAG = String(Date.now()).slice(-5);

const SECTS = ['blade', 'sword', 'spear', 'medic', 'bow', 'twinblade'];
const BASIC_SKILL_BY_SECT = {
  blade: 'blade_putong_zhanji',
  sword: 'sword_basic',
  spear: 'spear_basic',
  medic: 'medic_basic',
  bow: 'bow_basic',
  twinblade: 'twinblade_basic',
};

async function spawnBot(idx) {
  const username = `bot${RUN_TAG}_${idx}`;
  const charName = `侠${RUN_TAG}_${idx}`;
  const sect = SECTS[idx % SECTS.length];

  const regRes = await fetch(`${TARGET_URL}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password: 'botpassword123' }),
  });
  if (!regRes.ok) {
    throw new Error(`Bot ${idx} register failed: HTTP ${regRes.status}`);
  }
  const { token } = await regRes.json();

  const charRes = await fetch(`${TARGET_URL}/api/characters`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ name: charName, sect }),
  });
  if (!charRes.ok) {
    throw new Error(`Bot ${idx} char create failed: HTTP ${charRes.status}`);
  }
  const { character } = await charRes.json();

  const mapPool = ['starter_village', 'starter_village', 'taoxi_road', 'cuisong_forest'];
  const mapId = mapPool[idx % mapPool.length];
  const sdk = new Client(WS_URL);
  const room = await sdk.joinOrCreate('zone', {
    token,
    characterId: character.id,
    mapId,
  });

  room.onMessage('player_self', () => {});
  room.onMessage('combat_events', () => {});
  room.onMessage('system_notice', () => {});
  room.onMessage('party_update', () => {});
  room.onMessage('chat_message', () => {});
  room.onMessage('social_state', () => {});
  room.onMessage('guild_state', () => {});
  room.onMessage('guild_list_data', () => {});
  room.onMessage('titles_data', () => {});
  room.onMessage('mail_list_data', () => {});

  return { idx, sect, mapId, room };
}

async function main() {
  console.log(`[load-test-bots] 启动 ${BOT_COUNT} 并发多门派机器人 -> ${TARGET_URL}`);
  const tStart = performance.now();

  const bots = [];
  const BATCH = 20;
  for (let i = 0; i < BOT_COUNT; i += BATCH) {
    const slice = [];
    for (let j = i; j < Math.min(BOT_COUNT, i + BATCH); j++) {
      slice.push(spawnBot(j));
    }
    bots.push(...(await Promise.all(slice)));
  }

  console.log(
    `[load-test-bots] ${bots.length} 名多门派机器人已全部入场（耗时 ${Math.round(performance.now() - tStart)}ms）`,
  );

  let step = 0;
  const timer = setInterval(() => {
    step += 1;
    for (let i = 0; i < bots.length; i++) {
      const b = bots[i];
      const angle = (Date.now() * 0.001 + i) % (Math.PI * 2);
      b.room.send('move_input', {
        dx: Math.cos(angle),
        dz: Math.sin(angle),
        yaw: angle,
        seq: step,
      });
      if (step % 5 === 0) {
        const mIds = Array.from(b.room.state?.monsters?.keys?.() ?? []);
        if (mIds.length > 0) {
          b.room.send('attack', {
            targetType: 'monster',
            targetId: mIds[i % mIds.length],
            skillId: BASIC_SKILL_BY_SECT[b.sect],
          });
        }
      }
      if (step % 15 === 0) {
        b.room.send('pickup_loot', {});
      }
    }
  }, 200);

  await new Promise((r) => setTimeout(r, DURATION_MS));
  clearInterval(timer);

  const healthRes = await fetch(`${TARGET_URL}/api/health`);
  const health = await healthRes.json();
  console.log('[load-test-bots] 健康与性能采样:', JSON.stringify(health));

  await Promise.all(bots.map((b) => b.room.leave(true)));

  const avgMs = health.avgTickMs ?? 999;
  const p99Ms = health.p99TickMs ?? avgMs;
  if (!health.ok || health.playersOnline < BOT_COUNT || avgMs >= 25 || p99Ms >= 45) {
    console.error('[load-test-bots] 压测未达标 (< 25ms avg, < 45ms p99):', health);
    process.exit(1);
  }
  console.log(
    `[load-test-bots] 压测通过！${health.playersOnline} 在线 / ${health.roomsActive} 活跃房间 / avg=${avgMs}ms (<25ms) / p99=${p99Ms}ms (<45ms)`,
  );
}

main().catch((err) => {
  console.error('[load-test-bots] 异常:', err);
  process.exit(1);
});
