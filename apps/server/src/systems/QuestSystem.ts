import {
  ITEM_TEMPLATES,
  QUEST_DEFS,
  autoFillUnlockedHotbarSkills,
  type Faction,
  type QuestProgressDTO,
} from '@inksnow/shared';
import type { GameRepository } from '../db/repository.js';
import { persistFullPlayer } from './ForgeSystem.js';
import {
  addInventoryById,
  consumeInventoryItem,
  countInventoryItem,
} from './InventoryHelper.js';
import { grantPlayerExp, recalculatePlayerStats } from './ProgressionSystem.js';
import type { ServerPlayerRuntime } from './types.js';

export function getQuestEntry(
  player: ServerPlayerRuntime,
  questId: string,
): QuestProgressDTO | undefined {
  return player.quests.find((q) => q.questId === questId);
}

function isNpcCompatible(expectedNpcId: string, actualNpcId: string): boolean {
  if (expectedNpcId === actualNpcId) return true;
  // 正邪双盟特使（顾清川 / 烈千山）互通承接一至五转交接
  if (
    expectedNpcId === 'gu_qingchuan' &&
    (actualNpcId === 'gu_qingchuan' || actualNpcId === 'lie_qianshan')
  ) {
    return true;
  }
  return false;
}

export function canAcceptQuest(
  player: ServerPlayerRuntime,
  questId: string,
): { ok: boolean; reason?: string } {
  const def = QUEST_DEFS[questId];
  if (!def) return { ok: false, reason: '任务不存在' };

  const existing = getQuestEntry(player, questId);
  if (existing) {
    if (existing.status === 'active') {
      return { ok: false, reason: '该任务正在进行中' };
    }
    if (existing.status === 'completed' && !def.repeatable) {
      return { ok: false, reason: '该任务已完成' };
    }
  }

  if (player.level < def.minLevel) {
    return { ok: false, reason: `需要达到 Lv.${def.minLevel}` };
  }
  if (def.requiredJobTier !== undefined) {
    if (def.category === 'transfer' && player.jobTier !== def.requiredJobTier) {
      return { ok: false, reason: '当前转职阶位不符合此试炼条件' };
    }
    if (def.category !== 'transfer' && player.jobTier < def.requiredJobTier) {
      return { ok: false, reason: `需要完成 ${def.requiredJobTier} 转后接取` };
    }
  }
  if (def.prereqQuestId) {
    const pre = getQuestEntry(player, def.prereqQuestId);
    if (!pre || (pre.status !== 'completed' && pre.completedCount <= 0)) {
      return {
        ok: false,
        reason: `请先完成前置任务「${QUEST_DEFS[def.prereqQuestId]?.title ?? def.prereqQuestId}」`,
      };
    }
  }
  return { ok: true };
}

export function acceptQuest(
  repo: GameRepository,
  player: ServerPlayerRuntime,
  questId: string,
): { ok: boolean; message: string } {
  const check = canAcceptQuest(player, questId);
  if (!check.ok) {
    return { ok: false, message: check.reason ?? '无法接取任务' };
  }
  const def = QUEST_DEFS[questId];
  const existing = getQuestEntry(player, questId);
  const initCounts = def.objectives.map((obj) => {
    if (obj.type === 'faction' && player.faction !== 'none') return 1;
    if (obj.type === 'collect') {
      return Math.min(obj.required, countInventoryItem(player, obj.targetId));
    }
    if (obj.type === 'talk' && def.giverNpcId === def.turnInNpcId) return 1;
    return 0;
  });

  if (existing) {
    existing.status = 'active';
    existing.counts = initCounts;
  } else {
    player.quests.push({
      questId,
      status: 'active',
      counts: initCounts,
      completedCount: 0,
    });
  }
  persistFullPlayer(repo, player);
  return { ok: true, message: `已接取任务「${def.title}」` };
}

export function chooseFaction(
  repo: GameRepository,
  player: ServerPlayerRuntime,
  faction: Exclude<Faction, 'none'>,
): { ok: boolean; message: string } {
  if (player.level < 10) {
    return { ok: false, message: '需要达到 Lv.10 才可择定正邪阵营' };
  }
  if (player.faction !== 'none') {
    return { ok: false, message: '您已选定正邪盟派，不可更改' };
  }
  player.faction = faction;
  player.cloakDye = faction === 'righteous' ? 'qingyun_blue' : 'chixiao_red';

  const t1 = getQuestEntry(player, 'T1');
  if (t1 && t1.status === 'active') {
    t1.counts[0] = 1;
  }
  persistFullPlayer(repo, player);
  return {
    ok: true,
    message:
      faction === 'righteous'
        ? '已加入「青云正盟」！武功将绽放晴雪银蓝流光！'
        : '已加入「赤霄豪盟」！武功将绽放赤霄墨焰金芒！',
  };
}

export function advanceTalkQuest(
  player: ServerPlayerRuntime,
  npcId: string,
): boolean {
  let updated = false;
  for (const q of player.quests) {
    if (q.status !== 'active') continue;
    const def = QUEST_DEFS[q.questId];
    if (!def) continue;
    def.objectives.forEach((obj, idx) => {
      if (obj.type === 'talk' && obj.targetId === npcId && q.counts[idx] < obj.required) {
        q.counts[idx] = obj.required;
        updated = true;
      }
    });
  }
  if (updated) player.dirty = true;
  return updated;
}

const STARTER_VILLAGE_MONSTER_IDS = new Set([
  'toad',
  'wild_cat',
  'fox',
  'boar',
  'grey_wolf',
  'mad_bull',
]);

export function advanceKillQuest(
  player: ServerPlayerRuntime,
  monsterTemplateId: string,
): boolean {
  let updated = false;
  for (const q of player.quests) {
    if (q.status !== 'active') continue;
    const def = QUEST_DEFS[q.questId];
    if (!def) continue;
    def.objectives.forEach((obj, idx) => {
      if (obj.type !== 'kill') return;
      const matched =
        obj.targetId === monsterTemplateId ||
        (obj.targetId === 'starter_any' &&
          STARTER_VILLAGE_MONSTER_IDS.has(monsterTemplateId)) ||
        (obj.targetId.endsWith('_any') &&
          monsterTemplateId.startsWith(obj.targetId.slice(0, -3)));
      if (matched && q.counts[idx] < obj.required) {
        q.counts[idx] += 1;
        updated = true;
      }
    });
  }
  if (updated) player.dirty = true;
  return updated;
}

export function advanceEnhanceQuest(player: ServerPlayerRuntime): boolean {
  let updated = false;
  for (const q of player.quests) {
    if (q.status !== 'active') continue;
    const def = QUEST_DEFS[q.questId];
    if (!def) continue;
    def.objectives.forEach((obj, idx) => {
      if (obj.type === 'enhance' && q.counts[idx] < obj.required) {
        q.counts[idx] += 1;
        updated = true;
      }
    });
  }
  if (updated) player.dirty = true;
  return updated;
}

export function isQuestReadyToTurnIn(
  player: ServerPlayerRuntime,
  questId: string,
): boolean {
  const def = QUEST_DEFS[questId];
  const progress = getQuestEntry(player, questId);
  if (!def || !progress || progress.status !== 'active') return false;

  return def.objectives.every((obj, idx) => {
    if (obj.type === 'collect') {
      return countInventoryItem(player, obj.targetId) >= obj.required;
    }
    if (obj.type === 'faction') {
      return player.faction !== 'none';
    }
    return (progress.counts[idx] ?? 0) >= obj.required;
  });
}

export function completeQuest(params: {
  repo: GameRepository;
  player: ServerPlayerRuntime;
  questId: string;
  npcId: string;
  emitLevelUp?: (lv: number, isParagon: boolean) => void;
}): { ok: boolean; message: string } {
  const { repo, player, questId, npcId } = params;
  const def = QUEST_DEFS[questId];
  const progress = getQuestEntry(player, questId);
  if (!def || !progress || progress.status !== 'active') {
    return { ok: false, message: '未找到进行中的任务' };
  }
  if (!isNpcCompatible(def.turnInNpcId, npcId)) {
    return { ok: false, message: '请前往对应 NPC 处交付此任务' };
  }

  // 自动刷新一次当前对话交付 NPC
  advanceTalkQuest(player, npcId);

  if (!isQuestReadyToTurnIn(player, questId)) {
    return { ok: false, message: '任务目标尚未全部达成' };
  }

  if (def.silverCost && player.gold < def.silverCost) {
    return { ok: false, message: `交付需 ${def.silverCost} 碎银，当前不足` };
  }

  // 扣除收集道具与费用
  for (const obj of def.objectives) {
    if (obj.type === 'collect') {
      if (!consumeInventoryItem(player, obj.targetId, obj.required)) {
        return {
          ok: false,
          message: `所需物品「${ITEM_TEMPLATES[obj.targetId]?.name ?? obj.targetId}」不足`,
        };
      }
    }
  }
  if (def.silverCost) {
    player.gold -= def.silverCost;
  }

  // 突破转职阶位（必须在发经验前解除卡级！气功点严格遵循百级 390 点公式，不再额外赠送）
  if (def.grantsJobTier && player.jobTier < def.grantsJobTier) {
    player.jobTier = def.grantsJobTier;
    autoFillUnlockedHotbarSkills(
      player.hotbar,
      player.sect,
      player.level,
      player.jobTier,
    );
    recalculatePlayerStats(player);
  }

  progress.status = 'completed';
  progress.completedCount += 1;

  player.gold += def.rewardGold;

  const rewardItemLabels: string[] = [];
  if (def.rewardItems) {
    for (const reward of def.rewardItems) {
      addInventoryById(player, reward.itemId, reward.count, reward.rarity);
      const itemName = ITEM_TEMPLATES[reward.itemId]?.name ?? reward.itemId;
      rewardItemLabels.push(`${itemName}×${reward.count}`);
    }
  }

  // 循环悬赏 B0–B10 均享有 25% 额外产出洗练石奖励
  if (def.category === 'bounty' && Math.random() < 0.25) {
    addInventoryById(player, 'reroll_stone', 1);
    rewardItemLabels.push('洗练石×1');
  }

  if (def.rewardTitle) {
    player.activeTitle = def.rewardTitle;
  }

  grantPlayerExp(player, def.rewardExp, params.emitLevelUp);
  recalculatePlayerStats(player);
  persistFullPlayer(repo, player);

  const itemsSuffix =
    rewardItemLabels.length > 0 ? `、${rewardItemLabels.join('、')}` : '';
  return {
    ok: true,
    message: def.grantsJobTier
      ? `恭喜完成「${def.title}」！成功突破 ${def.grantsJobTier} 转境界！获得经验 ${def.rewardExp}、碎银 ${def.rewardGold}${itemsSuffix}`
      : `任务「${def.title}」完成！获得经验 ${def.rewardExp}、碎银 ${def.rewardGold}${itemsSuffix}`,
  };
}
