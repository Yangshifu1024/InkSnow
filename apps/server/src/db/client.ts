import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as schema from './schema.js';

export interface DatabaseContext {
  sqlite: Database.Database;
  db: BetterSQLite3Database<typeof schema>;
}

const INIT_SQL = `
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY NOT NULL,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS characters (
  id TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL UNIQUE,
  sect TEXT NOT NULL,
  faction TEXT NOT NULL,
  job_tier INTEGER NOT NULL,
  level INTEGER NOT NULL,
  exp INTEGER NOT NULL,
  paragon_level INTEGER NOT NULL,
  paragon_exp INTEGER NOT NULL,
  paragon_points INTEGER NOT NULL,
  paragon_json TEXT NOT NULL,
  qigong_points INTEGER NOT NULL,
  qigong_json TEXT NOT NULL,
  gold INTEGER NOT NULL,
  map_id TEXT NOT NULL,
  x REAL NOT NULL,
  z REAL NOT NULL,
  hp INTEGER NOT NULL,
  mp INTEGER NOT NULL,
  rage INTEGER NOT NULL,
  pk_mode INTEGER NOT NULL,
  pk_enabled_at INTEGER NOT NULL,
  cloak_dye TEXT NOT NULL,
  hide_cloak INTEGER NOT NULL DEFAULT 0,
  cosmetic_overrides_json TEXT NOT NULL DEFAULT '{}',
  hotbar_json TEXT NOT NULL DEFAULT '',
  auto_settings_json TEXT NOT NULL DEFAULT '{}',
  gender TEXT NOT NULL DEFAULT 'male',
  active_title TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_characters_account_id ON characters(account_id);

CREATE TABLE IF NOT EXISTS character_items (
  uid TEXT PRIMARY KEY NOT NULL,
  character_id TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL,
  slot_type TEXT NOT NULL,
  equipped_slot TEXT,
  quantity INTEGER NOT NULL,
  rarity TEXT NOT NULL,
  enhance_level INTEGER NOT NULL,
  blessing INTEGER NOT NULL,
  affixes_json TEXT NOT NULL,
  legendary_affix_id TEXT,
  locked_reroll_index INTEGER,
  locked INTEGER NOT NULL DEFAULT 0,
  pool_remaining INTEGER,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_character_items_char_id ON character_items(character_id);

CREATE TABLE IF NOT EXISTS character_quests (
  character_id TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  quest_id TEXT NOT NULL,
  status TEXT NOT NULL,
  progress_json TEXT NOT NULL,
  completed_count INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (character_id, quest_id)
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY NOT NULL,
  character_id TEXT NOT NULL,
  action TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS friendships (
  character_id TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  friend_character_id TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (character_id, friend_character_id)
);

CREATE TABLE IF NOT EXISTS blacklist (
  character_id TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  blocked_character_id TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (character_id, blocked_character_id)
);

CREATE TABLE IF NOT EXISTS guilds (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL UNIQUE,
  faction TEXT NOT NULL,
  notice TEXT NOT NULL,
  leader_id TEXT NOT NULL,
  total_contribution INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS guild_members (
  guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
  character_id TEXT NOT NULL UNIQUE REFERENCES characters(id) ON DELETE CASCADE,
  rank TEXT NOT NULL,
  contribution INTEGER NOT NULL,
  last_checkin_day TEXT NOT NULL,
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (guild_id, character_id)
);

CREATE TABLE IF NOT EXISTS mails (
  id TEXT PRIMARY KEY NOT NULL,
  character_id TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
  sender_name TEXT NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  gold INTEGER NOT NULL,
  items_json TEXT NOT NULL,
  claimed INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_mails_char_id ON mails(character_id, claimed);
`;

function ensureCharacterColumns(sqlite: Database.Database): void {
  const cols = sqlite
    .prepare('PRAGMA table_info(characters)')
    .all() as Array<{ name: string }>;
  const existing = new Set(cols.map((c) => c.name));
  if (!existing.has('gender')) {
    sqlite.exec(`ALTER TABLE characters ADD COLUMN gender TEXT NOT NULL DEFAULT 'male';`);
  }
  if (!existing.has('hide_cloak')) {
    sqlite.exec(`ALTER TABLE characters ADD COLUMN hide_cloak INTEGER NOT NULL DEFAULT 0;`);
  }
  if (!existing.has('cosmetic_overrides_json')) {
    sqlite.exec(
      `ALTER TABLE characters ADD COLUMN cosmetic_overrides_json TEXT NOT NULL DEFAULT '{}';`,
    );
  }
  if (!existing.has('hotbar_json')) {
    sqlite.exec(`ALTER TABLE characters ADD COLUMN hotbar_json TEXT NOT NULL DEFAULT '';`);
  }
  if (!existing.has('auto_settings_json')) {
    sqlite.exec(`ALTER TABLE characters ADD COLUMN auto_settings_json TEXT NOT NULL DEFAULT '{}';`);
  }
}

function ensureCharacterItemColumns(sqlite: Database.Database): void {
  const cols = sqlite
    .prepare('PRAGMA table_info(character_items)')
    .all() as Array<{ name: string }>;
  const existing = new Set(cols.map((c) => c.name));
  if (!existing.has('pool_remaining')) {
    sqlite.exec(`ALTER TABLE character_items ADD COLUMN pool_remaining INTEGER;`);
  }
  if (!existing.has('locked')) {
    sqlite.exec(`ALTER TABLE character_items ADD COLUMN locked INTEGER NOT NULL DEFAULT 0;`);
  }
  sqlite.exec(`DELETE FROM character_items WHERE item_id = 'return_scroll';`);
}

export function createDatabase(databasePath: string): DatabaseContext {
  if (databasePath !== ':memory:') {
    fs.mkdirSync(path.dirname(path.resolve(databasePath)), { recursive: true });
  }

  const sqlite = new Database(databasePath);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('synchronous = NORMAL');
  sqlite.pragma('busy_timeout = 5000');
  sqlite.pragma('foreign_keys = ON');
  sqlite.exec(INIT_SQL);
  ensureCharacterColumns(sqlite);
  ensureCharacterItemColumns(sqlite);

  const db = drizzle(sqlite, { schema });
  return { sqlite, db };
}
