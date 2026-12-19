import {
  BOSS_CHEST_MIN_DAMAGE_PCT,
  ITEM_TEMPLATES,
  PARTY_EXP_RADIUS,
  ZERO_REWARD_LEVEL_DELTA,
  distance2D,
  getZeroRewardReason,
  isZeroRewardDelta,
  levelDeltaExpMultiplier,
  partyPoolMultiplier,
  type DropEntry,
  type ItemInstance,
  type ItemRarity,
  type MonsterTemplate,
} from '@inksnow/shared';
import type { GameRepository } from '../db/repository.js';
import type { PartyManager } from '../services/partyManager.js';
import { persistFullPlayer } from './ForgeSystem.js';
import { addInventoryById, createItemInstance } from './InventoryHelper.js';
import { grantPlayerExp } from './ProgressionSystem.js';
import { advanceKillQuest } from './QuestSystem.js';
import type {
  RoomActionContext,
  ServerMonsterRuntime,
  ServerPlayerRuntime,
} from './types.js';

export function resolveDropItemId(drop: DropEntry, rng: () => number): string {
  if (drop.itemPool && drop.itemPool.length > 0) {
    const idx = Math.min(
      drop.itemPool.length - 1,
      Math.max(0, Math.floor(rng() * drop.itemPool.length)),
    );
    return drop.itemPool[idx];
  }
  return drop.itemId;
}

export function distributeMonsterKillRewards(params: {
  ctx: RoomActionContext;
  repo: GameRepository;
  parties?: PartyManager;
  monster: ServerMonsterRuntime;
  tpl: MonsterTemplate;
  killer: ServerPlayerRuntime;
  rng?: () => number;
  spawnLootDrop: (drop: {
    x: number;
    z: number;
    gold: number;
    itemInstance: ItemInstance | null;
    ownerIds: string[];
  }) => void;
}): void {
  const { ctx, repo, parties, monster, tpl, killer, spawnLootDrop } = params;
  const rng = params.rng ?? Math.random;

  // 1. 按玩家或小队汇总伤害，判定最高归属方
  const dmgByGroup = new Map<string, { members: Set<string>; totalDmg: number }>();
  for (const [charId, dmg] of monster.damageByPlayerId.entries()) {
    const pid = parties?.getPartyId(charId);
    const groupKey = pid ? `party:${pid}` : `solo:${charId}`;
    let entry = dmgByGroup.get(groupKey);
    if (!entry) {
      entry = { members: new Set(), totalDmg: 0 };
      dmgByGroup.set(groupKey, entry);
    }
    entry.members.add(charId);
    entry.totalDmg += dmg;
  }

  let topGroupKey = killer.partyId
    ? `party:${killer.partyId}`
    : `solo:${killer.characterId}`;
  let bestDmg = -1;
  for (const [k, v] of dmgByGroup.entries()) {
    if (v.totalDmg > bestDmg) {
      bestDmg = v.totalDmg;
      topGroupKey = k;
    }
  }

  let ownerPlayers: ServerPlayerRuntime[] = [];
  if (topGroupKey.startsWith('party:') && parties) {
    const pid = topGroupKey.slice(6);
    const onlineMemberIds = new Set(parties.getOnlineMemberCharacterIds(pid));
    for (const p of ctx.players.values()) {
      if (
        onlineMemberIds.has(p.characterId) &&
        !p.isDead &&
        distance2D(p, monster) <= PARTY_EXP_RADIUS
      ) {
        ownerPlayers.push(p);
      }
    }
  }
  if (ownerPlayers.length === 0) {
    const singleCharId = topGroupKey.startsWith('solo:')
      ? topGroupKey.slice(5)
      : killer.characterId;
    const single =
      Array.from(ctx.players.values()).find((p) => p.characterId === singleCharId) ??
      killer;
    ownerPlayers = [single];
  }

  // 2. 组队同图 80m 经验池（100% + 10%×(N-1)，封顶 150%）并按成员 Δ>5 与 PK 模式各自独立计算
  const poolMult = partyPoolMultiplier(ownerPlayers.length);
  const totalPoolExp = tpl.exp * poolMult;
  const shareBaseExp = totalPoolExp / ownerPlayers.length;
  const notifiedZeroRewardIds = new Set<string>();
  const notifyZeroReward = (target: ServerPlayerRuntime) => {
    if (notifiedZeroRewardIds.has(target.characterId)) return;
    notifiedZeroRewardIds.add(target.characterId);
    const reason = getZeroRewardReason(target.level, tpl.level);
    if (reason === 'underleveled') {
      ctx.sendNotice(
        target,
        `击杀「${tpl.name}」(Lv.${tpl.level})：目标等级高出你超过 ${ZERO_REWARD_LEVEL_DELTA} 级，无法领悟经验与战利品`,
      );
      return;
    }
    ctx.sendNotice(
      target,
      `击杀「${tpl.name}」(Lv.${tpl.level})：等级高出怪物超过 ${ZERO_REWARD_LEVEL_DELTA} 级，无经验与掉落`,
    );
  };

  for (const member of ownerPlayers) {
    advanceKillQuest(member, tpl.id);
    if (!isZeroRewardDelta(member.level, tpl.level)) {
      const pkBonus = member.pkMode ? 1.5 : 1.0;
      const memberExp = Math.max(
        1,
        Math.round(
          shareBaseExp * levelDeltaExpMultiplier(member.level, tpl.level) * pkBonus,
        ),
      );
      grantPlayerExp(member, memberExp, (lv, isParagon) => {
        ctx.emitCombatEvent({
          id: crypto.randomUUID(),
          mapId: ctx.mapId,
          kind: 'levelup',
          sourceId: member.characterId,
          x: member.x,
          z: member.z,
          label: isParagon ? `巅峰 Lv.${lv}` : `Lv.${lv}!`,
        });
      });
      ctx.emitCombatEvent({
        id: crypto.randomUUID(),
        mapId: ctx.mapId,
        kind: 'death',
        sourceId: member.characterId,
        targetId: monster.id,
        x: monster.x,
        z: monster.z,
        label: `+${memberExp} 经验`,
      });
    } else {
      notifyZeroReward(member);
    }
    persistFullPlayer(repo, member);
    ctx.syncPlayerState(member);
  }

  // 3. 银两与常规掉落归属（至少存在一名 Δ<=5 归属成员才产生物品与碎银）
  const eligibleLootOwners = ownerPlayers.filter(
    (p) => !isZeroRewardDelta(p.level, tpl.level),
  );
  if (eligibleLootOwners.length > 0) {
    const ownerIds = ownerPlayers.map((p) => p.characterId);
    const anyPk = eligibleLootOwners.some((p) => p.pkMode);
    const maxDropBonus = Math.max(
      ...eligibleLootOwners.map((p) => p.stats.dropBonusPct),
    );
    const maxGoldBonus = Math.max(
      ...eligibleLootOwners.map((p) => p.stats.goldBonusPct),
    );

    const goldRoll =
      tpl.goldMin +
      Math.floor(rng() * Math.max(1, tpl.goldMax - tpl.goldMin + 1));
    const goldGain = Math.round(goldRoll * (1 + maxGoldBonus));

    const queuedDrops: Array<{ gold: number; itemInstance: ItemInstance | null }> = [
      { gold: goldGain, itemInstance: null },
    ];
    const dropMult = (anyPk ? 1.2 : 1.0) * (1 + maxDropBonus);
    for (const d of tpl.drops) {
      if (rng() <= d.chance * dropMult) {
        const resolvedItemId = resolveDropItemId(d, rng);
        const itemTpl = ITEM_TEMPLATES[resolvedItemId];
        if (!itemTpl) continue;
        const qty =
          d.minQty && d.maxQty
            ? d.minQty + Math.floor(rng() * (d.maxQty - d.minQty + 1))
            : 1;
        const rarity = rollDropRarity(
          itemTpl.rarity,
          d.rarityRoll,
          tpl.isBoss,
          rng,
        );
        const inst = createItemInstance({
          itemId: itemTpl.id,
          quantity: qty,
          rarity,
          sect: killer.sect,
          rng,
        });
        queuedDrops.push({ gold: 0, itemInstance: inst });
      }
    }

    // 多掉落环状散开，避免地面图标与文字标签重叠
    const totalDrops = queuedDrops.length;
    const baseAngle = rng() * Math.PI * 2;
    queuedDrops.forEach((drop, idx) => {
      const radius = totalDrops === 1 ? 0 : 1.2 + (idx % 2) * 0.35;
      const angle = baseAngle + (idx / Math.max(1, totalDrops)) * Math.PI * 2;
      spawnLootDrop({
        x: monster.x + Math.cos(angle) * radius,
        z: monster.z + Math.sin(angle) * radius,
        gold: drop.gold,
        itemInstance: drop.itemInstance,
        ownerIds,
      });
    });
  }

  // 4. 首领个人宝箱奖励：所有伤害 >= 3% 且 Δ<=5 的参战者均可获独立宝箱
  if (tpl.isBoss) {
    const chestItemId =
      tpl.id === 'mad_bull' ? 'boss_chest_10' : 'boss_chest_20';
    const minDamage = tpl.maxHp * BOSS_CHEST_MIN_DAMAGE_PCT;
    for (const [charId, dmg] of monster.damageByPlayerId.entries()) {
      if (dmg < minDamage) continue;
      const participant = Array.from(ctx.players.values()).find(
        (p) => p.characterId === charId,
      );
      if (!participant) continue;
      if (isZeroRewardDelta(participant.level, tpl.level)) {
        notifyZeroReward(participant);
        continue;
      }

      const added = addInventoryById(participant, chestItemId, 1);
      if (added) {
        persistFullPlayer(repo, participant);
        ctx.syncPlayerState(participant);
        ctx.sendNotice(
          participant,
          `首领「${tpl.name}」讨伐功勋达标（≥3%伤害），获得专属「${ITEM_TEMPLATES[chestItemId]?.name ?? chestItemId}」！`,
        );
      } else {
        const chestInst = createItemInstance({ itemId: chestItemId, quantity: 1 });
        spawnLootDrop({
          x: monster.x + (rng() - 0.5) * 2,
          z: monster.z + (rng() - 0.5) * 2,
          gold: 0,
          itemInstance: chestInst,
          ownerIds: [participant.characterId],
        });
        ctx.sendNotice(
          participant,
          `背包已满，首领专属宝箱「${ITEM_TEMPLATES[chestItemId]?.name ?? chestItemId}」已以保护归属掉落于地面！`,
        );
      }
    }
  }
}

function rollDropRarity(
  base: ItemRarity,
  rollMode: 'monster_default' | 'rare_or_epic' | 'epic_or_legendary' | undefined,
  isBoss: boolean,
  rng: () => number,
): ItemRarity {
  if (rollMode === 'epic_or_legendary') {
    return rng() < 0.25 ? 'legendary' : 'epic';
  }
  if (rollMode === 'rare_or_epic') {
    return rng() < 0.35 ? 'epic' : 'rare';
  }
  if (isBoss) {
    return rng() < 0.3 ? 'epic' : 'rare';
  }
  if (rollMode === 'monster_default') {
    const r = rng();
    if (r < 0.1) return 'rare';
    if (r < 0.45) return 'uncommon';
  }
  return base;
}
