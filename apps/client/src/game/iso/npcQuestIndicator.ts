import {
  QUEST_DEFS,
  QUEST_ORDER,
  type Faction,
  type ItemInstance,
  type QuestProgressDTO,
} from '@inksnow/shared';

export type NpcQuestIndicatorKind =
  | 'quest_done'
  | 'quest_ready'
  | 'green_quest_ready'
  | null;

export interface QuestIndicatorSelfView {
  level: number;
  jobTier: number;
  faction: Faction;
  quests: ReadonlyArray<QuestProgressDTO>;
  inventory: ReadonlyArray<Pick<ItemInstance, 'itemId' | 'quantity'>>;
}

export function isQuestNpcMatch(questNpcId: string, actualNpcId: string): boolean {
  if (questNpcId === actualNpcId) return true;
  if (
    questNpcId === 'gu_qingchuan' &&
    (actualNpcId === 'gu_qingchuan' || actualNpcId === 'lie_qianshan')
  ) {
    return true;
  }
  return false;
}

export function isQuestReadyForTurnIn(
  self: QuestIndicatorSelfView,
  questId: string,
): boolean {
  const def = QUEST_DEFS[questId];
  const p = self.quests.find((q) => q.questId === questId);
  if (!def || !p || p.status !== 'active') return false;
  return def.objectives.every((obj, idx) => {
    if (obj.type === 'faction') return self.faction !== 'none';
    if (obj.type === 'collect') {
      const count = self.inventory
        .filter((i) => i.itemId === obj.targetId)
        .reduce((s, i) => s + i.quantity, 0);
      return count >= obj.required;
    }
    return (p.counts[idx] ?? 0) >= obj.required;
  });
}

/**
 * Resolves the highest-priority animated quest icon to float above an NPC:
 * 1. `quest_done` (golden `?`) when any active quest can be turned in at this NPC.
 * 2. `quest_ready` (golden `!`) when a main or transfer quest can be accepted here.
 * 3. `green_quest_ready` (green `!`) when a bounty/repeatable quest can be accepted here.
 */
export function resolveNpcQuestIndicator(
  npcId: string,
  self: QuestIndicatorSelfView | null,
): NpcQuestIndicatorKind {
  if (!self) return null;

  for (const qId of QUEST_ORDER) {
    const def = QUEST_DEFS[qId];
    if (!def) continue;
    if (!isQuestNpcMatch(def.turnInNpcId, npcId)) continue;
    const prog = self.quests.find((p) => p.questId === qId);
    if (!prog || prog.status !== 'active') continue;
    const ready = def.objectives.every((obj, idx) => {
      if (obj.type === 'faction') return self.faction !== 'none';
      if (obj.type === 'collect') {
        const count = self.inventory
          .filter((i) => i.itemId === obj.targetId)
          .reduce((s, i) => s + i.quantity, 0);
        return count >= obj.required;
      }
      if (obj.type === 'talk' && isQuestNpcMatch(obj.targetId, npcId)) {
        return true;
      }
      return (prog.counts[idx] ?? 0) >= obj.required;
    });
    if (ready) {
      return 'quest_done';
    }
  }

  let hasBountyAvailable = false;
  for (const qId of QUEST_ORDER) {
    const q = QUEST_DEFS[qId];
    if (!q || !isQuestNpcMatch(q.giverNpcId, npcId)) continue;
    if (self.level < q.minLevel) continue;
    if (q.requiredJobTier !== undefined) {
      if (q.category === 'transfer' && self.jobTier !== q.requiredJobTier) continue;
      if (q.category !== 'transfer' && self.jobTier < q.requiredJobTier) continue;
    }
    const existing = self.quests.find((p) => p.questId === q.id);
    if (existing?.status === 'active') continue;
    if (existing?.status === 'completed' && !q.repeatable) continue;
    if (q.prereqQuestId) {
      const pre = self.quests.find((p) => p.questId === q.prereqQuestId);
      if (!pre || (pre.status !== 'completed' && pre.completedCount <= 0)) continue;
    }
    if (q.category === 'main' || q.category === 'transfer') {
      return 'quest_ready';
    }
    if (q.category === 'bounty') {
      hasBountyAvailable = true;
    }
  }

  return hasBountyAvailable ? 'green_quest_ready' : null;
}
