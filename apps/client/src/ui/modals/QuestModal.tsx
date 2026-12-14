import { QUEST_DEFS, QUEST_ORDER, WORLD_NPCS } from '@inksnow/shared';
import { zoneClient } from '../../net/colyseusClient.js';
import { useHudStore } from '../../state/hudStore.js';
import { ModalFrame, SealStamp } from '../components/WuxiaChrome.js';

export function QuestModal() {
  const { self, setActiveModal } = useHudStore();
  if (!self) return null;

  return (
    <ModalFrame
      title="江湖历程 · 全章任务日志（Q1–Q10 / T1–T5 / B1）"
      subtitle="点击可前往交谈的本地图 NPC 可快速寻访或交付"
      sealText="悬赏"
      sealTone="jade"
      maxWidthClass="max-w-3xl"
      closeLabel="关闭 (L)"
      onClose={() => setActiveModal(null)}
    >
      <div className="inksnow-scroll flex-1 space-y-2.5 overflow-y-auto p-5 text-xs">
        {QUEST_ORDER.map((qId) => {
          const def = QUEST_DEFS[qId];
          if (!def) return null;
          const prog = self.quests.find((p) => p.questId === qId);
          const giver = WORLD_NPCS[def.giverNpcId];
          const turnIn = WORLD_NPCS[def.turnInNpcId];

          const isActive = prog?.status === 'active';
          const isCompleted = prog?.status === 'completed';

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
                <div className="font-serif-wuxia text-sm font-bold text-[#f6dfad]">
                  [{def.code}] {def.title}{' '}
                  <span className="ml-2 font-sans text-[11px] font-normal text-[#b6aa96]">
                    (Lv.{def.minLevel})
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
                    {def.rewardExp} 经验 / {def.rewardGold} 两
                  </span>
                  {giver && giver.mapId === self.mapId && !prog && (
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
        })}
      </div>
    </ModalFrame>
  );
}
