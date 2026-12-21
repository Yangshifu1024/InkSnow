using System.Diagnostics;
using System.Threading.Channels;
using InkSnow.Server.Persistence;
using InkSnow.Server.Services;
using InkSnow.Server.Systems;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Math;
using InkSnow.Shared.Protocol;

namespace InkSnow.Server.World;

/// <summary>
/// 地图分线实例（单线程 Actor 模型）：所有网络包与进出图操作经由无界单读 Channel 串行执行，
/// 彻底消除实体容器与战斗结算的锁竞争；每帧 20Hz 模拟，AOI 快照约 15Hz 按网格分格缓存广播。
/// </summary>
public sealed partial class ZoneInstance : IAsyncDisposable
{
    public string MapId { get; }
    public int ParagonTier { get; }
    public string RoomKey => ParagonTier > 0 ? $"{MapId}:T{ParagonTier}" : MapId;

    private readonly GameRepository _repo;
    private readonly SessionRegistry _sessions;
    private readonly PartyManager _parties;
    private readonly ZoneManager _manager;
    private readonly Channel<Action> _inbox = Channel.CreateUnbounded<Action>(new UnboundedChannelOptions { SingleReader = true });
    private readonly CancellationTokenSource _cts = new();
    private readonly Task _loopTask;

    private readonly Dictionary<string, PlayerRuntime> _players = new(StringComparer.Ordinal);
    private readonly Dictionary<string, MonsterRuntime> _monsters = new(StringComparer.Ordinal);
    private readonly Dictionary<string, LootRuntime> _loots = new(StringComparer.Ordinal);
    private readonly SpatialGrid<PlayerRuntime> _playerGrid = new(GameConstants.AoiGridCellSize);
    private readonly SpatialGrid<MonsterRuntime> _monsterGrid = new(GameConstants.AoiGridCellSize);
    private readonly SpatialGrid<LootRuntime> _lootGrid = new(GameConstants.AoiGridCellSize);

    private readonly Queue<double> _tickSamplesMs = new();
    private long _tickCount;
    private int _nextSyncPhase;
    private readonly List<PlayerRuntime> _playersBuffer = new();
    private readonly List<LootRuntime> _expiredLootsBuffer = new();
    private readonly List<CombatEventDto> _eventsBuffer = new();
    private readonly List<PlayerRuntime> _queryPlayersBuf = new(64);
    private readonly List<MonsterRuntime> _queryMonstersBuf = new(64);
    private readonly List<LootRuntime> _queryLootsBuf = new(32);
    private readonly Dictionary<string, ZonePlayerEntityDto> _playerDtoCache = new(StringComparer.Ordinal);
    private readonly Dictionary<string, ZoneMonsterEntityDto> _monsterDtoCache = new(StringComparer.Ordinal);
    private readonly Dictionary<string, ZoneLootEntityDto> _lootDtoCache = new(StringComparer.Ordinal);
    private readonly Dictionary<(int Cx, int Cz), byte[]> _cellSnapshots = new();

    public int PlayerCount => _players.Count;
    public int MonsterCount => _monsters.Count;
    public double AvgTickMs { get { lock (_tickSamplesMs) return _tickSamplesMs.Count == 0 ? 0 : _tickSamplesMs.Average(); } }
    public double P99TickMs
    {
        get
        {
            lock (_tickSamplesMs)
            {
                if (_tickSamplesMs.Count == 0) return 0;
                var sorted = _tickSamplesMs.OrderBy(x => x).ToArray();
                return sorted[System.Math.Min(sorted.Length - 1, (int)(sorted.Length * 0.99))];
            }
        }
    }
    public double MaxTickMs { get { lock (_tickSamplesMs) return _tickSamplesMs.Count == 0 ? 0 : _tickSamplesMs.Max(); } }
    public void ResetMetrics() { lock (_tickSamplesMs) _tickSamplesMs.Clear(); }

    public ZoneInstance(string mapId, int paragonTier, GameRepository repo, SessionRegistry sessions, PartyManager parties, ZoneManager manager)
    {
        MapId = mapId;
        ParagonTier = paragonTier;
        _repo = repo;
        _sessions = sessions;
        _parties = parties;
        _manager = manager;

        CombatAndAiSystem.SpawnMonstersForMap(mapId, paragonTier, _monsters, _monsterGrid);
        _loopTask = Task.Run(RunLoopAsync);
    }

    public void Enqueue(Action action) => _inbox.Writer.TryWrite(action);

    public void AddPlayer(PlayerRuntime player) => Enqueue(() =>
    {
        player.ParagonTier = ParagonTier;
        player.Record.Row.MapId = MapId;
        var safe = MapCollision.ResolveMapMovement(MapId, player.X, player.Z, player.X, player.Z);
        player.X = safe.X;
        player.Z = safe.Z;
        player.GuildName = _repo.GetGuildNameForCharacter(player.CharId);
        player.PartyId = _parties.GetPartyIdForChar(player.CharId);
        var nowMs = NowMs();
        player.LastSaveAtMs = nowMs;
        // 错峰分配 SelfSyncPhase（0..39），避免大量玩家同一 tick 集中触发全量个人快照造成带宽尖峰
        player.SelfSyncPhase = _nextSyncPhase++ % 40;
        player.RecomputeStats(nowMs);
        player.SelfDirty = true;
        _players[player.CharId] = player;
        _playerGrid.Update(player.CharId, player, player.X, player.Z);
        SendSnapshotToPlayer(player, nowMs);
        SendSelfAndMeta(player, nowMs);
    });

    public void RemovePlayer(string charId, bool save = true) => Enqueue(() =>
    {
        if (!_players.Remove(charId, out var p)) return;
        _playerGrid.Remove(charId);
        p.Stall = null;
        if (save) _repo.SaveCharacterFull(p.Record);
    });

    public void HandlePacket(string charId, PacketEnvelope env) => Enqueue(() =>
    {
        if (!_players.TryGetValue(charId, out var p)) return;
        var nowMs = NowMs();

        if (TryHandleActionPacket(p, env, nowMs)) return;
        if (TryHandleInventoryPacket(p, env, nowMs)) return;
        TryHandleWorldSocialPacket(p, env, nowMs);
    });

    private async Task RunLoopAsync()
    {
        using var timer = new PeriodicTimer(TimeSpan.FromMilliseconds(GameConstants.ServerSimMs));
        var sw = new Stopwatch();
        try
        {
            while (await timer.WaitForNextTickAsync(_cts.Token))
            {
                sw.Restart();
                while (_inbox.Reader.TryRead(out var action))
                {
                    try { action(); }
                    catch (Exception ex) { Console.Error.WriteLine($"[Zone:{RoomKey}] inbox err: {ex.Message}"); }
                }
                try
                {
                    SimulationTick(GameConstants.ServerSimMs / 1000.0, NowMs());
                }
                catch (Exception ex)
                {
                    Console.Error.WriteLine($"[Zone:{RoomKey}] tick err: {ex.Message}");
                }
                sw.Stop();
                RecordTickSample(sw.Elapsed.TotalMilliseconds);
            }
        }
        catch (OperationCanceledException) { }
    }

    private void SimulationTick(double dt, long nowMs)
    {
        _tickCount++;
        _eventsBuffer.Clear();
        var events = _eventsBuffer;

        // 1. Players movement, pendingMove renewal, recall, rage expiry, regen, auto-hunt
        _playersBuffer.Clear();
        foreach (var p in _players.Values) _playersBuffer.Add(p);
        foreach (var p in _playersBuffer)
        {
            if (p.IsRageActive && nowMs >= p.RageEndsAtMs)
            {
                p.IsRageActive = false;
                p.RecomputeStats(nowMs);
                p.SelfDirty = true;
            }
            if (p.ShieldHp > 0 && nowMs >= p.ShieldEndsAtMs)
            {
                p.ShieldHp = 0;
                p.SelfDirty = true;
            }
            if (p.RecallEndsAtMs > 0 && nowMs >= p.RecallEndsAtMs)
            {
                p.RecallEndsAtMs = 0;
                p.RecallCooldownEndsAtMs = nowMs + GameConstants.RecallSkillCooldownMs;
                var home = GameDataCatalog.Shared.Maps[GameConstants.DefaultMapId];
                _manager.TransferPlayer(p, home.Id, (float)home.SpawnPoint.X, (float)home.SpawnPoint.Z, 0);
                continue;
            }

            if (p.HasPendingMove && !p.IsDead && p.Stall is null)
            {
                // 超过 MoveInputTimeoutMs 未收到移动续帧即停步，防止客户端断流/丢包时角色在服务端持续滑行
                if (nowMs - p.MoveUpdatedAtMs > GameConstants.MoveInputTimeoutMs)
                {
                    p.HasPendingMove = false;
                }
                else
                {
                    var step = p.Stats.MoveSpeed * dt;
                    var moved = MapCollision.ResolveMapMovement(MapId, p.X, p.Z, p.X + p.MoveDx * step, p.Z + p.MoveDz * step);
                    p.X = moved.X;
                    p.Z = moved.Z;
                    _playerGrid.Update(p.CharId, p, p.X, p.Z);
                }
            }

            // Out-of-combat / meditation regen
            if (!p.IsDead && nowMs - p.LastRegenAtMs >= GameConstants.RegenIntervalMs)
            {
                p.LastRegenAtMs = nowMs;
                bool outOfCombat = nowMs >= p.CombatEndsAtMs;
                if (outOfCombat || p.IsMeditating)
                {
                    double rate = p.IsMeditating ? GameConstants.MeditateRegenRate : GameConstants.OutOfCombatRegenRate;
                    int hpGain = (int)System.Math.Max(1, p.Stats.MaxHp * rate);
                    int mpGain = (int)System.Math.Max(1, p.Stats.MaxMp * rate);
                    if (p.Record.Row.Hp < p.Stats.MaxHp || p.Record.Row.Mp < p.Stats.MaxMp)
                    {
                        p.Record.Row.Hp = System.Math.Min(p.Stats.MaxHp, p.Record.Row.Hp + hpGain);
                        p.Record.Row.Mp = System.Math.Min(p.Stats.MaxMp, p.Record.Row.Mp + mpGain);
                        p.SelfDirty = true;
                    }
                }
            }

            CombatAndAiSystem.TickAutoHunt(p, dt, nowMs, _players, _monsters, _loots, _monsterGrid, _lootGrid, events);
            _parties.SyncMemberState(p);
        }

        // 2. Monsters AI tick
        CombatAndAiSystem.TickMonsters(dt, nowMs, MapId, _monsters, _players, _monsterGrid, _playerGrid, events);

        // 3. Expire old loot
        _expiredLootsBuffer.Clear();
        foreach (var l in _loots.Values)
            if (nowMs >= l.ExpiresAtMs) _expiredLootsBuffer.Add(l);
        foreach (var l in _expiredLootsBuffer)
        {
            _loots.Remove(l.Id);
            _lootGrid.Remove(l.Id);
        }

        if (events.Count > 0) BroadcastCombatEvents(events);

        // 定时存盘摊销至每 AutoSaveTickStride tick 最多写 1 名玩家，避免百人同图同时落库阻塞 20Hz 模拟主循环
        if (_tickCount % GameConstants.AutoSaveTickStride == 0)
        {
            foreach (var p in _players.Values)
            {
                if (nowMs - p.LastSaveAtMs >= GameConstants.AutoSaveIntervalMs)
                {
                    p.LastSaveAtMs = nowMs;
                    _repo.EnqueueSaveCharacter(p.Record);
                    break;
                }
            }
        }

        // 跳过每第 4 tick 将快照压至约 15Hz，并按 AOI 网格 cell 复用序列化字节数组，避免人群聚集时 O(N²) 重复查询与编码
        if (_tickCount % 4 != 0 && _players.Count > 0)
        {
            var r = GameConstants.AoiRadius;
            _playerDtoCache.Clear();
            _monsterDtoCache.Clear();
            _lootDtoCache.Clear();
            _cellSnapshots.Clear();

            foreach (var p in _players.Values)
            {
                var cellKey = ((int)System.Math.Floor(p.X / GameConstants.AoiGridCellSize), (int)System.Math.Floor(p.Z / GameConstants.AoiGridCellSize));
                if (!_cellSnapshots.TryGetValue(cellKey, out var bytes))
                {
                    _playerGrid.QueryRadius(p.X, p.Z, r, _queryPlayersBuf);
                    var pList = new List<ZonePlayerEntityDto>(_queryPlayersBuf.Count);
                    foreach (var x in _queryPlayersBuf)
                    {
                        if (!_playerDtoCache.TryGetValue(x.CharId, out var dto))
                        {
                            dto = x.ToZoneEntity();
                            _playerDtoCache[x.CharId] = dto;
                        }
                        pList.Add(dto);
                    }

                    _monsterGrid.QueryRadius(p.X, p.Z, r, _queryMonstersBuf);
                    var mList = new List<ZoneMonsterEntityDto>(_queryMonstersBuf.Count);
                    foreach (var x in _queryMonstersBuf)
                    {
                        if (!_monsterDtoCache.TryGetValue(x.Id, out var dto))
                        {
                            dto = x.ToDto();
                            _monsterDtoCache[x.Id] = dto;
                        }
                        mList.Add(dto);
                    }

                    _lootGrid.QueryRadius(p.X, p.Z, r, _queryLootsBuf);
                    var lList = new List<ZoneLootEntityDto>(_queryLootsBuf.Count);
                    foreach (var x in _queryLootsBuf)
                    {
                        if (!_lootDtoCache.TryGetValue(x.Id, out var dto))
                        {
                            dto = x.ToDto();
                            _lootDtoCache[x.Id] = dto;
                        }
                        lList.Add(dto);
                    }

                    var snap = new ZoneSnapshotPacket
                    {
                        MapId = MapId,
                        ServerTimeMs = nowMs,
                        Players = pList,
                        Monsters = mList,
                        Loots = lList,
                    };
                    bytes = PacketEnvelope.Encode(PacketType.ZoneSnapshot, snap);
                    _cellSnapshots[cellKey] = bytes;
                }
                p.SendRaw(PacketType.ZoneSnapshot, bytes);
            }
        }
        foreach (var p in _players.Values)
        {
            if (p.SelfDirty || (_tickCount + p.SelfSyncPhase) % 40 == 0)
            {
                p.SelfDirty = false;
                p.Send(PacketType.PlayerSelf, p.ToSelfSnapshot(nowMs, _parties.GetPartyForChar(p.CharId)));
            }
        }
    }

    private void SendSnapshotToPlayer(PlayerRuntime p, long nowMs)
    {
        var r = GameConstants.AoiRadius;
        _playerGrid.QueryRadius(p.X, p.Z, r, _queryPlayersBuf);
        _monsterGrid.QueryRadius(p.X, p.Z, r, _queryMonstersBuf);
        _lootGrid.QueryRadius(p.X, p.Z, r, _queryLootsBuf);
        var pList = new List<ZonePlayerEntityDto>(_queryPlayersBuf.Count);
        foreach (var x in _queryPlayersBuf) pList.Add(x.ToZoneEntity());
        var mList = new List<ZoneMonsterEntityDto>(_queryMonstersBuf.Count);
        foreach (var x in _queryMonstersBuf) mList.Add(x.ToDto());
        var lList = new List<ZoneLootEntityDto>(_queryLootsBuf.Count);
        foreach (var x in _queryLootsBuf) lList.Add(x.ToDto());
        var snap = new ZoneSnapshotPacket
        {
            MapId = MapId,
            ServerTimeMs = nowMs,
            Players = pList,
            Monsters = mList,
            Loots = lList,
        };
        p.Send(PacketType.ZoneSnapshot, snap);
    }

    private void SendSelfAndMeta(PlayerRuntime p, long nowMs)
    {
        p.Send(PacketType.PlayerSelf, p.ToSelfSnapshot(nowMs, _parties.GetPartyForChar(p.CharId)));
        p.Send(PacketType.TitlesData, new TitlesDataPacket { UnlockedIds = ProgressionSystem.ComputeUnlockedTitles(p), ActiveTitle = p.Record.Row.ActiveTitle });
        p.Send(PacketType.MailListData, new MailListPacket { Mails = _repo.ListMails(p.CharId) });
    }

    private void SendSocialState(PlayerRuntime p) =>
        p.Send(PacketType.SocialStateData, new SocialStatePacket
        {
            Friends = _repo.GetFriends(p.CharId, _sessions.IsOnline),
            Blacklist = _repo.GetBlacklist(p.CharId),
        });

    private void BroadcastCombatEvents(List<CombatEventDto> events)
    {
        if (events.Count == 0) return;
        foreach (var p in _players.Values)
        {
            var scoped = events.Where(e => IsoProjection.Distance2D(p.X, p.Z, e.X, e.Z) <= GameConstants.AoiRadius + 15).ToList();
            if (scoped.Count > 0) p.Send(PacketType.CombatEvents, new CombatEventsPacket { Events = scoped });
        }
    }

    private void BroadcastPartyUpdate(PartyStateDto party)
    {
        foreach (var m in party.Members)
        {
            var op = _manager.FindOnlinePlayerById(m.CharacterId);
            if (op is not null) op.SelfDirty = true;
        }
    }

    public IEnumerable<PlayerRuntime> GetPlayersSnapshot() => _players.Values.ToList();

    private void RecordTickSample(double ms)
    {
        lock (_tickSamplesMs)
        {
            _tickSamplesMs.Enqueue(ms);
            while (_tickSamplesMs.Count > 200) _tickSamplesMs.Dequeue();
        }
    }

    private static long NowMs() => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();

    public async ValueTask DisposeAsync()
    {
        _cts.Cancel();
        try { await _loopTask; } catch { }
        foreach (var p in _players.Values) _repo.SaveCharacterFull(p.Record);
        _cts.Dispose();
    }
}
