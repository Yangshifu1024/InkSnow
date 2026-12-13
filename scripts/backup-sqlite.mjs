import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../apps/server/package.json', import.meta.url));
const Database = require('better-sqlite3');

const dbPath = path.resolve(process.env.DATABASE_PATH ?? './apps/server/data/inksnow.db');
const backupDir = path.resolve(process.env.BACKUP_DIR ?? './backups');
const keepDays = Number(process.env.BACKUP_KEEP_DAYS ?? 7);

if (!fs.existsSync(dbPath)) {
  console.error(`[backup] 未找到数据库文件: ${dbPath}`);
  process.exit(1);
}

fs.mkdirSync(backupDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const outFile = path.join(backupDir, `inksnow-${stamp}.db`);

const db = new Database(dbPath, { readonly: true });
try {
  await db.backup(outFile);
  console.log(`[backup] WAL 在线快照备份成功: ${outFile}`);
} finally {
  db.close();
}

// 清理超过保留天数的旧备份
const cutoffMs = Date.now() - keepDays * 24 * 60 * 60 * 1000;
for (const entry of fs.readdirSync(backupDir)) {
  if (!entry.startsWith('inksnow-') || !entry.endsWith('.db')) continue;
  const full = path.join(backupDir, entry);
  const stat = fs.statSync(full);
  if (stat.mtimeMs < cutoffMs) {
    fs.unlinkSync(full);
    console.log(`[backup] 已清理过期备份: ${entry}`);
  }
}
