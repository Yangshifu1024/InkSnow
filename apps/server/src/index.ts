import { createGameServer } from './app.js';

const handle = createGameServer();

async function boot(): Promise<void> {
  const port = await handle.start();
  console.log(
    `[InkSnow] 游戏服务端已启动 -> http://localhost:${port} (SQLite: ${handle.config.databasePath})`,
  );
}

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[InkSnow] 收到 ${signal}，正在保存所有在线角色并优雅关服...`);
  try {
    await handle.stop();
  } finally {
    process.exit(0);
  }
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

void boot();
