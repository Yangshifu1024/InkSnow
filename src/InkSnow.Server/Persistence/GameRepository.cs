using System.Data;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Threading.Channels;
using Dapper;
using Microsoft.Data.Sqlite;
using Npgsql;

namespace InkSnow.Server.Persistence;

public sealed partial class GameRepository : IDisposable
{
    private readonly string _provider;
    private readonly string _connectionString;
    private readonly SqliteConnection? _sharedMemorySqlite;
    private readonly object _writeLock = new();
    private readonly Channel<CharacterSaveSnapshot> _saveQueue = Channel.CreateUnbounded<CharacterSaveSnapshot>(new UnboundedChannelOptions { SingleReader = true });
    private readonly Task _saveWorkerTask;
    private bool _disposed;

    public static readonly JsonSerializerOptions JsonOpts = new()
    {
        PropertyNameCaseInsensitive = true,
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        Converters = { new JsonStringEnumConverter(JsonNamingPolicy.SnakeCaseLower) },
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
        _saveWorkerTask = Task.Run(RunSaveWorkerAsync);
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

    private static T SafeDeserialize<T>(string? json, T fallback)
    {
        if (string.IsNullOrWhiteSpace(json)) return fallback;
        try { return JsonSerializer.Deserialize<T>(json, JsonOpts) ?? fallback; }
        catch { return fallback; }
    }

    private async Task RunSaveWorkerAsync()
    {
        var deduped = new Dictionary<string, CharacterSaveSnapshot>(64, StringComparer.Ordinal);
        try
        {
            while (await _saveQueue.Reader.WaitToReadAsync().ConfigureAwait(false))
            {
                deduped.Clear();
                int count = 0;
                while (count < 64 && _saveQueue.Reader.TryRead(out var snap))
                {
                    deduped[snap.Row.Id] = snap;
                    count++;
                }
                if (deduped.Count > 0)
                {
                    try
                    {
                        SaveCharacterBatch(deduped.Values);
                    }
                    catch (Exception ex)
                    {
                        Console.Error.WriteLine($"[GameRepository] async batch save failed: {ex.Message}");
                    }
                }
            }
        }
        catch { }
    }

    public void FlushPendingSaves()
    {
        _saveQueue.Writer.TryComplete();
        try { _saveWorkerTask.Wait(TimeSpan.FromSeconds(5)); } catch { }
    }

    public void Dispose()
    {
        if (_disposed) return;
        _disposed = true;
        FlushPendingSaves();
        _sharedMemorySqlite?.Dispose();
    }
}
