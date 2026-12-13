import { integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const accounts = sqliteTable('accounts', {
  id: text('id').primaryKey(),
  username: text('username').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  salt: text('salt').notNull(),
  createdAt: integer('created_at').notNull(),
});

export const characters = sqliteTable('characters', {
  id: text('id').primaryKey(),
  accountId: text('account_id')
    .notNull()
    .references(() => accounts.id, { onDelete: 'cascade' }),
  name: text('name').notNull().unique(),
  sect: text('sect').notNull(),
  faction: text('faction').notNull(),
  jobTier: integer('job_tier').notNull(),
  level: integer('level').notNull(),
  exp: integer('exp').notNull(),
  paragonLevel: integer('paragon_level').notNull(),
  paragonExp: integer('paragon_exp').notNull(),
  paragonPoints: integer('paragon_points').notNull(),
  paragonJson: text('paragon_json').notNull(),
  qigongPoints: integer('qigong_points').notNull(),
  qigongJson: text('qigong_json').notNull(),
  gold: integer('gold').notNull(),
  mapId: text('map_id').notNull(),
  x: real('x').notNull(),
  z: real('z').notNull(),
  hp: integer('hp').notNull(),
  mp: integer('mp').notNull(),
  rage: integer('rage').notNull(),
  pkMode: integer('pk_mode').notNull(),
  pkEnabledAt: integer('pk_enabled_at').notNull(),
  cloakDye: text('cloak_dye').notNull(),
  activeTitle: text('active_title').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export const characterItems = sqliteTable('character_items', {
  uid: text('uid').primaryKey(),
  characterId: text('character_id')
    .notNull()
    .references(() => characters.id, { onDelete: 'cascade' }),
  itemId: text('item_id').notNull(),
  slotType: text('slot_type').notNull(),
  equippedSlot: text('equipped_slot'),
  quantity: integer('quantity').notNull(),
  rarity: text('rarity').notNull(),
  enhanceLevel: integer('enhance_level').notNull(),
  blessing: integer('blessing').notNull(),
  affixesJson: text('affixes_json').notNull(),
  legendaryAffixId: text('legendary_affix_id'),
  lockedRerollIndex: integer('locked_reroll_index'),
  createdAt: integer('created_at').notNull(),
});

export const characterQuests = sqliteTable('character_quests', {
  characterId: text('character_id')
    .notNull()
    .references(() => characters.id, { onDelete: 'cascade' }),
  questId: text('quest_id').notNull(),
  status: text('status').notNull(),
  progressJson: text('progress_json').notNull(),
  completedCount: integer('completed_count').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export const auditLogs = sqliteTable('audit_logs', {
  id: text('id').primaryKey(),
  characterId: text('character_id').notNull(),
  action: text('action').notNull(),
  payloadJson: text('payload_json').notNull(),
  createdAt: integer('created_at').notNull(),
});

export type AccountRow = typeof accounts.$inferSelect;
export type CharacterRow = typeof characters.$inferSelect;
export type CharacterItemRow = typeof characterItems.$inferSelect;
