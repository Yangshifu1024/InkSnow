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
    private bool _aoiRosterDirty = true;
    private long _lastFullSnapshotTick = -100;
    private readonly List<PlayerRuntime> _playersBuffer = new();
    private readonly List<LootRuntime> _expiredLootsBuffer = new();
    private readonly List<CombatEventDto> _eventsBuffer = new();
    private readonly List<PlayerRuntime> _queryPlayersBuf = new(64);
    private readonly List<MonsterRuntime> _queryMonstersBuf = new(64);
    private readonly List<LootRuntime> _queryLootsBuf = new(32);
    private readonly HashSet<PlayerRuntime> _eventRecipientsBuf = new();
    private readonly Dictionary<string, ZonePlayerEntityDto> _playerDtoCache = new(StringComparer.Ordinal);
    private readonly Dictionary<string, ZoneMonsterEntityDto> _monsterDtoCache = new(StringComparer.Ordinal);
    private readonly Dictionary<string, ZoneLootEntityDto> _lootDtoCache = new(StringComparer.Ordinal);
    private readonly Dictionary<(int Cx, int Cz), byte[]> _cellSnapshots = new();
    private readonly Dictionary<(int Cx, int Cz), byte[]> _cellDeltas = new();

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
        player.MovedOrChangedThisTick = true;
        _aoiRosterDirty = true;
        _players[player.CharId] = player;
        _playerGrid.Update(player.CharId, player, player.X, player.Z);
        SendSnapshotToPlayer(player, nowMs);
        SendSelfAndMeta(player, nowMs);
    });

    public void RemovePlayer(string charId, bool save = true) => Enqueue(() =>
    {
        if (!_players.Remove(charId, out var p)) return;
        _playerGrid.Remove(charId);
        _aoiRosterDirty = true;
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
                int budget = 512;
                while (budget-- > 0 && _inbox.Reader.TryRead(out var action))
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
                    if (System.Math.Abs(moved.X - p.X) > 1e-4 || System.Math.Abs(moved.Z - p.Z) > 1e-4)
                    {
                        p.X = moved.X;
                        p.Z = moved.Z;
                        p.MovedOrChangedThisTick = true;
                        _playerGrid.Update(p.CharId, p, p.X, p.Z);
                    }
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
                if (p.IsQinggongActive)
                {
                    var qgId = GameDataCatalog.Shared.GetQinggongSkillForSect(p.Record.Row.Sect);
                    int drain = 6;
                    if (!string.IsNullOrEmpty(qgId) && GameDataCatalog.Shared.Skills.TryGetValue(qgId, out var qgDef))
                        drain = System.Math.Max(1, (int)System.Math.Round(p.Record.Row.JobTier >= 4 && qgDef.MpCostTier4.HasValue ? qgDef.MpCostTier4.Value : qgDef.MpCost));
                    if (p.Record.Row.Mp < drain)
                    {
                        p.IsQinggongActive = false;
                        p.RecomputeStats(nowMs);
                        p.SendNotice("info", "内力耗尽，轻功已收起");
                    }
                    else
                    {
                        p.Record.Row.Mp -= drain;
                    }
                    p.SelfDirty = true;
                }
            }

            CombatAndAiSystem.TickAutoHunt(p, dt, nowMs, _players, _monsters, _loots, _playerGrid, _monsterGrid, _lootGrid, events);
            _parties.SyncMemberState(p);
        }

        // 2. Monsters AI tick (空图休眠 + 被动空闲怪跳过 + 主动怪 5Hz 分帧索敌)
        CombatAndAiSystem.TickMonsters(dt, nowMs, MapId, _monsters, _players, _monsterGrid, _playerGrid, events, _tickCount, _loots, _lootGrid);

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

        // 动静分离 15Hz 同步：1Hz（或人员进出图 250ms 节流）发全量 ZoneSnapshot（严格限制实体上限防爆 MTU），其余 14Hz 仅发量化 ZoneDelta
        if (_tickCount % 4 != 0 && _players.Count > 0)
        {
            var r = GameConstants.AoiRadius;
            bool sendFull = (_tickCount - _lastFullSnapshotTick >= GameConstants.FullSnapshotTickInterval)
                || (_aoiRosterDirty && _tickCount - _lastFullSnapshotTick >= GameConstants.RosterDirtyMinTickInterval);

            if (sendFull)
            {
                _lastFullSnapshotTick = _tickCount;
                _aoiRosterDirty = false;
                _playerDtoCache.Clear();
                _monsterDtoCache.Clear();
                _lootDtoCache.Clear();
                _cellSnapshots.Clear();

                foreach (var p in _players.Values)
                {
                    var cellKey = ((int)System.Math.Floor(p.X / GameConstants.AoiGridCellSize), (int)System.Math.Floor(p.Z / GameConstants.AoiGridCellSize));
                    if (!_cellSnapshots.TryGetValue(cellKey, out var bytes))
                    {
                        double refX = (cellKey.Item1 + 0.5) * GameConstants.AoiGridCellSize;
                        double refZ = (cellKey.Item2 + 0.5) * GameConstants.AoiGridCellSize;

                        _playerGrid.QueryRadius(p.X, p.Z, r, _queryPlayersBuf);
                        SortPlayersByDistance(_queryPlayersBuf, refX, refZ);
                        int pCap = System.Math.Min(_queryPlayersBuf.Count, GameConstants.MaxAoiPlayersPerSnapshot);
                        var pList = new List<ZonePlayerEntityDto>(pCap);
                        for (int i = 0; i < pCap; i++)
                        {
                            var x = _queryPlayersBuf[i];
                            if (!_playerDtoCache.TryGetValue(x.CharId, out var dto))
                            {
                                dto = x.ToZoneEntity();
                                _playerDtoCache[x.CharId] = dto;
                            }
                            pList.Add(dto);
                        }

                        _monsterGrid.QueryRadius(p.X, p.Z, r, _queryMonstersBuf);
                        SortMonstersForAoi(_queryMonstersBuf, refX, refZ);
                        int mCap = System.Math.Min(_queryMonstersBuf.Count, GameConstants.MaxAoiMonstersPerSnapshot);
                        var mList = new List<ZoneMonsterEntityDto>(mCap);
                        for (int i = 0; i < mCap; i++)
                        {
                            var x = _queryMonstersBuf[i];
                            if (!_monsterDtoCache.TryGetValue(x.Id, out var dto))
                            {
                                dto = x.ToDto();
                                _monsterDtoCache[x.Id] = dto;
                            }
                            mList.Add(dto);
                        }

                        _lootGrid.QueryRadius(p.X, p.Z, r, _queryLootsBuf);
                        SortLootsByDistance(_queryLootsBuf, refX, refZ);
                        int lCap = System.Math.Min(_queryLootsBuf.Count, GameConstants.MaxAoiLootsPerSnapshot);
                        var lList = new List<ZoneLootEntityDto>(lCap);
                        for (int i = 0; i < lCap; i++)
                        {
                            var x = _queryLootsBuf[i];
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
            else
            {
                _cellDeltas.Clear();
                foreach (var p in _players.Values)
                {
                    var cellKey = ((int)System.Math.Floor(p.X / GameConstants.AoiGridCellSize), (int)System.Math.Floor(p.Z / GameConstants.AoiGridCellSize));
                    if (!_cellDeltas.TryGetValue(cellKey, out var bytes))
                    {
                        _playerGrid.QueryRadius(p.X, p.Z, r, _queryPlayersBuf);
                        var pDeltas = new List<EntityDeltaDto>(System.Math.Min(_queryPlayersBuf.Count, GameConstants.MaxAoiPlayersPerSnapshot));
                        for (int i = 0; i < _queryPlayersBuf.Count && pDeltas.Count < GameConstants.MaxAoiPlayersPerSnapshot; i++)
                        {
                            var x = _queryPlayersBuf[i];
                            if (!x.MovedOrChangedThisTick) continue;
                            byte flags = (byte)((x.IsDead ? 1 : 0) | (x.IsRageActive ? 2 : 0) | (x.IsQinggongActive ? 4 : 0) | (x.IsMeditating ? 8 : 0));
                            pDeltas.Add(new EntityDeltaDto
                            {
                                NetId = x.NetId,
                                X100 = Quantize100(x.X),
                                Z100 = Quantize100(x.Z),
                                Yaw100 = Quantize100(x.Yaw),
                                Hp = x.Record.Row.Hp,
                                Flags = flags,
                            });
                        }

                        _monsterGrid.QueryRadius(p.X, p.Z, r, _queryMonstersBuf);
                        var mDeltas = new List<EntityDeltaDto>(System.Math.Min(_queryMonstersBuf.Count, GameConstants.MaxAoiMonstersPerSnapshot));
                        for (int i = 0; i < _queryMonstersBuf.Count && mDeltas.Count < GameConstants.MaxAoiMonstersPerSnapshot; i++)
                        {
                            var x = _queryMonstersBuf[i];
                            if (!x.MovedOrChangedThisTick) continue;
                            byte stBits = (byte)((byte)GameEnumExtensions.ParseWireOrDefault(x.State, MonsterState.Idle) << 4);
                            mDeltas.Add(new EntityDeltaDto
                            {
                                NetId = x.NetId,
                                X100 = Quantize100(x.X),
                                Z100 = Quantize100(x.Z),
                                Yaw100 = Quantize100(x.Yaw),
                                Hp = x.Hp,
                                Flags = stBits,
                            });
                        }

                        if (pDeltas.Count == 0 && mDeltas.Count == 0)
                        {
                            bytes = [];
                        }
                        else
                        {
                            bytes = PacketEnvelope.Encode(PacketType.ZoneDelta, new ZoneDeltaPacket
                            {
                                ServerTimeMs = nowMs,
                                Players = pDeltas,
                                Monsters = mDeltas,
                            });
                        }
                        _cellDeltas[cellKey] = bytes;
                    }
                    if (bytes.Length > 0) p.SendRaw(PacketType.ZoneDelta, bytes);
                }
            }

            foreach (var p in _players.Values) p.MovedOrChangedThisTick = false;
            foreach (var m in _monsters.Values) m.MovedOrChangedThisTick = false;
        }
        foreach (var p in _players.Values)
        {
            if (p.SelfDirty || (_tickCount + p.SelfSyncPhase) % 40 == 0)
            {
                QuestSystem.SyncNonKillObjectives(p);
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
        SortPlayersByDistance(_queryPlayersBuf, p.X, p.Z);
        SortMonstersForAoi(_queryMonstersBuf, p.X, p.Z);
        SortLootsByDistance(_queryLootsBuf, p.X, p.Z);
        int pCap = System.Math.Min(_queryPlayersBuf.Count, GameConstants.MaxAoiPlayersPerSnapshot);
        var pList = new List<ZonePlayerEntityDto>(pCap + 1);
        bool includedSelf = false;
        for (int i = 0; i < pCap; i++)
        {
            var x = _queryPlayersBuf[i];
            if (x.CharId == p.CharId) includedSelf = true;
            pList.Add(x.ToZoneEntity());
        }
        if (!includedSelf) pList.Add(p.ToZoneEntity());
        int mCap = System.Math.Min(_queryMonstersBuf.Count, GameConstants.MaxAoiMonstersPerSnapshot);
        var mList = new List<ZoneMonsterEntityDto>(mCap);
        for (int i = 0; i < mCap; i++) mList.Add(_queryMonstersBuf[i].ToDto());
        int lCap = System.Math.Min(_queryLootsBuf.Count, GameConstants.MaxAoiLootsPerSnapshot);
        var lList = new List<ZoneLootEntityDto>(lCap);
        for (int i = 0; i < lCap; i++) lList.Add(_queryLootsBuf[i].ToDto());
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

    private static void SortMonstersForAoi(List<MonsterRuntime> list, double refX, double refZ)
    {
        if (list.Count <= 1) return;
        list.Sort((a, b) =>
        {
            bool aCombat = a.State == "chase" || !string.IsNullOrEmpty(a.TargetCharId);
            bool bCombat = b.State == "chase" || !string.IsNullOrEmpty(b.TargetCharId);
            if (aCombat != bCombat) return aCombat ? -1 : 1;
            double da = (a.X - refX) * (a.X - refX) + (a.Z - refZ) * (a.Z - refZ);
            double db = (b.X - refX) * (b.X - refX) + (b.Z - refZ) * (b.Z - refZ);
            return da.CompareTo(db);
        });
    }

    private static void SortPlayersByDistance(List<PlayerRuntime> list, double refX, double refZ)
    {
        if (list.Count <= 1) return;
        list.Sort((a, b) =>
        {
            double da = (a.X - refX) * (a.X - refX) + (a.Z - refZ) * (a.Z - refZ);
            double db = (b.X - refX) * (b.X - refX) + (b.Z - refZ) * (b.Z - refZ);
            return da.CompareTo(db);
        });
    }

    private static void SortLootsByDistance(List<LootRuntime> list, double refX, double refZ)
    {
        if (list.Count <= 1) return;
        list.Sort((a, b) =>
        {
            double da = (a.X - refX) * (a.X - refX) + (a.Z - refZ) * (a.Z - refZ);
            double db = (b.X - refX) * (b.X - refX) + (b.Z - refZ) * (b.Z - refZ);
            return da.CompareTo(db);
        });
    }

    private static short Quantize100(double v) =>
        (short)System.Math.Clamp(System.Math.Round(v * 100.0), short.MinValue, short.MaxValue);

    private void BroadcastCombatEvents(List<CombatEventDto> events)
    {
        if (events.Count == 0 || _players.Count == 0) return;
        _eventRecipientsBuf.Clear();
        var radius = GameConstants.AoiRadius + 15;
        for (int i = 0; i < events.Count; i++)
        {
            var ev = events[i];
            _playerGrid.QueryRadius(ev.X, ev.Z, radius, _queryPlayersBuf);
            for (int j = 0; j < _queryPlayersBuf.Count; j++)
                _eventRecipientsBuf.Add(_queryPlayersBuf[j]);
        }
        if (_eventRecipientsBuf.Count == 0) return;
        var bytes = PacketEnvelope.Encode(PacketType.CombatEvents, new CombatEventsPacket { Events = events });
        foreach (var p in _eventRecipientsBuf)
            p.SendRaw(PacketType.CombatEvents, bytes);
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
