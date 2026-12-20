using System.Collections.Concurrent;
using InkSnow.Server.World;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;

namespace InkSnow.Server.Services;

public sealed class PartyManager
{
    private readonly ConcurrentDictionary<string, PartyStateDto> _parties = new(StringComparer.Ordinal);
    private readonly ConcurrentDictionary<string, string> _charToParty = new(StringComparer.Ordinal);
    private readonly ConcurrentDictionary<string, (string PartyId, string InviterName, long ExpiresAt)> _pendingInvites = new(StringComparer.Ordinal);
    private readonly object _lock = new();

    public PartyStateDto? GetPartyForChar(string charId) =>
        _charToParty.TryGetValue(charId, out var pid) && _parties.TryGetValue(pid, out var p) ? p : null;

    public string? GetPartyIdForChar(string charId) =>
        _charToParty.TryGetValue(charId, out var pid) ? pid : null;

    public PartyStateDto? GetParty(string partyId) =>
        _parties.TryGetValue(partyId, out var p) ? p : null;

    public PartyStateDto CreateOrGetParty(PlayerRuntime leader)
    {
        lock (_lock)
        {
            var existing = GetPartyForChar(leader.CharId);
            if (existing is not null) return existing;
            var pid = Guid.NewGuid().ToString("N")[..12];
            var party = new PartyStateDto
            {
                Id = pid,
                LeaderId = leader.CharId,
                Members = [BuildMember(leader, true)],
            };
            _parties[pid] = party;
            _charToParty[leader.CharId] = pid;
            leader.PartyId = pid;
            leader.SelfDirty = true;
            return party;
        }
    }

    public (bool Ok, string? Error, PartyStateDto? Party) CreateInvite(PlayerRuntime inviter, string targetCharId)
    {
        lock (_lock)
        {
            var party = CreateOrGetParty(inviter);
            if (party.LeaderId != inviter.CharId) return (false, "只有队长可以邀请队友", null);
            if (party.Members.Count >= GameConstants.MaxPartySize) return (false, "队伍已满（最多 6 人）", null);
            if (_charToParty.ContainsKey(targetCharId)) return (false, "对方已在队伍中", null);
            _pendingInvites[targetCharId] = (party.Id, inviter.Name, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() + 60_000);
            return (true, null, party);
        }
    }

    public (bool Ok, string? Error, PartyStateDto? Party) AcceptInvite(PlayerRuntime joiner, string partyId)
    {
        lock (_lock)
        {
            if (!_pendingInvites.TryRemove(joiner.CharId, out var inv) || inv.PartyId != partyId || DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() > inv.ExpiresAt)
                return (false, "组队邀请已过期", null);
            if (!_parties.TryGetValue(partyId, out var party))
                return (false, "队伍已解散", null);
            if (party.Members.Count >= GameConstants.MaxPartySize)
                return (false, "队伍已满", null);
            if (_charToParty.ContainsKey(joiner.CharId))
                return (false, "你已在队伍中", null);
            party.Members.Add(BuildMember(joiner, false));
            _charToParty[joiner.CharId] = party.Id;
            joiner.PartyId = party.Id;
            joiner.SelfDirty = true;
            return (true, null, party);
        }
    }

    public void DeclineInvite(string charId) => _pendingInvites.TryRemove(charId, out _);

    public PartyStateDto? LeaveParty(PlayerRuntime member)
    {
        lock (_lock)
        {
            if (!_charToParty.TryRemove(member.CharId, out var pid)) return null;
            member.PartyId = null;
            member.SelfDirty = true;
            if (!_parties.TryGetValue(pid, out var party)) return null;
            party.Members.RemoveAll(m => m.CharacterId == member.CharId);
            if (party.Members.Count == 0)
            {
                _parties.TryRemove(pid, out _);
                return null;
            }
            if (party.LeaderId == member.CharId)
            {
                party.LeaderId = party.Members[0].CharacterId;
                foreach (var m in party.Members) m.IsLeader = m.CharacterId == party.LeaderId;
            }
            return party;
        }
    }

    public (bool Ok, string? Error, PartyStateDto? Party) KickMember(PlayerRuntime leader, string targetCharId)
    {
        lock (_lock)
        {
            var party = GetPartyForChar(leader.CharId);
            if (party is null || party.LeaderId != leader.CharId) return (false, "只有队长可以移出队员", null);
            if (targetCharId == leader.CharId) return (false, "不可移出自己", null);
            var removed = party.Members.RemoveAll(m => m.CharacterId == targetCharId) > 0;
            if (!removed) return (false, "对方不在队伍中", null);
            _charToParty.TryRemove(targetCharId, out _);
            return (true, null, party);
        }
    }

    public (bool Ok, string? Error, PartyStateDto? Party) TransferLeader(PlayerRuntime leader, string targetCharId)
    {
        lock (_lock)
        {
            var party = GetPartyForChar(leader.CharId);
            if (party is null || party.LeaderId != leader.CharId) return (false, "只有队长可以转让队长", null);
            if (!party.Members.Any(m => m.CharacterId == targetCharId)) return (false, "目标不在队伍中", null);
            party.LeaderId = targetCharId;
            foreach (var m in party.Members) m.IsLeader = m.CharacterId == targetCharId;
            return (true, null, party);
        }
    }

    public void SyncMemberState(PlayerRuntime p)
    {
        if (!_charToParty.TryGetValue(p.CharId, out var pid) || !_parties.TryGetValue(pid, out var party)) return;
        lock (_lock)
        {
            var m = party.Members.FirstOrDefault(x => x.CharacterId == p.CharId);
            if (m is null) return;
            m.Level = p.Record.Row.Level;
            m.ParagonLevel = p.Record.Row.ParagonLevel;
            m.Faction = p.Record.Row.Faction;
            m.MapId = p.MapId;
            m.Hp = p.Record.Row.Hp;
            m.MaxHp = p.Stats.MaxHp;
            m.Mp = p.Record.Row.Mp;
            m.MaxMp = p.Stats.MaxMp;
            m.X = (float)p.X;
            m.Z = (float)p.Z;
            m.Online = true;
        }
    }

    private static PartyMemberDto BuildMember(PlayerRuntime p, bool isLeader) => new()
    {
        CharacterId = p.CharId,
        Name = p.Name,
        Sect = p.Record.Row.Sect,
        Level = p.Record.Row.Level,
        ParagonLevel = p.Record.Row.ParagonLevel,
        Faction = p.Record.Row.Faction,
        MapId = p.MapId,
        Hp = p.Record.Row.Hp,
        MaxHp = p.Stats.MaxHp,
        Mp = p.Record.Row.Mp,
        MaxMp = p.Stats.MaxMp,
        X = (float)p.X,
        Z = (float)p.Z,
        IsLeader = isLeader,
        Online = true,
    };
}
