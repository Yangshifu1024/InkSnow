import crypto from 'node:crypto';
import {
  GUILD_CHECKIN_CONTRIB,
  GUILD_CHECKIN_GOLD_REWARD,
  GUILD_CREATE_GOLD_COST,
  GUILD_MAX_MEMBERS,
  type BlacklistEntryDTO,
  type Faction,
  type FriendEntryDTO,
  type GuildInfoDTO,
  type GuildMemberDTO,
  type GuildRank,
  type GuildSummaryDTO,
  type MapId,
  type SectId,
} from '@inksnow/shared';
import type { DatabaseContext } from '../db/client.js';
import type { GameRepository } from '../db/repository.js';
import type { ServerPlayerRuntime } from '../systems/types.js';

function todayUtcKey(): string {
  return new Date().toISOString().slice(0, 10);
}

export class SocialService {
  private readonly ctx: DatabaseContext;
  private readonly repo: GameRepository;

  constructor(ctx: DatabaseContext, repo: GameRepository) {
    this.ctx = ctx;
    this.repo = repo;
  }

  private get sqlite() {
    return this.ctx.sqlite;
  }

  isBlockedBy(receiverCharacterId: string, senderCharacterId: string): boolean {
    if (!receiverCharacterId || !senderCharacterId || receiverCharacterId === senderCharacterId) {
      return false;
    }
    const row = this.sqlite
      .prepare(
        'SELECT 1 FROM blacklist WHERE character_id = ? AND blocked_character_id = ? LIMIT 1',
      )
      .get(receiverCharacterId, senderCharacterId);
    return Boolean(row);
  }

  addFriend(
    characterId: string,
    targetName: string,
  ): { ok: boolean; message: string; targetId?: string } {
    const cleanName = targetName.trim();
    if (!cleanName) {
      return { ok: false, message: '请输入要添加的好友角色名' };
    }
    const target = this.repo.findCharacterByName(cleanName);
    if (!target) {
      return { ok: false, message: `未找到角色「${cleanName}」` };
    }
    if (target.id === characterId) {
      return { ok: false, message: '不能添加自己为好友' };
    }
    if (this.isBlockedBy(characterId, target.id) || this.isBlockedBy(target.id, characterId)) {
      return { ok: false, message: '双方存在黑名单屏蔽关系，无法添加好友' };
    }

    const exists = this.sqlite
      .prepare(
        'SELECT 1 FROM friendships WHERE character_id = ? AND friend_character_id = ? LIMIT 1',
      )
      .get(characterId, target.id);
    if (exists) {
      return { ok: false, message: `「${target.name}」已经是你的好友了` };
    }

    const now = Date.now();
    const tx = this.sqlite.transaction(() => {
      const stmt = this.sqlite.prepare(
        'INSERT OR IGNORE INTO friendships (character_id, friend_character_id, created_at) VALUES (?, ?, ?)',
      );
      stmt.run(characterId, target.id, now);
      stmt.run(target.id, characterId, now);
    });
    tx();
    return {
      ok: true,
      message: `已将「${target.name}」加为江湖好友`,
      targetId: target.id,
    };
  }

  removeFriend(
    characterId: string,
    friendCharacterId: string,
  ): { ok: boolean; message: string } {
    const tx = this.sqlite.transaction(() => {
      const stmt = this.sqlite.prepare(
        'DELETE FROM friendships WHERE (character_id = ? AND friend_character_id = ?) OR (character_id = ? AND friend_character_id = ?)',
      );
      stmt.run(characterId, friendCharacterId, friendCharacterId, characterId);
    });
    tx();
    return { ok: true, message: '已解除好友关系' };
  }

  addBlacklist(
    characterId: string,
    targetName: string,
  ): { ok: boolean; message: string; targetId?: string } {
    const cleanName = targetName.trim();
    if (!cleanName) {
      return { ok: false, message: '请输入要拉黑的角色名' };
    }
    const target = this.repo.findCharacterByName(cleanName);
    if (!target) {
      return { ok: false, message: `未找到角色「${cleanName}」` };
    }
    if (target.id === characterId) {
      return { ok: false, message: '不能将自己加入黑名单' };
    }

    const now = Date.now();
    const tx = this.sqlite.transaction(() => {
      this.sqlite
        .prepare(
          'INSERT OR IGNORE INTO blacklist (character_id, blocked_character_id, created_at) VALUES (?, ?, ?)',
        )
        .run(characterId, target.id, now);
      this.sqlite
        .prepare(
          'DELETE FROM friendships WHERE (character_id = ? AND friend_character_id = ?) OR (character_id = ? AND friend_character_id = ?)',
        )
        .run(characterId, target.id, target.id, characterId);
    });
    tx();
    return {
      ok: true,
      message: `已将「${target.name}」加入黑名单，将屏蔽其世界传音与私聊`,
      targetId: target.id,
    };
  }

  removeBlacklist(
    characterId: string,
    blockedCharacterId: string,
  ): { ok: boolean; message: string } {
    this.sqlite
      .prepare('DELETE FROM blacklist WHERE character_id = ? AND blocked_character_id = ?')
      .run(characterId, blockedCharacterId);
    return { ok: true, message: '已将对方移出黑名单' };
  }

  getSocialSnapshot(
    characterId: string,
    onlineCharIds: Set<string>,
  ): { friends: FriendEntryDTO[]; blacklist: BlacklistEntryDTO[] } {
    const friendRows = this.sqlite
      .prepare(
        `SELECT c.id, c.name, c.sect, c.faction, c.level, c.paragon_level, c.map_id
         FROM friendships f
         JOIN characters c ON c.id = f.friend_character_id
         WHERE f.character_id = ?
         ORDER BY c.level DESC, c.name ASC`,
      )
      .all(characterId) as Array<{
      id: string;
      name: string;
      sect: string;
      faction: string;
      level: number;
      paragon_level: number;
      map_id: string;
    }>;

    const friends: FriendEntryDTO[] = friendRows.map((r) => ({
      characterId: r.id,
      name: r.name,
      sect: (r.sect as SectId) || 'blade',
      faction: (r.faction as Faction) || 'none',
      level: r.level,
      paragonLevel: r.paragon_level,
      mapId: (r.map_id as MapId) || 'starter_village',
      online: onlineCharIds.has(r.id),
    }));

    friends.sort((a, b) => Number(b.online) - Number(a.online) || b.level - a.level);

    const blackRows = this.sqlite
      .prepare(
        `SELECT b.blocked_character_id, c.name, b.created_at
         FROM blacklist b
         JOIN characters c ON c.id = b.blocked_character_id
         WHERE b.character_id = ?
         ORDER BY b.created_at DESC`,
      )
      .all(characterId) as Array<{
      blocked_character_id: string;
      name: string;
      created_at: number;
    }>;

    const blacklistEntries: BlacklistEntryDTO[] = blackRows.map((r) => ({
      characterId: r.blocked_character_id,
      name: r.name,
      createdAt: r.created_at,
    }));

    return { friends, blacklist: blacklistEntries };
  }

  createGuild(
    player: ServerPlayerRuntime,
    guildName: string,
  ): { ok: boolean; message: string; guildId?: string } {
    const clean = guildName.trim();
    if (clean.length < 2 || clean.length > 12) {
      return { ok: false, message: '帮派名号需为 2 至 12 个字符' };
    }
    if (player.level < 10 || player.jobTier < 1 || player.faction === 'none') {
      return { ok: false, message: '需达到 Lv.10 并完成一转分宗后方可自立门庭' };
    }
    if (player.gold < GUILD_CREATE_GOLD_COST) {
      return { ok: false, message: `创立门庭需 ${GUILD_CREATE_GOLD_COST} 两碎银` };
    }
    const existingMember = this.sqlite
      .prepare('SELECT guild_id FROM guild_members WHERE character_id = ?')
      .get(player.characterId);
    if (existingMember) {
      return { ok: false, message: '你已身在门庭之中，请先退出当前帮派' };
    }
    const dupName = this.sqlite
      .prepare('SELECT id FROM guilds WHERE name = ?')
      .get(clean);
    if (dupName) {
      return { ok: false, message: `门庭「${clean}」名号已存在` };
    }

    const guildId = crypto.randomUUID();
    const now = Date.now();
    const notice = `欢迎来到「${clean}」，侠义同行、共闯墨雪江湖！`;
    const tx = this.sqlite.transaction(() => {
      player.gold -= GUILD_CREATE_GOLD_COST;
      player.dirty = true;
      this.sqlite
        .prepare('UPDATE characters SET gold = ?, updated_at = ? WHERE id = ?')
        .run(player.gold, now, player.characterId);
      this.sqlite
        .prepare(
          'INSERT INTO guilds (id, name, faction, notice, leader_id, total_contribution, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)',
        )
        .run(guildId, clean, player.faction, notice, player.characterId, now);
      this.sqlite
        .prepare(
          "INSERT INTO guild_members (guild_id, character_id, rank, contribution, last_checkin_day, joined_at) VALUES (?, ?, 'leader', 0, '', ?)",
        )
        .run(guildId, player.characterId, now);
    });
    tx();

    this.repo.writeAuditLog(player.characterId, 'guild_create', { guildId, name: clean });
    return { ok: true, message: `门庭「${clean}」正式立号开宗！`, guildId };
  }

  listGuilds(): GuildSummaryDTO[] {
    const rows = this.sqlite
      .prepare(
        `SELECT g.id, g.name, g.faction, g.total_contribution, c.name AS leader_name,
                (SELECT COUNT(*) FROM guild_members gm WHERE gm.guild_id = g.id) AS member_count
         FROM guilds g
         LEFT JOIN characters c ON c.id = g.leader_id
         ORDER BY g.total_contribution DESC, member_count DESC
         LIMIT 50`,
      )
      .all() as Array<{
      id: string;
      name: string;
      faction: string;
      total_contribution: number;
      leader_name: string | null;
      member_count: number;
    }>;

    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      faction: (r.faction as Faction) || 'none',
      memberCount: r.member_count,
      totalContribution: r.total_contribution,
      leaderName: r.leader_name ?? '掌门',
    }));
  }

  joinGuild(
    characterId: string,
    playerFaction: Faction,
    guildId: string,
  ): { ok: boolean; message: string } {
    const already = this.sqlite
      .prepare('SELECT guild_id FROM guild_members WHERE character_id = ?')
      .get(characterId);
    if (already) {
      return { ok: false, message: '你已经加入了帮派' };
    }
    const guild = this.sqlite
      .prepare('SELECT id, name, faction FROM guilds WHERE id = ?')
      .get(guildId) as { id: string; name: string; faction: string } | undefined;
    if (!guild) {
      return { ok: false, message: '目标帮派不存在或已解散' };
    }
    if (
      guild.faction !== 'none' &&
      playerFaction !== 'none' &&
      guild.faction !== playerFaction
    ) {
      return {
        ok: false,
        message: '正邪阵营不合，无法加入敌对阵营门庭',
      };
    }

    const cnt = this.sqlite
      .prepare('SELECT COUNT(*) AS c FROM guild_members WHERE guild_id = ?')
      .get(guildId) as { c: number };
    if (cnt.c >= GUILD_MAX_MEMBERS) {
      return { ok: false, message: '该帮派成员已满' };
    }

    this.sqlite
      .prepare(
        "INSERT INTO guild_members (guild_id, character_id, rank, contribution, last_checkin_day, joined_at) VALUES (?, ?, 'member', 0, '', ?)",
      )
      .run(guildId, characterId, Date.now());
    return { ok: true, message: `已加入帮派「${guild.name}」` };
  }

  leaveGuild(characterId: string): { ok: boolean; message: string; guildId?: string } {
    const membership = this.sqlite
      .prepare('SELECT guild_id, rank FROM guild_members WHERE character_id = ?')
      .get(characterId) as { guild_id: string; rank: string } | undefined;
    if (!membership) {
      return { ok: false, message: '你当前未加入任何帮派' };
    }
    const cnt = this.sqlite
      .prepare('SELECT COUNT(*) AS c FROM guild_members WHERE guild_id = ?')
      .get(membership.guild_id) as { c: number };

    if (membership.rank === 'leader' && cnt.c > 1) {
      return { ok: false, message: '帮主退帮前请先传位给其他同门成员' };
    }

    const tx = this.sqlite.transaction(() => {
      this.sqlite
        .prepare('DELETE FROM guild_members WHERE character_id = ?')
        .run(characterId);
      if (cnt.c <= 1) {
        this.sqlite.prepare('DELETE FROM guilds WHERE id = ?').run(membership.guild_id);
      }
    });
    tx();
    return {
      ok: true,
      message: cnt.c <= 1 ? '已解散帮派' : '已退出帮派',
      guildId: membership.guild_id,
    };
  }

  kickMember(
    actorId: string,
    targetId: string,
  ): { ok: boolean; message: string; guildId?: string } {
    if (actorId === targetId) {
      return { ok: false, message: '无法踢出自己，请使用退出帮派' };
    }
    const actor = this.sqlite
      .prepare('SELECT guild_id, rank FROM guild_members WHERE character_id = ?')
      .get(actorId) as { guild_id: string; rank: string } | undefined;
    if (!actor || (actor.rank !== 'leader' && actor.rank !== 'vice')) {
      return { ok: false, message: '仅帮主或副帮主可执行逐出门墙操作' };
    }
    const target = this.sqlite
      .prepare('SELECT guild_id, rank FROM guild_members WHERE character_id = ?')
      .get(targetId) as { guild_id: string; rank: string } | undefined;
    if (!target || target.guild_id !== actor.guild_id) {
      return { ok: false, message: '目标并非本帮成员' };
    }
    if (actor.rank === 'vice' && (target.rank === 'leader' || target.rank === 'vice')) {
      return { ok: false, message: '副帮主无权移除帮主或同级副帮主' };
    }
    if (target.rank === 'leader') {
      return { ok: false, message: '无法移除帮主' };
    }
    this.sqlite.prepare('DELETE FROM guild_members WHERE character_id = ?').run(targetId);
    return { ok: true, message: '已将该成员移出帮派', guildId: actor.guild_id };
  }

  setRank(
    actorId: string,
    targetId: string,
    rank: GuildRank,
  ): { ok: boolean; message: string; guildId?: string } {
    const actor = this.sqlite
      .prepare('SELECT guild_id, rank FROM guild_members WHERE character_id = ?')
      .get(actorId) as { guild_id: string; rank: string } | undefined;
    if (!actor || actor.rank !== 'leader') {
      return { ok: false, message: '仅帮主可任命或禅让职位' };
    }
    const target = this.sqlite
      .prepare('SELECT guild_id, rank FROM guild_members WHERE character_id = ?')
      .get(targetId) as { guild_id: string; rank: string } | undefined;
    if (!target || target.guild_id !== actor.guild_id) {
      return { ok: false, message: '目标并非本帮成员' };
    }
    if (actorId === targetId) {
      return { ok: false, message: '无法修改自己的职位' };
    }

    const tx = this.sqlite.transaction(() => {
      if (rank === 'leader') {
        this.sqlite
          .prepare("UPDATE guild_members SET rank = 'vice' WHERE character_id = ?")
          .run(actorId);
        this.sqlite
          .prepare("UPDATE guild_members SET rank = 'leader' WHERE character_id = ?")
          .run(targetId);
        this.sqlite
          .prepare('UPDATE guilds SET leader_id = ? WHERE id = ?')
          .run(targetId, actor.guild_id);
      } else {
        this.sqlite
          .prepare('UPDATE guild_members SET rank = ? WHERE character_id = ?')
          .run(rank, targetId);
      }
    });
    tx();
    return {
      ok: true,
      message: rank === 'leader' ? '已完成帮主传位' : '职位任免已更新',
      guildId: actor.guild_id,
    };
  }

  updateNotice(
    actorId: string,
    notice: string,
  ): { ok: boolean; message: string; guildId?: string } {
    const actor = this.sqlite
      .prepare('SELECT guild_id, rank FROM guild_members WHERE character_id = ?')
      .get(actorId) as { guild_id: string; rank: string } | undefined;
    if (!actor || (actor.rank !== 'leader' && actor.rank !== 'vice')) {
      return { ok: false, message: '仅帮主或副帮主可修改门庭公告' };
    }
    const clean = notice.trim().slice(0, 120);
    if (!clean) {
      return { ok: false, message: '公告内容不能为空' };
    }
    this.sqlite
      .prepare('UPDATE guilds SET notice = ? WHERE id = ?')
      .run(clean, actor.guild_id);
    return { ok: true, message: '门庭公告已更新', guildId: actor.guild_id };
  }

  dailyCheckin(
    player: ServerPlayerRuntime,
  ): { ok: boolean; message: string; guildId?: string } {
    const member = this.sqlite
      .prepare(
        'SELECT guild_id, last_checkin_day FROM guild_members WHERE character_id = ?',
      )
      .get(player.characterId) as
      | { guild_id: string; last_checkin_day: string }
      | undefined;
    if (!member) {
      return { ok: false, message: '请先加入一个帮派' };
    }
    const today = todayUtcKey();
    if (member.last_checkin_day === today) {
      return { ok: false, message: '今日已完成门庭签到，明日再来吧' };
    }

    const tx = this.sqlite.transaction(() => {
      this.sqlite
        .prepare(
          'UPDATE guild_members SET last_checkin_day = ?, contribution = contribution + ? WHERE character_id = ?',
        )
        .run(today, GUILD_CHECKIN_CONTRIB, player.characterId);
      this.sqlite
        .prepare('UPDATE guilds SET total_contribution = total_contribution + ? WHERE id = ?')
        .run(GUILD_CHECKIN_CONTRIB, member.guild_id);
      player.gold += GUILD_CHECKIN_GOLD_REWARD;
      player.dirty = true;
      this.sqlite
        .prepare('UPDATE characters SET gold = ?, updated_at = ? WHERE id = ?')
        .run(player.gold, Date.now(), player.characterId);
    });
    tx();

    return {
      ok: true,
      message: `门庭每日签到成功：帮贡 +${GUILD_CHECKIN_CONTRIB}，碎银 +${GUILD_CHECKIN_GOLD_REWARD}`,
      guildId: member.guild_id,
    };
  }

  getCharacterGuildName(characterId: string): string | null {
    const row = this.sqlite
      .prepare(
        `SELECT g.name
         FROM guild_members gm
         JOIN guilds g ON g.id = gm.guild_id
         WHERE gm.character_id = ?`,
      )
      .get(characterId) as { name: string } | undefined;
    return row?.name ?? null;
  }

  getCharacterGuild(
    characterId: string,
    onlineCharIds: Set<string>,
  ): GuildInfoDTO | null {
    const row = this.sqlite
      .prepare(
        `SELECT g.id, g.name, g.faction, g.notice, g.leader_id, g.total_contribution
         FROM guild_members gm
         JOIN guilds g ON g.id = gm.guild_id
         WHERE gm.character_id = ?`,
      )
      .get(characterId) as
      | {
          id: string;
          name: string;
          faction: string;
          notice: string;
          leader_id: string;
          total_contribution: number;
        }
      | undefined;
    if (!row) return null;

    const today = todayUtcKey();
    const memberRows = this.sqlite
      .prepare(
        `SELECT gm.character_id, gm.rank, gm.contribution, gm.last_checkin_day,
                c.name, c.sect, c.level, c.paragon_level
         FROM guild_members gm
         JOIN characters c ON c.id = gm.character_id
         WHERE gm.guild_id = ?
         ORDER BY gm.contribution DESC, c.level DESC`,
      )
      .all(row.id) as Array<{
      character_id: string;
      rank: string;
      contribution: number;
      last_checkin_day: string;
      name: string;
      sect: string;
      level: number;
      paragon_level: number;
    }>;

    const rankWeight: Record<string, number> = {
      leader: 0,
      vice: 1,
      elder: 2,
      member: 3,
    };

    const members: GuildMemberDTO[] = memberRows
      .map((m) => ({
        characterId: m.character_id,
        name: m.name,
        sect: (m.sect as SectId) || 'blade',
        level: m.level,
        paragonLevel: m.paragon_level,
        rank: (m.rank as GuildRank) || 'member',
        contribution: m.contribution,
        online: onlineCharIds.has(m.character_id),
        checkedInToday: m.last_checkin_day === today,
      }))
      .sort(
        (a, b) =>
          (rankWeight[a.rank] ?? 9) - (rankWeight[b.rank] ?? 9) ||
          b.contribution - a.contribution,
      );

    return {
      id: row.id,
      name: row.name,
      faction: (row.faction as Faction) || 'none',
      notice: row.notice,
      leaderId: row.leader_id,
      totalContribution: row.total_contribution,
      members,
    };
  }

  getGuildMemberIdsForCharacter(characterId: string): { guildId: string; memberIds: string[] } | null {
    const gm = this.sqlite
      .prepare('SELECT guild_id FROM guild_members WHERE character_id = ?')
      .get(characterId) as { guild_id: string } | undefined;
    if (!gm) return null;
    return {
      guildId: gm.guild_id,
      memberIds: this.getGuildMemberIds(gm.guild_id),
    };
  }

  getGuildMemberIds(guildId: string): string[] {
    const rows = this.sqlite
      .prepare('SELECT character_id FROM guild_members WHERE guild_id = ?')
      .all(guildId) as Array<{ character_id: string }>;
    return rows.map((r) => r.character_id);
  }
}
