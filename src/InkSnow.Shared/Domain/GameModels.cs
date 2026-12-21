using MemoryPack;

namespace InkSnow.Shared.Domain;

/// <summary>装备随机附加词缀。</summary>
[MemoryPackable]
public partial class Affix
{
    public string Type { get; set; } = string.Empty; // 如 atk / crit_rate / crit_dmg / hit / hp / def / dodge / move_speed / drop_bonus
    public double Value { get; set; }
    public bool IsAncient { get; set; } // 是否为高阶古纹词缀
}

/// <summary>背包或已穿戴的物品实例（EquipSlot 非空表示穿戴中）。</summary>
[MemoryPackable]
public partial class ItemInstance
{
    public string Uid { get; set; } = string.Empty; // 全局唯一实例 ID（数据库主键）
    public string ItemId { get; set; } = string.Empty; // 静态物品模板 ID
    public string SlotType { get; set; } = string.Empty; // 所属类别或装备部位：weapon/armor/gloves/boots/accessory/cloak/consumable/material
    public string? EquippedSlot { get; set; } // 当前穿戴槽位；为 null 表示位于背包中
    public int Quantity { get; set; } = 1;
    public string Rarity { get; set; } = "common"; // 品质：common / uncommon / rare / epic / legendary
    public int EnhanceLevel { get; set; } // 百炼淬锋等级（0..15，永不碎装）
    public int Blessing { get; set; } // 淬锋失败累加的保底祝福值（满 100 下次必成）
    public List<Affix> Affixes { get; set; } = [];
    public string? LegendaryAffixId { get; set; } // 绝世词缀 ID（1:1 对应全拼标识）
    public int? LockedRerollIndex { get; set; } // 词缀重铸时锁定的 Affixes 下标；null 表示未锁定
    public bool Locked { get; set; } // 锁定保护：防止误售、误分解、误淬锋或摆摊上架
    public int? PoolRemaining { get; set; } // 可反复取用的气血/内力药池剩余容量
}

/// <summary>满级后的巅峰星盘三系加点。</summary>
[MemoryPackable]
public partial class ParagonAllocation
{
    public int Vitality { get; set; } // 体魄：气血、防御与减伤
    public int Might { get; set; } // 武威：攻击力与暴击伤害
    public int Fortune { get; set; } // 福缘：碎银与掉落加成
}

/// <summary>
/// 角色实时派生属性汇总（注意单位混用：带 Pct 或 CritRate 为百分数，如 15 表示 15%；Chance/Reduction/Lifesteal 为 0..1 小数比率；Damage/Mult 为倍率）。
/// </summary>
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
    public double CritRate { get; set; } // 暴击率（百分数，如 10.5 = 10.5%）
    public double CritDamage { get; set; } = 1.65; // 暴击伤害倍率
    public double MoveSpeed { get; set; } = 11.0; // 世界移动速度（米/秒）
    public double ComboChance { get; set; } // 连击概率（0..1 小数）
    public double RageGainMult { get; set; } = 1.0; // 怒气获取倍率
    public double RageDurationBonusSec { get; set; } // 怒气爆发额外持续秒数
    public double ReflectChance { get; set; } // 反伤概率（0..1 小数）
    public double ArmorPenChance { get; set; } // 破甲概率（0..1 小数）
    public double SkillDamageBonus { get; set; } // 武功技能增伤比率（普攻不生效）
    public double LifestealPct { get; set; } // 吸血比例（0..1 小数，字段历史命名为 Pct）
    public double DamageReduction { get; set; } // 最终减伤比率（0..1 小数，封顶 0.75）
    public double CooldownReduction { get; set; } // 技能冷却缩减比率（0..1 小数，封顶 0.40）
    public double GoldBonusPct { get; set; } // 碎银获取加成（百分数）
    public double DropBonusPct { get; set; } // 掉落概率加成（百分数）
    public double AoeRadiusBonus { get; set; } // 范围技能额外半径（米，绝世词缀提供且不叠加）
    public int ExtraQigongLevels { get; set; } // 绝世词缀提供的全气功额外等级（仅对已加点气功生效）
}

/// <summary>角色外观幻化覆盖项（为空时使用实际装备/默认造型）。</summary>
[MemoryPackable]
public partial class CosmeticOverrides
{
    public string? CharacterModelKey { get; set; }
    public string? WeaponVisualId { get; set; }
    public string? CloakVisualId { get; set; }
}

/// <summary>底部快捷栏配置（最多 6 个主动武功槽位及红蓝药默认道具）。</summary>
[MemoryPackable]
public partial class HotbarConfig
{
    public List<string?> Slots { get; set; } = [];
    public string? HpPotionItemId { get; set; }
    public string? MpPotionItemId { get; set; }
}

/// <summary>服务端托管自动挂机配置。</summary>
[MemoryPackable]
public partial class AutoSettings
{
    public bool Enabled { get; set; }
    public int Radius { get; set; } = 40; // 索敌半径（米）
    public int HpPotionPct { get; set; } = 65; // 自动喝红药血线百分比
    public int MpPotionPct { get; set; } = 40; // 自动喝蓝药内力百分比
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
    public int ReturnHpPct { get; set; } = 20; // 低血量自动回城阈值百分比
    public List<string> DisabledSkillIds { get; set; } = [];
}

/// <summary>角色单个任务的进行进度。</summary>
[MemoryPackable]
public partial class QuestProgressDto
{
    public string QuestId { get; set; } = string.Empty;
    public string Status { get; set; } = "available"; // available / active / ready / completed
    public Dictionary<string, int> Progress { get; set; } = []; // key 为目标数组下标字符串（"0","1"...）
    public int CompletedCount { get; set; }
}

/// <summary>当前读条动作（如回城调息）。时间字段均为 UTC 毫秒时间戳。</summary>
[MemoryPackable]
public partial class ActiveCastDto
{
    public string Kind { get; set; } = "recall";
    public string Label { get; set; } = string.Empty;
    public long StartedAt { get; set; }
    public long EndsAt { get; set; }
}

/// <summary>登录账号基本信息。</summary>
[MemoryPackable]
public partial class AccountDto
{
    public string Id { get; set; } = string.Empty;
    public string Username { get; set; } = string.Empty;
    public long CreatedAt { get; set; } // UTC 毫秒时间戳
}

/// <summary>演武台选角列表使用的角色外观与概要信息。</summary>
[MemoryPackable]
public partial class CharacterSummary
{
    public string Id { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Sect { get; set; } = "blade"; // 门派：blade/sword/spear/medic/bow/twinblade
    public string Gender { get; set; } = "male"; // male / female
    public string Faction { get; set; } = "none"; // 阵营：none / righteous(青云) / evil(赤霄)
    public int JobTier { get; set; } // 转职阶数（0..5）
    public int Level { get; set; } = 1;
    public int ParagonLevel { get; set; } // 个人巅峰等级（100级后累积）
    public string MapId { get; set; } = "starter_village";
    public string CloakDye { get; set; } = "default";
    public bool HideCloak { get; set; }
    public string ActiveTitle { get; set; } = string.Empty;
    public string? WeaponItemId { get; set; }
    public int WeaponEnhance { get; set; }
    public string? CloakId { get; set; }
    public long UpdatedAt { get; set; } // UTC 毫秒时间戳
}

/// <summary>队伍成员实时状态快照。</summary>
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

/// <summary>当前队伍完整状态。</summary>
[MemoryPackable]
public partial class PartyStateDto
{
    public string Id { get; set; } = string.Empty;
    public string LeaderId { get; set; } = string.Empty;
    public List<PartyMemberDto> Members { get; set; } = [];
}

/// <summary>摊位单个上架商品格。</summary>
[MemoryPackable]
public partial class StallSlotDto
{
    public int SlotIndex { get; set; }
    public ItemInstance Item { get; set; } = new();
    public long Price { get; set; } // 标价（碎银，结算时扣除交易税）
}

/// <summary>查看某玩家摊位时的完整快照。</summary>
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

/// <summary>摆摊列表面板使用的轻量摘要。</summary>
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

/// <summary>聊天消息载荷。</summary>
[MemoryPackable]
public partial class ChatMessageDto
{
    public string Id { get; set; } = string.Empty;
    public string Channel { get; set; } = "world"; // world / party / guild / whisper
    public string SenderId { get; set; } = string.Empty;
    public string SenderName { get; set; } = string.Empty;
    public string? RecipientId { get; set; }
    public string? RecipientName { get; set; }
    public string? Faction { get; set; }
    public string Content { get; set; } = string.Empty;
    public long Timestamp { get; set; } // UTC 毫秒时间戳
}

/// <summary>好友列表条目。</summary>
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

/// <summary>黑名单条目。</summary>
[MemoryPackable]
public partial class BlacklistEntryDto
{
    public string CharacterId { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public long CreatedAt { get; set; } // UTC 毫秒时间戳
}

/// <summary>帮派成员信息。</summary>
[MemoryPackable]
public partial class GuildMemberDto
{
    public string CharacterId { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Sect { get; set; } = "blade";
    public int Level { get; set; }
    public int ParagonLevel { get; set; }
    public string Rank { get; set; } = "member"; // leader / vice / member
    public int Contribution { get; set; }
    public bool Online { get; set; }
    public bool CheckedInToday { get; set; }
}

/// <summary>帮派详情（含公告与成员列表）。</summary>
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

/// <summary>帮派大厅列表摘要。</summary>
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

/// <summary>风云榜单个上榜条目。</summary>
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

/// <summary>风云榜快照。</summary>
[MemoryPackable]
public partial class LeaderboardSnapshotDto
{
    public string Category { get; set; } = "level"; // level / faction / enhance
    public long UpdatedAt { get; set; } // UTC 毫秒时间戳
    public List<LeaderboardEntryDto> Entries { get; set; } = [];
}

/// <summary>邮件附件物品描述（领取时生成具体 ItemInstance）。</summary>
[MemoryPackable]
public partial class MailAttachmentItem
{
    public string ItemId { get; set; } = string.Empty;
    public int Quantity { get; set; }
    public string? Rarity { get; set; }
}

/// <summary>飞鸽邮件详情。</summary>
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
    public long CreatedAt { get; set; } // UTC 毫秒时间戳
    public long ExpiresAt { get; set; } // UTC 毫秒时间戳
}

/// <summary>战斗视觉与跳字事件广播（用于客户端特效与战斗日志）。</summary>
[MemoryPackable]
public partial class CombatEventDto
{
    public string Id { get; set; } = string.Empty;
    public string MapId { get; set; } = string.Empty;
    public string Kind { get; set; } = string.Empty; // skill / damage / heal / death / levelup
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

/// <summary>查看其他在线玩家时的档案快照。</summary>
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

/// <summary>仅发送给本人的全量权威状态快照（含背包、任务、冷却、挂机设置与队伍/摊位状态）。</summary>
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
    public bool IsLevelLocked { get; set; } // 是否被转职阶数卡住升级（10/20/40/60/80 级）
    public int ParagonLevel { get; set; } // 个人巅峰等级
    public long ParagonExp { get; set; }
    public long ParagonExpToNext { get; set; }
    public int ParagonPoints { get; set; }
    public ParagonAllocation Paragon { get; set; } = new();
    public int QigongPoints { get; set; }
    public Dictionary<string, int> Qigong { get; set; } = [];
    public long Gold { get; set; }
    public string MapId { get; set; } = "starter_village";
    public int ParagonTier { get; set; } // 当前所在秘境分线难度阶（0 表示普通大地图）
    public float X { get; set; }
    public float Z { get; set; }
    public int Hp { get; set; }
    public int MaxHp { get; set; }
    public int Mp { get; set; }
    public int MaxMp { get; set; }
    public int Rage { get; set; } // 怒气值（0..100，满 100 可触发爆发）
    public bool IsRageActive { get; set; }
    public bool IsQinggongActive { get; set; }
    public bool IsMeditating { get; set; }
    public bool IsDancing { get; set; }
    public ActiveCastDto? ActiveCast { get; set; }
    public long RecallCooldownEndsAt { get; set; } // UTC 毫秒时间戳
    public long CombatEndsAt { get; set; } // 脱战时间戳（UTC 毫秒）
    public bool PkMode { get; set; }
    public long PkCooldownRemainingMs { get; set; } // 关闭 PK 剩余冷却毫秒数
    public string CloakDye { get; set; } = "default";
    public bool HideCloak { get; set; }
    public CosmeticOverrides? CosmeticOverrides { get; set; }
    public string ActiveTitle { get; set; } = string.Empty;
    public Dictionary<string, ItemInstance> Equipped { get; set; } = [];
    public List<ItemInstance> Inventory { get; set; } = [];
    public List<QuestProgressDto> Quests { get; set; } = [];
    public Dictionary<string, long> Cooldowns { get; set; } = []; // skillId -> 冷却结束 UTC 毫秒时间戳
    public DerivedStats Stats { get; set; } = new();
    public int ShieldHp { get; set; }
    public HotbarConfig Hotbar { get; set; } = new();
    public AutoSettings AutoSettings { get; set; } = new();
    public string? AutoTargetMonsterId { get; set; }
    public PartyStateDto? Party { get; set; }
    public StallSnapshotDto? Stall { get; set; }
}

/// <summary>AOI 视野内广播的玩家精简实体快照（不含背包、冷却等私密数据）。</summary>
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
    public float Yaw { get; set; } // 朝向弧度（Atan2(dx, dz)）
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

/// <summary>AOI 视野内广播的怪物实体快照。</summary>
[MemoryPackable]
public partial class ZoneMonsterEntityDto
{
    public string Id { get; set; } = string.Empty;
    public string TemplateId { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public int Level { get; set; }
    public float X { get; set; }
    public float Z { get; set; }
    public float Yaw { get; set; } // 朝向弧度
    public int Hp { get; set; }
    public int MaxHp { get; set; }
    public string State { get; set; } = "idle"; // idle / chase / return / dead
    public bool IsBoss { get; set; }
    public bool IsAggressive { get; set; } // 新手村强制为 false
    public float Scale { get; set; } = 1.0f;
}

/// <summary>AOI 视野内广播的地面掉落物快照。</summary>
[MemoryPackable]
public partial class ZoneLootEntityDto
{
    public string Id { get; set; } = string.Empty;
    public string Kind { get; set; } = "item"; // gold / item
    public string? ItemId { get; set; }
    public string Label { get; set; } = string.Empty;
    public int Quantity { get; set; } = 1;
    public string Rarity { get; set; } = "common";
    public float X { get; set; }
    public float Z { get; set; }
    public string? OwnerCharId { get; set; } // 保护期内的归属角色 ID
}

/// <summary>NPC 对话弹窗数据（含服务入口、货单、任务及转职资格）。</summary>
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

/// <summary>百炼淬锋单次强化结果。</summary>
[MemoryPackable]
public partial class EnhanceResultDto
{
    public bool Success { get; set; }
    public string Message { get; set; } = string.Empty;
    public string ItemUid { get; set; } = string.Empty;
    public int NewLevel { get; set; }
    public int Blessing { get; set; } // 最新祝福值（0..100）
}
