import fs from 'node:fs';
import path from 'node:path';
import type Database from 'better-sqlite3';

export async function runSqliteBackup(
  sqlite: Database.Database,
  backupDir: string,
  retentionCount = 7,
): Promise<string> {
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const destPath = path.join(backupDir, `inksnow-${stamp}.db`);
  await sqlite.backup(destPath);

  const files = fs
    .readdirSync(backupDir)
    .filter((f) => f.startsWith('inksnow-') && f.endsWith('.db'))
    .sort()
    .reverse();

  for (const oldFile of files.slice(Math.max(1, retentionCount))) {
    try {
      fs.unlinkSync(path.join(backupDir, oldFile));
    } catch {
      // ignore cleanup lock error
    }
  }
  return destPath;
}

export class BackupScheduler {
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly sqlite: Database.Database,
    private readonly databasePath: string,
    private readonly backupDir: string,
    private readonly intervalMs: number,
    private readonly retentionCount = 7,
  ) {}

  start(): void {
    if (this.databasePath === ':memory:' || this.intervalMs <= 0) return;
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.triggerNow();
    }, this.intervalMs);
    this.timer.unref?.();
  }

  async triggerNow(): Promise<string | null> {
    if (this.databasePath === ':memory:' || this.running) return null;
    this.running = true;
    try {
      return await runSqliteBackup(
        this.sqlite,
        this.backupDir,
        this.retentionCount,
      );
    } finally {
      this.running = false;
    }
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
