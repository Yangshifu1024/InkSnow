import { useState } from 'react';
import { MAP_ORDER, WORLD_MAPS, getNpcsForMap } from '@inksnow/shared';
import { zoneClient } from '../../net/colyseusClient.js';
import { useHudStore } from '../../state/hudStore.js';

const PARADIGM_LABELS: Record<string, string> = {
  city: '主城枢纽',
  A: '中心营地 · 四向环带',
  B: '南麓营地 · 纵深推进',
  C: '盘山雪阶 · 绝巅双台',
  paragon: '公共无限秘境 · 同层共战',
};

export function WorldMapModal() {
  const { self, setActiveModal } = useHudStore();
  const [selectedTier, setSelectedTier] = useState<number>(
    Math.max(1, self?.paragonTier || 1),
  );

  if (!self) return null;

  return (
    <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm">
      <div className="flex max-h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-emerald-500/40 bg-slate-900/95 text-slate-100 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div>
            <h2 className="text-lg font-bold text-emerald-300">墨雪九州 · 十域与无极雪境舆图</h2>
            <p className="text-xs text-slate-400">
              完成 Lv.10 一转分宗后可经由驿站传送阵按等级阶梯自由前往江湖十域与巅峰「无极雪境」
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActiveModal(null)}
            className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
          >
            关闭 (M)
          </button>
        </div>

        <div className="grid flex-1 gap-3.5 overflow-y-auto p-5 md:grid-cols-2 lg:grid-cols-3">
          {MAP_ORDER.map((mId) => {
            const cfg = WORLD_MAPS[mId];
            const isCurrent = self.mapId === mId;
            const npcs = getNpcsForMap(mId);
            const canEnter =
              self.level >= cfg.minLevelReq &&
              (!cfg.requiresTransfer1 || self.jobTier >= 1);
            const isParagon = mId === 'paragon_realm';

            return (
              <div
                key={mId}
                className={`flex flex-col justify-between rounded-2xl border p-4 ${
                  isCurrent
                    ? 'border-emerald-400 bg-emerald-950/25'
                    : isParagon
                      ? 'border-sky-500/50 bg-sky-950/20'
                      : 'border-slate-700 bg-slate-950/75'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-bold text-amber-200">{cfg.name}</h3>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        isCurrent
                          ? 'bg-emerald-500/25 text-emerald-300'
                          : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {isCurrent
                        ? isParagon && self.paragonTier
                          ? `当前 T${self.paragonTier}`
                          : '当前所在'
                        : isParagon
                          ? '巅峰 1+'
                          : `Lv.${cfg.recommendedLevelMin}–${cfg.recommendedLevelMax}`}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-400">{cfg.subtitle}</p>
                  <div className="mt-2.5 space-y-1 text-[11px] text-slate-300">
                    <div className="flex items-center justify-between text-slate-400">
                      <span>地形：{PARADIGM_LABELS[cfg.terrainParadigm]}</span>
                      <span>
                        {cfg.allMonstersPassive ? '安全区外被动怪' : '含主动怪 · 可PK'}
                      </span>
                    </div>
                    <div className="pt-1 text-slate-400">本地图 NPC ({npcs.length} 位)：</div>
                    <div className="flex flex-wrap gap-1">
                      {npcs.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          disabled={!isCurrent}
                          onClick={() => zoneClient.sendNpcInteract(n.id)}
                          className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[10px] text-amber-100 hover:border-amber-400 disabled:opacity-60"
                        >
                          {n.name}
                        </button>
                      ))}
                    </div>
                  </div>

                  {isParagon && (
                    <div className="mt-3 rounded-xl border border-sky-500/30 bg-slate-900/80 p-2.5 text-[11px]">
                      <div className="mb-1.5 flex items-center justify-between text-sky-200">
                        <span>选择雪境层数 (Lv.{100 + 10 * (selectedTier - 1)})</span>
                        <span className="font-mono text-sky-300">T{selectedTier}</span>
                      </div>
                      <div className="flex items-center gap-1">
                        {[1, 2, 5, 10].map((t) => (
                          <button
                            key={t}
                            type="button"
                            onClick={() => setSelectedTier(t)}
                            className={`flex-1 rounded px-1.5 py-1 text-[10px] font-semibold ${
                              selectedTier === t
                                ? 'bg-sky-600 text-white'
                                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                            }`}
                          >
                            T{t}
                          </button>
                        ))}
                        <input
                          type="number"
                          min={1}
                          max={999}
                          value={selectedTier}
                          onChange={(e) =>
                            setSelectedTier(
                              Math.max(1, Math.min(999, Math.floor(Number(e.target.value) || 1))),
                            )
                          }
                          className="w-14 rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-center text-[10px] text-slate-100"
                        />
                      </div>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  disabled={
                    (!isParagon && isCurrent) ||
                    (isParagon && isCurrent && (self.paragonTier || 1) === selectedTier) ||
                    !canEnter
                  }
                  onClick={() => {
                    zoneClient.sendSwitchMap(mId, isParagon ? selectedTier : undefined);
                    setActiveModal(null);
                  }}
                  className={`mt-3 w-full rounded-xl py-2 text-xs font-bold text-white disabled:bg-slate-800 disabled:text-slate-500 ${
                    isParagon
                      ? 'bg-sky-600 hover:bg-sky-500'
                      : 'bg-emerald-600 hover:bg-emerald-500'
                  }`}
                >
                  {isParagon
                    ? !canEnter
                      ? '需 Lv.100 且一转后解锁'
                      : isCurrent && (self.paragonTier || 1) === selectedTier
                        ? `当前正在 T${selectedTier}`
                        : isCurrent
                          ? `切换至雪境 第 ${selectedTier} 层`
                          : `进入无极雪境 第 ${selectedTier} 层`
                    : isCurrent
                      ? '已在此地'
                      : canEnter
                        ? `传送至「${cfg.name}」`
                        : `需 Lv.${cfg.minLevelReq} 且一转解锁`}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
