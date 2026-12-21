using System.Collections.Concurrent;
using InkSnow.Server.Persistence;
using InkSnow.Server.Services;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Protocol;

namespace InkSnow.Server.World;

public sealed class ZoneManager : IAsyncDisposable
{
    private readonly GameRepository _repo;
    private readonly SessionRegistry _sessions;
    private readonly PartyManager _parties;
    private readonly ConcurrentDictionary<string, ZoneInstance> _zones = new(StringComparer.Ordinal);
    private readonly ConcurrentDictionary<string, PlayerRuntime> _onlinePlayers = new(StringComparer.Ordinal);

    public ZoneManager(GameRepository repo, SessionRegistry sessions, PartyManager parties)
    {
        _repo = repo;
        _sessions = sessions;
        _parties = parties;
    }

    public IReadOnlyCollection<ZoneInstance> ActiveZones => _zones.Values.ToList();
    public int OnlinePlayerCount => _onlinePlayers.Count;

    public ZoneInstance GetOrCreateZone(string mapId, int paragonTier = 0)
    {
        var key = paragonTier > 0 ? $"{mapId}:T{paragonTier}" : mapId;
        return _zones.GetOrAdd(key, _ => new ZoneInstance(mapId, paragonTier, _repo, _sessions, _parties, this));
    }

    public void EnterPlayer(PlayerRuntime player, string mapId, int paragonTier = 0)
    {
        _onlinePlayers[player.CharId] = player;
        GetOrCreateZone(mapId, paragonTier).AddPlayer(player);
    }

    public void LeavePlayer(string charId, bool save = true)
    {
        if (!_onlinePlayers.TryRemove(charId, out var p)) return;
        var key = p.ParagonTier > 0 ? $"{p.MapId}:T{p.ParagonTier}" : p.MapId;
        if (_zones.TryGetValue(key, out var zone))
        {
            zone.RemovePlayer(charId, save);
        }
        var remParty = _parties.LeaveParty(p);
        if (remParty is not null)
        {
            foreach (var m in remParty.Members)
            {
                if (_onlinePlayers.TryGetValue(m.CharacterId, out var mp)) mp.SelfDirty = true;
            }
        }
    }

    public void RoutePacket(string charId, PacketEnvelope env)
    {
        if (!_onlinePlayers.TryGetValue(charId, out var p)) return;
        var key = p.ParagonTier > 0 ? $"{p.MapId}:T{p.ParagonTier}" : p.MapId;
        if (_zones.TryGetValue(key, out var zone))
        {
            zone.HandlePacket(charId, env);
        }
    }

    public void TransferPlayer(PlayerRuntime p, string targetMapId, float x, float z, int paragonTier = 0)
    {
        var oldKey = p.ParagonTier > 0 ? $"{p.MapId}:T{p.ParagonTier}" : p.MapId;
        if (_zones.TryGetValue(oldKey, out var oldZone))
            oldZone.RemovePlayer(p.CharId, save: false);

        p.Record.Row.MapId = targetMapId;
        p.X = x;
        p.Z = z;
        p.ParagonTier = paragonTier;
        p.HasPendingMove = false;
        p.AutoTargetMonsterId = null;
        _repo.SaveCharacterFull(p.Record);

        p.Send(PacketType.MapTransfer, new MapTransferPacket
        {
            TargetMapId = targetMapId, X = x, Z = z, ParagonTier = paragonTier,
        });
        GetOrCreateZone(targetMapId, paragonTier).AddPlayer(p);
    }

    public PlayerRuntime? FindOnlinePlayerById(string charId) =>
        _onlinePlayers.TryGetValue(charId, out var p) ? p : null;

    public PlayerRuntime? FindOnlinePlayerByName(string name) =>
        _onlinePlayers.Values.FirstOrDefault(p => p.Name.Equals(name, StringComparison.OrdinalIgnoreCase));

    public void BroadcastChat(ChatMessageDto msg, PlayerRuntime sender)
    {
        switch (msg.Channel)
        {
            case ChatChannel.Whisper:
                if (string.IsNullOrEmpty(msg.RecipientName)) return;
                var target = FindOnlinePlayerByName(msg.RecipientName);
                if (target is null) { sender.SendNotice("error", "对方不在线"); return; }
                msg.RecipientId = target.CharId;
                target.Send(PacketType.ChatMessage, msg);
                sender.Send(PacketType.ChatMessage, msg);
                break;
            case ChatChannel.Party:
                var party = _parties.GetPartyForChar(sender.CharId);
                if (party is null) { sender.SendNotice("error", "你尚未加入队伍"); return; }
                foreach (var m in party.Members)
                {
                    if (_onlinePlayers.TryGetValue(m.CharacterId, out var mp)) mp.Send(PacketType.ChatMessage, msg);
                }
                break;
            case ChatChannel.Guild:
                if (string.IsNullOrEmpty(sender.GuildName)) { sender.SendNotice("error", "你尚未加入帮派"); return; }
                foreach (var p in _onlinePlayers.Values.Where(x => x.GuildName == sender.GuildName))
                    p.Send(PacketType.ChatMessage, msg);
                break;
            default:
                foreach (var p in _onlinePlayers.Values) p.Send(PacketType.ChatMessage, msg);
                break;
        }
    }

    public async ValueTask DisposeAsync()
    {
        foreach (var z in _zones.Values) await z.DisposeAsync();
        _zones.Clear();
        _onlinePlayers.Clear();
    }
}
