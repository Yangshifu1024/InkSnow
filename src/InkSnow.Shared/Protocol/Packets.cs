using System.Buffers;
using System.Buffers.Binary;
using InkSnow.Shared.Domain;
using MemoryPack;

namespace InkSnow.Shared.Protocol;

public enum PacketType : ushort
{
    // Connection & Handshake
    AuthHandshake = 1,
    HandshakeOk = 2,
    Kicked = 3,
    SystemNotice = 4,

    // Real-time Movement & Zone Sync (Channel 1 Sequenced / Unreliable-Ordered)
    MoveInput = 10,
    ZoneSnapshot = 11,
    ZoneDelta = 12,

    // Private Self & Combat
    PlayerSelf = 20,
    AttackRequest = 21,
    CombatEvents = 22,
    ToggleQinggong = 23,
    ToggleMeditate = 24,
    ToggleDance = 25,
    TriggerBurst = 26,
    StartRecall = 27,
    Respawn = 28,
    TogglePkMode = 29,

    // Loot, Items, Equipment, Potions
    PickupLoot = 30,
    EquipItem = 31,
    UnequipItem = 32,
    UseItem = 33,
    SellItem = 34,
    BatchSellJunk = 35,
    ToggleLockItem = 36,
    SetCosmeticOverride = 37,
    SetHideCloak = 38,
    SetCloakDye = 39,

    // Forge
    EnhanceItem = 40,
    InheritEnhance = 41,
    SalvageItem = 42,
    BatchSalvage = 43,
    RerollAffix = 44,
    ToggleLockRerollAffix = 45,
    CraftEnhanceStone = 46,
    EnhanceResult = 47,

    // Progression, Qigong, Paragon, Hotbar, AutoHunt
    AllocateQigong = 50,
    ResetQigong = 51,
    AllocateParagon = 52,
    UpdateHotbar = 53,
    UpdateAutoSettings = 54,
    ToggleAutoHunt = 55,

    // NPC, Quests, Shop, Map Transfer
    InteractNpc = 60,
    NpcDialogue = 61,
    AcceptQuest = 62,
    CompleteQuest = 63,
    AbandonQuest = 64,
    BuyNpcItem = 65,
    RequestTransferFaction = 66,
    RequestMapTransfer = 67,
    MapTransfer = 68,
    HealAtNpc = 69,

    // Stall
    OpenStall = 70,
    CloseStall = 71,
    StallAddSlot = 72,
    StallRemoveSlot = 73,
    RequestStallList = 74,
    StallListData = 75,
    InspectStall = 76,
    StallData = 77,
    BuyStallSlot = 78,

    // Party, Social, Guild, Chat
    PartyCreate = 80,
    PartyInvite = 81,
    PartyAcceptInvite = 82,
    PartyDeclineInvite = 83,
    PartyLeave = 84,
    PartyKick = 85,
    PartyTransferLeader = 86,
    PartyInviteReceived = 87,

    InspectPlayer = 90,
    PlayerInspectData = 91,
    FriendAdd = 92,
    FriendRemove = 93,
    BlacklistAdd = 94,
    BlacklistRemove = 95,
    RequestSocialState = 96,
    SocialStateData = 97,

    GuildCreate = 100,
    GuildJoin = 101,
    GuildLeave = 102,
    GuildKick = 103,
    GuildCheckin = 104,
    GuildUpdateNotice = 105,
    RequestGuildList = 106,
    GuildListData = 107,
    GuildInfoData = 108,

    ChatSend = 110,
    ChatMessage = 111,

    // Endgame: Leaderboard, Titles, Mail
    RequestLeaderboard = 120,
    LeaderboardData = 121,
    RequestTitles = 122,
    EquipTitle = 123,
    TitlesData = 124,
    RequestMailList = 125,
    ClaimMail = 126,
    DeleteMail = 127,
    MailListData = 128,

    // GM
    GmCommand = 140,
}

[MemoryPackable]
public partial class PacketEnvelope
{
    public PacketType Type { get; set; }
    public byte[] Payload { get; set; } = [];

    [ThreadStatic]
    private static ArrayBufferWriter<byte>? t_encodeBuf;

    /// <summary>
    /// 扁平帧格式：[2B little-endian PacketType][raw MemoryPack payload]，消除双层序列化与二次 byte[] 分配。
    /// </summary>
    public static byte[] Encode<T>(PacketType type, T payload)
    {
        var buf = t_encodeBuf ??= new ArrayBufferWriter<byte>(1024);
        buf.Clear();
        var header = buf.GetSpan(2);
        BinaryPrimitives.WriteUInt16LittleEndian(header, (ushort)type);
        buf.Advance(2);
        MemoryPackSerializer.Serialize(buf, payload);
        return buf.WrittenSpan.ToArray();
    }

    public static byte[] EncodeEmpty(PacketType type)
    {
        var bytes = new byte[2];
        BinaryPrimitives.WriteUInt16LittleEndian(bytes, (ushort)type);
        return bytes;
    }

    public static bool TryPeekType(ReadOnlySpan<byte> data, out PacketType type, out ReadOnlySpan<byte> payload)
    {
        if (data.Length < 2)
        {
            type = default;
            payload = default;
            return false;
        }
        type = (PacketType)BinaryPrimitives.ReadUInt16LittleEndian(data);
        payload = data[2..];
        return true;
    }

    public static PacketEnvelope? Decode(ReadOnlySpan<byte> data)
    {
        if (data.Length < 2) return null;
        var type = (PacketType)BinaryPrimitives.ReadUInt16LittleEndian(data);
        return new PacketEnvelope
        {
            Type = type,
            Payload = data.Length == 2 ? [] : data[2..].ToArray(),
        };
    }

    public T? DecodePayload<T>()
    {
        if (Payload.Length == 0) return default;
        return MemoryPackSerializer.Deserialize<T>(Payload);
    }
}

[MemoryPackable]
public partial class AuthHandshakePacket
{
    public string Token { get; set; } = string.Empty;
    public string CharacterId { get; set; } = string.Empty;
    public string MapId { get; set; } = "starter_village";
    public int ParagonTier { get; set; }
}

[MemoryPackable]
public partial class HandshakeOkPacket
{
    public string SessionId { get; set; } = string.Empty;
    public string MapId { get; set; } = "starter_village";
    public int ParagonTier { get; set; }
    public long ServerTimeMs { get; set; }
}

[MemoryPackable]
public partial class SystemNoticePacket
{
    public NoticeLevel Level { get; set; } = NoticeLevel.Info;
    public string Message { get; set; } = string.Empty;
}

[MemoryPackable]
public partial class MoveInputPacket
{
    public float Dx { get; set; }
    public float Dz { get; set; }
    public float Yaw { get; set; }
    public int Seq { get; set; }
}

[MemoryPackable]
public partial class ZoneSnapshotPacket
{
    public string MapId { get; set; } = string.Empty;
    public long ServerTimeMs { get; set; }
    public List<ZonePlayerEntityDto> Players { get; set; } = [];
    public List<ZoneMonsterEntityDto> Monsters { get; set; } = [];
    public List<ZoneLootEntityDto> Loots { get; set; } = [];
}

/// <summary>超紧凑量化增量实体状态（零字符串，单个约 15 字节，严守 UDP 单包 MTU）。</summary>
[MemoryPackable]
public partial struct EntityDeltaDto
{
    public uint NetId;
    public short X100;
    public short Z100;
    public short Yaw100;
    public int Hp;
    /// <summary>玩家：bit0=IsDead, bit1=IsRage, bit2=IsQinggong, bit3=IsMeditating；怪物：bits 4..5=MonsterState。</summary>
    public byte Flags;
}

/// <summary>动静分离后的高频增量快照（仅同步本帧移动或状态变化的实体）。</summary>
[MemoryPackable]
public partial class ZoneDeltaPacket
{
    public long ServerTimeMs { get; set; }
    public List<EntityDeltaDto> Players { get; set; } = [];
    public List<EntityDeltaDto> Monsters { get; set; } = [];
}

[MemoryPackable]
public partial class AttackRequestPacket
{
    public string TargetType { get; set; } = "monster";
    public string TargetId { get; set; } = string.Empty;
    public string SkillId { get; set; } = string.Empty;
}

[MemoryPackable]
public partial class CombatEventsPacket
{
    public List<CombatEventDto> Events { get; set; } = [];
}

[MemoryPackable]
public partial class StringIdPacket
{
    public string Id { get; set; } = string.Empty;
}

[MemoryPackable]
public partial class UseItemPacket
{
    public string ItemUid { get; set; } = string.Empty;
    public int Quantity { get; set; } = 1;
}

[MemoryPackable]
public partial class SellItemPacket
{
    public string ItemUid { get; set; } = string.Empty;
    public int Quantity { get; set; } = 1;
}

[MemoryPackable]
public partial class BatchSalvagePacket
{
    public ItemRarity MaxRarity { get; set; } = ItemRarity.Common;
    public bool OtherSectOnly { get; set; }
}

[MemoryPackable]
public partial class EnhanceItemPacket
{
    public string ItemUid { get; set; } = string.Empty;
    public string? ProtectCharmUid { get; set; }
    public string? LuckCharmUid { get; set; }
}

[MemoryPackable]
public partial class InheritEnhancePacket
{
    public string SourceItemUid { get; set; } = string.Empty;
    public string TargetItemUid { get; set; } = string.Empty;
}

[MemoryPackable]
public partial class RerollAffixPacket
{
    public string ItemUid { get; set; } = string.Empty;
    public int? LockIndex { get; set; }
}

[MemoryPackable]
public partial class AllocateStatPacket
{
    public string Key { get; set; } = string.Empty;
    public int Amount { get; set; } = 1;
}

[MemoryPackable]
public partial class CosmeticOverridePacket
{
    public string Slot { get; set; } = string.Empty;
    public string? VisualId { get; set; }
}

[MemoryPackable]
public partial class BoolTogglePacket
{
    public bool Enabled { get; set; }
}

[MemoryPackable]
public partial class BuyNpcItemPacket
{
    public string NpcId { get; set; } = string.Empty;
    public string ItemId { get; set; } = string.Empty;
    public int Quantity { get; set; } = 1;
}

[MemoryPackable]
public partial class TransferFactionPacket
{
    public string Faction { get; set; } = "righteous";
}

[MemoryPackable]
public partial class MapTransferPacket
{
    public string TargetMapId { get; set; } = string.Empty;
    public float X { get; set; }
    public float Z { get; set; }
    public int ParagonTier { get; set; }
}

[MemoryPackable]
public partial class StallOpenPacket
{
    public string Title { get; set; } = string.Empty;
}

[MemoryPackable]
public partial class StallAddSlotPacket
{
    public string ItemUid { get; set; } = string.Empty;
    public long Price { get; set; }
}

[MemoryPackable]
public partial class StallBuySlotPacket
{
    public string SellerCharId { get; set; } = string.Empty;
    public int SlotIndex { get; set; }
}

[MemoryPackable]
public partial class StallListPacket
{
    public List<StallSummaryDto> Stalls { get; set; } = [];
}

[MemoryPackable]
public partial class StallDataPacket
{
    public StallSnapshotDto? Stall { get; set; }
}

[MemoryPackable]
public partial class PartyInvitePacket
{
    public string PartyId { get; set; } = string.Empty;
    public string InviterName { get; set; } = string.Empty;
}

[MemoryPackable]
public partial class SocialStatePacket
{
    public List<FriendEntryDto> Friends { get; set; } = [];
    public List<BlacklistEntryDto> Blacklist { get; set; } = [];
}

[MemoryPackable]
public partial class GuildCreatePacket
{
    public string Name { get; set; } = string.Empty;
}

[MemoryPackable]
public partial class GuildListPacket
{
    public List<GuildSummaryDto> Guilds { get; set; } = [];
}

[MemoryPackable]
public partial class ChatSendPacket
{
    public ChatChannel Channel { get; set; } = ChatChannel.World;
    public string Content { get; set; } = string.Empty;
    public string? RecipientName { get; set; }
}

[MemoryPackable]
public partial class TitlesDataPacket
{
    public List<string> UnlockedIds { get; set; } = [];
    public string ActiveTitle { get; set; } = string.Empty;
}

[MemoryPackable]
public partial class MailListPacket
{
    public List<MailDto> Mails { get; set; } = [];
}

[MemoryPackable]
public partial class GmCommandPacket
{
    public string Command { get; set; } = string.Empty;
}
