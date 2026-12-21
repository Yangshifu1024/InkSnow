using InkSnow.Server.Persistence;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Formulas;
using InkSnow.Shared.Protocol;

namespace InkSnow.Server.World;

public sealed class PlayerRuntime
{
    private static int _nextNetId;
    public uint NetId { get; } = (uint)Interlocked.Increment(ref _nextNetId);
    public bool MovedOrChangedThisTick { get; set; } = true;

    public required string SessionId { get; init; }
    public required string AccountId { get; init; }
    public required FullCharacterRecord Record { get; init; }
    public required Action<PacketType, byte[]> SendRaw { get; init; }
    public required Func<string, int, Task> DisconnectAsync { get; init; }

    public string CharId => Record.Row.Id;
    public string Name => Record.Row.Name;
    public string MapId => Record.Row.MapId;
    public int ParagonTier { get; set; }

    public double X { get => Record.Row.X; set => Record.Row.X = value; }
    public double Z { get => Record.Row.Z; set => Record.Row.Z = value; }
    public float Yaw { get; set; }
    public bool IsDead { get; set; }
    public bool IsRageActive { get; set; }
    public long RageEndsAtMs { get; set; }
    public bool IsQinggongActive { get; set; }
    public bool IsMeditating { get; set; }
    public bool IsDancing { get; set; }
    public int ShieldHp { get; set; }
    public long ShieldEndsAtMs { get; set; }
    public long BattleShoutEndsAtMs { get; set; }
    public long GuaranteedCritEndsAtMs { get; set; }
    public long DodgeCounterEndsAtMs { get; set; }
    public long CombatEndsAtMs { get; set; }
    public long PvpCombatEndsAtMs { get; set; }
    public double NextHitDamageBonus { get; set; }
    public double NextHitCritDmgBonus { get; set; }
    public string? DialogueNpcId { get; set; }
    public bool WaitingForRecall { get; set; }

    public bool CanReachNpc(string npcId) =>
        !IsDead && GameDataCatalog.Shared.NpcsById.TryGetValue(npcId, out var npc)
        && npc.MapId == MapId && InkSnow.Shared.Math.IsoProjection.Distance2D(X, Z, npc.X, npc.Z) <= 6;

    public bool TalkingTo(string npcId) => DialogueNpcId == npcId && CanReachNpc(npcId);

    public long RecallEndsAtMs { get; set; }
    public long RecallStartedAtMs { get; set; }
    public long RecallCooldownEndsAtMs { get; set; }
    public long LastAutoAttackAtMs { get; set; }
    public long LastPotionAtMs { get; set; }
    public long LastRegenAtMs { get; set; }
    public long LastSaveAtMs { get; set; }
    public int SelfSyncPhase { get; set; }
    public string? AutoTargetMonsterId { get; set; }
    public int AutoStuckTicks { get; set; }
    public string? PartyId { get; set; }
    public string? GuildName { get; set; }
    public Dictionary<string, long> Cooldowns { get; } = new(StringComparer.Ordinal);

    // Pending move (kept alive until explicit stop or >180ms timeout — never cleared every tick!)
    public bool HasPendingMove { get; set; }
    public float MoveDx { get; set; }
    public float MoveDz { get; set; }
    public float MoveYaw { get; set; }
    public long MoveUpdatedAtMs { get; set; }

    // Player stall
    public StallSnapshotDto? Stall { get; set; }

    public DerivedStats Stats { get; set; } = new();
    public bool SelfDirty { get; set; } = true;

    public int GetEffectiveQigongLevel(string qigongId)
    {
        if (!Record.Qigong.TryGetValue(qigongId, out var v) || v <= 0) return 0;
        return System.Math.Clamp(v, 0, 40) + Stats.ExtraQigongLevels;
    }

    public void Send<T>(PacketType type, T payload) => SendRaw(type, PacketEnvelope.Encode(type, payload));
    public void SendNotice(string level, string message) =>
        Send(PacketType.SystemNotice, new SystemNoticePacket { Level = GameEnumExtensions.ParseWireOrDefault(level, NoticeLevel.Info), Message = message });

    public void RecomputeStats(long nowMs, bool clampHpMp = true)
    {
        var equipped = Record.Items.Where(i => i.EquippedSlot is not null);
        Stats = GameFormulas.ComputeDerivedStats(
            Record.Row.Sect,
            Record.Row.Level,
            Record.Row.JobTier,
            Record.Qigong,
            Record.Paragon,
            equipped,
            IsRageActive && nowMs < RageEndsAtMs,
            IsQinggongActive,
            nowMs < BattleShoutEndsAtMs);
        if (clampHpMp)
        {
            Record.Row.Hp = System.Math.Clamp(Record.Row.Hp, IsDead ? 0 : 1, Stats.MaxHp);
            Record.Row.Mp = System.Math.Clamp(Record.Row.Mp, 0, Stats.MaxMp);
        }
    }

    public ZonePlayerEntityDto ToZoneEntity()
    {
        var wp = Record.Items.FirstOrDefault(i => i.EquippedSlot == ItemCategory.Weapon);
        var clk = Record.Items.FirstOrDefault(i => i.EquippedSlot == ItemCategory.Cloak);
        var wpVisual = Record.CosmeticOverrides.WeaponVisualId ?? wp?.ItemId;
        var clkVisual = Record.CosmeticOverrides.CloakVisualId ?? clk?.ItemId;
        return new ZonePlayerEntityDto
        {
            SessionId = SessionId,
            CharId = CharId,
            Name = Name,
            Sect = Record.Row.Sect,
            Gender = Record.Row.Gender,
            Faction = Record.Row.Faction,
            JobTier = Record.Row.JobTier,
            Level = Record.Row.Level,
            X = (float)X,
            Z = (float)Z,
            Yaw = Yaw,
            Hp = Record.Row.Hp,
            MaxHp = Stats.MaxHp,
            Mp = Record.Row.Mp,
            MaxMp = Stats.MaxMp,
            IsDead = IsDead,
            IsRage = IsRageActive,
            IsQinggong = IsQinggongActive,
            IsMeditating = IsMeditating,
            IsDancing = IsDancing,
            PkMode = Record.Row.PkMode == 1,
            CloakDye = Record.Row.CloakDye,
            HideCloak = Record.Row.HideCloak == 1,
            CloakId = clkVisual,
            WeaponItemId = wpVisual,
            WeaponEnhance = wp?.EnhanceLevel ?? 0,
            ActiveTitle = Record.Row.ActiveTitle,
            GuildName = GuildName,
            PartyId = PartyId,
            StallTitle = Stall?.Title,
            NetId = NetId,
        };
    }

    public PlayerSelfSnapshot ToSelfSnapshot(long nowMs, PartyStateDto? party)
    {
        var pkRem = Record.Row.PkMode == 1
            ? System.Math.Max(0, GameConstants.PkCooldownMs - (nowMs - Record.Row.PkEnabledAt))
            : 0;
        var equipped = new Dictionary<string, ItemInstance>(StringComparer.Ordinal);
        var inv = new List<ItemInstance>();
        foreach (var it in Record.Items)
        {
            if (it.EquippedSlot is not null) equipped[it.EquippedSlot.Value.ToWireName()] = it;
            else inv.Add(it);
        }

        return new PlayerSelfSnapshot
        {
            Id = CharId,
            Name = Name,
            Sect = Record.Row.Sect,
            Gender = Record.Row.Gender,
            Faction = Record.Row.Faction,
            JobTier = Record.Row.JobTier,
            Level = Record.Row.Level,
            Exp = Record.Row.Exp,
            ExpToNext = GameFormulas.ExpToNextLevel(Record.Row.Level),
            IsLevelLocked = GameFormulas.IsLevelLockedByTier(Record.Row.Level, Record.Row.JobTier),
            ParagonLevel = Record.Row.ParagonLevel,
            ParagonExp = Record.Row.ParagonExp,
            ParagonExpToNext = GameFormulas.ExpRequiredForParagon(Record.Row.ParagonLevel),
            ParagonPoints = Record.Row.ParagonPoints,
            Paragon = Record.Paragon,
            QigongPoints = Record.Row.QigongPoints,
            Qigong = new Dictionary<string, int>(Record.Qigong),
            Gold = Record.Row.Gold,
            MapId = Record.Row.MapId,
            ParagonTier = ParagonTier,
            X = (float)X,
            Z = (float)Z,
            Hp = Record.Row.Hp,
            MaxHp = Stats.MaxHp,
            Mp = Record.Row.Mp,
            MaxMp = Stats.MaxMp,
            Rage = Record.Row.Rage,
            IsRageActive = IsRageActive,
            IsQinggongActive = IsQinggongActive,
            IsMeditating = IsMeditating,
            IsDancing = IsDancing,
            ActiveCast = RecallEndsAtMs > nowMs
                ? new ActiveCastDto { Kind = ActiveCastKind.Recall, Label = "回城调息", StartedAt = RecallStartedAtMs, EndsAt = RecallEndsAtMs }
                : null,
            RecallCooldownEndsAt = RecallCooldownEndsAtMs,
            CombatEndsAt = CombatEndsAtMs,
            PkMode = Record.Row.PkMode == 1,
            PkCooldownRemainingMs = pkRem,
            CloakDye = Record.Row.CloakDye,
            HideCloak = Record.Row.HideCloak == 1,
            CosmeticOverrides = Record.CosmeticOverrides,
            ActiveTitle = Record.Row.ActiveTitle,
            Equipped = equipped,
            Inventory = inv,
            Quests = Record.Quests.ToList(),
            Cooldowns = new Dictionary<string, long>(Cooldowns),
            Stats = Stats,
            ShieldHp = nowMs < ShieldEndsAtMs ? ShieldHp : 0,
            Hotbar = Record.Hotbar,
            AutoSettings = Record.AutoSettings,
            AutoTargetMonsterId = AutoTargetMonsterId,
            Party = party,
            Stall = Stall,
        };
    }
}

public sealed class MonsterRuntime
{
    private static int _nextNetId;
    public uint NetId { get; } = (uint)Interlocked.Increment(ref _nextNetId);
    public int AiPhase { get; init; }
    public bool MovedOrChangedThisTick { get; set; } = true;

    public required string Id { get; init; }
    public required MonsterTemplate Template { get; init; }
    public required string MapId { get; init; }
    public double SpawnX { get; init; }
    public double SpawnZ { get; init; }
    public double X { get; set; }
    public double Z { get; set; }
    public float Yaw { get; set; }
    public int Hp { get; set; }
    public int MaxHp => Template.MaxHp;
    public string State { get; set; } = "idle"; // idle | chase | return | dead
    public string? TargetCharId { get; set; }
    public long LastAttackAtMs { get; set; }
    public long RespawnAtMs { get; set; }
    public long NextWanderAtMs { get; set; }
    public double WanderX { get; set; }
    public double WanderZ { get; set; }
    public bool IsAggressive { get; init; }
    public Dictionary<string, long> DamageByChar { get; } = new(StringComparer.Ordinal);

    public ZoneMonsterEntityDto ToDto() => new()
    {
        Id = Id,
        TemplateId = Template.Id,
        Name = Template.Name,
        Level = Template.Level,
        X = (float)X,
        Z = (float)Z,
        Yaw = Yaw,
        Hp = Hp,
        MaxHp = MaxHp,
        State = GameEnumExtensions.ParseWireOrDefault(State, MonsterState.Idle),
        IsBoss = Template.IsBoss,
        IsAggressive = IsAggressive,
        Scale = (float)Template.Scale,
        NetId = NetId,
    };
}

public sealed class LootRuntime
{
    public required string Id { get; init; }
    public required LootKind Kind { get; init; }
    public string? ItemId { get; init; }
    public ItemInstance? ItemInstance { get; init; }
    public long GoldAmount { get; init; }
    public string Label { get; init; } = string.Empty;
    public int Quantity { get; init; } = 1;
    public ItemRarity Rarity { get; init; } = ItemRarity.Common;
    public double X { get; init; }
    public double Z { get; init; }
    public string? OwnerCharId { get; init; }
    public long CreatedAtMs { get; init; }
    public long ProtectedUntilMs { get; init; }
    public long ExpiresAtMs { get; init; }

    public ZoneLootEntityDto ToDto() => new()
    {
        Id = Id,
        Kind = Kind,
        ItemId = ItemId,
        Label = Label,
        Quantity = Quantity,
        Rarity = Rarity,
        X = (float)X,
        Z = (float)Z,
        OwnerCharId = OwnerCharId,
    };
}
