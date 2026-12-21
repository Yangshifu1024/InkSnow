using InkSnow.Shared.Domain;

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
