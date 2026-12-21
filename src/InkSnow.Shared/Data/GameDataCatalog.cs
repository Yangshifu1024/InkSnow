using System.Text.Json;
using System.Text.Json.Serialization;

namespace InkSnow.Shared.Data;

public sealed class MapThemePalette
{
    public string SkyHex { get; set; } = "#8ab4c9";
    public string GroundHex { get; set; } = "#84b06b";
    public string AccentHex { get; set; } = "#d9a74a";
    public string FoliageHex { get; set; } = "#4f8a4b";
    public string? WaterHex { get; set; }
}

public sealed class SafeZoneConfig
{
    public double X { get; set; }
    public double Z { get; set; }
    public double Radius { get; set; }
}

public sealed class Point2D
{
    public double X { get; set; }
    public double Z { get; set; }
}

public sealed class MapConfig
{
    public string Id { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Subtitle { get; set; } = string.Empty;
    public int RecommendedLevelMin { get; set; }
    public int RecommendedLevelMax { get; set; }
    public int MinLevelReq { get; set; }
    public bool RequiresTransfer1 { get; set; }
    public double HalfExtent { get; set; } = 320;
    public SafeZoneConfig SafeZone { get; set; } = new();
    public Point2D SpawnPoint { get; set; } = new();
    public bool AllMonstersPassive { get; set; }
    public bool PkAllowed { get; set; }
    public string TerrainParadigm { get; set; } = "A";
    public MapThemePalette Theme { get; set; } = new();
}

public sealed class NpcDef
{
    public string Id { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public string MapId { get; set; } = string.Empty;
    public double X { get; set; }
    public double Z { get; set; }
    public List<string> Services { get; set; } = [];
    public string Greeting { get; set; } = string.Empty;
    public string? FactionScope { get; set; }
}

public sealed class SpawnZoneDef
{
    public string Id { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string MapId { get; set; } = string.Empty;
    public string MonsterId { get; set; } = string.Empty;
    public double XMin { get; set; }
    public double XMax { get; set; }
    public double ZMin { get; set; }
    public double ZMax { get; set; }
    public int Count { get; set; }
    public int? PackCount { get; set; }
}

public sealed class DropEntry
{
    public string ItemId { get; set; } = string.Empty;
    public List<string>? ItemPool { get; set; }
    public double Chance { get; set; }
    public int? MinQty { get; set; }
    public int? MaxQty { get; set; }
    public string? RarityRoll { get; set; }
}

public sealed class MonsterTemplate
{
    public string Id { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public int Level { get; set; }
    public int MaxHp { get; set; }
    public int Atk { get; set; }
    public int Def { get; set; }
    public double AggroRange { get; set; }
    public double AttackRange { get; set; }
    public double LeashRange { get; set; }
    public double MoveSpeed { get; set; }
    public double AttackCooldownSec { get; set; }
    public double RespawnSec { get; set; }
    public long Exp { get; set; }
    public int GoldMin { get; set; }
    public int GoldMax { get; set; }
    public bool IsBoss { get; set; }
    public double Scale { get; set; } = 1.0;
    public string PrimaryColor { get; set; } = "#888888";
    public string AccentColor { get; set; } = "#ffffff";
    public List<DropEntry> Drops { get; set; } = [];
}

public sealed class SkillDef
{
    public string Id { get; set; } = string.Empty;
    public string Sect { get; set; } = "blade";
    public string Hotkey { get; set; } = "A";
    public string Name { get; set; } = string.Empty;
    public string Description { get; set; } = string.Empty;
    public int UnlockLevel { get; set; }
    public int RequiredJobTier { get; set; }
    public double MpCost { get; set; }
    public double? MpCostTier4 { get; set; }
    public double CooldownSec { get; set; }
    public double Range { get; set; }
    public double AoeRadius { get; set; }
    public double Multiplier { get; set; } = 1.0;
    public int Hits { get; set; } = 1;
    public double? ExtraCritPct { get; set; }
    public double? ExtraArmorPenPct { get; set; }
    public double? BossDamageBonusPct { get; set; }
    public double? HealSelfPct { get; set; }
    public double? HealAllyPct { get; set; }
    public double? ShieldMaxHpPct { get; set; }
    public double? GuaranteedCritSec { get; set; }
    public double? DodgeCounterSec { get; set; }
    public double? BackstepMeters { get; set; }
    public bool IsToggle { get; set; }
    public bool IsBurst { get; set; }
}

public sealed class QigongDef
{
    public string Id { get; set; } = string.Empty;
    public string Sect { get; set; } = "blade";
    public string Name { get; set; } = string.Empty;
    public int UnlockLevel { get; set; }
    public int RequiredJobTier { get; set; }
    public int MaxLevel { get; set; } = 20;
    public string Description { get; set; } = string.Empty;
}

public sealed class SectConfig
{
    public string Id { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string WeaponLabel { get; set; } = string.Empty;
    public string ArmorClass { get; set; } = "heavy";
    public List<string> Poem { get; set; } = [];
    public string Summary { get; set; } = string.Empty;
    public string StarterWeaponId { get; set; } = string.Empty;
    public string StarterArmorId { get; set; } = string.Empty;
    public double BaseHp { get; set; }
    public double HpPerLv { get; set; }
    public double BaseMp { get; set; }
    public double MpPerLv { get; set; }
    public double BaseAtkMin { get; set; }
    public double AtkMinPerLv { get; set; }
    public double BaseAtkMax { get; set; }
    public double AtkMaxPerLv { get; set; }
    public double BaseDef { get; set; }
    public double DefPerLv { get; set; }
    public double BaseHit { get; set; }
    public double HitPerLv { get; set; }
    public double BaseDodge { get; set; }
    public double DodgePerLv { get; set; }
    public double BaseCritPct { get; set; }
    public double BasicIntervalSec { get; set; }
    public double BasicRange { get; set; }
    public double QinggongTier2Pct { get; set; }
    public double QinggongTier4Pct { get; set; }
    public List<string> VfxRighteous { get; set; } = [];
    public List<string> VfxEvil { get; set; } = [];
}

public sealed class FactionNames
{
    public string Righteous { get; set; } = string.Empty;
    public string Evil { get; set; } = string.Empty;
}

public sealed class ItemTemplate
{
    public string Id { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public FactionNames? FactionNames { get; set; }
    public InkSnow.Shared.Domain.ItemCategory Category { get; set; }
    public InkSnow.Shared.Domain.ItemRarity Rarity { get; set; } = InkSnow.Shared.Domain.ItemRarity.Common;
    public int LevelReq { get; set; }
    public long BuyPrice { get; set; }
    public long SellPrice { get; set; }
    public bool Stackable { get; set; }
    public int MaxStack { get; set; } = 1;
    public bool Enhanceable { get; set; }
    public string Description { get; set; } = string.Empty;
    public string? SectReq { get; set; }
    public string? ArmorClassReq { get; set; }
    public double? AtkMin { get; set; }
    public double? AtkMax { get; set; }
    public double? Def { get; set; }
    public double? HpBonus { get; set; }
    public double? MpBonus { get; set; }
    public double? HitBonus { get; set; }
    public double? DodgeBonus { get; set; }
    public double? CritRateBonus { get; set; }
    public double? MoveSpeedPct { get; set; }
    public double? DamageReductionPct { get; set; }
    public int? HealHp { get; set; }
    public int? HealMp { get; set; }
    public int? PoolCapacity { get; set; }
    public string? ConsumableEffect { get; set; }
}

public sealed class AffixPoolEntry
{
    public InkSnow.Shared.Domain.AffixType Type { get; set; }
    public string Label { get; set; } = string.Empty;
    public double Lv100Min { get; set; }
    public double Lv100Max { get; set; }
    public List<InkSnow.Shared.Domain.ItemCategory> Slots { get; set; } = [];
    public double Weight { get; set; } = 1.0;
}

public sealed class LegendaryAffixDef
{
    public string Id { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Description { get; set; } = string.Empty;
    public string? Sect { get; set; }
}

public sealed class QuestObjectiveDef
{
    public InkSnow.Shared.Domain.QuestObjectiveType Type { get; set; }
    public string? TargetId { get; set; }
    public int Required { get; set; } = 1;
    public string Label { get; set; } = string.Empty;
}

public sealed class QuestRewardItem
{
    public string ItemId { get; set; } = string.Empty;
    public Dictionary<string, string>? SectItems { get; set; }
    public string ForSect(string sect) => SectItems?.GetValueOrDefault(sect) ?? ItemId;
    public int Count { get; set; } = 1;
    public InkSnow.Shared.Domain.ItemRarity? Rarity { get; set; }
}

public sealed class QuestDef
{
    public string Id { get; set; } = string.Empty;
    public string Code { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public string Category { get; set; } = "main";
    public string Description { get; set; } = string.Empty;
    public int MinLevel { get; set; }
    public int RequiredJobTier { get; set; }
    public string GiverNpcId { get; set; } = string.Empty;
    public string TurnInNpcId { get; set; } = string.Empty;
    public string? PrereqQuestId { get; set; }
    public bool Repeatable { get; set; }
    public List<QuestObjectiveDef> Objectives { get; set; } = [];
    public long RewardExp { get; set; }
    public long RewardGold { get; set; }
    public List<QuestRewardItem> RewardItems { get; set; } = [];
    public string TurnInFor(InkSnow.Shared.Domain.QuestProgressDto? progress, string faction) =>
        UnlockJobTier > 0 && (faction == "evil" || progress?.Progress.GetValueOrDefault("zhenying") == 2)
            ? "lie_qianshan" : TurnInNpcId;

    public long SilverCost { get; set; }
    [JsonPropertyName("grantsJobTier")]
    public int? UnlockJobTier { get; set; }
    public int? QigongPoints { get; set; }
}

public sealed class EnhanceStepSpec
{
    public int TargetLevel { get; set; }
    public string Tier { get; set; } = string.Empty;
    public double BaseChance { get; set; }
    public long SilverCost { get; set; }
    public int Stones { get; set; }
    public int RefinedIron { get; set; }
    public int ColdCrystal { get; set; }
    public bool DowngradeOnFail { get; set; }
    public int BlessingOnFail { get; set; }
}

public sealed class SalvageYieldSpec
{
    public int Fragments { get; set; }
    public int RerollStones { get; set; }
    public int RefinedIron { get; set; }
    public int ColdCrystal { get; set; }
    public int SilverPerTier { get; set; }
    public int FlatSilver { get; set; }
}

public sealed class EnhanceVfxTierSpec
{
    public int Tier { get; set; }
    public int MinLevel { get; set; }
    public string Label { get; set; } = string.Empty;
    public string PrimaryHex { get; set; } = "#ffffff";
    public string SecondaryHex { get; set; } = "#ffffff";
    public double EmissiveIntensity { get; set; }
    public bool SlashTrail { get; set; }
    public string AuraRing { get; set; } = "none";
    public bool Particles { get; set; }
    public bool RainbowCycle { get; set; }
}

public sealed class CloakDyeSpec
{
    public string Id { get; set; } = string.Empty;
    public string Label { get; set; } = string.Empty;
    public string Hex { get; set; } = "#dce6f0";
    public string EmissiveHex { get; set; } = "#94a3b8";
    public string Faction { get; set; } = "any";
}

public sealed class PlayerTitleDef
{
    public string Id { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public string Requirement { get; set; } = string.Empty;
}

public sealed class StaticCollider
{
    public string Kind { get; set; } = "box";
    public string Id { get; set; } = string.Empty;
    public double MinX { get; set; }
    public double MaxX { get; set; }
    public double MinZ { get; set; }
    public double MaxZ { get; set; }
    public double X { get; set; }
    public double Z { get; set; }
    public double Radius { get; set; }
}

public sealed class RiverBridgeSpec
{
    public string Id { get; set; } = string.Empty;
    public double X { get; set; }
    public double Z { get; set; }
    public string Axis { get; set; } = "ew";
    public double HalfAlong { get; set; }
    public double DeckHalfAcross { get; set; }
    public double RailOuterAcross { get; set; }
}

public sealed class RiverChannelSpec
{
    public List<Point2D> ControlPoints { get; set; } = [];
    public double HalfWidth { get; set; }
    public List<RiverBridgeSpec> Bridges { get; set; } = [];
    public bool IsStarterVillageCreek { get; set; }
}

public sealed class TaoxiBridgeSpec
{
    public string Id { get; set; } = string.Empty;
    public double X { get; set; }
    public double Z { get; set; }
    public string Axis { get; set; } = "ew";
    public double HalfAlong { get; set; }
    public double DeckHalfAcross { get; set; }
    public double RailOuterAcross { get; set; }
    public string AssetKey { get; set; } = string.Empty;
}

public sealed class TaoxiStrongholdSpec
{
    public string Id { get; set; } = string.Empty;
    public double Cx { get; set; }
    public double Cz { get; set; }
    public double Half { get; set; }
    public double GateGapHalf { get; set; }
}

public sealed class CreekSamplePoint
{
    public double Z { get; set; }
    public double CenterX { get; set; }
    public double LeftX { get; set; }
    public double RightX { get; set; }
}

public sealed class IsoZoneRegion
{
    public string Id { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public double X { get; set; }
    public double Z { get; set; }
    public double Radius { get; set; }
    public bool IsSafe { get; set; }
    public string TintHex { get; set; } = "#ffffff";
}

public sealed class IsoDecalSpec
{
    public string Kind { get; set; } = string.Empty;
    public double X { get; set; }
    public double Z { get; set; }
    public double W { get; set; }
    public double D { get; set; }
    public string ColorHex { get; set; } = "#ffffff";
    public double? Alpha { get; set; }
    public List<Point2D>? Points { get; set; }
}

public sealed class IsoPropSpec
{
    public string Id { get; set; } = string.Empty;
    public string Kind { get; set; } = string.Empty;
    public string? AssetKey { get; set; }
    public double X { get; set; }
    public double Z { get; set; }
    public double W { get; set; }
    public double D { get; set; }
    public double? RotationYaw { get; set; }
    public double? Scale { get; set; }
    public bool? FlipX { get; set; }
    public string? Label { get; set; }
    public string? LightHex { get; set; }
    public bool? IsOpenPavilion { get; set; }
}

public sealed class IsoGameObjectSpec
{
    public string Id { get; set; } = string.Empty;
    public string Kind { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public double X { get; set; }
    public double Z { get; set; }
    public string? TargetMapId { get; set; }
    public double? TargetX { get; set; }
    public double? TargetZ { get; set; }
}

public sealed class IsoAmbientLight
{
    public string TintHex { get; set; } = "#ffffff";
    public double DarknessAlpha { get; set; }
}

public sealed class IsoPaintedMaterials
{
    public string Ground { get; set; } = "grass";
    public string Path { get; set; } = "earth";
    public string Stone { get; set; } = "stone";
    public string Water { get; set; } = "creek_water";
    public string GroundB { get; set; } = string.Empty;
    public string GroundC { get; set; } = string.Empty;
}

public sealed class IsoPaintedSpec
{
    public string TerrainGrid { get; set; } = string.Empty;
    public string CollisionGrid { get; set; } = string.Empty;
    public IsoPaintedMaterials Materials { get; set; } = new();
    public string TintHex { get; set; } = "#ffffff";
    public string ForestShadeHex { get; set; } = "#2f5d3a";
    public List<string> LegacyFeatures { get; set; } = [];
}

public sealed class IsoMapData
{
    public string MapId { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Subtitle { get; set; } = string.Empty;
    public double CellSize { get; set; } = 2;
    public double HalfExtent { get; set; } = 320;
    public int GridDim { get; set; } = 320;
    public MapThemePalette Theme { get; set; } = new();
    public IsoAmbientLight AmbientLight { get; set; } = new();
    public List<IsoZoneRegion> Zones { get; set; } = [];
    public List<int[]> BlockedCells { get; set; } = [];
    public List<IsoDecalSpec> Decals { get; set; } = [];
    public List<IsoPropSpec> Props { get; set; } = [];
    public List<IsoGameObjectSpec> GameObjects { get; set; } = [];
    public IsoPaintedSpec? Painted { get; set; }
}

public static class GameConstants
{
    public const string GameTitle = "墨雪江湖";
    public const string GameSubtitle = "InkSnow";
    public const int MaxLevel = 100;
    public const int MaxEnhanceLevel = 15;
    public const int MaxCharactersPerAccount = 6;
    public const int MaxInventorySlots = 60;
    public const int MaxPartySize = 6;
    public const double PartyExpRadius = 80.0;
    public const long PkCooldownMs = 600_000;
    public const long RecallSkillCastMs = 5_000;
    public const long RecallSkillCooldownMs = 60_000;
    public const long OutOfCombatDelayMs = 10_000;
    public const long LootProtectMs = 30_000;
    public const long LootExpireMs = 90_000;
    public const double BossChestMinDamagePct = 0.03;
    public const int ZeroRewardLevelDelta = 5;
    public const int UnderlevelSuppressionStartDelta = 4;
    public const int UnderlevelSevereDelta = 6;
    public const double PvpDamageMult = 0.45;
    public const double PvpShieldHealMult = 0.60;
    public const string DefaultMapId = "starter_village";
    public const string NetConnectionKey = "inksnow_v2";
    public const int ServerSimHz = 20;
    public const double ServerSimMs = 1000.0 / ServerSimHz;
    public const int ServerPatchHz = 15;
    public const int AoiGridCellSize = 40;
    public const double AoiRadius = 90.0;
    public const double BaseMoveSpeed = 11.0;
    public const double IsoHalfW = 28.0;
    public const double IsoHalfH = 14.0;
    public const double IsoDefaultCellSize = 2.0;
    public const int MaxBlessing = 100;
    public const int InheritSilverCost = 0;
    public const int FragmentsPerStone = 5;
    public const int GuildCreateGoldCost = 2000;
    public const int GuildMaxMembers = 50;
    public const int GuildCheckinContrib = 100;
    public const int GuildCheckinGoldReward = 200;
    public const long StallMinPrice = 1;
    public const long StallMaxPrice = 99_999_999;
    public const int StallMaxSlots = 12;
    public const double StallTaxRate = 0.02;
    public const int StallTitleMaxLen = 16;
    public const long MailExpireMs = 7L * 24 * 60 * 60 * 1000;

    // 数值公式常量
    public const double BaseCritDamageMult = 1.65;
    public const double MaxCooldownReduction = 0.40;
    public const double MaxDamageReduction = 0.75;
    public const double ArmorDefenseFactor = 0.55;
    public const double BaseHitChance = 0.92;
    public const double DefaultMinHitChance = 0.72;
    public const double MaxHitChance = 0.99;
    public const double DeathExpPenaltyRate = 0.01;
    public const int MaxRage = 100;
    public const double RageStatBonusPct = 0.25;
    public const double BattleShoutDamageReduction = 0.20;
    public const int SafeEnhanceNoDowngradeLevel = 5;
    public const double EnhanceAtkDefScalePerLevel = 0.12;
    public const double EnhanceHpMpScalePerLevel = 0.08;
    public const double LuckCharmSmallBonus = 0.05;
    public const double LuckCharmMidBonus = 0.10;
    public const double LuckCharmLargeBonus = 0.18;

    // 服务端模拟与系统常量
    public const double RageBaseDurationSec = 15.0;
    public const long ShieldDurationMs = 8_000;
    public const long BattleShoutDurationMs = 10_000;
    public const long MoveInputTimeoutMs = 180;
    public const long RegenIntervalMs = 1_000;
    public const double OutOfCombatRegenRate = 0.03;
    public const double MeditateRegenRate = 0.08;
    public const long AutoSaveIntervalMs = 30_000;
    public const int AutoSaveTickStride = 5;
    public const long AutoPotionCooldownMs = 1_200;
    public const long AutoAttackIntervalMs = 800;
    public const long StarterGold = 200;
    public static readonly int[] JobTierRequiredLevels = [0, 10, 20, 40, 60, 80];

    // AOI 视野上限与动静分离节流常量（严守单包 MTU 避免分片队头阻塞）
    public const int MaxAoiPlayersPerSnapshot = 48;
    public const int MaxAoiMonstersPerSnapshot = 64;
    public const int MaxAoiLootsPerSnapshot = 32;
    public const int FullSnapshotTickInterval = 20;
    public const int RosterDirtyMinTickInterval = 5;

    // 客户端预测与节流常量
    public const double ClientSnapThresholdMeters = 10.0;
    public const double NpcAutoDeselectDistanceMeters = 25.0;
    public const double RightHoldRepathIntervalSec = 0.11;
    public const double MoveSendIntervalSec = 0.05;
    public const double MoveSendDirChangeMinSec = 0.02;
    public const float MoveSendDirDotThreshold = 0.96f;
    public const double HudMetricsEmitIntervalSec = 0.20;
}

public sealed class GameDataCatalog
{
    public static readonly JsonSerializerOptions JsonOpts = new()
    {
        PropertyNameCaseInsensitive = true,
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        NumberHandling = JsonNumberHandling.AllowReadingFromString,
        Converters = { new JsonStringEnumConverter(JsonNamingPolicy.SnakeCaseLower) },
    };

    private static GameDataCatalog? _shared;
    public static GameDataCatalog Shared => _shared ??= LoadFromDirectory(FindCompiledDataDir());

    public IReadOnlyList<string> MapOrder { get; }
    public IReadOnlyDictionary<string, MapConfig> Maps { get; }
    public IReadOnlyDictionary<string, NpcDef> NpcsById { get; }
    public IReadOnlyList<NpcDef> Npcs { get; }
    public IReadOnlyList<SpawnZoneDef> SpawnZones { get; }
    public IReadOnlyDictionary<string, List<string>> NpcShops { get; }
    public IReadOnlyDictionary<string, MonsterTemplate> Monsters { get; }
    public IReadOnlyDictionary<string, SkillDef> Skills { get; }
    public IReadOnlyDictionary<string, List<string>> SkillOrderBySect { get; }
    public IReadOnlySet<string> SelfCenteredAoeSkillIds { get; }
    public IReadOnlyDictionary<string, QigongDef> Qigongs { get; }
    public IReadOnlyDictionary<string, List<string>> QigongOrderBySect { get; }
    public IReadOnlyDictionary<string, SectConfig> Sects { get; }
    public IReadOnlyList<string> AllSectIds { get; }
    public IReadOnlyDictionary<string, string> SectLabels { get; }
    public IReadOnlyDictionary<string, string> FactionLabels { get; }
    public IReadOnlyDictionary<string, string> GenderLabels { get; }
    public IReadOnlyDictionary<string, string> RarityLabels { get; }
    public IReadOnlyDictionary<string, string> RarityColors { get; }
    public IReadOnlyDictionary<string, string> GuildRankLabels { get; }
    public IReadOnlyDictionary<string, CloakDyeSpec> CloakDyes { get; }
    public IReadOnlyList<PlayerTitleDef> TitleCatalog { get; }
    public IReadOnlyDictionary<string, ItemTemplate> Items { get; }
    public IReadOnlyList<AffixPoolEntry> AffixPool { get; }
    public IReadOnlyDictionary<string, LegendaryAffixDef> LegendaryAffixes { get; }
    public IReadOnlyDictionary<string, List<string>> LegendaryAffixesBySect { get; }
    public IReadOnlyDictionary<string, int> RarityAffixCount { get; }
    public IReadOnlyList<string> HpPotionIds { get; }
    public IReadOnlyList<string> MpPotionIds { get; }
    public IReadOnlyList<string> AutoPotionTierOrder { get; }
    public IReadOnlyDictionary<string, string> StarterBladeToSectSuffix { get; }
    public IReadOnlyDictionary<string, QuestDef> Quests { get; }
    public IReadOnlyList<string> QuestOrder { get; }
    public IReadOnlyList<EnhanceStepSpec> EnhanceSteps { get; }
    public IReadOnlyList<EnhanceVfxTierSpec> EnhanceVfxTiers { get; }
    public IReadOnlyDictionary<string, SalvageYieldSpec> SalvageYields { get; }
    public IReadOnlyDictionary<string, List<StaticCollider>> StaticColliders { get; }
    public IReadOnlyDictionary<string, RiverChannelSpec?> RiverSpecs { get; }
    public IReadOnlyDictionary<string, List<Point2D>> RiverPolylines { get; }
    public IReadOnlyList<CreekSamplePoint> StarterVillageCreek { get; }
    public IReadOnlyList<Point2D> TaoxiCreekPolyline { get; }
    public IReadOnlyList<double> StarterVillageBridgeZs { get; }
    public IReadOnlyList<TaoxiBridgeSpec> TaoxiBridges { get; }
    public IReadOnlyList<TaoxiStrongholdSpec> TaoxiStrongholds { get; }
    public IReadOnlyDictionary<string, IsoMapData> IsoMaps { get; }

    public double StarterVillageWallHalf { get; } = 174;
    public double StarterVillageWallDiag { get; } = 273;
    public double StarterVillageWallGateHalf { get; } = 8.4;
    public double StarterVillageWallThicknessHalf { get; } = 1.4;
    public double StarterVillageBridgeHalfX { get; } = 10.5;
    public double StarterVillageBridgeDeckHalfZ { get; } = 2.6;
    public double StarterVillageBridgeRailOuterZ { get; } = 4.8;
    public double TaoxiCreekHalfWidth { get; } = 4.6;

    private GameDataCatalog(string dir)
    {
        var constants = ReadDoc(dir, "constants.json");
        var mapsDoc = ReadDoc(dir, "maps.json");
        var monstersDoc = ReadDoc(dir, "monsters.json");
        var skillsDoc = ReadDoc(dir, "skills.json");
        var itemsDoc = ReadDoc(dir, "items.json");
        var questsDoc = ReadDoc(dir, "quests.json");
        var forgingDoc = ReadDoc(dir, "forging.json");
        var geoDoc = ReadDoc(dir, "geometry_runtime.json");
        var isoSeedsDoc = ReadDoc(dir, "iso_map_seeds.json");

        Sects = DeserializeProp<Dictionary<string, SectConfig>>(constants, "SECT_CONFIGS") ?? [];
        AllSectIds = DeserializeProp<List<string>>(constants, "ALL_SECT_IDS") ?? [];
        SectLabels = DeserializeProp<Dictionary<string, string>>(constants, "SECT_LABELS") ?? [];
        FactionLabels = DeserializeProp<Dictionary<string, string>>(constants, "FACTION_LABELS") ?? [];
        GenderLabels = DeserializeProp<Dictionary<string, string>>(constants, "GENDER_LABELS") ?? [];
        RarityLabels = DeserializeProp<Dictionary<string, string>>(constants, "RARITY_LABELS") ?? [];
        RarityColors = DeserializeProp<Dictionary<string, string>>(constants, "RARITY_COLORS") ?? [];
        GuildRankLabels = DeserializeProp<Dictionary<string, string>>(constants, "GUILD_RANK_LABELS") ?? [];
        CloakDyes = DeserializeProp<Dictionary<string, CloakDyeSpec>>(constants, "CLOAK_DYE_PALETTE") ?? [];
        TitleCatalog = DeserializeProp<List<PlayerTitleDef>>(constants, "PLAYER_TITLE_CATALOG") ?? [];

        MapOrder = DeserializeProp<List<string>>(mapsDoc, "MAP_ORDER") ?? [];
        Maps = DeserializeProp<Dictionary<string, MapConfig>>(mapsDoc, "WORLD_MAPS") ?? [];
        NpcsById = DeserializeProp<Dictionary<string, NpcDef>>(mapsDoc, "WORLD_NPCS") ?? [];
        Npcs = NpcsById.Values.ToList();
        SpawnZones = DeserializeProp<List<SpawnZoneDef>>(mapsDoc, "SPAWN_ZONES") ?? [];
        NpcShops = DeserializeProp<Dictionary<string, List<string>>>(mapsDoc, "NPC_SHOPS") ?? [];
        StarterVillageBridgeZs = DeserializeProp<List<double>>(mapsDoc, "STARTER_VILLAGE_BRIDGE_ZS") ?? [-166, -10, 174];
        TaoxiBridges = DeserializeProp<List<TaoxiBridgeSpec>>(mapsDoc, "TAOXI_BRIDGES") ?? [];
        TaoxiStrongholds = DeserializeProp<List<TaoxiStrongholdSpec>>(mapsDoc, "TAOXI_STRONGHOLDS") ?? [];

        Monsters = DeserializeProp<Dictionary<string, MonsterTemplate>>(monstersDoc, "MONSTER_TEMPLATES") ?? [];

        Skills = DeserializeProp<Dictionary<string, SkillDef>>(skillsDoc, "ALL_SKILLS") ?? [];
        SkillOrderBySect = DeserializeProp<Dictionary<string, List<string>>>(skillsDoc, "SKILL_ORDER_BY_SECT") ?? [];
        SelfCenteredAoeSkillIds = new HashSet<string>(
        [
            "blade_zhenyue_zhanhou",
            "blade_moxue_xuanfengzhan",
            "blade_duanxue_liedizhan",
            "spear_hengsao",
            "twinblade_renfeng",
            "medic_lingdun",
        ], StringComparer.Ordinal);
        Qigongs = DeserializeProp<Dictionary<string, QigongDef>>(skillsDoc, "ALL_QIGONGS") ?? [];
        QigongOrderBySect = DeserializeProp<Dictionary<string, List<string>>>(skillsDoc, "QIGONG_ORDER_BY_SECT") ?? [];

        var baseItems = DeserializeProp<Dictionary<string, ItemTemplate>>(itemsDoc, "ITEM_TEMPLATES") ?? [];
        var extraItems = DeserializeProp<Dictionary<string, ItemTemplate>>(itemsDoc, "SECT_EXTRA_ITEMS") ?? [];
        foreach (var (k, v) in extraItems)
        {
            baseItems.TryAdd(k, v);
        }
        Items = baseItems;
        AffixPool = DeserializeProp<List<AffixPoolEntry>>(itemsDoc, "AFFIX_POOL") ?? [];
        LegendaryAffixes = DeserializeProp<Dictionary<string, LegendaryAffixDef>>(itemsDoc, "ALL_LEGENDARY_AFFIXES") ?? [];
        LegendaryAffixesBySect = DeserializeProp<Dictionary<string, List<string>>>(itemsDoc, "LEGENDARY_AFFIXES_BY_SECT") ?? [];
        RarityAffixCount = DeserializeProp<Dictionary<string, int>>(itemsDoc, "RARITY_AFFIX_COUNT") ?? [];
        HpPotionIds = DeserializeProp<List<string>>(itemsDoc, "HP_POTION_IDS") ?? [];
        MpPotionIds = DeserializeProp<List<string>>(itemsDoc, "MP_POTION_IDS") ?? [];
        AutoPotionTierOrder = DeserializeProp<List<string>>(itemsDoc, "AUTO_POTION_TIER_ORDER") ?? [];
        StarterBladeToSectSuffix = DeserializeProp<Dictionary<string, string>>(itemsDoc, "STARTER_BLADE_TO_SECT_SUFFIX") ?? [];

        Quests = DeserializeProp<Dictionary<string, QuestDef>>(questsDoc, "QUEST_DEFS") ?? [];
        QuestOrder = DeserializeProp<List<string>>(questsDoc, "QUEST_ORDER") ?? [];

        EnhanceSteps = DeserializeProp<List<EnhanceStepSpec>>(forgingDoc, "ENHANCE_STEPS") ?? [];
        EnhanceVfxTiers = DeserializeProp<List<EnhanceVfxTierSpec>>(forgingDoc, "ENHANCE_VFX_TIERS") ?? [];
        SalvageYields = DeserializeProp<Dictionary<string, SalvageYieldSpec>>(forgingDoc, "SALVAGE_YIELDS") ?? [];

        StaticColliders = DeserializeProp<Dictionary<string, List<StaticCollider>>>(geoDoc, "allMapStaticColliders") ?? [];
        RiverSpecs = DeserializeProp<Dictionary<string, RiverChannelSpec?>>(geoDoc, "allMapRiverSpecs") ?? [];
        RiverPolylines = DeserializeProp<Dictionary<string, List<Point2D>>>(geoDoc, "allMapRiverPolylines") ?? [];
        StarterVillageCreek = DeserializeProp<List<CreekSamplePoint>>(geoDoc, "starterVillageCreek") ?? [];
        TaoxiCreekPolyline = DeserializeProp<List<Point2D>>(geoDoc, "taoxiCreekPolyline") ?? [];

        IsoMaps = JsonSerializer.Deserialize<Dictionary<string, IsoMapData>>(isoSeedsDoc.RootElement.GetRawText(), JsonOpts) ?? [];
    }

    public static GameDataCatalog LoadFromDirectory(string compiledDir) => new(compiledDir);

    public static void ResetSharedForTests(string? customDir = null)
    {
        _shared = LoadFromDirectory(customDir ?? FindCompiledDataDir());
    }

    public static string FindCompiledDataDir()
    {
        var env = Environment.GetEnvironmentVariable("INKSNOW_DATA_DIR");
        if (!string.IsNullOrWhiteSpace(env) && Directory.Exists(env)) return env;

        string[] candidates =
        [
            Path.Combine(AppContext.BaseDirectory, "data/compiled"),
            Path.Combine(Directory.GetCurrentDirectory(), "data/compiled"),
        ];
        foreach (var c in candidates)
        {
            if (Directory.Exists(c)) return c;
        }

        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null)
        {
            var probe = Path.Combine(dir.FullName, "data/compiled");
            if (Directory.Exists(probe) && File.Exists(Path.Combine(probe, "constants.json")))
                return probe;
            dir = dir.Parent;
        }

        dir = new DirectoryInfo(Directory.GetCurrentDirectory());
        while (dir is not null)
        {
            var probe = Path.Combine(dir.FullName, "data/compiled");
            if (Directory.Exists(probe) && File.Exists(Path.Combine(probe, "constants.json")))
                return probe;
            dir = dir.Parent;
        }

        throw new DirectoryNotFoundException("Could not locate data/compiled directory.");
    }

    public IEnumerable<NpcDef> GetNpcsForMap(string mapId) => Npcs.Where(n => n.MapId == mapId);
    public IEnumerable<SpawnZoneDef> GetSpawnZonesForMap(string mapId) => SpawnZones.Where(z => z.MapId == mapId);

    public List<string> GetNpcShopItems(string npcId) =>
        NpcShops.TryGetValue(npcId, out var list) ? list : [];

    public string GetItemDisplayName(string itemId, string faction = "none")
    {
        if (!Items.TryGetValue(itemId, out var tpl)) return itemId;
        if (tpl.FactionNames is null) return tpl.Name;
        if (faction == "righteous" && !string.IsNullOrEmpty(tpl.FactionNames.Righteous)) return tpl.FactionNames.Righteous;
        if (faction == "evil" && !string.IsNullOrEmpty(tpl.FactionNames.Evil)) return tpl.FactionNames.Evil;
        return tpl.Name;
    }

    public List<string> GetActiveMartialSkillsForSect(string sect)
    {
        if (!SkillOrderBySect.TryGetValue(sect, out var order)) return [];
        return order.Where(id => Skills.TryGetValue(id, out var sk) && !sk.IsToggle && !sk.IsBurst && sk.Hotkey != "A").ToList();
    }

    public string? GetQinggongSkillForSect(string sect)
    {
        if (!SkillOrderBySect.TryGetValue(sect, out var order)) return null;
        return order.FirstOrDefault(id => Skills.TryGetValue(id, out var sk) && sk.IsToggle);
    }

    public string? GetBurstSkillForSect(string sect)
    {
        if (!SkillOrderBySect.TryGetValue(sect, out var order)) return null;
        return order.FirstOrDefault(id => Skills.TryGetValue(id, out var sk) && sk.IsBurst);
    }

    public List<StaticCollider> GetMapStaticColliders(string mapId) =>
        StaticColliders.TryGetValue(mapId, out var list) ? list : [];

    public RiverChannelSpec? GetMapRiverSpec(string mapId) =>
        RiverSpecs.TryGetValue(mapId, out var spec) ? spec : null;

    public List<Point2D> GetMapRiverPolyline(string mapId) =>
        RiverPolylines.TryGetValue(mapId, out var poly) ? poly : [];

    private static JsonDocument ReadDoc(string dir, string filename)
    {
        var path = Path.Combine(dir, filename);
        return JsonDocument.Parse(File.ReadAllText(path));
    }

    private static T? DeserializeProp<T>(JsonDocument doc, string propName)
    {
        if (!doc.RootElement.TryGetProperty(propName, out var el)) return default;
        if (el.ValueKind == JsonValueKind.Null || el.ValueKind == JsonValueKind.Undefined) return default;
        return JsonSerializer.Deserialize<T>(el.GetRawText(), JsonOpts);
    }
}
