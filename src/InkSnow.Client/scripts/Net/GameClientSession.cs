using System.Collections.Concurrent;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Godot;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Protocol;
using LiteNetLib;
using R3;

namespace InkSnow.Client.Net;

public sealed record AuthApiResult(bool Ok, string? Error, string? Token = null, AccountDto? Account = null);
public sealed record CharListApiResult(bool Ok, string? Error, List<CharacterSummary>? Characters = null);
public sealed record CreateCharApiResult(bool Ok, string? Error, CharacterSummary? Character = null);

public sealed class GameClientSession : IDisposable
{
    public const string ConnectionKey = GameConstants.NetConnectionKey;
    private static readonly JsonSerializerOptions JsonOpts = new() { PropertyNameCaseInsensitive = true };

    private readonly System.Net.Http.HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(10) };
    private readonly EventBasedNetListener _listener = new();
    private readonly NetManager _net;
    private NetPeer? _peer;

    public string ApiBaseUrl { get; set; } = OS.GetEnvironment("INKSNOW_API_URL").Length > 0 ? OS.GetEnvironment("INKSNOW_API_URL") : "http://127.0.0.1:3001";
    public string UdpHost { get; set; } = OS.GetEnvironment("INKSNOW_UDP_HOST").Length > 0 ? OS.GetEnvironment("INKSNOW_UDP_HOST") : "127.0.0.1";
    public int UdpPort { get; set; } = int.TryParse(OS.GetEnvironment("INKSNOW_UDP_PORT"), out var p) ? p : 7777;

    public string? Token { get; private set; }
    public AccountDto? Account { get; private set; }
    public List<CharacterSummary> Characters { get; private set; } = [];
    public string? SessionId { get; private set; }
    public string CurrentMapId { get; private set; } = "starter_village";
    public int CurrentParagonTier { get; private set; }
    public bool IsConnected => _peer?.ConnectionState == ConnectionState.Connected;

    // R3 Reactive state streams (updated on main thread inside Poll(), decoupled from 120fps rendering)
    public ReactiveProperty<PlayerSelfSnapshot?> Self { get; } = new(null);
    public ReactiveProperty<ZoneSnapshotPacket?> LatestSnapshot { get; } = new(null);
    public ReactiveProperty<NpcDialogueDto?> NpcDialogue { get; } = new(null);
    public ReactiveProperty<EnhanceResultDto?> LastEnhanceResult { get; } = new(null);
    public ReactiveProperty<PlayerInspectDto?> InspectedPlayer { get; } = new(null);
    public ReactiveProperty<StallSnapshotDto?> InspectedStall { get; } = new(null);
    public ReactiveProperty<List<StallSummaryDto>> StallList { get; } = new([]);
    public ReactiveProperty<SocialStatePacket?> SocialState { get; } = new(null);
    public ReactiveProperty<GuildInfoDto?> GuildInfo { get; } = new(null);
    public ReactiveProperty<List<GuildSummaryDto>> GuildList { get; } = new([]);
    public ReactiveProperty<LeaderboardSnapshotDto?> Leaderboard { get; } = new(null);
    public ReactiveProperty<TitlesDataPacket?> Titles { get; } = new(null);
    public ReactiveProperty<List<MailDto>> Mails { get; } = new([]);
    public ReactiveProperty<PartyInvitePacket?> PendingPartyInvite { get; } = new(null);

    public event Action<string, string>? OnNotice;
    public event Action<CombatEventDto>? OnCombatEvent;
    public event Action<ZoneDeltaPacket>? OnZoneDelta;
    public event Action<ChatMessageDto>? OnChatMessage;
    public event Action<MapTransferPacket>? OnMapTransfer;
    public event Action<string>? OnKicked;
    public event Action<HandshakeOkPacket>? OnHandshakeOk;

    private readonly ConcurrentQueue<PacketEnvelope> _inbox = new();

    public GameClientSession()
    {
        _net = new NetManager(_listener) { AutoRecycle = true, ChannelsCount = 2 };
        _listener.NetworkReceiveEvent += (_, reader, _, _) =>
        {
            try
            {
                var env = PacketEnvelope.Decode(reader.GetRemainingBytesSpan());
                if (env is not null) _inbox.Enqueue(env);
            }
            catch (Exception ex)
            {
                GD.PrintErr($"[Net] PacketEnvelope.Decode failed: {ex.Message}");
            }
        };
        _listener.PeerConnectedEvent += _ =>
        {
            if (_pendingHandshake is not null)
            {
                Send(PacketType.AuthHandshake, _pendingHandshake, DeliveryMethod.ReliableOrdered);
                _pendingHandshake = null;
            }
        };
        _listener.PeerDisconnectedEvent += (_, info) =>
        {
            if (_intentionalDisconnect) return;
            _peer = null;
            SessionId = null;
            Self.Value = null;
            NpcDialogue.Value = null;
            LatestSnapshot.Value = null;
            var msg = info.Reason switch
            {
                DisconnectReason.ConnectionRejected => "客户端与服务端协议版本不匹配，请重新编译客户端",
                DisconnectReason.ConnectionFailed or DisconnectReason.Timeout => "无法连接江湖服务器，请确认服务端已启动",
                _ => "与服务器连接已断开",
            };
            OnKicked?.Invoke(msg);
        };
    }

    private AuthHandshakePacket? _pendingHandshake;
    private bool _intentionalDisconnect;

    public async Task<AuthApiResult> RegisterOrLoginAsync(bool isRegister, string username, string password)
    {
        try
        {
            var endpoint = isRegister ? "/api/auth/register" : "/api/auth/login";
            var resp = await _http.PostAsJsonAsync(ApiBaseUrl + endpoint, new { username, password });
            var text = await resp.Content.ReadAsStringAsync();
            using var doc = JsonDocument.Parse(text);
            if (!resp.IsSuccessStatusCode)
            {
                var err = doc.RootElement.TryGetProperty("error", out var e) ? e.GetString() : "请求失败";
                return new AuthApiResult(false, err);
            }
            Token = doc.RootElement.GetProperty("token").GetString();
            Account = JsonSerializer.Deserialize<AccountDto>(doc.RootElement.GetProperty("account").GetRawText(), JsonOpts);
            _http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", Token);
            return new AuthApiResult(true, null, Token, Account);
        }
        catch (Exception ex)
        {
            return new AuthApiResult(false, $"无法连接服务器 ({ex.Message})");
        }
    }

    public async Task<CharListApiResult> FetchCharactersAsync()
    {
        try
        {
            var resp = await _http.GetAsync(ApiBaseUrl + "/api/characters");
            var text = await resp.Content.ReadAsStringAsync();
            using var doc = JsonDocument.Parse(text);
            if (!resp.IsSuccessStatusCode) return new CharListApiResult(false, "拉取角色失败");
            var list = JsonSerializer.Deserialize<List<CharacterSummary>>(doc.RootElement.GetProperty("characters").GetRawText(), JsonOpts) ?? [];
            Characters = list;
            return new CharListApiResult(true, null, list);
        }
        catch (Exception ex)
        {
            return new CharListApiResult(false, ex.Message);
        }
    }

    public async Task<CreateCharApiResult> CreateCharacterAsync(string name, string sect, string gender)
    {
        try
        {
            var resp = await _http.PostAsJsonAsync(ApiBaseUrl + "/api/characters", new { name, sect, gender });
            var text = await resp.Content.ReadAsStringAsync();
            using var doc = JsonDocument.Parse(text);
            if (!resp.IsSuccessStatusCode)
            {
                var err = doc.RootElement.TryGetProperty("error", out var e) ? e.GetString() : "创建失败";
                return new CreateCharApiResult(false, err);
            }
            var ch = JsonSerializer.Deserialize<CharacterSummary>(doc.RootElement.GetProperty("character").GetRawText(), JsonOpts);
            return new CreateCharApiResult(true, null, ch);
        }
        catch (Exception ex)
        {
            return new CreateCharApiResult(false, ex.Message);
        }
    }

    public async Task<bool> DeleteCharacterAsync(string charId)
    {
        try
        {
            var resp = await _http.DeleteAsync($"{ApiBaseUrl}/api/characters/{charId}");
            return resp.IsSuccessStatusCode;
        }
        catch { return false; }
    }

    public void ConnectToWorld(string charId, string mapId, int paragonTier = 0)
    {
        if (string.IsNullOrEmpty(Token)) return;
        CurrentMapId = mapId;
        CurrentParagonTier = paragonTier;
        _pendingHandshake = new AuthHandshakePacket
        {
            Token = Token,
            CharacterId = charId,
            MapId = mapId,
            ParagonTier = paragonTier,
        };
        if (!_net.IsRunning) _net.Start();
        _intentionalDisconnect = true;
        _peer?.Disconnect();
        _intentionalDisconnect = false;
        _peer = _net.Connect(UdpHost, UdpPort, ConnectionKey);
    }

    public void DisconnectWorld()
    {
        _intentionalDisconnect = true;
        _peer?.Disconnect();
        _peer = null;
        SessionId = null;
        Self.Value = null;
        NpcDialogue.Value = null;
        LatestSnapshot.Value = null;
    }

    public void Send<T>(PacketType type, T payload, DeliveryMethod dm = DeliveryMethod.ReliableOrdered)
    {
        if (_peer is null || _peer.ConnectionState != ConnectionState.Connected) return;
        byte ch = dm == DeliveryMethod.Sequenced ? (byte)1 : (byte)0;
        _peer.Send(PacketEnvelope.Encode(type, payload), ch, dm);
    }

    public void SendEmpty(PacketType type)
    {
        if (_peer is null || _peer.ConnectionState != ConnectionState.Connected) return;
        _peer.Send(PacketEnvelope.EncodeEmpty(type), 0, DeliveryMethod.ReliableOrdered);
    }

    public void Poll()
    {
        if (_net.IsRunning) _net.PollEvents();
        int processed = 0;
        PacketEnvelope? latestSnap = null;
        while (processed < 64 && _inbox.TryDequeue(out var env))
        {
            processed++;
            if (env.Type == PacketType.ZoneSnapshot)
            {
                // 单帧积压多条全量快照时仅应用最新一条，丢弃过期包
                latestSnap = env;
                continue;
            }
            try
            {
                Dispatch(env);
            }
            catch (Exception ex)
            {
                GD.PrintErr($"[Net] Dispatch {env.Type} failed: {ex.Message}");
            }
        }
        if (latestSnap is not null)
        {
            try
            {
                Dispatch(latestSnap);
            }
            catch (Exception ex)
            {
                GD.PrintErr($"[Net] Dispatch {latestSnap.Type} failed: {ex.Message}");
            }
        }
    }

    private void Dispatch(PacketEnvelope env)
    {
        switch (env.Type)
        {
            case PacketType.HandshakeOk:
                var ok = env.DecodePayload<HandshakeOkPacket>();
                if (ok is not null)
                {
                    SessionId = ok.SessionId;
                    CurrentMapId = ok.MapId;
                    CurrentParagonTier = ok.ParagonTier;
                    OnHandshakeOk?.Invoke(ok);
                }
                break;
            case PacketType.Kicked:
                var k = env.DecodePayload<SystemNoticePacket>();
                DisconnectWorld();
                OnKicked?.Invoke(k?.Message ?? "连接已断开");
                break;
            case PacketType.SystemNotice:
                var n = env.DecodePayload<SystemNoticePacket>();
                if (n is not null) OnNotice?.Invoke(n.Level.ToWireName(), n.Message);
                break;
            case PacketType.ZoneSnapshot:
                var snap = env.DecodePayload<ZoneSnapshotPacket>();
                if (snap is not null) LatestSnapshot.Value = snap;
                break;
            case PacketType.ZoneDelta:
                var delta = env.DecodePayload<ZoneDeltaPacket>();
                if (delta is not null) OnZoneDelta?.Invoke(delta);
                break;
            case PacketType.PlayerSelf:
                var self = env.DecodePayload<PlayerSelfSnapshot>();
                if (self is not null) Self.Value = self;
                break;
            case PacketType.CombatEvents:
                var ce = env.DecodePayload<CombatEventsPacket>();
                if (ce is not null) foreach (var e in ce.Events) OnCombatEvent?.Invoke(e);
                break;
            case PacketType.NpcDialogue:
                NpcDialogue.Value = env.DecodePayload<NpcDialogueDto>();
                break;
            case PacketType.EnhanceResult:
                var er = env.DecodePayload<EnhanceResultDto>();
                if (er is not null)
                {
                    LastEnhanceResult.Value = er;
                    OnNotice?.Invoke(er.Success ? "info" : "error", er.Message);
                }
                break;
            case PacketType.MapTransfer:
                var mt = env.DecodePayload<MapTransferPacket>();
                if (mt is not null)
                {
                    CurrentMapId = mt.TargetMapId;
                    CurrentParagonTier = mt.ParagonTier;
                    OnMapTransfer?.Invoke(mt);
                }
                break;
            case PacketType.StallListData:
                StallList.Value = env.DecodePayload<StallListPacket>()?.Stalls ?? [];
                break;
            case PacketType.StallData:
                InspectedStall.Value = env.DecodePayload<StallDataPacket>()?.Stall;
                break;
            case PacketType.PlayerInspectData:
                InspectedPlayer.Value = env.DecodePayload<PlayerInspectDto>();
                break;
            case PacketType.PartyInviteReceived:
                PendingPartyInvite.Value = env.DecodePayload<PartyInvitePacket>();
                break;
            case PacketType.SocialStateData:
                SocialState.Value = env.DecodePayload<SocialStatePacket>();
                break;
            case PacketType.GuildListData:
                GuildList.Value = env.DecodePayload<GuildListPacket>()?.Guilds ?? [];
                break;
            case PacketType.GuildInfoData:
                GuildInfo.Value = env.DecodePayload<GuildInfoDto>();
                break;
            case PacketType.ChatMessage:
                var cm = env.DecodePayload<ChatMessageDto>();
                if (cm is not null) OnChatMessage?.Invoke(cm);
                break;
            case PacketType.LeaderboardData:
                Leaderboard.Value = env.DecodePayload<LeaderboardSnapshotDto>();
                break;
            case PacketType.TitlesData:
                Titles.Value = env.DecodePayload<TitlesDataPacket>();
                break;
            case PacketType.MailListData:
                Mails.Value = env.DecodePayload<MailListPacket>()?.Mails ?? [];
                break;
        }
    }

    public void Dispose()
    {
        _net.Stop();
        _http.Dispose();
    }
}
