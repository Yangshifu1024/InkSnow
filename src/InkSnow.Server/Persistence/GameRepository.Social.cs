using System.Data;
using System.Text.Json;
using Dapper;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;

namespace InkSnow.Server.Persistence;

public sealed partial class GameRepository
{
    // Social: Friends & Blacklist
    public List<FriendEntryDto> GetFriends(string charId, Func<string, bool> isOnline) => WithConn(conn =>
    {
        var rows = conn.Query<CharacterRow>("""
            SELECT c.* FROM friendships f
            JOIN characters c ON c.id = f.friend_character_id
            WHERE f.character_id = @charId
            ORDER BY c.name ASC
            """, new { charId }).ToList();
        return rows.Select(c => new FriendEntryDto
        {
            CharacterId = c.Id, Name = c.Name, Sect = c.Sect, Faction = c.Faction,
            Level = c.Level, ParagonLevel = c.ParagonLevel, MapId = c.MapId, Online = isOnline(c.Id),
        }).ToList();
    });

    public void AddFriend(string charId, string friendId) => WithConn(conn =>
    {
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var sql = _provider == "Postgres"
            ? "INSERT INTO friendships (character_id, friend_character_id, created_at) VALUES (@a, @b, @now) ON CONFLICT DO NOTHING"
            : "INSERT OR IGNORE INTO friendships (character_id, friend_character_id, created_at) VALUES (@a, @b, @now)";
        conn.Execute(sql, new { a = charId, b = friendId, now });
    });

    public void RemoveFriend(string charId, string friendId) => WithConn(conn =>
        conn.Execute("DELETE FROM friendships WHERE character_id = @a AND friend_character_id = @b", new { a = charId, b = friendId }));

    public List<BlacklistEntryDto> GetBlacklist(string charId) => WithConn(conn =>
        conn.Query<BlacklistEntryDto>("""
            SELECT b.blocked_character_id AS CharacterId, c.name AS Name, b.created_at AS CreatedAt
            FROM blacklist b JOIN characters c ON c.id = b.blocked_character_id
            WHERE b.character_id = @charId ORDER BY b.created_at DESC
            """, new { charId }).ToList());

    public void AddBlacklist(string charId, string blockedId) => WithConn(conn =>
    {
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var sql = _provider == "Postgres"
            ? "INSERT INTO blacklist (character_id, blocked_character_id, created_at) VALUES (@a, @b, @now) ON CONFLICT DO NOTHING"
            : "INSERT OR IGNORE INTO blacklist (character_id, blocked_character_id, created_at) VALUES (@a, @b, @now)";
        conn.Execute(sql, new { a = charId, b = blockedId, now });
    });

    public void RemoveBlacklist(string charId, string blockedId) => WithConn(conn =>
        conn.Execute("DELETE FROM blacklist WHERE character_id = @a AND blocked_character_id = @b", new { a = charId, b = blockedId }));

    // Guilds
    public string? GetGuildNameForCharacter(string charId) => WithConn(conn =>
        conn.ExecuteScalar<string?>("SELECT g.name FROM guild_members gm JOIN guilds g ON g.id = gm.guild_id WHERE gm.character_id = @charId", new { charId }));

    public GuildInfoDto? GetGuildInfoForCharacter(string charId, Func<string, bool> isOnline) => WithConn(conn =>
    {
        var gid = conn.ExecuteScalar<string?>("SELECT guild_id FROM guild_members WHERE character_id = @charId", new { charId });
        return gid is null ? null : BuildGuildInfo(conn, gid, isOnline);
    });

    public List<GuildSummaryDto> ListGuilds() => WithConn(conn =>
    {
        var guilds = conn.Query<GuildRow>("SELECT * FROM guilds ORDER BY total_contribution DESC LIMIT 50").ToList();
        var list = new List<GuildSummaryDto>();
        foreach (var g in guilds)
        {
            var cnt = conn.ExecuteScalar<int>("SELECT COUNT(1) FROM guild_members WHERE guild_id = @id", new { id = g.Id });
            var leaderName = conn.ExecuteScalar<string?>("SELECT name FROM characters WHERE id = @id", new { id = g.LeaderId }) ?? "未知";
            list.Add(new GuildSummaryDto
            {
                Id = g.Id, Name = g.Name, Faction = g.Faction, MemberCount = cnt,
                TotalContribution = g.TotalContribution, LeaderName = leaderName,
            });
        }
        return list;
    });

    public GuildInfoDto CreateGuild(string charId, string name, string faction, Func<string, bool> isOnline)
    {
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var gid = Guid.NewGuid().ToString();
        RunInTransaction((conn, tx) =>
        {
            conn.Execute("INSERT INTO guilds (id, name, faction, notice, leader_id, total_contribution, created_at) VALUES (@gid, @name, @faction, @notice, @charId, 0, @now)",
                new { gid, name, faction, notice = "欢迎加入，共闯墨雪江湖！", charId, now }, tx);
            conn.Execute("INSERT INTO guild_members (guild_id, character_id, rank, contribution, last_checkin_day, joined_at) VALUES (@gid, @charId, 'leader', 0, '', @now)",
                new { gid, charId, now }, tx);
        });
        return WithConn(conn => BuildGuildInfo(conn, gid, isOnline))!;
    }

    public bool JoinGuild(string charId, string guildId) => WithConn(conn =>
    {
        var cnt = conn.ExecuteScalar<int>("SELECT COUNT(1) FROM guild_members WHERE guild_id = @guildId", new { guildId });
        if (cnt >= GameConstants.GuildMaxMembers) return false;
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        conn.Execute("INSERT INTO guild_members (guild_id, character_id, rank, contribution, last_checkin_day, joined_at) VALUES (@guildId, @charId, 'member', 0, '', @now)",
            new { guildId, charId, now });
        return true;
    });

    public void LeaveGuild(string charId) => WithConn(conn =>
    {
        var m = conn.QueryFirstOrDefault<GuildMemberRow>("SELECT * FROM guild_members WHERE character_id = @charId", new { charId });
        if (m is null) return;
        conn.Execute("DELETE FROM guild_members WHERE character_id = @charId", new { charId });
        var rem = conn.ExecuteScalar<int>("SELECT COUNT(1) FROM guild_members WHERE guild_id = @gid", new { gid = m.GuildId });
        if (rem == 0) conn.Execute("DELETE FROM guilds WHERE id = @gid", new { gid = m.GuildId });
    });

    public bool GuildCheckin(string charId)
    {
        var today = DateTime.UtcNow.ToString("yyyy-MM-dd");
        return WithConn(conn =>
        {
            var m = conn.QueryFirstOrDefault<GuildMemberRow>("SELECT * FROM guild_members WHERE character_id = @charId", new { charId });
            if (m is null || m.LastCheckinDay == today) return false;
            conn.Execute("UPDATE guild_members SET contribution = contribution + @c, last_checkin_day = @today WHERE character_id = @charId",
                new { c = GameConstants.GuildCheckinContrib, today, charId });
            conn.Execute("UPDATE guilds SET total_contribution = total_contribution + @c WHERE id = @gid",
                new { c = GameConstants.GuildCheckinContrib, gid = m.GuildId });
            return true;
        });
    }

    public bool UpdateGuildNotice(string charId, string notice) => WithConn(conn =>
    {
        var m = conn.QueryFirstOrDefault<GuildMemberRow>("SELECT * FROM guild_members WHERE character_id = @charId", new { charId });
        if (m is null || m.Rank is not ("leader" or "vice")) return false;
        conn.Execute("UPDATE guilds SET notice = @notice WHERE id = @gid", new { notice, gid = m.GuildId });
        return true;
    });

    private static GuildInfoDto? BuildGuildInfo(IDbConnection conn, string gid, Func<string, bool> isOnline)
    {
        var g = conn.QueryFirstOrDefault<GuildRow>("SELECT * FROM guilds WHERE id = @gid", new { gid });
        if (g is null) return null;
        var today = DateTime.UtcNow.ToString("yyyy-MM-dd");
        var members = conn.Query<(string CharacterId, string Name, string Sect, int Level, int ParagonLevel, string Rank, int Contribution, string LastCheckinDay)>("""
            SELECT gm.character_id, c.name, c.sect, c.level, c.paragon_level, gm.rank, gm.contribution, gm.last_checkin_day
            FROM guild_members gm JOIN characters c ON c.id = gm.character_id
            WHERE gm.guild_id = @gid ORDER BY gm.contribution DESC
            """, new { gid }).Select(x => new GuildMemberDto
        {
            CharacterId = x.CharacterId, Name = x.Name, Sect = x.Sect, Level = x.Level,
            ParagonLevel = x.ParagonLevel, Rank = GameEnumExtensions.ParseWireOrDefault(x.Rank, GuildRank.Member), Contribution = x.Contribution,
            Online = isOnline(x.CharacterId), CheckedInToday = x.LastCheckinDay == today,
        }).ToList();
        return new GuildInfoDto
        {
            Id = g.Id, Name = g.Name, Faction = g.Faction, Notice = g.Notice,
            LeaderId = g.LeaderId, TotalContribution = g.TotalContribution, Members = members,
        };
    }

    // Leaderboards & Mails
    public LeaderboardSnapshotDto GetLeaderboard(LeaderboardCategory category) => WithConn(conn =>
    {
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var entries = new List<LeaderboardEntryDto>();
        if (category == LeaderboardCategory.Enhance)
        {
            var rows = conn.Query<(string Id, string Name, string Sect, string Faction, int Level, int ParagonLevel, int JobTier, int MaxEnh)>("""
                SELECT c.id, c.name, c.sect, c.faction, c.level, c.paragon_level, c.job_tier, COALESCE(MAX(i.enhance_level), 0) AS max_enh
                FROM characters c LEFT JOIN character_items i ON i.character_id = c.id
                GROUP BY c.id ORDER BY max_enh DESC, c.level DESC LIMIT 50
                """).ToList();
            for (int i = 0; i < rows.Count; i++)
            {
                var r = rows[i];
                entries.Add(new LeaderboardEntryDto
                {
                    Rank = i + 1, CharacterId = r.Id, Name = r.Name, Sect = r.Sect, Faction = r.Faction,
                    Level = r.Level, ParagonLevel = r.ParagonLevel, JobTier = r.JobTier, Score = r.MaxEnh,
                    Detail = $"神兵 +{r.MaxEnh}",
                });
            }
        }
        else
        {
            var where = category == LeaderboardCategory.Faction ? "WHERE faction != 'none'" : "";
            var rows = conn.Query<CharacterRow>($"SELECT * FROM characters {where} ORDER BY level DESC, paragon_level DESC, exp DESC LIMIT 50").ToList();
            for (int i = 0; i < rows.Count; i++)
            {
                var r = rows[i];
                entries.Add(new LeaderboardEntryDto
                {
                    Rank = i + 1, CharacterId = r.Id, Name = r.Name, Sect = r.Sect, Faction = r.Faction,
                    Level = r.Level, ParagonLevel = r.ParagonLevel, JobTier = r.JobTier,
                    Score = r.Level * 1000L + r.ParagonLevel,
                    Detail = r.ParagonLevel > 0 ? $"Lv.{r.Level} · 巅峰{r.ParagonLevel}" : $"Lv.{r.Level}",
                });
            }
        }
        return new LeaderboardSnapshotDto { Category = category, UpdatedAt = now, Entries = entries };
    });

    public List<MailDto> ListMails(string charId) => WithConn(conn =>
    {
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var rows = conn.Query<MailRow>("SELECT * FROM mails WHERE character_id = @charId AND expires_at > @now ORDER BY created_at DESC LIMIT 50", new { charId, now }).ToList();
        return rows.Select(m => new MailDto
        {
            Id = m.Id, SenderName = m.SenderName, Title = m.Title, Content = m.Content,
            Gold = m.Gold, Items = SafeDeserialize(m.ItemsJson, new List<MailAttachmentItem>()),
            Claimed = m.Claimed == 1, CreatedAt = m.CreatedAt, ExpiresAt = m.ExpiresAt,
        }).ToList();
    });

    public void SendMail(string charId, string senderName, string title, string content, long gold, List<MailAttachmentItem> items) => WithConn(conn =>
    {
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        conn.Execute("""
            INSERT INTO mails (id, character_id, sender_name, title, content, gold, items_json, claimed, created_at, expires_at)
            VALUES (@id, @cid, @sender, @title, @content, @gold, @itemsJson, 0, @now, @exp)
            """, new
        {
            id = Guid.NewGuid().ToString(), cid = charId, sender = senderName, title, content, gold,
            itemsJson = JsonSerializer.Serialize(items, JsonOpts), now, exp = now + GameConstants.MailExpireMs,
        });
    });

    public MailDto? ClaimMail(string charId, string mailId) => WithConn(conn =>
    {
        var m = conn.QueryFirstOrDefault<MailRow>("SELECT * FROM mails WHERE id = @mailId AND character_id = @charId", new { mailId, charId });
        if (m is null || m.Claimed == 1) return null;
        conn.Execute("UPDATE mails SET claimed = 1 WHERE id = @mailId", new { mailId });
        return new MailDto
        {
            Id = m.Id, SenderName = m.SenderName, Title = m.Title, Content = m.Content,
            Gold = m.Gold, Items = SafeDeserialize(m.ItemsJson, new List<MailAttachmentItem>()),
            Claimed = true, CreatedAt = m.CreatedAt, ExpiresAt = m.ExpiresAt,
        };
    });

    public void DeleteMail(string charId, string mailId) => WithConn(conn =>
        conn.Execute("DELETE FROM mails WHERE id = @mailId AND character_id = @charId", new { mailId, charId }));
}
