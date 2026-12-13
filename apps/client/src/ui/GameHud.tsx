import { FACTION_LABELS, SECT_LABELS, WORLD_MAPS } from '@inksnow/shared';
import { useHudStore } from '../state/hudStore.js';

interface GameHudProps {
  onLeaveWorld: () => Promise<void>;
}

export function GameHud({ onLeaveWorld }: GameHudProps) {
  const { self, coords, visiblePlayerCount } = useHudStore();
  if (!self) return null;

  const mapCfg = WORLD_MAPS[self.mapId];
  const hpPct = Math.max(0, Math.min(100, (self.hp / Math.max(1, self.maxHp)) * 100));
  const mpPct = Math.max(0, Math.min(100, (self.mp / Math.max(1, self.maxMp)) * 100));

  return (
    <div className="pointer-events-none fixed inset-0 flex flex-col justify-between p-4">
      <div className="flex items-start justify-between">
        <div className="pointer-events-auto w-72 rounded-xl border border-slate-700/70 bg-slate-950/75 p-3 backdrop-blur-md">
          <div className="flex items-center justify-between">
            <span className="font-bold text-amber-200">{self.name}</span>
            <span className="text-xs text-sky-300">
              Lv.{self.level}
              {self.paragonLevel > 0 ? ` · 巅峰${self.paragonLevel}` : ''}
            </span>
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">
            {SECT_LABELS[self.sect]} · {FACTION_LABELS[self.faction]}
          </div>

          <div className="mt-2 space-y-1.5 text-[11px]">
            <div>
              <div className="mb-0.5 flex justify-between text-rose-200">
                <span>气血</span>
                <span>
                  {self.hp} / {self.maxHp}
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full bg-rose-500 transition-all"
                  style={{ width: `${hpPct}%` }}
                />
              </div>
            </div>
            <div>
              <div className="mb-0.5 flex justify-between text-sky-200">
                <span>内力</span>
                <span>
                  {self.mp} / {self.maxMp}
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full bg-sky-500 transition-all"
                  style={{ width: `${mpPct}%` }}
                />
              </div>
            </div>
          </div>
        </div>

        <div className="pointer-events-auto flex items-center gap-3 rounded-xl border border-slate-700/70 bg-slate-950/75 px-4 py-2.5 backdrop-blur-md">
          <div className="text-right text-xs">
            <div className="font-semibold text-emerald-300">
              {mapCfg?.name ?? self.mapId}
            </div>
            <div className="text-slate-400">
              坐标 ({coords.x}, {coords.z}) · 视野同屏 {visiblePlayerCount} 人
            </div>
          </div>
          <button
            type="button"
            onClick={() => void onLeaveWorld()}
            className="rounded-lg border border-slate-600 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800"
          >
            返回选角
          </button>
        </div>
      </div>

      <div className="flex justify-center">
        <div className="rounded-full border border-slate-700/70 bg-slate-950/70 px-5 py-1.5 text-xs text-slate-300 backdrop-blur-md">
          WASD / 方向键移动 · 左键/右键拖拽旋转视角 · 滚轮缩放视距（M0 联机基座已就绪）
        </div>
      </div>
    </div>
  );
}
