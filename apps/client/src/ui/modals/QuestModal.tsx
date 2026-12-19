import { useState } from 'react';
import {
  ITEM_TEMPLATES,
  QUEST_DEFS,
  QUEST_ORDER,
  WORLD_MAPS,
  WORLD_NPCS,
} from '@inksnow/shared';
import { isQuestReadyForTurnIn } from '../../game/iso/npcQuestIndicator.js';
import { useHudStore } from '../../state/hudStore.js';
import { ModalFrame, SealStamp } from '../components/WuxiaChrome.js';

type QuestFilterTab = 'current_map' | 'all' | 'main' | 'transfer' | 'bounty';

const QUEST_FILTER_TABS: Array<{ id: QuestFilterTab; label: string }> = [
  { id: 'current_map', label: '当前地图' },
  { id: 'all', label: '全部' },
  { id: 'main', label: '主线' },
  { id: 'transfer', label: '转职' },
  { id: 'bounty', label: '悬赏' },
];

interface QuestModalProps {
  onMoveToWorld?: (x: number, z: number) => void;
}

export function QuestModal({ onMoveToWorld }: QuestModalProps) {
  const { self, setActiveModal } = useHudStore();
  const [filter, setFilter] = useState<QuestFilterTab>('current_map');
  if (!self) return null;

  const navigateToNpc = (x: number, z: number) => {
    onMoveToWorld?.(x, z);
    setActiveModal(null);
  };

  const matchesFilter = (qId: string, tab: QuestFilterTab): boolean => {
    const def = QUEST_DEFS[qId];
    if (!def) return false;
    if (tab === 'all') return true;
    if (tab === 'main' || tab === 'transfer' || tab === 'bounty') {
      return def.category === tab;
    }
    const prog = self.quests.find((p) => p.questId === qId);
    const giver = WORLD_NPCS[def.giverNpcId];
    return giver?.mapId === self.mapId || prog?.status === 'active';
  };

  const filteredIds = QUEST_ORDER.filter((qId) => matchesFilter(qId, filter));

  return (
    <ModalFrame
      title="江湖历程 · 全域任务志（Q1–Q26 / T1–T5 / B0–B10）"
      subtitle="按类别筛选历练主线、五段转职或域内循环悬赏；点击「寻路」可自动前往对应人物"
      sealText="历程"
      sealTone="jade"
      maxWidthClass="max-w-3xl"
      closeLabel="关闭 (L)"
      onClose={() => setActiveModal(null)}
    >
      <div className="flex flex-wrap gap-2 border-b border-[rgba(107,82,52,0.24)] bg-[#eadbc0]/75 px-5 py-2.5 text-xs">
        {QUEST_FILTER_TABS.map((tab) => {
          const count = QUEST_ORDER.filter((qId) => matchesFilter(qId, tab.id)).length;
          const active = filter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`rounded-lg px-3 py-1.5 font-semibold transition ${
                active
                  ? 'inksnow-btn-gold text-[#1d140a]'
                  : 'inksnow-btn-ink text-[#dcd1bf] hover:text-[#f6dfad]'
              }`}
            >
              {tab.label} ({count})
            </button>
          );
        })}
      </div>

      <div className="inksnow-scroll flex-1 space-y-2.5 overflow-y-auto p-5 text-xs">
        {filteredIds.length === 0 ? (
          <div className="inksnow-lacquer-subcard rounded-xl p-6 text-center text-[#b6aa96]">
            当前筛选分类下暂无任务，请切换上方标签查看其余江湖历程。
          </div>
        ) : (
          filteredIds.map((qId) => {
            const def = QUEST_DEFS[qId];
            if (!def) return null;
            const prog = self.quests.find((p) => p.questId === qId);
            const giver = WORLD_NPCS[def.giverNpcId];
            const turnIn = WORLD_NPCS[def.turnInNpcId];
            const domainName = giver ? WORLD_MAPS[giver.mapId]?.name : undefined;

            const isActive = prog?.status === 'active';
            const isCompleted = prog?.status === 'completed';
            const isReadyTurnIn = isActive && isQuestReadyForTurnIn(self, qId);

            let lockReason: string | null = null;
            if (!isActive && (!isCompleted || def.repeatable)) {
              if (self.level < def.minLevel) {
                lockReason = `需 Lv.${def.minLevel}`;
              } else if (def.requiredJobTier !== undefined) {
                if (def.category === 'transfer' && self.jobTier !== def.requiredJobTier) {
                  lockReason = `需 ${def.requiredJobTier} 转`;
                } else if (def.category !== 'transfer' && self.jobTier < def.requiredJobTier) {
                  lockReason = `需 ${def.requiredJobTier} 转`;
                }
              }
              if (!lockReason && def.prereqQuestId) {
                const pre = self.quests.find((p) => p.questId === def.prereqQuestId);
                if (!pre || (pre.status !== 'completed' && pre.completedCount <= 0)) {
                  lockReason = `先完成「${QUEST_DEFS[def.prereqQuestId]?.title ?? def.prereqQuestId}」`;
                }
              }
            }

            const canAccept = Boolean(
              !isActive && (!isCompleted || def.repeatable) && !lockReason,
            );
            const canNavigateGiver = Boolean(canAccept && giver && giver.mapId === self.mapId);
            const canNavigateTurnIn = Boolean(isActive && turnIn && turnIn.mapId === self.mapId);
            const rewardItemsText = (def.rewardItems ?? [])
              .map((r) => `${ITEM_TEMPLATES[r.itemId]?.name ?? r.itemId}×${r.count}`)
              .join('、');

            return (
              <div
                key={qId}
                className={`rounded-xl border p-4 transition ${
                  isReadyTurnIn
                    ? 'border-[#c48d28] bg-[#faecc4] shadow-[0_0_10px_rgba(196,141,40,0.26)]'
                    : isActive
                      ? 'border-[#b8842d]/60 bg-[#f6e8c5]'
                      : isCompleted && !def.repeatable
                        ? 'border-[#3f7c66]/45 bg-[#e4f1ea] opacity-85'
                        : lockReason
                          ? 'border-[rgba(107,82,52,0.24)] bg-[#ece3ce] opacity-90'
                          : 'inksnow-lacquer-subcard'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-serif-wuxia text-sm font-bold text-[#f6dfad]">
                    {(isReadyTurnIn || canAccept) && (
                      <img
                        src={
                          isReadyTurnIn
                            ? './assets/iso/effects/quest_done_icon.png'
                            : def.category === 'bounty'
                              ? './assets/iso/effects/green_quest_ready_icon.png'
                              : './assets/iso/effects/quest_ready_icon.png'
                        }
                        alt=""
                        className="h-4 w-4 shrink-0 object-contain"
                      />
                    )}
                    <span>
                      [{def.code}] {def.title}{' '}
                      <span className="ml-2 font-sans text-[11px] font-normal text-[#b6aa96]">
                        (Lv.{def.minLevel}
                        {domainName ? ` · ${domainName}` : ''})
                      </span>
                    </span>
                  </div>
                  <SealStamp
                    text={
                      isReadyTurnIn
                        ? '可交付'
                        : isActive
                          ? '进行中'
                          : isCompleted
                            ? def.repeatable
                              ? `已完成 (${prog.completedCount})`
                              : '已完成'
                            : lockReason
                              ? '未解锁'
                              : '可接取'
                    }
                    tone={
                      isReadyTurnIn
                        ? 'gold'
                        : isActive
                          ? 'azure'
                          : isCompleted
                            ? 'jade'
                            : lockReason
                              ? 'vermilion'
                              : 'jade'
                    }
                    size="sm"
                  />
                </div>

                <p className="mt-1.5 text-[#dcd1bf]">{def.description}</p>
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="text-[#b6aa96]">
                    {def.objectives.map((o, idx) => {
                      const liveCount =
                        o.type === 'collect'
                          ? Math.min(
                              o.required,
                              self.inventory
                                .filter((i) => i.itemId === o.targetId)
                                .reduce((s, i) => s + i.quantity, 0),
                            )
                          : o.type === 'faction'
                            ? self.faction !== 'none'
                              ? 1
                              : 0
                            : prog?.counts[idx] ?? 0;
                      return (
                        <span key={idx} className="mr-3">
                          · {o.label}
                          {prog ? ` (${liveCount}/${o.required})` : ''}
                        </span>
                      );
                    })}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-[#f2cf82]">
                      {def.rewardExp.toLocaleString()} 经验 / {def.rewardGold.toLocaleString()} 两
                      {rewardItemsText ? ` · ${rewardItemsText}` : ''}
                    </span>
                    {lockReason && (
                      <span className="rounded border border-[#c84333]/50 bg-[#f7dad6] px-2 py-0.5 text-[10px] font-semibold text-[#942216]">
                        {lockReason}
                      </span>
                    )}
                    {canNavigateGiver && giver && (
                      <button
                        type="button"
                        onClick={() => navigateToNpc(giver.x, giver.z)}
                        className="inksnow-btn-jade rounded-lg px-2.5 py-1 font-semibold"
                      >
                        寻路 {giver.name}
                      </button>
                    )}
                    {canNavigateTurnIn && turnIn && (
                      <button
                        type="button"
                        onClick={() => navigateToNpc(turnIn.x, turnIn.z)}
                        className="inksnow-btn-gold rounded-lg px-2.5 py-1 font-bold"
                      >
                        寻路 {turnIn.name}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </ModalFrame>
  );
}
