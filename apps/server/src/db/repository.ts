import crypto from 'node:crypto';
import { and, desc, eq, inArray, isNotNull } from 'drizzle-orm';
import {
  DEFAULT_MAP_ID,
  LEGACY_REMOVED_BLADE_IDS,
  MAX_CHARACTERS_PER_ACCOUNT,
  SECT_CONFIGS,
  WORLD_MAPS,
  createDefaultParagon,
  createDefaultAutoSettings,
  createDefaultQigongForSect,
  createDefaultHotbar,
  type AccountDTO,
  type Affix,
  type CharacterSummary,
  type CloakDye,
  type EquipmentSlot,
  type Faction,
  type Gender,
  type HotbarConfig,
  type ItemCategory,
  type ItemInstance,
  type ItemRarity,
  type LegendaryAffixId,
  type MapId,
  type ParagonAllocation,
  type QuestProgressDTO,
  type SectId,
} from '@inksnow/shared';
import type { DatabaseContext } from './client.js';
import {
  accounts,
  auditLogs,
  characterItems,
  characterQuests,
  characters,
  type AccountRow,
  type CharacterItemRow,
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
    gender: (row.gender === 'female' ? 'female' : 'male') as Gender,
    faction: row.faction as Faction,
    jobTier: row.jobTier,
    level: row.level,
    paragonLevel: row.paragonLevel,
    cloakDye: row.cloakDye as CloakDye,
    hideCloak: row.hideCloak === 1,
    mapId: row.mapId as MapId,
    activeTitle: row.activeTitle,
    updatedAt: row.updatedAt,
  };
}

export function normalizeLegacyItemId(itemId: string): string {
  return LEGACY_REMOVED_BLADE_IDS.has(itemId) ? 'wood_blade' : itemId;
}

export function rowToItemInstance(row: CharacterItemRow): ItemInstance {
  let affixes: Affix[] = [];
  try {
    affixes = JSON.parse(row.affixesJson) as Affix[];
  } catch {
    affixes = [];
  }
  return {
    uid: row.uid,
    itemId: normalizeLegacyItemId(row.itemId),
    slotType: row.slotType as ItemCategory,
    equippedSlot: (row.equippedSlot as EquipmentSlot | null) ?? null,
    quantity: row.quantity,
    rarity: row.rarity as ItemRarity,
    enhanceLevel: row.enhanceLevel,
    blessing: row.blessing,
    affixes,
    legendaryAffixId: (row.legendaryAffixId as LegendaryAffixId | null) ?? null,
    lockedRerollIndex: row.lockedRerollIndex ?? null,
    ...(row.locked === 1 ? { locked: true } : {}),
    ...(row.poolRemaining !== null && row.poolRemaining !== undefined
      ? { poolRemaining: row.poolRemaining }
      : {}),
  };
}

export interface FullCharacterRecord {
  row: CharacterRow;
  paragon: ParagonAllocation;
  qigong: Record<string, number>;
  items: ItemInstance[];
  quests: QuestProgressDTO[];
}

export class GameRepository {
  private readonly ctx: DatabaseContext;

  constructor(ctx: DatabaseContext) {
    this.ctx = ctx;
  }

  get sqlite(): DatabaseContext['sqlite'] {
    return this.ctx.sqlite;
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
    if (rows.length === 0) return [];

    const charIds = rows.map((r) => r.id);
    const equippedRows = this.ctx.db
      .select()
      .from(characterItems)
      .where(
        and(
          inArray(characterItems.characterId, charIds),
          isNotNull(characterItems.equippedSlot),
        ),
      )
      .all();

    const equipByChar = new Map<
      string,
      { weaponItemId?: string; weaponEnhance?: number; cloakId?: string }
    >();
    for (const item of equippedRows) {
      const cur = equipByChar.get(item.characterId) ?? {};
      if (item.equippedSlot === 'weapon') {
        cur.weaponItemId = normalizeLegacyItemId(item.itemId);
        cur.weaponEnhance = item.enhanceLevel;
      } else if (item.equippedSlot === 'cloak') {
        cur.cloakId = item.itemId;
      }
      equipByChar.set(item.characterId, cur);
    }

    return rows.map((row) => ({
      ...toCharacterSummary(row),
      ...equipByChar.get(row.id),
    }));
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

  loadFullCharacter(characterId: string): FullCharacterRecord | undefined {
    const row = this.findCharacterById(characterId);
    if (!row) return undefined;

    let paragon = createDefaultParagon();
    try {
      paragon = { ...paragon, ...(JSON.parse(row.paragonJson) as ParagonAllocation) };
    } catch {
      // ignore malformed json
    }

    const sect = (row.sect as SectId) || 'blade';
    let qigong = createDefaultQigongForSect(sect);
    try {
      qigong = { ...qigong, ...(JSON.parse(row.qigongJson) as Record<string, number>) };
    } catch {
      // ignore malformed json
    }

    const itemRows = this.ctx.db
      .select()
      .from(characterItems)
      .where(eq(characterItems.characterId, characterId))
      .all();
    const items = itemRows.map(rowToItemInstance);

    const questRows = this.ctx.db
      .select()
      .from(characterQuests)
      .where(eq(characterQuests.characterId, characterId))
      .all();
    const quests: QuestProgressDTO[] = questRows.map((qr) => {
      let counts: number[] = [];
      try {
        counts = JSON.parse(qr.progressJson) as number[];
      } catch {
        counts = [];
      }
      return {
        questId: qr.questId,
        status: qr.status === 'completed' ? 'completed' : 'active',
        counts,
        completedCount: qr.completedCount,
      };
    });

    return { row, paragon, qigong, items, quests };
  }

  createCharacter(
    accountId: string,
    name: string,
    sect: SectId = 'blade',
    gender: Gender = 'male',
  ): CharacterSummary {
    const existing = this.listCharactersByAccount(accountId);
    if (existing.length >= MAX_CHARACTERS_PER_ACCOUNT) {
      throw new Error(`每账号最多创建 ${MAX_CHARACTERS_PER_ACCOUNT} 个角色`);
    }
    if (this.findCharacterByName(name)) {
      throw new Error('角色名已被占用，请更换名称');
    }

    const cfg = SECT_CONFIGS[sect] ?? SECT_CONFIGS.blade;
    const safeGender: Gender = gender === 'female' ? 'female' : 'male';
    const now = Date.now();
    const spawn = WORLD_MAPS[DEFAULT_MAP_ID].spawnPoint;
    const charRow: CharacterRow = {
      id: crypto.randomUUID(),
      accountId,
      name,
      sect: cfg.id,
      gender: safeGender,
      faction: 'none',
      jobTier: 0,
      level: 1,
      exp: 0,
      paragonLevel: 0,
      paragonExp: 0,
      paragonPoints: 0,
      paragonJson: JSON.stringify(createDefaultParagon()),
      qigongPoints: 1,
      qigongJson: JSON.stringify(createDefaultQigongForSect(cfg.id)),
      gold: 50,
      mapId: DEFAULT_MAP_ID,
      x: spawn.x,
      z: spawn.z,
      hp: cfg.baseHp,
      mp: cfg.baseMp,
      rage: 0,
      pkMode: 0,
      pkEnabledAt: 0,
      cloakDye: 'default',
      hideCloak: 0,
      cosmeticOverridesJson: '{}',
      hotbarJson: JSON.stringify(createDefaultHotbar(cfg.id, 1, 0)),
      autoSettingsJson: JSON.stringify(createDefaultAutoSettings()),
      activeTitle: '初入青墨',
      updatedAt: now,
    };

    const starterItems = [
      {
        uid: crypto.randomUUID(),
        characterId: charRow.id,
        itemId: cfg.starterWeaponId,
        slotType: 'weapon',
        equippedSlot: 'weapon',
        quantity: 1,
        rarity: 'common',
        enhanceLevel: 0,
        blessing: 0,
        affixesJson: '[]',
        legendaryAffixId: null,
        lockedRerollIndex: null,
        locked: 0,
        createdAt: now,
      },
      {
        uid: crypto.randomUUID(),
        characterId: charRow.id,
        itemId: cfg.starterArmorId,
        slotType: 'armor',
        equippedSlot: 'armor',
        quantity: 1,
        rarity: 'common',
        enhanceLevel: 0,
        blessing: 0,
        affixesJson: '[]',
        legendaryAffixId: null,
        lockedRerollIndex: null,
        locked: 0,
        createdAt: now,
      },
      {
        uid: crypto.randomUUID(),
        characterId: charRow.id,
        itemId: 'hp_potion_small',
        slotType: 'consumable',
        equippedSlot: null,
        quantity: 5,
        rarity: 'common',
        enhanceLevel: 0,
        blessing: 0,
        affixesJson: '[]',
        legendaryAffixId: null,
        lockedRerollIndex: null,
        locked: 0,
        createdAt: now,
      },
      {
        uid: crypto.randomUUID(),
        characterId: charRow.id,
        itemId: 'mp_potion_small',
        slotType: 'consumable',
        equippedSlot: null,
        quantity: 5,
        rarity: 'common',
        enhanceLevel: 0,
        blessing: 0,
        affixesJson: '[]',
        legendaryAffixId: null,
        lockedRerollIndex: null,
        locked: 0,
        createdAt: now,
      },
    ];

    const tx = this.ctx.sqlite.transaction(() => {
      this.ctx.db.insert(characters).values(charRow).run();
      this.ctx.db.insert(characterItems).values(starterItems).run();
    });
    tx();

    return {
      ...toCharacterSummary(charRow),
      weaponItemId: cfg.starterWeaponId,
      weaponEnhance: 0,
    };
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

  saveCharacterHotbar(characterId: string, hotbar: HotbarConfig): void {
    this.ctx.db
      .update(characters)
      .set({
        hotbarJson: JSON.stringify(hotbar),
        updatedAt: Date.now(),
      })
      .where(eq(characters.id, characterId))
      .run();
  }

  private writeFullCharacterInTx(
    params: {
      characterId: string;
      characterPatch: Partial<Omit<CharacterRow, 'id' | 'accountId' | 'name' | 'sect'>>;
      items: ItemInstance[];
      quests: QuestProgressDTO[];
    },
    now: number,
  ): void {
    this.ctx.db
      .update(characters)
      .set({
        ...params.characterPatch,
        updatedAt: now,
      })
      .where(eq(characters.id, params.characterId))
      .run();

    this.ctx.db
      .delete(characterItems)
      .where(eq(characterItems.characterId, params.characterId))
      .run();

    if (params.items.length > 0) {
      this.ctx.db
        .insert(characterItems)
        .values(
          params.items.map((item) => ({
            uid: item.uid,
            characterId: params.characterId,
            itemId: item.itemId,
            slotType: item.slotType,
            equippedSlot: item.equippedSlot,
            quantity: item.quantity,
            rarity: item.rarity,
            enhanceLevel: item.enhanceLevel,
            blessing: item.blessing,
            affixesJson: JSON.stringify(item.affixes ?? []),
            legendaryAffixId: item.legendaryAffixId,
            lockedRerollIndex: item.lockedRerollIndex,
            locked: item.locked ? 1 : 0,
            poolRemaining: item.poolRemaining ?? null,
            createdAt: now,
          })),
        )
        .run();
    }

    this.ctx.db
      .delete(characterQuests)
      .where(eq(characterQuests.characterId, params.characterId))
      .run();

    if (params.quests.length > 0) {
      this.ctx.db
        .insert(characterQuests)
        .values(
          params.quests.map((q) => ({
            characterId: params.characterId,
            questId: q.questId,
            status: q.status,
            progressJson: JSON.stringify(q.counts),
            completedCount: q.completedCount,
            updatedAt: now,
          })),
        )
        .run();
    }
  }

  saveFullCharacterTransaction(params: {
    characterId: string;
    characterPatch: Partial<Omit<CharacterRow, 'id' | 'accountId' | 'name' | 'sect'>>;
    items: ItemInstance[];
    quests: QuestProgressDTO[];
  }): void {
    const now = Date.now();
    const tx = this.ctx.sqlite.transaction(() => {
      this.writeFullCharacterInTx(params, now);
    });
    tx();
  }

  executeStallPurchaseTransaction(params: {
    buyer: {
      characterId: string;
      characterPatch: Partial<Omit<CharacterRow, 'id' | 'accountId' | 'name' | 'sect'>>;
      items: ItemInstance[];
      quests: QuestProgressDTO[];
    };
    seller: {
      characterId: string;
      characterPatch: Partial<Omit<CharacterRow, 'id' | 'accountId' | 'name' | 'sect'>>;
      items: ItemInstance[];
      quests: QuestProgressDTO[];
    };
    audit: {
      buyerId: string;
      sellerId: string;
      itemId: string;
      itemUid: string;
      quantity: number;
      price: number;
      tax: number;
      sellerNet: number;
    };
  }): void {
    const now = Date.now();
    const tx = this.ctx.sqlite.transaction(() => {
      // 先落盘卖家（已移除售出物品），再落盘买家（写入购得物品），避免 character_items.uid 主键冲突
      this.writeFullCharacterInTx(params.seller, now);
      this.writeFullCharacterInTx(params.buyer, now);
      this.ctx.db
        .insert(auditLogs)
        .values({
          id: crypto.randomUUID(),
          characterId: params.audit.buyerId,
          action: 'stall_trade',
          payloadJson: JSON.stringify(params.audit),
          createdAt: now,
        })
        .run();
    });
    tx();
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
