import { createRequire } from 'node:module';

const require = createRequire(new URL('../apps/server/package.json', import.meta.url));
const { Client } = require('colyseus.js');

const TARGET_URL = process.env.TARGET_URL ?? 'http://127.0.0.1:3099';
const WS_URL = TARGET_URL.replace(/^http/, 'ws');
const BOT_COUNT = Number(process.env.BOT_COUNT ?? 100);
const DURATION_MS = Number(process.env.LOAD_DURATION_MS ?? 12_000);

const RUN_TAG = String(Date.now()).slice(-5);

async function registerAndJoin(idx) {
  const username = `bot${RUN_TAG}_${idx}`;
  const charName = `刀${RUN_TAG}_${idx}`;

  const regRes = await fetch(`${TARGET_URL}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password: 'botpassword123' }),
  });
  if (!regRes.ok) {
    throw new Error(`Bot ${idx} register failed: ${regRes.status}`);
  }
  const { token } = await regRes.json();

  const charRes = await fetch(`${TARGET_URL}/api/characters`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ name: charName }),
  });
  if (!charRes.ok) {
    throw new Error(`Bot ${idx} char create failed: ${charRes.status}`);
  }
  const { character } = await charRes.json();

  const mapId = idx < Math.floor(BOT_COUNT * 0.6) ? 'starter_village' : 'taoxi_road';
  const sdk = new Client(WS_URL);
  const room = await sdk.joinOrCreate('zone', {
    token,
    characterId: character.id,
    mapId,
  });

  // 注册空监听器避免 colyseus.js 打印未注册警告
  room.onMessage('player_self', () => {});
  room.onMessage('combat_events', () => {});
  room.onMessage('system_notice', () => {});
  room.onMessage('party_update', () => {});
  room.onMessage('chat_message', () => {});

  return { idx, mapId, room };
}

async function main() {
  console.log(`[load-test] 启动 ${BOT_COUNT} 并发机器人 -> ${TARGET_URL}`);
  const tStart = performance.now();

  const bots = [];
  const BATCH = 20;
  for (let i = 0; i < BOT_COUNT; i += BATCH) {
    const slice = [];
    for (let j = i; j < Math.min(BOT_COUNT, i + BATCH); j++) {
      slice.push(registerAndJoin(j));
    }
    const connected = await Promise.all(slice);
    bots.push(...connected);
  }

  console.log(
    `[load-test] ${bots.length} 个并发连接已全部入场（耗时 ${Math.round(performance.now() - tStart)}ms）`,
  );

  // 持续发送 200ms 移动同步指令
  const timer = setInterval(() => {
    for (let i = 0; i < bots.length; i++) {
      const b = bots[i];
      const angle = (Date.now() * 0.001 + i) % (Math.PI * 2);
      b.room.send('move_input', {
        dx: Math.cos(angle),
        dz: Math.sin(angle),
        yaw: angle,
        seq: i,
      });
    }
  }, 200);

  await new Promise((r) => setTimeout(r, DURATION_MS));
  clearInterval(timer);

  const healthRes = await fetch(`${TARGET_URL}/api/health`);
  const health = await healthRes.json();
  console.log('[load-test] 压测期间健康检查结果:', JSON.stringify(health));

  await Promise.all(bots.map((b) => b.room.leave(true)));

  if (!health.ok || health.playersOnline < BOT_COUNT || (health.avgTickMs ?? 999) >= 25) {
    console.error('[load-test] 验收未达标:', health);
    process.exit(1);
  }
  console.log(
    `[load-test] 验收通过！${health.playersOnline} 在线 / ${health.roomsActive} 活跃房间 / avgTickMs=${health.avgTickMs}ms (< 25ms)`,
  );
}

main().catch((err) => {
  console.error('[load-test] 异常终止:', err);
  process.exit(1);
});
