import crypto from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import {
  DEFAULT_MAP_ID,
  MAX_CHARACTERS_PER_ACCOUNT,
  WORLD_MAPS,
  type AccountDTO,
  type CharacterSummary,
  type CloakDye,
  type Faction,
  type MapId,
  type SectId,
} from '@inksnow/shared';
import type { DatabaseContext } from './client.js';
import {
  accounts,
  auditLogs,
  characterItems,
  characters,
  type AccountRow,
  type CharacterRow,
} from './schema.js';

export function toAccountDTO(row: AccountRow): AccountDTO {
  return {
    id: row.id,
    username: row.username,
    createdAt: row.createdAt,
  };
}

export function toCharacterSummary(row: CharacterRow): CharacterSummary {
  return {
    id: row.id,
    accountId: row.accountId,
    name: row.name,
    sect: row.sect as SectId,
    faction: row.faction as Faction,
    jobTier: row.jobTier,
    level: row.level,
    paragonLevel: row.paragonLevel,
    cloakDye: row.cloakDye as CloakDye,
    mapId: row.mapId as MapId,
    activeTitle: row.activeTitle,
    updatedAt: row.updatedAt,
  };
}

export class GameRepository {
  private readonly ctx: DatabaseContext;

  constructor(ctx: DatabaseContext) {
    this.ctx = ctx;
  }

  findAccountByUsername(username: string): AccountRow | undefined {
    return this.ctx.db
      .select()
      .from(accounts)
      .where(eq(accounts.username, username))
      .get();
  }

  findAccountById(id: string): AccountRow | undefined {
    return this.ctx.db
      .select()
      .from(accounts)
      .where(eq(accounts.id, id))
      .get();
  }

  createAccount(
    username: string,
    passwordHash: string,
    salt: string,
  ): AccountRow {
    const row: AccountRow = {
      id: crypto.randomUUID(),
      username,
      passwordHash,
      salt,
      createdAt: Date.now(),
    };
    this.ctx.db.insert(accounts).values(row).run();
    return row;
  }

  listCharactersByAccount(accountId: string): CharacterSummary[] {
    const rows = this.ctx.db
      .select()
      .from(characters)
      .where(eq(characters.accountId, accountId))
      .orderBy(desc(characters.updatedAt))
      .all();
    return rows.map(toCharacterSummary);
  }

  findCharacterById(id: string): CharacterRow | undefined {
    return this.ctx.db
      .select()
      .from(characters)
      .where(eq(characters.id, id))
      .get();
  }

  findCharacterByName(name: string): CharacterRow | undefined {
    return this.ctx.db
      .select()
      .from(characters)
      .where(eq(characters.name, name))
      .get();
  }

  createCharacter(accountId: string, name: string): CharacterSummary {
    const existing = this.listCharactersByAccount(accountId);
    if (existing.length >= MAX_CHARACTERS_PER_ACCOUNT) {
      throw new Error(`每账号最多创建 ${MAX_CHARACTERS_PER_ACCOUNT} 个角色`);
    }
    if (this.findCharacterByName(name)) {
      throw new Error('角色名已被占用，请更换名称');
    }

    const now = Date.now();
    const spawn = WORLD_MAPS[DEFAULT_MAP_ID].spawnPoint;
    const charRow: CharacterRow = {
      id: crypto.randomUUID(),
      accountId,
      name,
      sect: 'blade',
      faction: 'none',
      jobTier: 0,
      level: 1,
      exp: 0,
      paragonLevel: 0,
      paragonExp: 0,
      paragonPoints: 0,
      paragonJson: JSON.stringify({ vitality: 0, might: 0, fortune: 0 }),
      qigongPoints: 1,
      qigongJson: JSON.stringify({}),
      gold: 0,
      mapId: DEFAULT_MAP_ID,
      x: spawn.x,
      z: spawn.z,
      hp: 130,
      mp: 80,
      rage: 0,
      pkMode: 0,
      pkEnabledAt: 0,
      cloakDye: 'default',
      activeTitle: '初入青墨',
      updatedAt: now,
    };

    const starterItems = [
      {
        uid: crypto.randomUUID(),
        characterId: charRow.id,
        itemId: 'wood_blade',
        slotType: 'weapon',
        equippedSlot: 'weapon',
        quantity: 1,
        rarity: 'common',
        enhanceLevel: 0,
        blessing: 0,
        affixesJson: '[]',
        legendaryAffixId: null,
        lockedRerollIndex: null,
        createdAt: now,
      },
      {
        uid: crypto.randomUUID(),
        characterId: charRow.id,
        itemId: 'cloth_robe',
        slotType: 'armor',
        equippedSlot: 'armor',
        quantity: 1,
        rarity: 'common',
        enhanceLevel: 0,
        blessing: 0,
        affixesJson: '[]',
        legendaryAffixId: null,
        lockedRerollIndex: null,
        createdAt: now,
      },
    ];

    const tx = this.ctx.sqlite.transaction(() => {
      this.ctx.db.insert(characters).values(charRow).run();
      this.ctx.db.insert(characterItems).values(starterItems).run();
    });
    tx();

    return toCharacterSummary(charRow);
  }

  deleteCharacter(accountId: string, characterId: string): boolean {
    const res = this.ctx.db
      .delete(characters)
      .where(
        and(
          eq(characters.id, characterId),
          eq(characters.accountId, accountId),
        ),
      )
      .run();
    return res.changes > 0;
  }

  saveCharacterRuntimeState(
    characterId: string,
    patch: {
      mapId?: MapId;
      x?: number;
      z?: number;
      hp?: number;
      mp?: number;
      rage?: number;
    },
  ): void {
    this.ctx.db
      .update(characters)
      .set({
        ...patch,
        updatedAt: Date.now(),
      })
      .where(eq(characters.id, characterId))
      .run();
  }

  writeAuditLog(
    characterId: string,
    action: string,
    payload: Record<string, unknown>,
  ): void {
    this.ctx.db
      .insert(auditLogs)
      .values({
        id: crypto.randomUUID(),
        characterId,
        action,
        payloadJson: JSON.stringify(payload),
        createdAt: Date.now(),
      })
      .run();
  }
}
