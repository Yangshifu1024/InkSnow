namespace InkSnow.Shared.Domain;

/// <summary>装备随机附加词缀类型。</summary>
public enum AffixType : byte
{
    Atk,
    CritRate,
    CritDmg,
    Hit,
    Hp,
    Def,
    Dodge,
    MoveSpeed,
    DropBonus,
}

/// <summary>物品与掉落品质。</summary>
public enum ItemRarity : byte
{
    Common,
    Uncommon,
    Rare,
    Epic,
    Legendary,
}

/// <summary>物品分类与装备穿戴槽位。</summary>
public enum ItemCategory : byte
{
    Weapon,
    Armor,
    Gloves,
    Boots,
    Accessory,
    Cloak,
    Consumable,
    Material,
    Quest,
}

/// <summary>战斗视觉与跳字事件类型。</summary>
public enum CombatEventKind : byte
{
    Skill,
    Damage,
    Heal,
    Death,
    Levelup,
}

/// <summary>怪物 AI 状态机状态。</summary>
public enum MonsterState : byte
{
    Idle,
    Chase,
    Return,
    Dead,
}

/// <summary>地面掉落物类型。</summary>
public enum LootKind : byte
{
    Item,
    Gold,
}

/// <summary>任务进行状态。</summary>
public enum QuestStatus : byte
{
    Available,
    Active,
    Ready,
    Completed,
}

/// <summary>任务目标类型。</summary>
public enum QuestObjectiveType : byte
{
    Kill,
    Talk,
    Collect,
    Enhance,
    Faction,
}

/// <summary>聊天频道。</summary>
public enum ChatChannel : byte
{
    World,
    Party,
    Guild,
    Whisper,
    Combat,
}

/// <summary>帮派职位。</summary>
public enum GuildRank : byte
{
    Leader,
    Vice,
    Member,
}

/// <summary>风云榜分类。</summary>
public enum LeaderboardCategory : byte
{
    Level,
    Faction,
    Enhance,
}

/// <summary>读条动作类型。</summary>
public enum ActiveCastKind : byte
{
    Recall,
}

/// <summary>系统提示级别。</summary>
public enum NoticeLevel : byte
{
    Info,
    Error,
}

/// <summary>强类型枚举与配表/数据库 snake_case 字符串互转辅助。</summary>
public static class GameEnumExtensions
{
    public static bool IsEquipment(this ItemCategory category) =>
        category is ItemCategory.Weapon
            or ItemCategory.Armor
            or ItemCategory.Gloves
            or ItemCategory.Boots
            or ItemCategory.Accessory
            or ItemCategory.Cloak;

    public static string ToWireName<TEnum>(this TEnum value) where TEnum : struct, Enum
    {
        var name = value.ToString();
        if (string.IsNullOrEmpty(name)) return string.Empty;
        Span<char> buf = stackalloc char[name.Length * 2];
        int pos = 0;
        for (int i = 0; i < name.Length; i++)
        {
            char c = name[i];
            if (char.IsUpper(c))
            {
                if (i > 0) buf[pos++] = '_';
                buf[pos++] = char.ToLowerInvariant(c);
            }
            else
            {
                buf[pos++] = c;
            }
        }
        return new string(buf[..pos]);
    }

    public static bool TryParseWire<TEnum>(string? raw, out TEnum value) where TEnum : struct, Enum
    {
        value = default;
        if (string.IsNullOrWhiteSpace(raw)) return false;
        var trimmed = raw.Trim();
        if (Enum.TryParse(trimmed, ignoreCase: true, out value)) return true;
        var normalized = trimmed.Replace("_", string.Empty, StringComparison.Ordinal);
        return Enum.TryParse(normalized, ignoreCase: true, out value);
    }

    public static TEnum ParseWireOrDefault<TEnum>(string? raw, TEnum fallback) where TEnum : struct, Enum =>
        TryParseWire<TEnum>(raw, out var parsed) ? parsed : fallback;
}
