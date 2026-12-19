import crypto from 'node:crypto';
import {
  FACTION_LABELS,
  ITEM_TEMPLATES,
  LEADERBOARD_CACHE_TTL_MS,
  MAIL_EXPIRE_MS,
  PLAYER_TITLE_CATALOG,
  SECT_LABELS,
  type Faction,
  type ItemRarity,
  type LeaderboardCategory,
  type LeaderboardEntryDTO,
  type LeaderboardSnapshotDTO,
  type MailAttachmentItem,
  type MailDTO,
  type SectId,
} from '@inksnow/shared';
import type { DatabaseContext } from '../db/client.js';
import type { GameRepository } from '../db/repository.js';
import {
  addInventoryItem,
  canAddInventoryItem,
  createItemInstance,
  findAllPlayerItems,
} from '../systems/InventoryHelper.js';
import type { ServerPlayerRuntime } from '../systems/types.js';

export class EndgameService {
  private readonly ctx: DatabaseContext;
  private readonly repo: GameRepository;
  private leaderboardCache = new Map<LeaderboardCategory, LeaderboardSnapshotDTO>();

  constructor(ctx: DatabaseContext, repo: GameRepository) {
    this.ctx = ctx;
    this.repo = repo;
  }

  private get sqlite() {
    return this.ctx.sqlite;
  }

  // ===== 1. 江湖排行榜（60s 低频缓存） =====
  getLeaderboard(
    category: LeaderboardCategory,
    forceRefresh = false,
    now = Date.now(),
  ): LeaderboardSnapshotDTO {
    const cached = this.leaderboardCache.get(category);
    if (!forceRefresh && cached && now - cached.updatedAt < LEADERBOARD_CACHE_TTL_MS) {
      return cached;
    }

    let entries: LeaderboardEntryDTO[] = [];
    if (category === 'level') {
      const rows = this.sqlite
        .prepare(
          `SELECT id, name, sect, faction, level, paragon_level, job_tier
           FROM characters
           ORDER BY level DESC, paragon_level DESC, exp DESC, updated_at ASC
           LIMIT 30`,
        )
        .all() as Array<{
        id: string;
        name: string;
        sect: string;
        faction: string;
        level: number;
        paragon_level: number;
        job_tier: number;
      }>;
      entries = rows.map((r, i) => ({
        rank: i + 1,
        characterId: r.id,
        name: r.name,
        sect: (r.sect as SectId) || 'blade',
        faction: (r.faction as Faction) || 'none',
        level: r.level,
        paragonLevel: r.paragon_level,
        jobTier: r.job_tier,
        score: r.level * 1000 + r.paragon_level,
        detail:
          r.paragon_level > 0
            ? `Lv.${r.level} · 巅峰 ${r.paragon_level}`
            : `Lv.${r.level} · ${r.job_tier}转`,
      }));
    } else if (category === 'enhance') {
      const rows = this.sqlite
        .prepare(
          `SELECT c.id, c.name, c.sect, c.faction, c.level, c.paragon_level, c.job_tier,
                  COALESCE(MAX(ci.enhance_level), 0) AS max_enh,
                  COALESCE((SELECT SUM(ci2.enhance_level) FROM character_items ci2 WHERE ci2.character_id = c.id AND ci2.equipped_slot IS NOT NULL), 0) AS total_enh
           FROM characters c
           LEFT JOIN character_items ci ON ci.character_id = c.id AND ci.equipped_slot IS NOT NULL
           GROUP BY c.id
           ORDER BY max_enh DESC, total_enh DESC, c.level DESC
           LIMIT 30`,
        )
        .all() as Array<{
        id: string;
        name: string;
        sect: string;
        faction: string;
        level: number;
        paragon_level: number;
        job_tier: number;
        max_enh: number;
        total_enh: number;
      }>;
      entries = rows.map((r, i) => ({
        rank: i + 1,
        characterId: r.id,
        name: r.name,
        sect: (r.sect as SectId) || 'blade',
        faction: (r.faction as Faction) || 'none',
        level: r.level,
        paragonLevel: r.paragon_level,
        jobTier: r.job_tier,
        score: r.max_enh * 100 + r.total_enh,
        detail: `最高 +${r.max_enh} · 全身淬锋总计 +${r.total_enh}`,
      }));
    } else {
      const rows = this.sqlite
        .prepare(
          `SELECT id, name, sect, faction, level, paragon_level, job_tier
           FROM characters
           WHERE faction IN ('righteous', 'evil')
           ORDER BY paragon_level DESC, level DESC, job_tier DESC, updated_at ASC
           LIMIT 30`,
        )
        .all() as Array<{
        id: string;
        name: string;
        sect: string;
        faction: string;
        level: number;
        paragon_level: number;
        job_tier: number;
      }>;
      entries = rows.map((r, i) => ({
        rank: i + 1,
        characterId: r.id,
        name: r.name,
        sect: (r.sect as SectId) || 'blade',
        faction: (r.faction as Faction) || 'none',
        level: r.level,
        paragonLevel: r.paragon_level,
        jobTier: r.job_tier,
        score: r.level + r.paragon_level * 10,
        detail: `${FACTION_LABELS[(r.faction as Faction) || 'none']} · ${SECT_LABELS[(r.sect as SectId) || 'blade']}`,
      }));
    }

    const snapshot: LeaderboardSnapshotDTO = {
      category,
      updatedAt: now,
      entries,
    };
    this.leaderboardCache.set(category, snapshot);
    return snapshot;
  }

  // ===== 2. 江湖称号图鉴与实时佩戴 =====
  getUnlockedTitles(player: ServerPlayerRuntime): string[] {
    const unlocked = new Set<string>(['初入青墨']);
    if (player.jobTier >= 1) unlocked.add('一转 · 淬脉入宗');
    if (player.jobTier >= 2) unlocked.add('二转 · 踏雪凌风');
    if (player.jobTier >= 3) unlocked.add('三转 · 横扫八方');
    if (player.jobTier >= 4) unlocked.add('四转 · 御风破虚');
    if (player.jobTier >= 5) unlocked.add('五转 · 墨雪大宗师');
    if (player.paragonLevel >= 1) unlocked.add('无极雪境破界者');
    if (player.faction === 'righteous') unlocked.add('青云正盟护法');
    if (player.faction === 'evil') unlocked.add('赤霄豪盟豪杰');

    let maxEnh = 0;
    for (const item of findAllPlayerItems(player)) {
      if (item.enhanceLevel > maxEnh) maxEnh = item.enhanceLevel;
    }
    if (maxEnh >= 7) unlocked.add('百炼流光侠客');
    if (maxEnh >= 10) unlocked.add('千锤神芒宗匠');
    if (maxEnh >= 15) unlocked.add('十五星无双绝世');

    for (const q of player.quests) {
      if (q.status === 'completed') {
        if (q.questId === 't1_quench') unlocked.add('初入青墨');
      }
    }
    if (player.activeTitle) unlocked.add(player.activeTitle);
    return Array.from(unlocked);
  }

  equipTitle(
    player: ServerPlayerRuntime,
    title: string,
  ): { ok: boolean; message: string } {
    const clean = title.trim();
    const known = PLAYER_TITLE_CATALOG.some((t) => t.title === clean);
    const unlocked = this.getUnlockedTitles(player);
    if (!unlocked.includes(clean) && !known) {
      return { ok: false, message: `未知称号「${clean}」` };
    }
    if (!unlocked.includes(clean)) {
      return { ok: false, message: `尚未达成称号「${clean}」的解锁条件` };
    }
    player.activeTitle = clean;
    player.dirty = true;
    this.sqlite
      .prepare('UPDATE characters SET active_title = ?, updated_at = ? WHERE id = ?')
      .run(clean, Date.now(), player.characterId);
    return { ok: true, message: `已切换头顶称号为「${clean}」` };
  }

  // ===== 3. 邮件、离线补偿与附件事务防重领取 =====
  sendMail(params: {
    characterId: string;
    senderName?: string;
    title: string;
    content: string;
    gold?: number;
    items?: MailAttachmentItem[];
    expiresAt?: number;
  }): MailDTO {
    const now = Date.now();
    const mail: MailDTO = {
      id: crypto.randomUUID(),
      senderName: params.senderName ?? '墨雪驿站',
      title: params.title.slice(0, 48),
      content: params.content.slice(0, 400),
      gold: Math.max(0, Math.floor(params.gold ?? 0)),
      items: (params.items ?? []).filter((it) => Boolean(ITEM_TEMPLATES[it.itemId])),
      claimed: false,
      createdAt: now,
      expiresAt: params.expiresAt ?? now + MAIL_EXPIRE_MS,
    };

    this.sqlite
      .prepare(
        `INSERT INTO mails (id, character_id, sender_name, title, content, gold, items_json, claimed, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      )
      .run(
        mail.id,
        params.characterId,
        mail.senderName,
        mail.title,
        mail.content,
        mail.gold,
        JSON.stringify(mail.items),
        mail.createdAt,
        mail.expiresAt,
      );
    return mail;
  }

  ensureWelcomeMail(characterId: string): void {
    const existing = this.sqlite
      .prepare('SELECT id FROM mails WHERE character_id = ? LIMIT 1')
      .get(characterId);
    if (existing) return;
    this.sendMail({
      characterId,
      senderName: '沈青崖',
      title: '墨雪初逢 · 少侠行囊补给',
      content:
        '欢迎踏入青墨镇！随信附上行走江湖的启动盘缠与强化石一枚，愿你在映雪原一路顺风、早成一代宗师！',
      gold: 188,
      items: [
        { itemId: 'hp_potion_small', quantity: 5 },
        { itemId: 'enhance_stone', quantity: 1 },
      ],
    });
  }

  purgeExpiredMails(now = Date.now()): number {
    const res = this.sqlite
      .prepare('DELETE FROM mails WHERE expires_at <= ?')
      .run(now);
    return res.changes;
  }

  listMails(characterId: string, now = Date.now()): MailDTO[] {
    this.purgeExpiredMails(now);
    const rows = this.sqlite
      .prepare(
        `SELECT id, sender_name, title, content, gold, items_json, claimed, created_at, expires_at
         FROM mails
         WHERE character_id = ? AND expires_at > ?
         ORDER BY claimed ASC, created_at DESC
         LIMIT 50`,
      )
      .all(characterId, now) as Array<{
      id: string;
      sender_name: string;
      title: string;
      content: string;
      gold: number;
      items_json: string;
      claimed: number;
      created_at: number;
      expires_at: number;
    }>;

    return rows.map((r) => {
      let items: MailAttachmentItem[] = [];
      try {
        items = JSON.parse(r.items_json) as MailAttachmentItem[];
      } catch {
        items = [];
      }
      return {
        id: r.id,
        senderName: r.sender_name,
        title: r.title,
        content: r.content,
        gold: r.gold,
        items,
        claimed: r.claimed === 1,
        createdAt: r.created_at,
        expiresAt: r.expires_at,
      };
    });
  }

  claimMail(
    player: ServerPlayerRuntime,
    mailId: string,
    now = Date.now(),
  ): { ok: boolean; message: string } {
    this.purgeExpiredMails(now);
    const row = this.sqlite
      .prepare(
        `SELECT id, title, gold, items_json, claimed, expires_at
         FROM mails
         WHERE id = ? AND character_id = ?`,
      )
      .get(mailId, player.characterId) as
      | {
          id: string;
          title: string;
          gold: number;
          items_json: string;
          claimed: number;
          expires_at: number;
        }
      | undefined;

    if (!row) {
      return { ok: false, message: '邮件不存在或已过期清理' };
    }
    if (row.expires_at <= now) {
      return { ok: false, message: '该邮件已过期' };
    }
    if (row.claimed === 1) {
      return { ok: false, message: '该邮件附件已领取，不可重复领取' };
    }

    let items: MailAttachmentItem[] = [];
    try {
      items = JSON.parse(row.items_json) as MailAttachmentItem[];
    } catch {
      items = [];
    }

    // 预构建道具实例，先校验背包空间是否足够装下所有附件
    const instances = items
      .filter((it) => Boolean(ITEM_TEMPLATES[it.itemId]))
      .map((it) =>
        createItemInstance({
          itemId: it.itemId,
          quantity: Math.max(1, it.quantity),
          rarity: it.rarity as ItemRarity | undefined,
          sect: player.sect,
        }),
      );

    // 临时克隆背包计数检查能否全部装下
    const invBackup = player.inventory.map((x) => ({ ...x }));
    let canFit = true;
    for (const inst of instances) {
      if (!canAddInventoryItem(player, inst) || !addInventoryItem(player, inst)) {
        canFit = false;
        break;
      }
    }
    player.inventory = invBackup;
    if (!canFit) {
      return { ok: false, message: '背包空间不足，请先清理背包后再领取邮件附件' };
    }

    const tx = this.sqlite.transaction(() => {
      const upd = this.sqlite
        .prepare(
          'UPDATE mails SET claimed = 1 WHERE id = ? AND character_id = ? AND claimed = 0',
        )
        .run(mailId, player.characterId);
      if (upd.changes !== 1) {
        throw new Error('MAIL_ALREADY_CLAIMED');
      }

      if (row.gold > 0) {
        player.gold += row.gold;
      }
      for (const inst of instances) {
        addInventoryItem(player, inst);
      }
      player.dirty = false;

      const itemsToPersist = findAllPlayerItems(player);
      this.repo.saveFullCharacterTransaction({
        characterId: player.characterId,
        characterPatch: {
          gold: player.gold,
          updatedAt: now,
        },
        items: itemsToPersist,
        quests: player.quests,
      });
    });

    try {
      tx();
    } catch (err) {
      if ((err as Error).message === 'MAIL_ALREADY_CLAIMED') {
        return { ok: false, message: '该邮件附件已领取' };
      }
      throw err;
    }

    this.repo.writeAuditLog(player.characterId, 'mail_claim', {
      mailId,
      gold: row.gold,
      itemCount: instances.length,
    });
    return {
      ok: true,
      message: `已领取邮件「${row.title}」附件${row.gold > 0 ? `（+${row.gold}两碎银）` : ''}`,
    };
  }

  deleteClaimedMail(
    characterId: string,
    mailId: string,
  ): { ok: boolean; message: string } {
    const res = this.sqlite
      .prepare('DELETE FROM mails WHERE id = ? AND character_id = ? AND claimed = 1')
      .run(mailId, characterId);
    if (res.changes === 0) {
      return { ok: false, message: '请先领取附件后再删除邮件' };
    }
    return { ok: true, message: '已清理邮件' };
  }
}
