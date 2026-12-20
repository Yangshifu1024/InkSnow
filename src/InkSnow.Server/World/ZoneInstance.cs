using System.Diagnostics;
using System.Threading.Channels;
using InkSnow.Server.Persistence;
using InkSnow.Server.Services;
using InkSnow.Server.Systems;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Formulas;
using InkSnow.Shared.Math;
using InkSnow.Shared.Protocol;

namespace InkSnow.Server.World;

public sealed class ZoneInstance : IAsyncDisposable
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
        var events = new List<CombatEventDto>();

        switch (env.Type)
        {
            case PacketType.MoveInput:
            {
                var m = env.DecodePayload<MoveInputPacket>();
                if (m is null || p.IsDead || p.Stall is not null) return;
                if (System.Math.Abs(m.Dx) < 0.01f && System.Math.Abs(m.Dz) < 0.01f)
                {
                    p.HasPendingMove = false;
                    p.MoveDx = 0; p.MoveDz = 0; p.Yaw = m.Yaw;
                }
                else
                {
                    var len = System.MathF.Sqrt(m.Dx * m.Dx + m.Dz * m.Dz);
                    p.HasPendingMove = true;
                    p.MoveDx = m.Dx / System.Math.Max(0.001f, len);
                    p.MoveDz = m.Dz / System.Math.Max(0.001f, len);
                    p.MoveYaw = m.Yaw;
                    p.Yaw = m.Yaw;
                    p.MoveUpdatedAtMs = nowMs;
                    p.IsMeditating = false;
                    p.IsDancing = false;
                    p.RecallEndsAtMs = 0;
                }
                break;
            }
            case PacketType.AttackRequest:
            {
                var atk = env.DecodePayload<AttackRequestPacket>();
                if (atk is null) return;
                CombatAndAiSystem.HandleAttack(p, atk.TargetType, atk.TargetId, atk.SkillId, _players, _monsters, _loots, _monsterGrid, _lootGrid, nowMs, out events);
                BroadcastCombatEvents(events);
                break;
            }
            case PacketType.ToggleQinggong:
            {
                var b = env.DecodePayload<BoolTogglePacket>();
                p.IsQinggongActive = b?.Enabled ?? !p.IsQinggongActive;
                p.RecomputeStats(nowMs);
                p.SelfDirty = true;
                break;
            }
            case PacketType.ToggleMeditate:
            {
                if (p.IsDead) return;
                var b = env.DecodePayload<BoolTogglePacket>();
                p.IsMeditating = b?.Enabled ?? !p.IsMeditating;
                if (p.IsMeditating) { p.HasPendingMove = false; p.IsDancing = false; }
                p.SelfDirty = true;
                break;
            }
            case PacketType.ToggleDance:
            {
                if (p.IsDead) return;
                var b = env.DecodePayload<BoolTogglePacket>();
                p.IsDancing = b?.Enabled ?? !p.IsDancing;
                if (p.IsDancing) { p.HasPendingMove = false; p.IsMeditating = false; }
                p.SelfDirty = true;
                break;
            }
            case PacketType.TriggerBurst:
            {
                if (p.IsDead || p.Record.Row.Rage < 100) { p.SendNotice("error", "怒气未满（需 100）"); return; }
                p.Record.Row.Rage = 0;
                p.IsRageActive = true;
                p.RageEndsAtMs = nowMs + (long)((15.0 + p.Stats.RageDurationBonusSec) * 1000);
                p.RecomputeStats(nowMs);
                p.SelfDirty = true;
                p.SendNotice("info", "气血沸腾，怒气爆发！");
                break;
            }
            case PacketType.StartRecall:
            {
                if (p.IsDead) return;
                if (nowMs < p.RecallCooldownEndsAtMs) { p.SendNotice("error", "回城调息冷却中"); return; }
                if (nowMs < p.CombatEndsAtMs) { p.SendNotice("error", "战斗状态无法回城，请先脱战"); return; }
                p.RecallStartedAtMs = nowMs;
                p.RecallEndsAtMs = nowMs + GameConstants.RecallSkillCastMs;
                p.HasPendingMove = false;
                p.SelfDirty = true;
                break;
            }
            case PacketType.Respawn:
            {
                if (!p.IsDead) return;
                var cfg = GameDataCatalog.Shared.Maps[GameConstants.DefaultMapId];
                p.IsDead = false;
                p.RecomputeStats(nowMs, false);
                p.Record.Row.Hp = p.Stats.MaxHp;
                p.Record.Row.Mp = p.Stats.MaxMp;
                if (p.MapId != cfg.Id)
                {
                    _manager.TransferPlayer(p, cfg.Id, (float)cfg.SpawnPoint.X, (float)cfg.SpawnPoint.Z, 0);
                }
                else
                {
                    p.X = cfg.SpawnPoint.X;
                    p.Z = cfg.SpawnPoint.Z;
                    _playerGrid.Update(p.CharId, p, p.X, p.Z);
                }
                p.SelfDirty = true;
                _repo.SaveCharacterFull(p.Record);
                break;
            }
            case PacketType.TogglePkMode:
            {
                var want = env.DecodePayload<BoolTogglePacket>()?.Enabled ?? (p.Record.Row.PkMode == 0);
                if (!want && p.Record.Row.PkMode == 1 && nowMs - p.Record.Row.PkEnabledAt < GameConstants.PkCooldownMs)
                {
                    p.SendNotice("error", "开启 PK 后需等待 10 分钟方可关闭");
                    return;
                }
                p.Record.Row.PkMode = want ? 1 : 0;
                if (want) p.Record.Row.PkEnabledAt = nowMs;
                p.SelfDirty = true;
                p.SendNotice("info", want ? "已开启自由切磋 PK 模式" : "已关闭 PK 模式");
                break;
            }
            case PacketType.PickupLoot:
            {
                var id = env.DecodePayload<StringIdPacket>()?.Id;
                if (id is not null && _loots.TryGetValue(id, out var loot))
                {
                    if (IsoProjection.Distance2D(p.X, p.Z, loot.X, loot.Z) <= 6.5)
                        CombatAndAiSystem.PickupLoot(p, loot, _loots, _lootGrid, nowMs);
                }
                break;
            }
            case PacketType.EquipItem:
            {
                var uid = env.DecodePayload<StringIdPacket>()?.Id;
                var it = p.Record.Items.FirstOrDefault(i => i.Uid == uid && i.EquippedSlot is null);
                if (it is null || !GameDataCatalog.Shared.Items.TryGetValue(it.ItemId, out var tpl) || !InventoryHelper.IsEquipmentCategory(tpl.Category)) return;
                if (p.Record.Row.Level < tpl.LevelReq) { p.SendNotice("error", $"需要 Lv.{tpl.LevelReq} 方可穿戴"); return; }
                var cur = p.Record.Items.FirstOrDefault(i => i.EquippedSlot == tpl.Category);
                if (cur is not null) cur.EquippedSlot = null;
                it.EquippedSlot = tpl.Category;
                p.RecomputeStats(nowMs);
                p.SelfDirty = true;
                _repo.SaveCharacterFull(p.Record);
                break;
            }
            case PacketType.UnequipItem:
            {
                var slot = env.DecodePayload<StringIdPacket>()?.Id;
                var cur = p.Record.Items.FirstOrDefault(i => i.EquippedSlot == slot);
                if (cur is null) return;
                if (InventoryHelper.UsedBagSlots(p.Record.Items) >= GameConstants.MaxInventorySlots) { p.SendNotice("error", "背包已满"); return; }
                cur.EquippedSlot = null;
                p.RecomputeStats(nowMs);
                p.SelfDirty = true;
                _repo.SaveCharacterFull(p.Record);
                break;
            }
            case PacketType.UseItem:
            {
                var req = env.DecodePayload<UseItemPacket>();
                var it = p.Record.Items.FirstOrDefault(i => i.Uid == req?.ItemUid && i.EquippedSlot is null);
                if (it is null) return;
                if (!CombatAndAiSystem.UseConsumable(p, it.ItemId, nowMs))
                    p.SendNotice("error", "该物品无法直接使用");
                break;
            }
            case PacketType.SellItem:
            {
                var req = env.DecodePayload<SellItemPacket>();
                if (req is null) return;
                var (ok, msg) = ShopAndDyeSystem.SellItem(p, _repo, req.ItemUid, req.Quantity);
                p.SendNotice(ok ? "info" : "error", msg);
                break;
            }
            case PacketType.BatchSellJunk:
            {
                var (ok, msg) = ShopAndDyeSystem.BatchSellJunk(p, _repo);
                p.SendNotice(ok ? "info" : "error", msg);
                break;
            }
            case PacketType.ToggleLockItem:
            {
                var uid = env.DecodePayload<StringIdPacket>()?.Id;
                var it = p.Record.Items.FirstOrDefault(i => i.Uid == uid);
                if (it is not null) { it.Locked = !it.Locked; p.SelfDirty = true; _repo.SaveCharacterFull(p.Record); }
                break;
            }
            case PacketType.SetCloakDye:
            {
                var dye = env.DecodePayload<StringIdPacket>()?.Id ?? "default";
                var (ok, msg) = ShopAndDyeSystem.SetCloakDye(p, _repo, dye);
                p.SendNotice(ok ? "info" : "error", msg);
                break;
            }
            case PacketType.SetHideCloak:
            {
                var hide = env.DecodePayload<BoolTogglePacket>()?.Enabled ?? false;
                ShopAndDyeSystem.SetHideCloak(p, _repo, hide);
                break;
            }
            case PacketType.SetCosmeticOverride:
            {
                var co = env.DecodePayload<CosmeticOverridePacket>();
                if (co is null) return;
                if (co.Slot == "weapon") p.Record.CosmeticOverrides.WeaponVisualId = co.VisualId;
                else if (co.Slot == "cloak") p.Record.CosmeticOverrides.CloakVisualId = co.VisualId;
                else if (co.Slot == "character") p.Record.CosmeticOverrides.CharacterModelKey = co.VisualId;
                p.SelfDirty = true;
                _repo.SaveCharacterFull(p.Record);
                break;
            }
            case PacketType.EnhanceItem:
            {
                var req = env.DecodePayload<EnhanceItemPacket>();
                if (req is null) return;
                var res = ForgeSystem.EnhanceItem(p, _repo, req.ItemUid, req.ProtectCharmUid, req.LuckCharmUid, nowMs);
                p.Send(PacketType.EnhanceResult, res);
                break;
            }
            case PacketType.InheritEnhance:
            {
                var req = env.DecodePayload<InheritEnhancePacket>();
                if (req is null) return;
                var (ok, msg) = ForgeSystem.InheritEnhance(p, _repo, req.SourceItemUid, req.TargetItemUid, nowMs);
                p.SendNotice(ok ? "info" : "error", msg);
                break;
            }
            case PacketType.SalvageItem:
            {
                var uid = env.DecodePayload<StringIdPacket>()?.Id;
                if (uid is null) return;
                var (ok, msg) = ForgeSystem.SalvageItem(p, _repo, uid);
                p.SendNotice(ok ? "info" : "error", msg);
                break;
            }
            case PacketType.BatchSalvage:
            {
                var req = env.DecodePayload<BatchSalvagePacket>();
                if (req is null) return;
                var (ok, msg) = ForgeSystem.BatchSalvage(p, _repo, req.MaxRarity, req.OtherSectOnly);
                p.SendNotice(ok ? "info" : "error", msg);
                break;
            }
            case PacketType.RerollAffix:
            {
                var req = env.DecodePayload<RerollAffixPacket>();
                if (req is null) return;
                var (ok, msg) = ForgeSystem.RerollAffix(p, _repo, req.ItemUid, req.LockIndex, nowMs);
                p.SendNotice(ok ? "info" : "error", msg);
                break;
            }
            case PacketType.CraftEnhanceStone:
            {
                var (ok, msg) = ForgeSystem.CraftEnhanceStone(p, _repo);
                p.SendNotice(ok ? "info" : "error", msg);
                break;
            }
            case PacketType.AllocateQigong:
            {
                var req = env.DecodePayload<AllocateStatPacket>();
                if (req is null || !GameDataCatalog.Shared.Qigongs.TryGetValue(req.Key, out var qDef)) return;
                var amt = System.Math.Clamp(req.Amount, 1, p.Record.Row.QigongPoints);
                var cur = p.Record.Qigong.GetValueOrDefault(req.Key);
                var add = System.Math.Min(amt, qDef.MaxLevel - cur);
                if (add <= 0 || p.Record.Row.QigongPoints < add) return;
                p.Record.Qigong[req.Key] = cur + add;
                p.Record.Row.QigongPoints -= add;
                p.RecomputeStats(nowMs);
                p.SelfDirty = true;
                _repo.SaveCharacterFull(p.Record);
                break;
            }
            case PacketType.ResetQigong:
            {
                int refunded = p.Record.Qigong.Values.Sum();
                foreach (var k in p.Record.Qigong.Keys.ToList()) p.Record.Qigong[k] = 0;
                p.Record.Row.QigongPoints += refunded;
                p.RecomputeStats(nowMs);
                p.SelfDirty = true;
                _repo.SaveCharacterFull(p.Record);
                p.SendNotice("info", $"气功已重置，返还 {refunded} 点");
                break;
            }
            case PacketType.AllocateParagon:
            {
                var req = env.DecodePayload<AllocateStatPacket>();
                if (req is null) return;
                var amt = System.Math.Clamp(req.Amount, 1, p.Record.Row.ParagonPoints);
                if (amt <= 0 || p.Record.Row.ParagonPoints < amt) return;
                if (req.Key == "vitality") p.Record.Paragon.Vitality += amt;
                else if (req.Key == "might") p.Record.Paragon.Might += amt;
                else if (req.Key == "fortune") p.Record.Paragon.Fortune += amt;
                else return;
                p.Record.Row.ParagonPoints -= amt;
                p.RecomputeStats(nowMs);
                p.SelfDirty = true;
                _repo.SaveCharacterFull(p.Record);
                break;
            }
            case PacketType.UpdateHotbar:
            {
                var hb = env.DecodePayload<HotbarConfig>();
                if (hb is null) return;
                p.Record.Hotbar = hb;
                p.SelfDirty = true;
                _repo.SaveCharacterFull(p.Record);
                break;
            }
            case PacketType.UpdateAutoSettings:
            {
                var ac = env.DecodePayload<AutoSettings>();
                if (ac is null) return;
                p.Record.AutoSettings = ac;
                p.SelfDirty = true;
                _repo.SaveCharacterFull(p.Record);
                break;
            }
            case PacketType.ToggleAutoHunt:
            {
                var en = env.DecodePayload<BoolTogglePacket>()?.Enabled ?? !p.Record.AutoSettings.Enabled;
                p.Record.AutoSettings.Enabled = en;
                p.SelfDirty = true;
                p.SendNotice("info", en ? "已开启自动挂机" : "已停止自动挂机");
                break;
            }
            case PacketType.InteractNpc:
            {
                var npcId = env.DecodePayload<StringIdPacket>()?.Id;
                if (npcId is null || !GameDataCatalog.Shared.NpcsById.TryGetValue(npcId, out var npc)) return;
                QuestSystem.OnTalkNpc(p, npcId);
                p.Send(PacketType.NpcDialogue, new NpcDialogueDto
                {
                    NpcId = npc.Id,
                    Name = npc.Name,
                    Title = npc.Title,
                    Greeting = npc.Greeting,
                    Services = npc.Services,
                    ShopItemIds = GameDataCatalog.Shared.GetNpcShopItems(npc.Id),
                    Quests = QuestSystem.GetAvailableAndActiveForNpc(p, npc.Id),
                    CanTransfer = npc.Services.Contains("transfer") && p.Record.Row.JobTier < 5,
                    TransferTargetTier = p.Record.Row.JobTier + 1,
                });
                break;
            }
            case PacketType.AcceptQuest:
            {
                var qid = env.DecodePayload<StringIdPacket>()?.Id;
                if (qid is null) return;
                var (ok, err) = QuestSystem.AcceptQuest(p, qid);
                if (!ok) p.SendNotice("error", err ?? "接取失败");
                else _repo.SaveCharacterFull(p.Record);
                break;
            }
            case PacketType.CompleteQuest:
            {
                var qid = env.DecodePayload<StringIdPacket>()?.Id;
                if (qid is null) return;
                var (ok, err) = QuestSystem.CompleteQuest(p, qid, nowMs, out var qEvs);
                if (!ok) p.SendNotice("error", err ?? "交付失败");
                else { _repo.SaveCharacterFull(p.Record); BroadcastCombatEvents(qEvs); }
                break;
            }
            case PacketType.AbandonQuest:
            {
                var qid = env.DecodePayload<StringIdPacket>()?.Id;
                if (qid is not null && QuestSystem.AbandonQuest(p, qid)) _repo.SaveCharacterFull(p.Record);
                break;
            }
            case PacketType.BuyNpcItem:
            {
                var req = env.DecodePayload<BuyNpcItemPacket>();
                if (req is null) return;
                var (ok, msg) = ShopAndDyeSystem.BuyFromNpc(p, _repo, req.NpcId, req.ItemId, req.Quantity);
                p.SendNotice(ok ? "info" : "error", msg);
                break;
            }
            case PacketType.RequestTransferFaction:
            {
                var req = env.DecodePayload<TransferFactionPacket>();
                var (ok, err) = ProgressionSystem.TransferJobTier(p, req?.Faction, nowMs);
                if (!ok) { p.SendNotice("error", err ?? "转职失败"); return; }
                QuestSystem.OnFactionJoined(p, p.Record.Row.Faction);
                _repo.SaveCharacterFull(p.Record);
                p.SendNotice("info", $"恭喜完成 {p.Record.Row.JobTier} 转突破！");
                break;
            }
            case PacketType.RequestMapTransfer:
            {
                var req = env.DecodePayload<MapTransferPacket>();
                if (req is null || !GameDataCatalog.Shared.Maps.TryGetValue(req.TargetMapId, out var dest)) return;
                if (p.Record.Row.Level < dest.MinLevelReq) { p.SendNotice("error", $"进入{dest.Name}需要 Lv.{dest.MinLevelReq}"); return; }
                if (dest.RequiresTransfer1 && p.Record.Row.JobTier < 1) { p.SendNotice("error", $"进入{dest.Name}需先完成一转分宗"); return; }
                var tx = req.X == 0 && req.Z == 0 ? (float)dest.SpawnPoint.X : req.X;
                var tz = req.X == 0 && req.Z == 0 ? (float)dest.SpawnPoint.Z : req.Z;
                _manager.TransferPlayer(p, dest.Id, tx, tz, req.ParagonTier);
                break;
            }
            case PacketType.OpenStall:
            {
                var req = env.DecodePayload<StallOpenPacket>();
                var (ok, msg) = StallSystem.OpenStall(p, req?.Title ?? "");
                p.SendNotice(ok ? "info" : "error", msg);
                break;
            }
            case PacketType.CloseStall:
                StallSystem.CloseStall(p);
                p.SendNotice("info", "已收摊");
                break;
            case PacketType.StallAddSlot:
            {
                var req = env.DecodePayload<StallAddSlotPacket>();
                if (req is null) return;
                var (ok, msg) = StallSystem.AddSlot(p, req.ItemUid, req.Price);
                p.SendNotice(ok ? "info" : "error", msg);
                break;
            }
            case PacketType.StallRemoveSlot:
            {
                var req = env.DecodePayload<StringIdPacket>();
                if (req is not null && int.TryParse(req.Id, out var idx))
                {
                    var (ok, msg) = StallSystem.RemoveSlot(p, idx);
                    p.SendNotice(ok ? "info" : "error", msg);
                }
                break;
            }
            case PacketType.RequestStallList:
            {
                var list = _players.Values.Where(x => x.Stall is not null).Select(x => new StallSummaryDto
                {
                    OwnerCharacterId = x.CharId, OwnerName = x.Name, OwnerLevel = x.Record.Row.Level,
                    Title = x.Stall!.Title, ItemCount = x.Stall.Slots.Count, X = (float)x.X, Z = (float)x.Z,
                }).ToList();
                p.Send(PacketType.StallListData, new StallListPacket { Stalls = list });
                break;
            }
            case PacketType.InspectStall:
            {
                var sellerId = env.DecodePayload<StringIdPacket>()?.Id;
                var seller = sellerId is not null ? _players.GetValueOrDefault(sellerId) : null;
                p.Send(PacketType.StallData, new StallDataPacket { Stall = seller?.Stall });
                break;
            }
            case PacketType.BuyStallSlot:
            {
                var req = env.DecodePayload<StallBuySlotPacket>();
                if (req is null || !_players.TryGetValue(req.SellerCharId, out var seller)) return;
                var (ok, msg) = StallSystem.BuySlot(p, seller, req.SlotIndex, _repo);
                p.SendNotice(ok ? "info" : "error", msg);
                p.Send(PacketType.StallData, new StallDataPacket { Stall = seller.Stall });
                break;
            }
            case PacketType.PartyCreate:
                _parties.CreateOrGetParty(p);
                break;
            case PacketType.PartyInvite:
            {
                var targetName = env.DecodePayload<StringIdPacket>()?.Id;
                if (string.IsNullOrWhiteSpace(targetName)) return;
                var target = _manager.FindOnlinePlayerByName(targetName);
                if (target is null) { p.SendNotice("error", "对方不在线或不存在"); return; }
                var (ok, err, party) = _parties.CreateInvite(p, target.CharId);
                if (!ok) { p.SendNotice("error", err ?? "邀请失败"); return; }
                target.Send(PacketType.PartyInviteReceived, new PartyInvitePacket { PartyId = party!.Id, InviterName = p.Name });
                p.SendNotice("info", $"已向 {target.Name} 发送组队邀请");
                break;
            }
            case PacketType.PartyAcceptInvite:
            {
                var partyId = env.DecodePayload<StringIdPacket>()?.Id;
                if (partyId is null) return;
                var (ok, err, party) = _parties.AcceptInvite(p, partyId);
                if (!ok) p.SendNotice("error", err ?? "入队失败");
                else BroadcastPartyUpdate(party!);
                break;
            }
            case PacketType.PartyDeclineInvite:
                _parties.DeclineInvite(p.CharId);
                break;
            case PacketType.PartyLeave:
            {
                var rem = _parties.LeaveParty(p);
                if (rem is not null) BroadcastPartyUpdate(rem);
                break;
            }
            case PacketType.PartyKick:
            {
                var targetId = env.DecodePayload<StringIdPacket>()?.Id;
                if (targetId is null) return;
                var (ok, err, party) = _parties.KickMember(p, targetId);
                if (!ok) { p.SendNotice("error", err ?? "操作失败"); return; }
                var kicked = _manager.FindOnlinePlayerById(targetId);
                if (kicked is not null) { kicked.PartyId = null; kicked.SelfDirty = true; kicked.SendNotice("info", "你已被移出队伍"); }
                BroadcastPartyUpdate(party!);
                break;
            }
            case PacketType.PartyTransferLeader:
            {
                var targetId = env.DecodePayload<StringIdPacket>()?.Id;
                if (targetId is null) return;
                var (ok, err, party) = _parties.TransferLeader(p, targetId);
                if (!ok) p.SendNotice("error", err ?? "操作失败");
                else BroadcastPartyUpdate(party!);
                break;
            }
            case PacketType.InspectPlayer:
            {
                var targetId = env.DecodePayload<StringIdPacket>()?.Id;
                var target = targetId is not null ? _manager.FindOnlinePlayerById(targetId) : null;
                if (target is null) { p.SendNotice("error", "对方已离去"); return; }
                var eq = target.Record.Items.Where(i => i.EquippedSlot is not null).ToDictionary(i => i.EquippedSlot!, i => i);
                p.Send(PacketType.PlayerInspectData, new PlayerInspectDto
                {
                    CharacterId = target.CharId, Name = target.Name, Sect = target.Record.Row.Sect,
                    Gender = target.Record.Row.Gender, Faction = target.Record.Row.Faction,
                    JobTier = target.Record.Row.JobTier, Level = target.Record.Row.Level,
                    ParagonLevel = target.Record.Row.ParagonLevel, ActiveTitle = target.Record.Row.ActiveTitle,
                    GuildName = target.GuildName, Hp = target.Record.Row.Hp, MaxHp = target.Stats.MaxHp,
                    Mp = target.Record.Row.Mp, MaxMp = target.Stats.MaxMp, PkMode = target.Record.Row.PkMode == 1,
                    HideCloak = target.Record.Row.HideCloak == 1, CloakDye = target.Record.Row.CloakDye,
                    PartyId = target.PartyId, StallTitle = target.Stall?.Title, Equipped = eq, Stats = target.Stats,
                });
                break;
            }
            case PacketType.FriendAdd:
            {
                var name = env.DecodePayload<StringIdPacket>()?.Id;
                var target = string.IsNullOrWhiteSpace(name) ? null : _repo.FindCharacterByName(name.Trim());
                if (target is null || target.Id == p.CharId) { p.SendNotice("error", "未找到该侠客"); return; }
                _repo.AddFriend(p.CharId, target.Id);
                SendSocialState(p);
                p.SendNotice("info", $"已添加 {target.Name} 为好友");
                break;
            }
            case PacketType.FriendRemove:
            {
                var id = env.DecodePayload<StringIdPacket>()?.Id;
                if (id is not null) _repo.RemoveFriend(p.CharId, id);
                SendSocialState(p);
                break;
            }
            case PacketType.BlacklistAdd:
            {
                var name = env.DecodePayload<StringIdPacket>()?.Id;
                var target = string.IsNullOrWhiteSpace(name) ? null : _repo.FindCharacterByName(name.Trim());
                if (target is null || target.Id == p.CharId) return;
                _repo.AddBlacklist(p.CharId, target.Id);
                SendSocialState(p);
                break;
            }
            case PacketType.BlacklistRemove:
            {
                var id = env.DecodePayload<StringIdPacket>()?.Id;
                if (id is not null) _repo.RemoveBlacklist(p.CharId, id);
                SendSocialState(p);
                break;
            }
            case PacketType.RequestSocialState:
                SendSocialState(p);
                break;
            case PacketType.GuildCreate:
            {
                var name = env.DecodePayload<GuildCreatePacket>()?.Name?.Trim() ?? "";
                if (name.Length < 2 || name.Length > 10) { p.SendNotice("error", "帮派名须为 2–10 字"); return; }
                if (p.Record.Row.Gold < GameConstants.GuildCreateGoldCost) { p.SendNotice("error", $"创建帮派需碎银 {GameConstants.GuildCreateGoldCost}"); return; }
                if (_repo.GetGuildInfoForCharacter(p.CharId, _sessions.IsOnline) is not null) { p.SendNotice("error", "你已加入帮派"); return; }
                p.Record.Row.Gold -= GameConstants.GuildCreateGoldCost;
                var g = _repo.CreateGuild(p.CharId, name, p.Record.Row.Faction, _sessions.IsOnline);
                p.GuildName = g.Name;
                p.SelfDirty = true;
                _repo.SaveCharacterFull(p.Record);
                p.Send(PacketType.GuildInfoData, g);
                break;
            }
            case PacketType.GuildJoin:
            {
                var gid = env.DecodePayload<StringIdPacket>()?.Id;
                if (gid is null || _repo.GetGuildInfoForCharacter(p.CharId, _sessions.IsOnline) is not null) return;
                if (!_repo.JoinGuild(p.CharId, gid)) { p.SendNotice("error", "加入失败或帮派已满"); return; }
                var g = _repo.GetGuildInfoForCharacter(p.CharId, _sessions.IsOnline);
                p.GuildName = g?.Name;
                if (g is not null) p.Send(PacketType.GuildInfoData, g);
                break;
            }
            case PacketType.GuildLeave:
                _repo.LeaveGuild(p.CharId);
                p.GuildName = null;
                p.Send(PacketType.GuildListData, new GuildListPacket { Guilds = _repo.ListGuilds() });
                break;
            case PacketType.GuildCheckin:
            {
                if (!_repo.GuildCheckin(p.CharId)) { p.SendNotice("error", "今日已签到"); return; }
                p.Record.Row.Gold += GameConstants.GuildCheckinGoldReward;
                p.SelfDirty = true;
                _repo.SaveCharacterFull(p.Record);
                var g = _repo.GetGuildInfoForCharacter(p.CharId, _sessions.IsOnline);
                if (g is not null) p.Send(PacketType.GuildInfoData, g);
                p.SendNotice("info", $"帮派签到成功，碎银 +{GameConstants.GuildCheckinGoldReward}");
                break;
            }
            case PacketType.GuildUpdateNotice:
            {
                var notice = env.DecodePayload<StringIdPacket>()?.Id ?? "";
                if (_repo.UpdateGuildNotice(p.CharId, notice))
                {
                    var g = _repo.GetGuildInfoForCharacter(p.CharId, _sessions.IsOnline);
                    if (g is not null) p.Send(PacketType.GuildInfoData, g);
                }
                break;
            }
            case PacketType.RequestGuildList:
            {
                p.Send(PacketType.GuildListData, new GuildListPacket { Guilds = _repo.ListGuilds() });
                var g = _repo.GetGuildInfoForCharacter(p.CharId, _sessions.IsOnline);
                if (g is not null) p.Send(PacketType.GuildInfoData, g);
                break;
            }
            case PacketType.ChatSend:
            {
                var req = env.DecodePayload<ChatSendPacket>();
                if (req is null || string.IsNullOrWhiteSpace(req.Content)) return;
                var msg = new ChatMessageDto
                {
                    Id = Guid.NewGuid().ToString("N")[..10],
                    Channel = req.Channel,
                    SenderId = p.CharId,
                    SenderName = p.Name,
                    RecipientName = req.RecipientName,
                    Faction = p.Record.Row.Faction,
                    Content = req.Content.Trim().Length > 200 ? req.Content.Trim()[..200] : req.Content.Trim(),
                    Timestamp = nowMs,
                };
                _manager.BroadcastChat(msg, p);
                break;
            }
            case PacketType.RequestLeaderboard:
            {
                var cat = env.DecodePayload<StringIdPacket>()?.Id ?? "level";
                p.Send(PacketType.LeaderboardData, _repo.GetLeaderboard(cat));
                break;
            }
            case PacketType.RequestTitles:
                p.Send(PacketType.TitlesData, new TitlesDataPacket { UnlockedIds = ProgressionSystem.ComputeUnlockedTitles(p), ActiveTitle = p.Record.Row.ActiveTitle });
                break;
            case PacketType.EquipTitle:
            {
                var tid = env.DecodePayload<StringIdPacket>()?.Id ?? "";
                var unlocked = ProgressionSystem.ComputeUnlockedTitles(p);
                if (tid == "" || unlocked.Contains(tid))
                {
                    p.Record.Row.ActiveTitle = tid;
                    p.SelfDirty = true;
                    _repo.SaveCharacterFull(p.Record);
                    p.Send(PacketType.TitlesData, new TitlesDataPacket { UnlockedIds = unlocked, ActiveTitle = tid });
                }
                break;
            }
            case PacketType.RequestMailList:
                p.Send(PacketType.MailListData, new MailListPacket { Mails = _repo.ListMails(p.CharId) });
                break;
            case PacketType.ClaimMail:
            {
                var mid = env.DecodePayload<StringIdPacket>()?.Id;
                if (mid is null) return;
                var m = _repo.ClaimMail(p.CharId, mid);
                if (m is null) { p.SendNotice("error", "邮件已领取或不存在"); return; }
                p.Record.Row.Gold += m.Gold;
                foreach (var att in m.Items) InventoryHelper.AddItem(p.Record.Items, att.ItemId, att.Quantity, att.Rarity);
                p.SelfDirty = true;
                _repo.SaveCharacterFull(p.Record);
                p.Send(PacketType.MailListData, new MailListPacket { Mails = _repo.ListMails(p.CharId) });
                p.SendNotice("info", $"领取邮件「{m.Title}」附件成功");
                break;
            }
            case PacketType.DeleteMail:
            {
                var mid = env.DecodePayload<StringIdPacket>()?.Id;
                if (mid is not null) _repo.DeleteMail(p.CharId, mid);
                p.Send(PacketType.MailListData, new MailListPacket { Mails = _repo.ListMails(p.CharId) });
                break;
            }
            case PacketType.GmCommand:
            {
                var cmd = env.DecodePayload<GmCommandPacket>()?.Command ?? "";
                var res = CombatAndAiSystem.ExecuteGmCommand(p, cmd, nowMs, (mapId, x, z) => _manager.TransferPlayer(p, mapId, x, z, 0));
                p.SendNotice("info", $"[GM] {res}");
                _repo.SaveCharacterFull(p.Record);
                break;
            }
        }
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
                if (nowMs - p.MoveUpdatedAtMs > 180)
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
            if (!p.IsDead && nowMs - p.LastRegenAtMs >= 1000)
            {
                p.LastRegenAtMs = nowMs;
                bool outOfCombat = nowMs >= p.CombatEndsAtMs;
                if (outOfCombat || p.IsMeditating)
                {
                    double rate = p.IsMeditating ? 0.08 : 0.03;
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

            // Periodic save handled amortized outside per-player loop
        }

        // 2. Monsters AI tick
        CombatAndAiSystem.TickMonsters(dt, nowMs, MapId, _monsters, _players, _monsterGrid, events);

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

        // Periodic save check moved off hot broadcast path: save only 1 player per 5 ticks (amortized)
        if (_tickCount % 5 == 0)
        {
            foreach (var p in _players.Values)
            {
                if (nowMs - p.LastSaveAtMs >= 30_000)
                {
                    p.LastSaveAtMs = nowMs;
                    _repo.SaveCharacterFull(p.Record);
                    break;
                }
            }
        }

        // 4. Broadcast AOI snapshots at ~15Hz (every tick skips redundant 4th tick) with lazy per-entity DTO caching
        if (_tickCount % 4 != 0 && _players.Count > 0)
        {
            var r = GameConstants.AoiRadius;
            _playerDtoCache.Clear();
            _monsterDtoCache.Clear();
            _lootDtoCache.Clear();
            _cellSnapshots.Clear();

            // Group players by AOI cell to avoid redundant O(N^2) spatial queries when crowded
            foreach (var p in _players.Values)
            {
                var cellKey = ((int)System.Math.Floor(p.X / GameConstants.AoiGridCellSize), (int)System.Math.Floor(p.Z / GameConstants.AoiGridCellSize));
                if (!_cellSnapshots.TryGetValue(cellKey, out var bytes))
                {
                    var pHits = _playerGrid.QueryRadius(p.X, p.Z, r);
                    var pList = new List<ZonePlayerEntityDto>(pHits.Count);
                    foreach (var x in pHits)
                    {
                        if (!_playerDtoCache.TryGetValue(x.CharId, out var dto))
                        {
                            dto = x.ToZoneEntity();
                            _playerDtoCache[x.CharId] = dto;
                        }
                        pList.Add(dto);
                    }

                    var mHits = _monsterGrid.QueryRadius(p.X, p.Z, r);
                    var mList = new List<ZoneMonsterEntityDto>(mHits.Count);
                    foreach (var x in mHits)
                    {
                        if (!_monsterDtoCache.TryGetValue(x.Id, out var dto))
                        {
                            dto = x.ToDto();
                            _monsterDtoCache[x.Id] = dto;
                        }
                        mList.Add(dto);
                    }

                    var lHits = _lootGrid.QueryRadius(p.X, p.Z, r);
                    var lList = new List<ZoneLootEntityDto>(lHits.Count);
                    foreach (var x in lHits)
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
        var snap = new ZoneSnapshotPacket
        {
            MapId = MapId,
            ServerTimeMs = nowMs,
            Players = _playerGrid.QueryRadius(p.X, p.Z, r).Select(x => x.ToZoneEntity()).ToList(),
            Monsters = _monsterGrid.QueryRadius(p.X, p.Z, r).Select(x => x.ToDto()).ToList(),
            Loots = _lootGrid.QueryRadius(p.X, p.Z, r).Select(x => x.ToDto()).ToList(),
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
