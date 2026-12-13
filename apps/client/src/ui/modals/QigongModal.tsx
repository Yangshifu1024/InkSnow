import {
  ALL_QIGONGS,
  QIGONG_ORDER_BY_SECT,
  SECT_LABELS,
} from '@inksnow/shared';
import { zoneClient } from '../../net/colyseusClient.js';
import { useHudStore } from '../../state/hudStore.js';

export function QigongModal() {
  const { self, setActiveModal } = useHudStore();
  if (!self) return null;
  const order = QIGONG_ORDER_BY_SECT[self.sect];

  return (
    <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm">
      <div className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-sky-500/40 bg-slate-900/95 text-slate-100 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div>
            <h2 className="text-lg font-bold text-sky-300">
              {SECT_LABELS[self.sect]}武学气功谱（十二重境）
            </h2>
            <p className="text-xs text-slate-400">
              剩余可用气功点：
              <span className="ml-1 font-bold text-amber-300">
                {self.qigongPoints} 点
              </span>
              {self.stats.extraQigongLevels > 0 && (
                <span className="ml-2 text-orange-300">
                  （绝世神兵全已点气功 +{self.stats.extraQigongLevels} 级）
                </span>
              )}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => zoneClient.sendResetQigong()}
              className="rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/25"
            >
              免费重置洗点
            </button>
            <button
              type="button"
              onClick={() => setActiveModal(null)}
              className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
            >
              关闭 (K)
            </button>
          </div>
        </div>

        <div className="grid flex-1 gap-3 overflow-y-auto p-5 sm:grid-cols-2 lg:grid-cols-3">
          {order.map((qId) => {
            const def = ALL_QIGONGS[qId];
            if (!def) return null;
            const cur = self.qigong[qId] ?? 0;
            const unlocked =
              self.level >= def.unlockLevel && self.jobTier >= def.requiredJobTier;
            const canUpgrade = unlocked && self.qigongPoints > 0 && cur < def.maxLevel;

            return (
              <div
                key={qId}
                className={`flex flex-col justify-between rounded-xl border p-3.5 ${
                  unlocked
                    ? 'border-slate-700 bg-slate-950/75'
                    : 'border-slate-800/70 bg-slate-950/35 opacity-60'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-amber-200">{def.name}</span>
                    <span className="rounded bg-slate-800 px-2 py-0.5 text-[11px] text-sky-300">
                      {cur} / {def.maxLevel}
                    </span>
                  </div>
                  <div className="mt-1 text-[11px] text-slate-400">
                    解锁条件：{def.requiredJobTier}转 · Lv.{def.unlockLevel}
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-slate-300">
                    {def.description}
                  </p>
                </div>

                <button
                  type="button"
                  disabled={!canUpgrade}
                  onClick={() => zoneClient.sendUpgradeQigong(qId)}
                  className="mt-3 rounded-lg bg-sky-600 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 disabled:bg-slate-800 disabled:text-slate-500"
                >
                  {cur >= def.maxLevel ? '已圆满' : unlocked ? '+1 修炼' : '尚未解锁'}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
