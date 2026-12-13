import { QUEST_DEFS, QUEST_ORDER, WORLD_NPCS } from '@inksnow/shared';
import { zoneClient } from '../../net/colyseusClient.js';
import { useHudStore } from '../../state/hudStore.js';

export function QuestModal() {
  const { self, setActiveModal } = useHudStore();
  if (!self) return null;

  return (
    <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm">
      <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-emerald-500/40 bg-slate-900/95 text-slate-100 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div>
            <h2 className="text-lg font-bold text-emerald-300">
              江湖历程 · 全章任务日志（Q1–Q10 / T1–T5 / B1）
            </h2>
            <p className="text-xs text-slate-400">
              点击可前往交谈的本地图 NPC 可快速寻访或交付
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActiveModal(null)}
            className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
          >
            关闭 (L)
          </button>
        </div>

        <div className="flex-1 space-y-2.5 overflow-y-auto p-5 text-xs">
          {QUEST_ORDER.map((qId) => {
            const def = QUEST_DEFS[qId];
            if (!def) return null;
            const prog = self.quests.find((p) => p.questId === qId);
            const giver = WORLD_NPCS[def.giverNpcId];
            const turnIn = WORLD_NPCS[def.turnInNpcId];

            return (
              <div
                key={qId}
                className={`rounded-xl border p-3.5 ${
                  prog?.status === 'active'
                    ? 'border-amber-500/50 bg-amber-950/20'
                    : prog?.status === 'completed'
                      ? 'border-emerald-700/40 bg-emerald-950/15 opacity-75'
                      : 'border-slate-800 bg-slate-950/60'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="font-bold text-slate-100">
                    [{def.code}] {def.title}{' '}
                    <span className="ml-2 text-[11px] font-normal text-slate-400">
                      (Lv.{def.minLevel})
                    </span>
                  </div>
                  <span
                    className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                      prog?.status === 'active'
                        ? 'bg-amber-500/20 text-amber-200'
                        : prog?.status === 'completed'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {prog?.status === 'active'
                      ? '进行中'
                      : prog?.status === 'completed'
                        ? `已完成 (${prog.completedCount})`
                        : '未接取'}
                  </span>
                </div>

                <p className="mt-1 text-slate-400">{def.description}</p>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="text-slate-300">
                    {def.objectives.map((o, idx) => (
                      <span key={idx} className="mr-3">
                        · {o.label}
                        {prog ? ` (${prog.counts[idx] ?? 0}/${o.required})` : ''}
                      </span>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-amber-300">
                      {def.rewardExp} 经验 / {def.rewardGold} 两
                    </span>
                    {giver && giver.mapId === self.mapId && !prog && (
                      <button
                        type="button"
                        onClick={() => zoneClient.sendNpcInteract(giver.id)}
                        className="rounded bg-emerald-600 px-2.5 py-1 font-semibold text-white hover:bg-emerald-500"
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
                          className="rounded bg-amber-500 px-2.5 py-1 font-bold text-slate-950 hover:bg-amber-400"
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
      </div>
    </div>
  );
}
