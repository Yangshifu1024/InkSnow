import { useState } from 'react';
import { QUEST_DEFS, QUEST_ORDER, WORLD_MAPS, WORLD_NPCS } from '@inksnow/shared';
import { zoneClient } from '../../net/colyseusClient.js';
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

export function QuestModal() {
  const { self, setActiveModal } = useHudStore();
  const [filter, setFilter] = useState<QuestFilterTab>('current_map');
  if (!self) return null;

  const matchesFilter = (qId: string, tab: QuestFilterTab): boolean => {
    const def = QUEST_DEFS[qId];
    if (!def) return false;
    if (tab === 'all') return true;
    if (tab === 'main' || tab === 'transfer' || tab === 'bounty') {
      return def.category === tab;
    }
    const prog = self.quests.find((p) => p.questId === qId);
    const giver = WORLD_NPCS[def.giverNpcId];
    const turnIn = WORLD_NPCS[def.turnInNpcId];
    return (
      giver?.mapId === self.mapId ||
      turnIn?.mapId === self.mapId ||
      prog?.status === 'active'
    );
  };

  const filteredIds = QUEST_ORDER.filter((qId) => matchesFilter(qId, filter));

  return (
    <ModalFrame
      title="江湖历程 · 全域任务志（Q1–Q26 / T1–T5 / B1–B10）"
      subtitle="按类别筛选历练主线、五段转职或域内循环悬赏；点击本地图 NPC 可快速寻访交付"
      sealText="悬赏"
      sealTone="jade"
      maxWidthClass="max-w-3xl"
      closeLabel="关闭 (L)"
      onClose={() => setActiveModal(null)}
    >
      <div className="flex flex-wrap gap-2 border-b border-[#b9935a]/25 bg-[#191510]/85 px-5 py-2.5 text-xs">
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
            const canAcceptLocally =
              giver &&
              giver.mapId === self.mapId &&
              (!prog || (isCompleted && Boolean(def.repeatable)));

            return (
              <div
                key={qId}
                className={`rounded-xl border p-4 transition ${
                  isActive
                    ? 'border-[#d9a74a]/55 bg-[#2a2214]/55'
                    : isCompleted
                      ? 'border-[#6ec6a6]/35 bg-[#162822]/45 opacity-80'
                      : 'inksnow-lacquer-subcard'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-serif-wuxia text-sm font-bold text-[#f6dfad]">
                    {(isReadyTurnIn || (!prog || (isCompleted && Boolean(def.repeatable)))) && (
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
                      isActive
                        ? '进行中'
                        : isCompleted
                          ? `已完成 (${prog.completedCount})`
                          : '未接取'
                    }
                    tone={isActive ? 'gold' : isCompleted ? 'jade' : 'azure'}
                    size="sm"
                  />
                </div>

                <p className="mt-1.5 text-[#dcd1bf]">{def.description}</p>
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="text-[#b6aa96]">
                    {def.objectives.map((o, idx) => (
                      <span key={idx} className="mr-3">
                        · {o.label}
                        {prog ? ` (${prog.counts[idx] ?? 0}/${o.required})` : ''}
                      </span>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-[#f2cf82]">
                      {def.rewardExp.toLocaleString()} 经验 / {def.rewardGold.toLocaleString()} 两
                    </span>
                    {canAcceptLocally && (
                      <button
                        type="button"
                        onClick={() => zoneClient.sendNpcInteract(giver.id)}
                        className="inksnow-btn-jade rounded-lg px-2.5 py-1 font-semibold"
                      >
                        传唤 {giver.name}
                      </button>
                    )}
                    {turnIn &&
                      turnIn.mapId === self.mapId &&
                      prog?.status === 'active' && (
                        <button
                          type="button"
                          onClick={() => zoneClient.sendNpcInteract(turnIn.id)}
                          className="inksnow-btn-gold rounded-lg px-2.5 py-1 font-bold"
                        >
                          对话 {turnIn.name}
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
