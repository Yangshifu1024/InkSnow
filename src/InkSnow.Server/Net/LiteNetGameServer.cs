using System.Collections.Concurrent;
using InkSnow.Server.Auth;
using InkSnow.Server.Persistence;
using InkSnow.Server.World;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Protocol;
using LiteNetLib;

namespace InkSnow.Server.Net;

public sealed class LiteNetGameServer : IDisposable
{
    public const string ConnectionKey = GameConstants.NetConnectionKey;
    private readonly EventBasedNetListener _listener = new();
    private readonly NetManager _server;
    private readonly GameRepository _repo;
    private readonly SessionRegistry _sessions;
    private readonly ZoneManager _zones;
    private readonly string _jwtSecret;
    private readonly ConcurrentDictionary<int, (string SessionId, string CharId, string AccountId)> _peerMap = new();
    private readonly CancellationTokenSource _cts = new();
    private Task? _pollTask;

    public int Port => _server.LocalPort;
    public long PacketsReceived { get; private set; }

    public LiteNetGameServer(GameRepository repo, SessionRegistry sessions, ZoneManager zones, string jwtSecret)
    {
        _repo = repo;
        _sessions = sessions;
        _zones = zones;
        _jwtSecret = jwtSecret;
        _server = new NetManager(_listener)
        {
            AutoRecycle = true,
            ChannelsCount = 2,
            DisconnectTimeout = 15_000,
            PingInterval = 1_500,
        };

        _listener.ConnectionRequestEvent += req => req.AcceptIfKey(ConnectionKey);
        _listener.NetworkReceiveEvent += OnReceive;
        _listener.PeerDisconnectedEvent += OnDisconnected;
    }

    public void Start(int port = 7777)
    {
        if (!_server.Start(port))
            throw new InvalidOperationException($"Failed to start LiteNetLib server on UDP port {port}");
        _pollTask = Task.Run(async () =>
        {
            while (!_cts.IsCancellationRequested)
            {
                _server.PollEvents();
                await Task.Delay(4, _cts.Token).ConfigureAwait(false);
            }
        });
    }

    private void OnReceive(NetPeer peer, NetPacketReader reader, byte channel, DeliveryMethod method)
    {
        PacketsReceived++;
        PacketEnvelope? env;
        try
        {
            var span = reader.GetRemainingBytesSpan();
            env = PacketEnvelope.Decode(span);
        }
        catch
        {
            return;
        }
        if (env is null) return;

        if (env.Type == PacketType.AuthHandshake)
        {
            _ = HandleHandshakeAsync(peer, env);
            return;
        }
        if (_peerMap.TryGetValue(peer.Id, out var info))
        {
            _zones.RoutePacket(info.CharId, env);
        }
    }

    private async Task HandleHandshakeAsync(NetPeer peer, PacketEnvelope env)
    {
        var hs = env.DecodePayload<AuthHandshakePacket>();
        if (hs is null) { peer.Disconnect(); return; }
        var claims = JwtHelper.VerifyToken(hs.Token, _jwtSecret);
        if (claims is null)
        {
            SendToPeer(peer, PacketEnvelope.Encode(PacketType.Kicked, new SystemNoticePacket { Level = NoticeLevel.Error, Message = "登录凭证无效" }), DeliveryMethod.ReliableOrdered, 0);
            peer.Disconnect();
            return;
        }
        var rec = _repo.LoadCharacterForAccount(claims.AccountId, hs.CharacterId);
        if (rec is null)
        {
            SendToPeer(peer, PacketEnvelope.Encode(PacketType.Kicked, new SystemNoticePacket { Level = NoticeLevel.Error, Message = "角色不存在" }), DeliveryMethod.ReliableOrdered, 0);
            peer.Disconnect();
            return;
        }

        var sessionId = Guid.NewGuid().ToString("N")[..12];
        var mapId = GameDataCatalog.Shared.Maps.ContainsKey(hs.MapId) ? hs.MapId : rec.Row.MapId;
        var player = new PlayerRuntime
        {
            SessionId = sessionId,
            AccountId = claims.AccountId,
            Record = rec,
            SendRaw = (type, bytes) =>
            {
                var dm = type is PacketType.ZoneSnapshot or PacketType.ZoneDelta or PacketType.MoveInput
                    ? DeliveryMethod.Sequenced
                    : DeliveryMethod.ReliableOrdered;
                byte ch = dm == DeliveryMethod.Sequenced ? (byte)1 : (byte)0;
                SendToPeer(peer, bytes, dm, ch);
            },
            DisconnectAsync = async (reason, code) =>
            {
                SendToPeer(peer, PacketEnvelope.Encode(PacketType.Kicked, new SystemNoticePacket { Level = NoticeLevel.Error, Message = $"[{code}] {reason}" }), DeliveryMethod.ReliableOrdered, 0);
                _server.TriggerUpdate();
                await Task.Delay(60);
                peer.Disconnect();
            },
        };

        await _sessions.RegisterAsync(new ActiveSession(rec.Row.Id, claims.AccountId, sessionId, player.DisconnectAsync));
        _peerMap[peer.Id] = (sessionId, rec.Row.Id, claims.AccountId);

        SendToPeer(peer, PacketEnvelope.Encode(PacketType.HandshakeOk, new HandshakeOkPacket
        {
            SessionId = sessionId,
            MapId = mapId,
            ParagonTier = hs.ParagonTier,
            ServerTimeMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
        }), DeliveryMethod.ReliableOrdered, 0);

        _zones.EnterPlayer(player, mapId, hs.ParagonTier);
    }

    private void OnDisconnected(NetPeer peer, DisconnectInfo info)
    {
        if (!_peerMap.TryRemove(peer.Id, out var meta)) return;
        _sessions.Unregister(meta.CharId, meta.SessionId);
        _zones.LeavePlayer(meta.CharId, save: true);
    }

    private static void SendToPeer(NetPeer peer, byte[] bytes, DeliveryMethod method, byte channel)
    {
        if (peer.ConnectionState != ConnectionState.Connected) return;
        // LiteNetLib Sequenced/Unreliable cannot exceed single-packet MTU (~1020 bytes); fall back to fragmented ReliableOrdered
        if (method != DeliveryMethod.ReliableOrdered && bytes.Length > peer.GetMaxSinglePacketSize(method))
        {
            method = DeliveryMethod.ReliableOrdered;
            channel = 0;
        }
        peer.Send(bytes, channel, method);
    }

    public void Dispose()
    {
        _cts.Cancel();
        try { _pollTask?.Wait(1000); } catch { }
        _server.Stop();
        _cts.Dispose();
    }
}
