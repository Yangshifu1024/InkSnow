using System.Data;
using System.Text.Json;
using Dapper;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Formulas;
using Microsoft.Data.Sqlite;
using Npgsql;

namespace InkSnow.Server.Persistence;

public sealed class AccountRow
{
    public string Id { get; set; } = string.Empty;
    public string Username { get; set; } = string.Empty;
    public string PasswordHash { get; set; } = string.Empty;
    public string Salt { get; set; } = string.Empty;
    public long CreatedAt { get; set; }
}

public sealed class CharacterRow
{
    public string Id { get; set; } = string.Empty;
    public string AccountId { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Sect { get; set; } = "blade";
    public string Faction { get; set; } = "none";
    public int JobTier { get; set; }
    public int Level { get; set; } = 1;
    public long Exp { get; set; }
    public int ParagonLevel { get; set; }
    public long ParagonExp { get; set; }
    public int ParagonPoints { get; set; }
    public string ParagonJson { get; set; } = "{}";
    public int QigongPoints { get; set; }
    public string QigongJson { get; set; } = "{}";
    public long Gold { get; set; }
    public string MapId { get; set; } = "starter_village";
    public double X { get; set; }
    public double Z { get; set; }
    public int Hp { get; set; }
    public int Mp { get; set; }
    public int Rage { get; set; }
    public int PkMode { get; set; }
    public long PkEnabledAt { get; set; }
    public string CloakDye { get; set; } = "default";
    public int HideCloak { get; set; }
    public string CosmeticOverridesJson { get; set; } = "{}";
    public string HotbarJson { get; set; } = "{}";
    public string AutoSettingsJson { get; set; } = "{}";
    public string Gender { get; set; } = "male";
    public string ActiveTitle { get; set; } = string.Empty;
    public long UpdatedAt { get; set; }
}

public sealed class CharacterItemRow
{
    public string Uid { get; set; } = string.Empty;
    public string CharacterId { get; set; } = string.Empty;
    public string ItemId { get; set; } = string.Empty;
    public string SlotType { get; set; } = string.Empty;
    public string? EquippedSlot { get; set; }
    public int Quantity { get; set; }
    public string Rarity { get; set; } = "common";
    public int EnhanceLevel { get; set; }
    public int Blessing { get; set; }
    public string AffixesJson { get; set; } = "[]";
    public string? LegendaryAffixId { get; set; }
    public int? LockedRerollIndex { get; set; }
    public int Locked { get; set; }
    public int? PoolRemaining { get; set; }
    public long CreatedAt { get; set; }
}

public sealed class CharacterQuestRow
{
    public string CharacterId { get; set; } = string.Empty;
    public string QuestId { get; set; } = string.Empty;
    public string Status { get; set; } = "active";
    public string ProgressJson { get; set; } = "{}";
    public int CompletedCount { get; set; }
    public long UpdatedAt { get; set; }
}

public sealed class GuildRow
{
    public string Id { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Faction { get; set; } = "none";
    public string Notice { get; set; } = string.Empty;
    public string LeaderId { get; set; } = string.Empty;
    public int TotalContribution { get; set; }
    public long CreatedAt { get; set; }
}

public sealed class GuildMemberRow
{
    public string GuildId { get; set; } = string.Empty;
    public string CharacterId { get; set; } = string.Empty;
    public string Rank { get; set; } = "member";
    public int Contribution { get; set; }
    public string LastCheckinDay { get; set; } = string.Empty;
    public long JoinedAt { get; set; }
}

public sealed class MailRow
{
    public string Id { get; set; } = string.Empty;
    public string CharacterId { get; set; } = string.Empty;
    public string SenderName { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public string Content { get; set; } = string.Empty;
    public long Gold { get; set; }
    public string ItemsJson { get; set; } = "[]";
    public int Claimed { get; set; }
    public long CreatedAt { get; set; }
    public long ExpiresAt { get; set; }
}

public sealed class FullCharacterRecord
{
    public CharacterRow Row { get; set; } = new();
    public ParagonAllocation Paragon { get; set; } = new();
    public Dictionary<string, int> Qigong { get; set; } = [];
    public HotbarConfig Hotbar { get; set; } = new();
    public AutoSettings AutoSettings { get; set; } = new();
    public CosmeticOverrides CosmeticOverrides { get; set; } = new();
    public List<ItemInstance> Items { get; set; } = [];
    public List<QuestProgressDto> Quests { get; set; } = [];
}

public sealed class GameRepository : IDisposable
{
    private readonly string _provider;
    private readonly string _connectionString;
    private readonly SqliteConnection? _sharedMemorySqlite;
    private readonly object _writeLock = new();

    public static readonly JsonSerializerOptions JsonOpts = new()
    {
        PropertyNameCaseInsensitive = true,
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
    };

    public GameRepository(string provider, string databasePathOrConnStr)
    {
        _provider = provider.Equals("Postgres", StringComparison.OrdinalIgnoreCase) ? "Postgres" : "Sqlite";
        if (_provider == "Sqlite")
        {
            if (databasePathOrConnStr == ":memory:")
            {
                _connectionString = "Data Source=:memory:";
                _sharedMemorySqlite = new SqliteConnection(_connectionString);
                _sharedMemorySqlite.Open();
            }
            else
            {
                var dir = Path.GetDirectoryName(databasePathOrConnStr);
                if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
                _connectionString = $"Data Source={databasePathOrConnStr}";
            }
        }
        else
        {
            _connectionString = databasePathOrConnStr;
        }
        DefaultTypeMap.MatchNamesWithUnderscores = true;
        InitSchema();
    }

    public IDbConnection OpenConnection()
    {
        if (_sharedMemorySqlite is not null) return _sharedMemorySqlite;
        if (_provider == "Postgres")
        {
            var c = new NpgsqlConnection(_connectionString);
            c.Open();
            return c;
        }
        var sc = new SqliteConnection(_connectionString);
        sc.Open();
        sc.Execute("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;");
        return sc;
    }

    private void WithConn(Action<IDbConnection> action)
    {
        lock (_writeLock)
        {
            var conn = OpenConnection();
            try { action(conn); }
            finally { if (_sharedMemorySqlite is null) conn.Dispose(); }
        }
    }

    private T WithConn<T>(Func<IDbConnection, T> action)
    {
        lock (_writeLock)
        {
            var conn = OpenConnection();
            try { return action(conn); }
            finally { if (_sharedMemorySqlite is null) conn.Dispose(); }
        }
    }

    public void RunInTransaction(Action<IDbConnection, IDbTransaction> action)
    {
        lock (_writeLock)
        {
            var conn = OpenConnection();
            try
            {
                using var tx = conn.BeginTransaction();
                action(conn, tx);
                tx.Commit();
            }
            finally
            {
                if (_sharedMemorySqlite is null) conn.Dispose();
            }
        }
    }

    private void InitSchema()
    {
        WithConn(conn =>
        {
            if (_provider == "Sqlite")
            {
                conn.Execute("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;");
            }
            conn.Execute("""
                CREATE TABLE IF NOT EXISTS accounts (
                    id TEXT PRIMARY KEY,
                    username TEXT NOT NULL UNIQUE,
                    password_hash TEXT NOT NULL,
                    salt TEXT NOT NULL,
                    created_at BIGINT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS characters (
                    id TEXT PRIMARY KEY,
                    account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
                    name TEXT NOT NULL UNIQUE,
                    sect TEXT NOT NULL,
                    faction TEXT NOT NULL,
                    job_tier INTEGER NOT NULL,
                    level INTEGER NOT NULL,
                    exp BIGINT NOT NULL,
                    paragon_level INTEGER NOT NULL,
                    paragon_exp BIGINT NOT NULL,
                    paragon_points INTEGER NOT NULL,
                    paragon_json TEXT NOT NULL,
                    qigong_points INTEGER NOT NULL,
                    qigong_json TEXT NOT NULL,
                    gold BIGINT NOT NULL,
                    map_id TEXT NOT NULL,
                    x DOUBLE PRECISION NOT NULL,
                    z DOUBLE PRECISION NOT NULL,
                    hp INTEGER NOT NULL,
                    mp INTEGER NOT NULL,
                    rage INTEGER NOT NULL,
                    pk_mode INTEGER NOT NULL,
                    pk_enabled_at BIGINT NOT NULL,
                    cloak_dye TEXT NOT NULL,
                    hide_cloak INTEGER NOT NULL,
                    cosmetic_overrides_json TEXT NOT NULL,
                    hotbar_json TEXT NOT NULL,
                    auto_settings_json TEXT NOT NULL,
                    gender TEXT NOT NULL,
                    active_title TEXT NOT NULL,
                    updated_at BIGINT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS character_items (
                    uid TEXT PRIMARY KEY,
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
                    created_at BIGINT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS character_quests (
                    character_id TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
                    quest_id TEXT NOT NULL,
                    status TEXT NOT NULL,
                    progress_json TEXT NOT NULL,
                    completed_count INTEGER NOT NULL,
                    updated_at BIGINT NOT NULL,
                    PRIMARY KEY (character_id, quest_id)
                );
                CREATE TABLE IF NOT EXISTS audit_logs (
                    id TEXT PRIMARY KEY,
                    character_id TEXT NOT NULL,
                    action TEXT NOT NULL,
                    payload_json TEXT NOT NULL,
                    created_at BIGINT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS friendships (
                    character_id TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
                    friend_character_id TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
                    created_at BIGINT NOT NULL,
                    PRIMARY KEY (character_id, friend_character_id)
                );
                CREATE TABLE IF NOT EXISTS blacklist (
                    character_id TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
                    blocked_character_id TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
                    created_at BIGINT NOT NULL,
                    PRIMARY KEY (character_id, blocked_character_id)
                );
                CREATE TABLE IF NOT EXISTS guilds (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL UNIQUE,
                    faction TEXT NOT NULL,
                    notice TEXT NOT NULL,
                    leader_id TEXT NOT NULL,
                    total_contribution INTEGER NOT NULL,
                    created_at BIGINT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS guild_members (
                    guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
                    character_id TEXT NOT NULL UNIQUE REFERENCES characters(id) ON DELETE CASCADE,
                    rank TEXT NOT NULL,
                    contribution INTEGER NOT NULL,
                    last_checkin_day TEXT NOT NULL,
                    joined_at BIGINT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS mails (
                    id TEXT PRIMARY KEY,
                    character_id TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
                    sender_name TEXT NOT NULL,
                    title TEXT NOT NULL,
                    content TEXT NOT NULL,
                    gold BIGINT NOT NULL,
                    items_json TEXT NOT NULL,
                    claimed INTEGER NOT NULL,
                    created_at BIGINT NOT NULL,
                    expires_at BIGINT NOT NULL
                );
                """);
        });
    }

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
            SlotType = "weapon",
            EquippedSlot = "weapon",
            Quantity = 1,
            Rarity = "common",
        };
        var starterArmor = new ItemInstance
        {
            Uid = Guid.NewGuid().ToString(),
            ItemId = sectCfg.StarterArmorId,
            SlotType = "armor",
            EquippedSlot = "armor",
            Quantity = 1,
            Rarity = "common",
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
            Gold = 200,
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
            InsertItem(conn, tx, charId, new ItemInstance { Uid = Guid.NewGuid().ToString(), ItemId = "hp_potion_small", SlotType = "consumable", Quantity = 10, Rarity = "common" }, now);
            InsertItem(conn, tx, charId, new ItemInstance { Uid = Guid.NewGuid().ToString(), ItemId = "mp_potion_small", SlotType = "consumable", Quantity = 10, Rarity = "common" }, now);
            InsertItem(conn, tx, charId, new ItemInstance { Uid = Guid.NewGuid().ToString(), ItemId = "enhance_stone", SlotType = "material", Quantity = 2, Rarity = "uncommon" }, now);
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
                Status = q.Status,
                Progress = SafeDeserialize(q.ProgressJson, new Dictionary<string, int>()),
                CompletedCount = q.CompletedCount,
            }).ToList(),
        };
    }

    public void SaveCharacterFull(FullCharacterRecord rec)
    {
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        rec.Row.UpdatedAt = now;
        rec.Row.ParagonJson = JsonSerializer.Serialize(rec.Paragon, JsonOpts);
        rec.Row.QigongJson = JsonSerializer.Serialize(rec.Qigong, JsonOpts);
        rec.Row.HotbarJson = JsonSerializer.Serialize(rec.Hotbar, JsonOpts);
        rec.Row.AutoSettingsJson = JsonSerializer.Serialize(rec.AutoSettings, JsonOpts);
        rec.Row.CosmeticOverridesJson = JsonSerializer.Serialize(rec.CosmeticOverrides, JsonOpts);

        RunInTransaction((conn, tx) =>
        {
            conn.Execute("""
                UPDATE characters SET
                    sect=@Sect, faction=@Faction, job_tier=@JobTier, level=@Level, exp=@Exp,
                    paragon_level=@ParagonLevel, paragon_exp=@ParagonExp, paragon_points=@ParagonPoints, paragon_json=@ParagonJson,
                    qigong_points=@QigongPoints, qigong_json=@QigongJson, gold=@Gold, map_id=@MapId, x=@X, z=@Z,
                    hp=@Hp, mp=@Mp, rage=@Rage, pk_mode=@PkMode, pk_enabled_at=@PkEnabledAt, cloak_dye=@CloakDye,
                    hide_cloak=@HideCloak, cosmetic_overrides_json=@CosmeticOverridesJson, hotbar_json=@HotbarJson,
                    auto_settings_json=@AutoSettingsJson, active_title=@ActiveTitle, updated_at=@UpdatedAt
                WHERE id=@Id
                """, rec.Row, tx);

            conn.Execute("DELETE FROM character_items WHERE character_id = @id", new { id = rec.Row.Id }, tx);
            foreach (var it in rec.Items) InsertItem(conn, tx, rec.Row.Id, it, now);

            conn.Execute("DELETE FROM character_quests WHERE character_id = @id", new { id = rec.Row.Id }, tx);
            foreach (var q in rec.Quests)
            {
                conn.Execute("""
                    INSERT INTO character_quests (character_id, quest_id, status, progress_json, completed_count, updated_at)
                    VALUES (@cid, @qid, @status, @pjson, @cnt, @now)
                    """, new
                {
                    cid = rec.Row.Id,
                    qid = q.QuestId,
                    status = q.Status,
                    pjson = JsonSerializer.Serialize(q.Progress, JsonOpts),
                    cnt = q.CompletedCount,
                    now,
                }, tx);
            }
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

    // Social: Friends & Blacklist
    public List<FriendEntryDto> GetFriends(string charId, Func<string, bool> isOnline) => WithConn(conn =>
    {
        var rows = conn.Query<CharacterRow>("""
            SELECT c.* FROM friendships f
            JOIN characters c ON c.id = f.friend_character_id
            WHERE f.character_id = @charId
            ORDER BY c.name ASC
            """, new { charId }).ToList();
        return rows.Select(c => new FriendEntryDto
        {
            CharacterId = c.Id, Name = c.Name, Sect = c.Sect, Faction = c.Faction,
            Level = c.Level, ParagonLevel = c.ParagonLevel, MapId = c.MapId, Online = isOnline(c.Id),
        }).ToList();
    });

    public void AddFriend(string charId, string friendId) => WithConn(conn =>
    {
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var sql = _provider == "Postgres"
            ? "INSERT INTO friendships (character_id, friend_character_id, created_at) VALUES (@a, @b, @now) ON CONFLICT DO NOTHING"
            : "INSERT OR IGNORE INTO friendships (character_id, friend_character_id, created_at) VALUES (@a, @b, @now)";
        conn.Execute(sql, new { a = charId, b = friendId, now });
    });

    public void RemoveFriend(string charId, string friendId) => WithConn(conn =>
        conn.Execute("DELETE FROM friendships WHERE character_id = @a AND friend_character_id = @b", new { a = charId, b = friendId }));

    public List<BlacklistEntryDto> GetBlacklist(string charId) => WithConn(conn =>
        conn.Query<BlacklistEntryDto>("""
            SELECT b.blocked_character_id AS CharacterId, c.name AS Name, b.created_at AS CreatedAt
            FROM blacklist b JOIN characters c ON c.id = b.blocked_character_id
            WHERE b.character_id = @charId ORDER BY b.created_at DESC
            """, new { charId }).ToList());

    public void AddBlacklist(string charId, string blockedId) => WithConn(conn =>
    {
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var sql = _provider == "Postgres"
            ? "INSERT INTO blacklist (character_id, blocked_character_id, created_at) VALUES (@a, @b, @now) ON CONFLICT DO NOTHING"
            : "INSERT OR IGNORE INTO blacklist (character_id, blocked_character_id, created_at) VALUES (@a, @b, @now)";
        conn.Execute(sql, new { a = charId, b = blockedId, now });
    });

    public void RemoveBlacklist(string charId, string blockedId) => WithConn(conn =>
        conn.Execute("DELETE FROM blacklist WHERE character_id = @a AND blocked_character_id = @b", new { a = charId, b = blockedId }));

    // Guilds
    public string? GetGuildNameForCharacter(string charId) => WithConn(conn =>
        conn.ExecuteScalar<string?>("SELECT g.name FROM guild_members gm JOIN guilds g ON g.id = gm.guild_id WHERE gm.character_id = @charId", new { charId }));

    public GuildInfoDto? GetGuildInfoForCharacter(string charId, Func<string, bool> isOnline) => WithConn(conn =>
    {
        var gid = conn.ExecuteScalar<string?>("SELECT guild_id FROM guild_members WHERE character_id = @charId", new { charId });
        return gid is null ? null : BuildGuildInfo(conn, gid, isOnline);
    });

    public List<GuildSummaryDto> ListGuilds() => WithConn(conn =>
    {
        var guilds = conn.Query<GuildRow>("SELECT * FROM guilds ORDER BY total_contribution DESC LIMIT 50").ToList();
        var list = new List<GuildSummaryDto>();
        foreach (var g in guilds)
        {
            var cnt = conn.ExecuteScalar<int>("SELECT COUNT(1) FROM guild_members WHERE guild_id = @id", new { id = g.Id });
            var leaderName = conn.ExecuteScalar<string?>("SELECT name FROM characters WHERE id = @id", new { id = g.LeaderId }) ?? "未知";
            list.Add(new GuildSummaryDto
            {
                Id = g.Id, Name = g.Name, Faction = g.Faction, MemberCount = cnt,
                TotalContribution = g.TotalContribution, LeaderName = leaderName,
            });
        }
        return list;
    });

    public GuildInfoDto CreateGuild(string charId, string name, string faction, Func<string, bool> isOnline)
    {
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var gid = Guid.NewGuid().ToString();
        RunInTransaction((conn, tx) =>
        {
            conn.Execute("INSERT INTO guilds (id, name, faction, notice, leader_id, total_contribution, created_at) VALUES (@gid, @name, @faction, @notice, @charId, 0, @now)",
                new { gid, name, faction, notice = "欢迎加入，共闯墨雪江湖！", charId, now }, tx);
            conn.Execute("INSERT INTO guild_members (guild_id, character_id, rank, contribution, last_checkin_day, joined_at) VALUES (@gid, @charId, 'leader', 0, '', @now)",
                new { gid, charId, now }, tx);
        });
        return WithConn(conn => BuildGuildInfo(conn, gid, isOnline))!;
    }

    public bool JoinGuild(string charId, string guildId) => WithConn(conn =>
    {
        var cnt = conn.ExecuteScalar<int>("SELECT COUNT(1) FROM guild_members WHERE guild_id = @guildId", new { guildId });
        if (cnt >= GameConstants.GuildMaxMembers) return false;
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        conn.Execute("INSERT INTO guild_members (guild_id, character_id, rank, contribution, last_checkin_day, joined_at) VALUES (@guildId, @charId, 'member', 0, '', @now)",
            new { guildId, charId, now });
        return true;
    });

    public void LeaveGuild(string charId) => WithConn(conn =>
    {
        var m = conn.QueryFirstOrDefault<GuildMemberRow>("SELECT * FROM guild_members WHERE character_id = @charId", new { charId });
        if (m is null) return;
        conn.Execute("DELETE FROM guild_members WHERE character_id = @charId", new { charId });
        var rem = conn.ExecuteScalar<int>("SELECT COUNT(1) FROM guild_members WHERE guild_id = @gid", new { gid = m.GuildId });
        if (rem == 0) conn.Execute("DELETE FROM guilds WHERE id = @gid", new { gid = m.GuildId });
    });

    public bool GuildCheckin(string charId)
    {
        var today = DateTime.UtcNow.ToString("yyyy-MM-dd");
        return WithConn(conn =>
        {
            var m = conn.QueryFirstOrDefault<GuildMemberRow>("SELECT * FROM guild_members WHERE character_id = @charId", new { charId });
            if (m is null || m.LastCheckinDay == today) return false;
            conn.Execute("UPDATE guild_members SET contribution = contribution + @c, last_checkin_day = @today WHERE character_id = @charId",
                new { c = GameConstants.GuildCheckinContrib, today, charId });
            conn.Execute("UPDATE guilds SET total_contribution = total_contribution + @c WHERE id = @gid",
                new { c = GameConstants.GuildCheckinContrib, gid = m.GuildId });
            return true;
        });
    }

    public bool UpdateGuildNotice(string charId, string notice) => WithConn(conn =>
    {
        var m = conn.QueryFirstOrDefault<GuildMemberRow>("SELECT * FROM guild_members WHERE character_id = @charId", new { charId });
        if (m is null || m.Rank is not ("leader" or "vice")) return false;
        conn.Execute("UPDATE guilds SET notice = @notice WHERE id = @gid", new { notice, gid = m.GuildId });
        return true;
    });

    private static GuildInfoDto? BuildGuildInfo(IDbConnection conn, string gid, Func<string, bool> isOnline)
    {
        var g = conn.QueryFirstOrDefault<GuildRow>("SELECT * FROM guilds WHERE id = @gid", new { gid });
        if (g is null) return null;
        var today = DateTime.UtcNow.ToString("yyyy-MM-dd");
        var members = conn.Query<(string CharacterId, string Name, string Sect, int Level, int ParagonLevel, string Rank, int Contribution, string LastCheckinDay)>("""
            SELECT gm.character_id, c.name, c.sect, c.level, c.paragon_level, gm.rank, gm.contribution, gm.last_checkin_day
            FROM guild_members gm JOIN characters c ON c.id = gm.character_id
            WHERE gm.guild_id = @gid ORDER BY gm.contribution DESC
            """, new { gid }).Select(x => new GuildMemberDto
        {
            CharacterId = x.CharacterId, Name = x.Name, Sect = x.Sect, Level = x.Level,
            ParagonLevel = x.ParagonLevel, Rank = x.Rank, Contribution = x.Contribution,
            Online = isOnline(x.CharacterId), CheckedInToday = x.LastCheckinDay == today,
        }).ToList();
        return new GuildInfoDto
        {
            Id = g.Id, Name = g.Name, Faction = g.Faction, Notice = g.Notice,
            LeaderId = g.LeaderId, TotalContribution = g.TotalContribution, Members = members,
        };
    }

    // Leaderboards & Mails
    public LeaderboardSnapshotDto GetLeaderboard(string category) => WithConn(conn =>
    {
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var entries = new List<LeaderboardEntryDto>();
        if (category == "enhance")
        {
            var rows = conn.Query<(string Id, string Name, string Sect, string Faction, int Level, int ParagonLevel, int JobTier, int MaxEnh)>("""
                SELECT c.id, c.name, c.sect, c.faction, c.level, c.paragon_level, c.job_tier, COALESCE(MAX(i.enhance_level), 0) AS max_enh
                FROM characters c LEFT JOIN character_items i ON i.character_id = c.id
                GROUP BY c.id ORDER BY max_enh DESC, c.level DESC LIMIT 50
                """).ToList();
            for (int i = 0; i < rows.Count; i++)
            {
                var r = rows[i];
                entries.Add(new LeaderboardEntryDto
                {
                    Rank = i + 1, CharacterId = r.Id, Name = r.Name, Sect = r.Sect, Faction = r.Faction,
                    Level = r.Level, ParagonLevel = r.ParagonLevel, JobTier = r.JobTier, Score = r.MaxEnh,
                    Detail = $"神兵 +{r.MaxEnh}",
                });
            }
        }
        else
        {
            var where = category == "faction" ? "WHERE faction != 'none'" : "";
            var rows = conn.Query<CharacterRow>($"SELECT * FROM characters {where} ORDER BY level DESC, paragon_level DESC, exp DESC LIMIT 50").ToList();
            for (int i = 0; i < rows.Count; i++)
            {
                var r = rows[i];
                entries.Add(new LeaderboardEntryDto
                {
                    Rank = i + 1, CharacterId = r.Id, Name = r.Name, Sect = r.Sect, Faction = r.Faction,
                    Level = r.Level, ParagonLevel = r.ParagonLevel, JobTier = r.JobTier,
                    Score = r.Level * 1000L + r.ParagonLevel,
                    Detail = r.ParagonLevel > 0 ? $"Lv.{r.Level} · 巅峰{r.ParagonLevel}" : $"Lv.{r.Level}",
                });
            }
        }
        return new LeaderboardSnapshotDto { Category = category, UpdatedAt = now, Entries = entries };
    });

    public List<MailDto> ListMails(string charId) => WithConn(conn =>
    {
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var rows = conn.Query<MailRow>("SELECT * FROM mails WHERE character_id = @charId AND expires_at > @now ORDER BY created_at DESC LIMIT 50", new { charId, now }).ToList();
        return rows.Select(m => new MailDto
        {
            Id = m.Id, SenderName = m.SenderName, Title = m.Title, Content = m.Content,
            Gold = m.Gold, Items = SafeDeserialize(m.ItemsJson, new List<MailAttachmentItem>()),
            Claimed = m.Claimed == 1, CreatedAt = m.CreatedAt, ExpiresAt = m.ExpiresAt,
        }).ToList();
    });

    public void SendMail(string charId, string senderName, string title, string content, long gold, List<MailAttachmentItem> items) => WithConn(conn =>
    {
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        conn.Execute("""
            INSERT INTO mails (id, character_id, sender_name, title, content, gold, items_json, claimed, created_at, expires_at)
            VALUES (@id, @cid, @sender, @title, @content, @gold, @itemsJson, 0, @now, @exp)
            """, new
        {
            id = Guid.NewGuid().ToString(), cid = charId, sender = senderName, title, content, gold,
            itemsJson = JsonSerializer.Serialize(items, JsonOpts), now, exp = now + GameConstants.MailExpireMs,
        });
    });

    public MailDto? ClaimMail(string charId, string mailId) => WithConn(conn =>
    {
        var m = conn.QueryFirstOrDefault<MailRow>("SELECT * FROM mails WHERE id = @mailId AND character_id = @charId", new { mailId, charId });
        if (m is null || m.Claimed == 1) return null;
        conn.Execute("UPDATE mails SET claimed = 1 WHERE id = @mailId", new { mailId });
        return new MailDto
        {
            Id = m.Id, SenderName = m.SenderName, Title = m.Title, Content = m.Content,
            Gold = m.Gold, Items = SafeDeserialize(m.ItemsJson, new List<MailAttachmentItem>()),
            Claimed = true, CreatedAt = m.CreatedAt, ExpiresAt = m.ExpiresAt,
        };
    });

    public void DeleteMail(string charId, string mailId) => WithConn(conn =>
        conn.Execute("DELETE FROM mails WHERE id = @mailId AND character_id = @charId", new { mailId, charId }));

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
            it.SlotType,
            it.EquippedSlot,
            it.Quantity,
            it.Rarity,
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
        SlotType = r.SlotType,
        EquippedSlot = r.EquippedSlot,
        Quantity = r.Quantity,
        Rarity = r.Rarity,
        EnhanceLevel = r.EnhanceLevel,
        Blessing = r.Blessing,
        Affixes = SafeDeserialize(r.AffixesJson, new List<Affix>()),
        LegendaryAffixId = r.LegendaryAffixId,
        LockedRerollIndex = r.LockedRerollIndex,
        Locked = r.Locked == 1,
        PoolRemaining = r.PoolRemaining,
    };

    private static T SafeDeserialize<T>(string? json, T fallback)
    {
        if (string.IsNullOrWhiteSpace(json)) return fallback;
        try { return JsonSerializer.Deserialize<T>(json, JsonOpts) ?? fallback; }
        catch { return fallback; }
    }

    public void Dispose()
    {
        _sharedMemorySqlite?.Dispose();
    }
}
