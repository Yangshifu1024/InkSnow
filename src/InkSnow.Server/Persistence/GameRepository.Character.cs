using System.Data;
using System.Text.Json;
using Dapper;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Formulas;

namespace InkSnow.Server.Persistence;

public sealed partial class GameRepository
{
    public AccountRow? FindAccountByUsername(string username) => WithConn(conn =>
        conn.QueryFirstOrDefault<AccountRow>("SELECT * FROM accounts WHERE username = @username", new { username }));

    public AccountRow CreateAccount(string username, string passwordHash, string salt)
    {
        var row = new AccountRow
        {
            Id = Guid.NewGuid().ToString(),
            Username = username,
            PasswordHash = passwordHash,
            Salt = salt,
            CreatedAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
        };
        WithConn(conn => conn.Execute(
            "INSERT INTO accounts (id, username, password_hash, salt, created_at) VALUES (@Id, @Username, @PasswordHash, @Salt, @CreatedAt)",
            row));
        return row;
    }

    public List<CharacterSummary> ListCharactersByAccount(string accountId) => WithConn(conn =>
    {
        var rows = conn.Query<CharacterRow>(
            "SELECT * FROM characters WHERE account_id = @accountId ORDER BY updated_at DESC",
            new { accountId }).ToList();
        if (rows.Count == 0) return [];
        var ids = rows.Select(r => r.Id).ToArray();
        var equipped = conn.Query<CharacterItemRow>(
            "SELECT * FROM character_items WHERE character_id IN @ids AND equipped_slot IS NOT NULL",
            new { ids }).ToList();
        var byChar = equipped.GroupBy(e => e.CharacterId).ToDictionary(g => g.Key, g => g.ToList());
        return rows.Select(r =>
        {
            var items = byChar.GetValueOrDefault(r.Id) ?? [];
            var wp = items.FirstOrDefault(i => i.EquippedSlot == "weapon");
            var clk = items.FirstOrDefault(i => i.EquippedSlot == "cloak");
            return new CharacterSummary
            {
                Id = r.Id,
                Name = r.Name,
                Sect = r.Sect,
                Gender = r.Gender == "female" ? "female" : "male",
                Faction = r.Faction,
                JobTier = r.JobTier,
                Level = r.Level,
                ParagonLevel = r.ParagonLevel,
                MapId = r.MapId,
                CloakDye = r.CloakDye,
                HideCloak = r.HideCloak == 1,
                ActiveTitle = r.ActiveTitle,
                WeaponItemId = wp?.ItemId,
                WeaponEnhance = wp?.EnhanceLevel ?? 0,
                CloakId = clk?.ItemId,
                UpdatedAt = r.UpdatedAt,
            };
        }).ToList();
    });

    public CharacterSummary CreateCharacter(string accountId, string name, string sect, string gender)
    {
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var cat = GameDataCatalog.Shared;
        var sectCfg = cat.Sects.GetValueOrDefault(sect) ?? cat.Sects["blade"];
        var defaultMap = cat.Maps[GameConstants.DefaultMapId];
        var qigong = GameFormulas.CreateDefaultQigongForSect(sect);
        var paragon = GameFormulas.CreateDefaultParagon();
        var hotbar = GameFormulas.CreateDefaultHotbar(sect, 1, 0);
        var autoCfg = new AutoSettings();
        var starterWeapon = new ItemInstance
        {
            Uid = Guid.NewGuid().ToString(),
            ItemId = sectCfg.StarterWeaponId,
            SlotType = ItemCategory.Weapon,
            EquippedSlot = ItemCategory.Weapon,
            Quantity = 1,
            Rarity = ItemRarity.Common,
        };
        var starterArmor = new ItemInstance
        {
            Uid = Guid.NewGuid().ToString(),
            ItemId = sectCfg.StarterArmorId,
            SlotType = ItemCategory.Armor,
            EquippedSlot = ItemCategory.Armor,
            Quantity = 1,
            Rarity = ItemRarity.Common,
        };
        var stats = GameFormulas.ComputeDerivedStats(sect, 1, 0, qigong, paragon, [starterWeapon, starterArmor]);
        var charId = Guid.NewGuid().ToString();
        var row = new CharacterRow
        {
            Id = charId,
            AccountId = accountId,
            Name = name,
            Sect = sect,
            Faction = "none",
            JobTier = 0,
            Level = 1,
            Exp = 0,
            ParagonLevel = 0,
            ParagonExp = 0,
            ParagonPoints = 0,
            ParagonJson = JsonSerializer.Serialize(paragon, JsonOpts),
            QigongPoints = 1,
            QigongJson = JsonSerializer.Serialize(qigong, JsonOpts),
            Gold = GameConstants.StarterGold,
            MapId = defaultMap.Id,
            X = defaultMap.SpawnPoint.X,
            Z = defaultMap.SpawnPoint.Z,
            Hp = stats.MaxHp,
            Mp = stats.MaxMp,
            Rage = 0,
            PkMode = 0,
            PkEnabledAt = 0,
            CloakDye = "default",
            HideCloak = 0,
            CosmeticOverridesJson = "{}",
            HotbarJson = JsonSerializer.Serialize(hotbar, JsonOpts),
            AutoSettingsJson = JsonSerializer.Serialize(autoCfg, JsonOpts),
            Gender = gender == "female" ? "female" : "male",
            ActiveTitle = "",
            UpdatedAt = now,
        };

        RunInTransaction((conn, tx) =>
        {
            var count = conn.ExecuteScalar<int>("SELECT COUNT(1) FROM characters WHERE account_id = @accountId", new { accountId }, tx);
            if (count >= GameConstants.MaxCharactersPerAccount)
                throw new InvalidOperationException($"每个账号最多创建 {GameConstants.MaxCharactersPerAccount} 名角色");
            var nameTaken = conn.ExecuteScalar<int>("SELECT COUNT(1) FROM characters WHERE name = @name", new { name }, tx);
            if (nameTaken > 0)
                throw new InvalidOperationException("该侠客名号已被占用");

            conn.Execute("""
                INSERT INTO characters (id, account_id, name, sect, faction, job_tier, level, exp, paragon_level, paragon_exp, paragon_points, paragon_json,
                    qigong_points, qigong_json, gold, map_id, x, z, hp, mp, rage, pk_mode, pk_enabled_at, cloak_dye, hide_cloak,
                    cosmetic_overrides_json, hotbar_json, auto_settings_json, gender, active_title, updated_at)
                VALUES (@Id, @AccountId, @Name, @Sect, @Faction, @JobTier, @Level, @Exp, @ParagonLevel, @ParagonExp, @ParagonPoints, @ParagonJson,
                    @QigongPoints, @QigongJson, @Gold, @MapId, @X, @Z, @Hp, @Mp, @Rage, @PkMode, @PkEnabledAt, @CloakDye, @HideCloak,
                    @CosmeticOverridesJson, @HotbarJson, @AutoSettingsJson, @Gender, @ActiveTitle, @UpdatedAt)
                """, row, tx);

            foreach (var it in new[] { starterWeapon, starterArmor })
            {
                InsertItem(conn, tx, charId, it, now);
            }
            // Starter healing/mana potions + 2 enhance stones
            InsertItem(conn, tx, charId, new ItemInstance { Uid = Guid.NewGuid().ToString(), ItemId = ItemIds.HpPotionSmall, SlotType = ItemCategory.Consumable, Quantity = 10, Rarity = ItemRarity.Common }, now);
            InsertItem(conn, tx, charId, new ItemInstance { Uid = Guid.NewGuid().ToString(), ItemId = ItemIds.MpPotionSmall, SlotType = ItemCategory.Consumable, Quantity = 10, Rarity = ItemRarity.Common }, now);
            InsertItem(conn, tx, charId, new ItemInstance { Uid = Guid.NewGuid().ToString(), ItemId = ItemIds.EnhanceStone, SlotType = ItemCategory.Material, Quantity = 2, Rarity = ItemRarity.Uncommon }, now);
        });

        return new CharacterSummary
        {
            Id = row.Id,
            Name = row.Name,
            Sect = row.Sect,
            Gender = row.Gender,
            Faction = row.Faction,
            JobTier = row.JobTier,
            Level = row.Level,
            ParagonLevel = row.ParagonLevel,
            MapId = row.MapId,
            CloakDye = row.CloakDye,
            HideCloak = false,
            ActiveTitle = row.ActiveTitle,
            WeaponItemId = starterWeapon.ItemId,
            WeaponEnhance = 0,
            UpdatedAt = now,
        };
    }

    public bool DeleteCharacter(string accountId, string characterId) => WithConn(conn =>
        conn.Execute("DELETE FROM characters WHERE id = @characterId AND account_id = @accountId", new { characterId, accountId }) > 0);

    public FullCharacterRecord? LoadCharacterForAccount(string accountId, string characterId) => WithConn(conn =>
    {
        var row = conn.QueryFirstOrDefault<CharacterRow>(
            "SELECT * FROM characters WHERE id = @characterId AND account_id = @accountId",
            new { characterId, accountId });
        return row is null ? null : LoadFull(conn, row);
    });

    public FullCharacterRecord? LoadCharacterById(string characterId) => WithConn(conn =>
    {
        var row = conn.QueryFirstOrDefault<CharacterRow>(
            "SELECT * FROM characters WHERE id = @characterId",
            new { characterId });
        return row is null ? null : LoadFull(conn, row);
    });

    public CharacterRow? FindCharacterByName(string name) => WithConn(conn =>
        conn.QueryFirstOrDefault<CharacterRow>("SELECT * FROM characters WHERE name = @name", new { name }));

    private static FullCharacterRecord LoadFull(IDbConnection conn, CharacterRow row)
    {
        var itemRows = conn.Query<CharacterItemRow>(
            "SELECT * FROM character_items WHERE character_id = @id ORDER BY created_at ASC",
            new { id = row.Id }).ToList();
        var questRows = conn.Query<CharacterQuestRow>(
            "SELECT * FROM character_quests WHERE character_id = @id",
            new { id = row.Id }).ToList();

        return new FullCharacterRecord
        {
            Row = row,
            Paragon = SafeDeserialize(row.ParagonJson, new ParagonAllocation()),
            Qigong = SafeDeserialize(row.QigongJson, GameFormulas.CreateDefaultQigongForSect(row.Sect)),
            Hotbar = SafeDeserialize(row.HotbarJson, GameFormulas.CreateDefaultHotbar(row.Sect, row.Level, row.JobTier)),
            AutoSettings = SafeDeserialize(row.AutoSettingsJson, new AutoSettings()),
            CosmeticOverrides = SafeDeserialize(row.CosmeticOverridesJson, new CosmeticOverrides()),
            Items = itemRows.Select(RowToItem).ToList(),
            Quests = questRows.Select(q => new QuestProgressDto
            {
                QuestId = q.QuestId,
                Status = GameEnumExtensions.ParseWireOrDefault(q.Status, QuestStatus.Available),
                Progress = SafeDeserialize(q.ProgressJson, new Dictionary<string, int>()),
                CompletedCount = q.CompletedCount,
            }).ToList(),
        };
    }

    private const string UpdateCharacterSql = """
        UPDATE characters SET
            sect=@Sect, faction=@Faction, job_tier=@JobTier, level=@Level, exp=@Exp,
            paragon_level=@ParagonLevel, paragon_exp=@ParagonExp, paragon_points=@ParagonPoints, paragon_json=@ParagonJson,
            qigong_points=@QigongPoints, qigong_json=@QigongJson, gold=@Gold, map_id=@MapId, x=@X, z=@Z,
            hp=@Hp, mp=@Mp, rage=@Rage, pk_mode=@PkMode, pk_enabled_at=@PkEnabledAt, cloak_dye=@CloakDye,
            hide_cloak=@HideCloak, cosmetic_overrides_json=@CosmeticOverridesJson, hotbar_json=@HotbarJson,
            auto_settings_json=@AutoSettingsJson, active_title=@ActiveTitle, updated_at=@UpdatedAt
        WHERE id=@Id
        """;

    private const string InsertItemSql = """
        INSERT INTO character_items (uid, character_id, item_id, slot_type, equipped_slot, quantity, rarity,
            enhance_level, blessing, affixes_json, legendary_affix_id, locked_reroll_index, locked, pool_remaining, created_at)
        VALUES (@Uid, @CharId, @ItemId, @SlotType, @EquippedSlot, @Quantity, @Rarity,
            @EnhanceLevel, @Blessing, @AffixesJson, @LegendaryAffixId, @LockedRerollIndex, @Locked, @PoolRemaining, @CreatedAt)
        """;

    private const string InsertQuestSql = """
        INSERT INTO character_quests (character_id, quest_id, status, progress_json, completed_count, updated_at)
        VALUES (@Cid, @Qid, @Status, @Pjson, @Cnt, @Now)
        """;

    private sealed record ItemInsertParam(
        string Uid,
        string CharId,
        string ItemId,
        string SlotType,
        string? EquippedSlot,
        int Quantity,
        string Rarity,
        int EnhanceLevel,
        int Blessing,
        string AffixesJson,
        string? LegendaryAffixId,
        int? LockedRerollIndex,
        int Locked,
        int? PoolRemaining,
        long CreatedAt);

    private sealed record QuestInsertParam(string Cid, string Qid, string Status, string Pjson, int Cnt, long Now);

    private sealed record CharacterSaveSnapshot(CharacterRow Row, ItemInsertParam[] Items, QuestInsertParam[] Quests);

    private static CharacterSaveSnapshot BuildSaveSnapshot(FullCharacterRecord rec)
    {
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var src = rec.Row;
        src.UpdatedAt = now;
        var paragonJson = JsonSerializer.Serialize(rec.Paragon, JsonOpts);
        var qigongJson = JsonSerializer.Serialize(rec.Qigong, JsonOpts);
        var hotbarJson = JsonSerializer.Serialize(rec.Hotbar, JsonOpts);
        var autoJson = JsonSerializer.Serialize(rec.AutoSettings, JsonOpts);
        var cosmeticJson = JsonSerializer.Serialize(rec.CosmeticOverrides, JsonOpts);

        src.ParagonJson = paragonJson;
        src.QigongJson = qigongJson;
        src.HotbarJson = hotbarJson;
        src.AutoSettingsJson = autoJson;
        src.CosmeticOverridesJson = cosmeticJson;

        var rowCopy = new CharacterRow
        {
            Id = src.Id,
            AccountId = src.AccountId,
            Name = src.Name,
            Sect = src.Sect,
            Faction = src.Faction,
            JobTier = src.JobTier,
            Level = src.Level,
            Exp = src.Exp,
            ParagonLevel = src.ParagonLevel,
            ParagonExp = src.ParagonExp,
            ParagonPoints = src.ParagonPoints,
            ParagonJson = paragonJson,
            QigongPoints = src.QigongPoints,
            QigongJson = qigongJson,
            Gold = src.Gold,
            MapId = src.MapId,
            X = src.X,
            Z = src.Z,
            Hp = src.Hp,
            Mp = src.Mp,
            Rage = src.Rage,
            PkMode = src.PkMode,
            PkEnabledAt = src.PkEnabledAt,
            CloakDye = src.CloakDye,
            HideCloak = src.HideCloak,
            CosmeticOverridesJson = cosmeticJson,
            HotbarJson = hotbarJson,
            AutoSettingsJson = autoJson,
            Gender = src.Gender,
            ActiveTitle = src.ActiveTitle,
            UpdatedAt = now,
        };

        var items = new ItemInsertParam[rec.Items.Count];
        for (int i = 0; i < rec.Items.Count; i++)
        {
            var it = rec.Items[i];
            items[i] = new ItemInsertParam(
                it.Uid,
                src.Id,
                it.ItemId,
                it.SlotType.ToWireName(),
                it.EquippedSlot?.ToWireName(),
                it.Quantity,
                it.Rarity.ToWireName(),
                it.EnhanceLevel,
                it.Blessing,
                JsonSerializer.Serialize(it.Affixes, JsonOpts),
                it.LegendaryAffixId,
                it.LockedRerollIndex,
                it.Locked ? 1 : 0,
                it.PoolRemaining,
                now);
        }

        var quests = new QuestInsertParam[rec.Quests.Count];
        for (int i = 0; i < rec.Quests.Count; i++)
        {
            var q = rec.Quests[i];
            quests[i] = new QuestInsertParam(
                src.Id,
                q.QuestId,
                q.Status.ToWireName(),
                JsonSerializer.Serialize(q.Progress, JsonOpts),
                q.CompletedCount,
                now);
        }

        return new CharacterSaveSnapshot(rowCopy, items, quests);
    }

    public void EnqueueSaveCharacter(FullCharacterRecord rec)
    {
        if (_disposed)
        {
            SaveCharacterFull(rec);
            return;
        }
        var snap = BuildSaveSnapshot(rec);
        _saveQueue.Writer.TryWrite(snap);
    }

    private void SaveCharacterBatch(IEnumerable<CharacterSaveSnapshot> batch)
    {
        RunInTransaction((conn, tx) =>
        {
            foreach (var snap in batch)
            {
                conn.Execute(UpdateCharacterSql, snap.Row, tx);
                conn.Execute("DELETE FROM character_items WHERE character_id = @id", new { id = snap.Row.Id }, tx);
                if (snap.Items.Length > 0) conn.Execute(InsertItemSql, snap.Items, tx);
                conn.Execute("DELETE FROM character_quests WHERE character_id = @id", new { id = snap.Row.Id }, tx);
                if (snap.Quests.Length > 0) conn.Execute(InsertQuestSql, snap.Quests, tx);
            }
        });
    }

    public void SaveCharacterFull(FullCharacterRecord rec)
    {
        var snap = BuildSaveSnapshot(rec);
        RunInTransaction((conn, tx) =>
        {
            conn.Execute(UpdateCharacterSql, snap.Row, tx);
            conn.Execute("DELETE FROM character_items WHERE character_id = @id", new { id = snap.Row.Id }, tx);
            if (snap.Items.Length > 0) conn.Execute(InsertItemSql, snap.Items, tx);
            conn.Execute("DELETE FROM character_quests WHERE character_id = @id", new { id = snap.Row.Id }, tx);
            if (snap.Quests.Length > 0) conn.Execute(InsertQuestSql, snap.Quests, tx);
        });
    }

    public void AddAuditLog(string characterId, string action, object payload) => WithConn(conn =>
    {
        conn.Execute(
            "INSERT INTO audit_logs (id, character_id, action, payload_json, created_at) VALUES (@id, @cid, @act, @json, @now)",
            new
            {
                id = Guid.NewGuid().ToString(),
                cid = characterId,
                act = action,
                json = JsonSerializer.Serialize(payload, JsonOpts),
                now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
            });
    });

    private static void InsertItem(IDbConnection conn, IDbTransaction tx, string charId, ItemInstance it, long now)
    {
        conn.Execute("""
            INSERT INTO character_items (uid, character_id, item_id, slot_type, equipped_slot, quantity, rarity,
                enhance_level, blessing, affixes_json, legendary_affix_id, locked_reroll_index, locked, pool_remaining, created_at)
            VALUES (@Uid, @CharId, @ItemId, @SlotType, @EquippedSlot, @Quantity, @Rarity,
                @EnhanceLevel, @Blessing, @AffixesJson, @LegendaryAffixId, @LockedRerollIndex, @Locked, @PoolRemaining, @CreatedAt)
            """, new
        {
            it.Uid,
            CharId = charId,
            it.ItemId,
            SlotType = it.SlotType.ToWireName(),
            EquippedSlot = it.EquippedSlot?.ToWireName(),
            it.Quantity,
            Rarity = it.Rarity.ToWireName(),
            it.EnhanceLevel,
            it.Blessing,
            AffixesJson = JsonSerializer.Serialize(it.Affixes, JsonOpts),
            it.LegendaryAffixId,
            it.LockedRerollIndex,
            Locked = it.Locked ? 1 : 0,
            it.PoolRemaining,
            CreatedAt = now,
        }, tx);
    }

    private static ItemInstance RowToItem(CharacterItemRow r) => new()
    {
        Uid = r.Uid,
        ItemId = r.ItemId,
        SlotType = GameEnumExtensions.ParseWireOrDefault(r.SlotType, ItemCategory.Material),
        EquippedSlot = GameEnumExtensions.TryParseWire<ItemCategory>(r.EquippedSlot, out var eq) ? eq : null,
        Quantity = r.Quantity,
        Rarity = GameEnumExtensions.ParseWireOrDefault(r.Rarity, ItemRarity.Common),
        EnhanceLevel = r.EnhanceLevel,
        Blessing = r.Blessing,
        Affixes = SafeDeserialize(r.AffixesJson, new List<Affix>()),
        LegendaryAffixId = r.LegendaryAffixId,
        LockedRerollIndex = r.LockedRerollIndex,
        Locked = r.Locked == 1,
        PoolRemaining = r.PoolRemaining,
    };
}
