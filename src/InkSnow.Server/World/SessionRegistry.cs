using System.Collections.Concurrent;

namespace InkSnow.Server.World;

public sealed record ActiveSession(
    string CharacterId,
    string AccountId,
    string SessionId,
    Func<string, int, Task> KickAsync);

public sealed class SessionRegistry
{
    private readonly ConcurrentDictionary<string, ActiveSession> _byCharId = new(StringComparer.Ordinal);
    private readonly ConcurrentDictionary<string, ActiveSession> _byAccountId = new(StringComparer.Ordinal);

    public int OnlineCount => _byCharId.Count;

    public async Task RegisterAsync(ActiveSession next)
    {
        if (_byAccountId.TryGetValue(next.AccountId, out var prevAcc) && prevAcc.SessionId != next.SessionId)
        {
            await prevAcc.KickAsync("账号在其他设备登录", 4001);
            Unregister(prevAcc.CharacterId, prevAcc.SessionId);
        }
        if (_byCharId.TryGetValue(next.CharacterId, out var prevChar) && prevChar.SessionId != next.SessionId)
        {
            await prevChar.KickAsync("角色在其他连接登录", 4001);
            Unregister(prevChar.CharacterId, prevChar.SessionId);
        }
        _byCharId[next.CharacterId] = next;
        _byAccountId[next.AccountId] = next;
    }

    public void Unregister(string characterId, string sessionId)
    {
        if (_byCharId.TryGetValue(characterId, out var cur) && cur.SessionId == sessionId)
        {
            _byCharId.TryRemove(characterId, out _);
            if (_byAccountId.TryGetValue(cur.AccountId, out var a) && a.SessionId == sessionId)
                _byAccountId.TryRemove(cur.AccountId, out _);
        }
    }

    public async Task KickCharacterAsync(string characterId, string reason, int code = 4002)
    {
        if (_byCharId.TryGetValue(characterId, out var cur))
        {
            await cur.KickAsync(reason, code);
            Unregister(cur.CharacterId, cur.SessionId);
        }
    }

    public bool IsOnline(string characterId) => _byCharId.ContainsKey(characterId);
}
