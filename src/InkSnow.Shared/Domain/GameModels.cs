using MemoryPack;

namespace InkSnow.Shared.Domain;

[MemoryPackable]
public partial class Affix
{
    public string Type { get; set; } = string.Empty;
    public double Value { get; set; }
    public bool IsAncient { get; set; }
}

[MemoryPackable]
public partial class ItemInstance
{
    public string Uid { get; set; } = string.Empty;
    public string ItemId { get; set; } = string.Empty;
    public string SlotType { get; set; } = string.Empty;
    public string? EquippedSlot { get; set; }
    public int Quantity { get; set; } = 1;
    public string Rarity { get; set; } = "common";
    public int EnhanceLevel { get; set; }
    public int Blessing { get; set; }
    public List<Affix> Affixes { get; set; } = [];
    public string? LegendaryAffixId { get; set; }
    public int? LockedRerollIndex { get; set; }
    public bool Locked { get; set; }
    public int? PoolRemaining { get; set; }
}

[MemoryPackable]
public partial class ParagonAllocation
{
    public int Vitality { get; set; }
    public int Might { get; set; }
    public int Fortune { get; set; }
}

[MemoryPackable]
public partial class DerivedStats
{
    public int MaxHp { get; set; }
    public int MaxMp { get; set; }
    public int AtkMin { get; set; }
    public int AtkMax { get; set; }
    public double Def { get; set; }
    public int Hit { get; set; }
    public int Dodge { get; set; }
    public double CritRate { get; set; }
    public double CritDamage { get; set; } = 1.65;
    public double MoveSpeed { get; set; } = 11.0;
    public double ComboChance { get; set; }
    public double RageGainMult { get; set; } = 1.0;
    public double RageDurationBonusSec { get; set; }
    public double ReflectChance { get; set; }
    public double ArmorPenChance { get; set; }
    public double SkillDamageBonus { get; set; }
    public double LifestealPct { get; set; }
    public double DamageReduction { get; set; }
    public double CooldownReduction { get; set; }
    public double GoldBonusPct { get; set; }
    public double DropBonusPct { get; set; }
    public double AoeRadiusBonus { get; set; }
    public int ExtraQigongLevels { get; set; }
}

[MemoryPackable]
public partial class CosmeticOverrides
{
    public string? CharacterModelKey { get; set; }
    public string? WeaponVisualId { get; set; }
    public string? CloakVisualId { get; set; }
}

[MemoryPackable]
public partial class HotbarConfig
{
    public List<string?> Slots { get; set; } = [];
    public string? HpPotionItemId { get; set; }
    public string? MpPotionItemId { get; set; }
}

[MemoryPackable]
public partial class AutoSettings
{
    public bool Enabled { get; set; }
    public int Radius { get; set; } = 40;
    public int HpPotionPct { get; set; } = 65;
    public int MpPotionPct { get; set; } = 40;
    public bool AutoPickup { get; set; } = true;
    public bool PickupCommon { get; set; } = true;
    public bool PickupUncommon { get; set; } = true;
    public bool PickupRare { get; set; } = true;
    public bool PickupEpic { get; set; } = true;
    public bool PickupLegendary { get; set; } = true;
    public bool PickupMaterials { get; set; } = true;
    public bool PickupPotions { get; set; } = true;
    public bool AutoSellCommon { get; set; }
    public bool AutoSalvageCommon { get; set; }
    public bool AutoSalvageUncommon { get; set; }
    public bool AutoSalvageOtherSect { get; set; }
    public bool UseSkills { get; set; } = true;
    public bool UseBurst { get; set; } = true;
    public bool ReturnWhenLowHp { get; set; }
    public int ReturnHpPct { get; set; } = 20;
    public List<string> DisabledSkillIds { get; set; } = [];
}

[MemoryPackable]
public partial class QuestProgressDto
{
    public string QuestId { get; set; } = string.Empty;
    public string Status { get; set; } = "available";
    public Dictionary<string, int> Progress { get; set; } = [];
    public int CompletedCount { get; set; }
}

[MemoryPackable]
public partial class ActiveCastDto
{
    public string Kind { get; set; } = "recall";
    public string Label { get; set; } = string.Empty;
    public long StartedAt { get; set; }
    public long EndsAt { get; set; }
}

[MemoryPackable]
public partial class AccountDto
{
    public string Id { get; set; } = string.Empty;
    public string Username { get; set; } = string.Empty;
    public long CreatedAt { get; set; }
}

[MemoryPackable]
public partial class CharacterSummary
{
    public string Id { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Sect { get; set; } = "blade";
    public string Gender { get; set; } = "male";
    public string Faction { get; set; } = "none";
    public int JobTier { get; set; }
    public int Level { get; set; } = 1;
    public int ParagonLevel { get; set; }
    public string MapId { get; set; } = "starter_village";
    public string CloakDye { get; set; } = "default";
    public bool HideCloak { get; set; }
    public string ActiveTitle { get; set; } = string.Empty;
    public string? WeaponItemId { get; set; }
    public int WeaponEnhance { get; set; }
    public string? CloakId { get; set; }
    public long UpdatedAt { get; set; }
}

[MemoryPackable]
public partial class PartyMemberDto
{
    public string CharacterId { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string? Sect { get; set; }
    public int Level { get; set; }
    public int ParagonLevel { get; set; }
    public string Faction { get; set; } = "none";
    public string MapId { get; set; } = "starter_village";
    public int Hp { get; set; }
    public int MaxHp { get; set; }
    public int Mp { get; set; }
    public int MaxMp { get; set; }
    public float X { get; set; }
    public float Z { get; set; }
    public bool IsLeader { get; set; }
    public bool Online { get; set; }
}

[MemoryPackable]
public partial class PartyStateDto
{
    public string Id { get; set; } = string.Empty;
    public string LeaderId { get; set; } = string.Empty;
    public List<PartyMemberDto> Members { get; set; } = [];
}

[MemoryPackable]
public partial class StallSlotDto
{
    public int SlotIndex { get; set; }
    public ItemInstance Item { get; set; } = new();
    public long Price { get; set; }
}

[MemoryPackable]
public partial class StallSnapshotDto
{
    public string OwnerCharacterId { get; set; } = string.Empty;
    public string OwnerName { get; set; } = string.Empty;
    public int OwnerLevel { get; set; }
    public string Title { get; set; } = string.Empty;
    public string MapId { get; set; } = string.Empty;
    public float X { get; set; }
    public float Z { get; set; }
    public List<StallSlotDto> Slots { get; set; } = [];
}

[MemoryPackable]
public partial class StallSummaryDto
{
    public string OwnerCharacterId { get; set; } = string.Empty;
    public string OwnerName { get; set; } = string.Empty;
    public int OwnerLevel { get; set; }
    public string Title { get; set; } = string.Empty;
    public int ItemCount { get; set; }
    public float X { get; set; }
    public float Z { get; set; }
}

[MemoryPackable]
public partial class ChatMessageDto
{
    public string Id { get; set; } = string.Empty;
    public string Channel { get; set; } = "world";
    public string SenderId { get; set; } = string.Empty;
    public string SenderName { get; set; } = string.Empty;
    public string? RecipientId { get; set; }
    public string? RecipientName { get; set; }
    public string? Faction { get; set; }
    public string Content { get; set; } = string.Empty;
    public long Timestamp { get; set; }
}

[MemoryPackable]
public partial class FriendEntryDto
{
    public string CharacterId { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Sect { get; set; } = "blade";
    public string Faction { get; set; } = "none";
    public int Level { get; set; }
    public int ParagonLevel { get; set; }
    public string MapId { get; set; } = "starter_village";
    public bool Online { get; set; }
}

[MemoryPackable]
public partial class BlacklistEntryDto
{
    public string CharacterId { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public long CreatedAt { get; set; }
}

[MemoryPackable]
public partial class GuildMemberDto
{
    public string CharacterId { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Sect { get; set; } = "blade";
    public int Level { get; set; }
    public int ParagonLevel { get; set; }
    public string Rank { get; set; } = "member";
    public int Contribution { get; set; }
    public bool Online { get; set; }
    public bool CheckedInToday { get; set; }
}

[MemoryPackable]
public partial class GuildInfoDto
{
    public string Id { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Faction { get; set; } = "none";
    public string Notice { get; set; } = string.Empty;
    public string LeaderId { get; set; } = string.Empty;
    public int TotalContribution { get; set; }
    public List<GuildMemberDto> Members { get; set; } = [];
}

[MemoryPackable]
public partial class GuildSummaryDto
{
    public string Id { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Faction { get; set; } = "none";
    public int MemberCount { get; set; }
    public int TotalContribution { get; set; }
    public string LeaderName { get; set; } = string.Empty;
}

[MemoryPackable]
public partial class LeaderboardEntryDto
{
    public int Rank { get; set; }
    public string CharacterId { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Sect { get; set; } = "blade";
    public string Faction { get; set; } = "none";
    public int Level { get; set; }
    public int ParagonLevel { get; set; }
    public int JobTier { get; set; }
    public long Score { get; set; }
    public string Detail { get; set; } = string.Empty;
}

[MemoryPackable]
public partial class LeaderboardSnapshotDto
{
    public string Category { get; set; } = "level";
    public long UpdatedAt { get; set; }
    public List<LeaderboardEntryDto> Entries { get; set; } = [];
}

[MemoryPackable]
public partial class MailAttachmentItem
{
    public string ItemId { get; set; } = string.Empty;
    public int Quantity { get; set; }
    public string? Rarity { get; set; }
}

[MemoryPackable]
public partial class MailDto
{
    public string Id { get; set; } = string.Empty;
    public string SenderName { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public string Content { get; set; } = string.Empty;
    public long Gold { get; set; }
    public List<MailAttachmentItem> Items { get; set; } = [];
    public bool Claimed { get; set; }
    public long CreatedAt { get; set; }
    public long ExpiresAt { get; set; }
}

[MemoryPackable]
public partial class CombatEventDto
{
    public string Id { get; set; } = string.Empty;
    public string MapId { get; set; } = string.Empty;
    public string Kind { get; set; } = string.Empty;
    public string SourceId { get; set; } = string.Empty;
    public string? TargetId { get; set; }
    public string? SkillId { get; set; }
    public string? Sect { get; set; }
    public string? Faction { get; set; }
    public float X { get; set; }
    public float Z { get; set; }
    public float? Radius { get; set; }
    public float? OriginX { get; set; }
    public float? OriginZ { get; set; }
    public int? Amount { get; set; }
    public bool IsCrit { get; set; }
    public bool IsMiss { get; set; }
    public string? Label { get; set; }
}

[MemoryPackable]
public partial class PlayerInspectDto
{
    public string CharacterId { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Sect { get; set; } = "blade";
    public string Gender { get; set; } = "male";
    public string Faction { get; set; } = "none";
    public int JobTier { get; set; }
    public int Level { get; set; }
    public int ParagonLevel { get; set; }
    public string ActiveTitle { get; set; } = string.Empty;
    public string? GuildName { get; set; }
    public int Hp { get; set; }
    public int MaxHp { get; set; }
    public int Mp { get; set; }
    public int MaxMp { get; set; }
    public bool PkMode { get; set; }
    public bool HideCloak { get; set; }
    public string CloakDye { get; set; } = "default";
    public string? PartyId { get; set; }
    public string? StallTitle { get; set; }
    public Dictionary<string, ItemInstance> Equipped { get; set; } = [];
    public DerivedStats Stats { get; set; } = new();
}

[MemoryPackable]
public partial class PlayerSelfSnapshot
{
    public string Id { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Sect { get; set; } = "blade";
    public string Gender { get; set; } = "male";
    public string Faction { get; set; } = "none";
    public int JobTier { get; set; }
    public int Level { get; set; } = 1;
    public long Exp { get; set; }
    public long ExpToNext { get; set; }
    public bool IsLevelLocked { get; set; }
    public int ParagonLevel { get; set; }
    public long ParagonExp { get; set; }
    public long ParagonExpToNext { get; set; }
    public int ParagonPoints { get; set; }
    public ParagonAllocation Paragon { get; set; } = new();
    public int QigongPoints { get; set; }
    public Dictionary<string, int> Qigong { get; set; } = [];
    public long Gold { get; set; }
    public string MapId { get; set; } = "starter_village";
    public int ParagonTier { get; set; }
    public float X { get; set; }
    public float Z { get; set; }
    public int Hp { get; set; }
    public int MaxHp { get; set; }
    public int Mp { get; set; }
    public int MaxMp { get; set; }
    public int Rage { get; set; }
    public bool IsRageActive { get; set; }
    public bool IsQinggongActive { get; set; }
    public bool IsMeditating { get; set; }
    public bool IsDancing { get; set; }
    public ActiveCastDto? ActiveCast { get; set; }
    public long RecallCooldownEndsAt { get; set; }
    public long CombatEndsAt { get; set; }
    public bool PkMode { get; set; }
    public long PkCooldownRemainingMs { get; set; }
    public string CloakDye { get; set; } = "default";
    public bool HideCloak { get; set; }
    public CosmeticOverrides? CosmeticOverrides { get; set; }
    public string ActiveTitle { get; set; } = string.Empty;
    public Dictionary<string, ItemInstance> Equipped { get; set; } = [];
    public List<ItemInstance> Inventory { get; set; } = [];
    public List<QuestProgressDto> Quests { get; set; } = [];
    public Dictionary<string, long> Cooldowns { get; set; } = [];
    public DerivedStats Stats { get; set; } = new();
    public int ShieldHp { get; set; }
    public HotbarConfig Hotbar { get; set; } = new();
    public AutoSettings AutoSettings { get; set; } = new();
    public string? AutoTargetMonsterId { get; set; }
    public PartyStateDto? Party { get; set; }
    public StallSnapshotDto? Stall { get; set; }
}

[MemoryPackable]
public partial class ZonePlayerEntityDto
{
    public string SessionId { get; set; } = string.Empty;
    public string CharId { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Sect { get; set; } = "blade";
    public string Gender { get; set; } = "male";
    public string Faction { get; set; } = "none";
    public int JobTier { get; set; }
    public int Level { get; set; }
    public float X { get; set; }
    public float Z { get; set; }
    public float Yaw { get; set; }
    public int Hp { get; set; }
    public int MaxHp { get; set; }
    public int Mp { get; set; }
    public int MaxMp { get; set; }
    public bool IsDead { get; set; }
    public bool IsRage { get; set; }
    public bool IsQinggong { get; set; }
    public bool IsMeditating { get; set; }
    public bool IsDancing { get; set; }
    public bool PkMode { get; set; }
    public string CloakDye { get; set; } = "default";
    public bool HideCloak { get; set; }
    public string? CloakId { get; set; }
    public string? WeaponItemId { get; set; }
    public int WeaponEnhance { get; set; }
    public string ActiveTitle { get; set; } = string.Empty;
    public string? GuildName { get; set; }
    public string? PartyId { get; set; }
    public string? StallTitle { get; set; }
}

[MemoryPackable]
public partial class ZoneMonsterEntityDto
{
    public string Id { get; set; } = string.Empty;
    public string TemplateId { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public int Level { get; set; }
    public float X { get; set; }
    public float Z { get; set; }
    public float Yaw { get; set; }
    public int Hp { get; set; }
    public int MaxHp { get; set; }
    public string State { get; set; } = "idle";
    public bool IsBoss { get; set; }
    public bool IsAggressive { get; set; }
    public float Scale { get; set; } = 1.0f;
}

[MemoryPackable]
public partial class ZoneLootEntityDto
{
    public string Id { get; set; } = string.Empty;
    public string Kind { get; set; } = "item";
    public string? ItemId { get; set; }
    public string Label { get; set; } = string.Empty;
    public int Quantity { get; set; } = 1;
    public string Rarity { get; set; } = "common";
    public float X { get; set; }
    public float Z { get; set; }
    public string? OwnerCharId { get; set; }
}

[MemoryPackable]
public partial class NpcDialogueDto
{
    public string NpcId { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public string Greeting { get; set; } = string.Empty;
    public List<string> Services { get; set; } = [];
    public List<string> ShopItemIds { get; set; } = [];
    public List<QuestProgressDto> Quests { get; set; } = [];
    public bool CanTransfer { get; set; }
    public int TransferTargetTier { get; set; }
}

[MemoryPackable]
public partial class EnhanceResultDto
{
    public bool Success { get; set; }
    public string Message { get; set; } = string.Empty;
    public string ItemUid { get; set; } = string.Empty;
    public int NewLevel { get; set; }
    public int Blessing { get; set; }
}
