import { MAX_LEVEL, type ParagonAllocation } from '@inksnow/shared';
import { zoneClient } from '../../net/colyseusClient.js';
import { useHudStore } from '../../state/hudStore.js';

const NODES: Array<{
  stat: keyof ParagonAllocation;
  name: string;
  desc: string;
  color: string;
}> = [
  {
    stat: 'vitality',
    name: '生存星脉 · 磐石长生',
    desc: '每点永久提供：+65 气血上限、+8 基础防御',
    color: 'text-emerald-300 border-emerald-500/40 bg-emerald-950/30',
  },
  {
    stat: 'might',
    name: '输出星脉 · 碎岳断浪',
    desc: '每点永久提供：+6 最小攻击、+9 最大攻击、+0.15% 暴击率（超出100%暴击率按1:2折算暴伤）',
    color: 'text-rose-300 border-rose-500/40 bg-rose-950/30',
  },
  {
    stat: 'fortune',
    name: '机缘星脉 · 踏雪逢春',
    desc: '每点永久提供：+0.25% 移速（上限+60%）、+0.6% 碎银、+0.3% 掉落爆率',
    color: 'text-amber-300 border-amber-500/40 bg-amber-950/30',
  },
];

export function ParagonModal() {
  const { self, setActiveModal } = useHudStore();
  if (!self) return null;
  const unlocked = self.level >= MAX_LEVEL;

  return (
    <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm">
      <div className="w-full max-w-2xl overflow-hidden rounded-2xl border border-purple-500/40 bg-slate-900/95 text-slate-100 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div>
            <h2 className="text-lg font-bold text-purple-300">
              墨雪巅峰星盘（Lv.100 后无上限线性成长）
            </h2>
            <p className="text-xs text-slate-400">
              巅峰等级：{self.paragonLevel} · 可分配潜能点：
              <span className="ml-1 font-bold text-amber-300">
                {self.paragonPoints} 点
              </span>
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!unlocked}
              onClick={() => zoneClient.sendResetParagon()}
              className="rounded-lg border border-purple-500/40 bg-purple-500/15 px-3 py-1.5 text-xs font-semibold text-purple-200 hover:bg-purple-500/25 disabled:opacity-40"
            >
              免费洗点
            </button>
            <button
              type="button"
              onClick={() => setActiveModal(null)}
              className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
            >
              关闭 (P)
            </button>
          </div>
        </div>

        <div className="space-y-3 p-5">
          {!unlocked && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-950/40 p-3 text-xs text-amber-200">
              尚未达到 Lv.100 满级（当前 Lv.{self.level}），满百级后所有溢出经验将自动转化为巅峰星盘潜能。
            </div>
          )}

          {NODES.map((node) => {
            const val = self.paragon[node.stat] ?? 0;
            return (
              <div
                key={node.stat}
                className={`flex items-center justify-between rounded-xl border p-4 ${node.color}`}
              >
                <div className="pr-4">
                  <div className="text-sm font-bold">
                    {node.name}（已投 {val} 点）
                  </div>
                  <div className="mt-1 text-xs text-slate-300">{node.desc}</div>
                </div>
                <div className="flex shrink-0 gap-2">
                  <button
                    type="button"
                    disabled={!unlocked || self.paragonPoints < 1}
                    onClick={() => zoneClient.sendAllocateParagon(node.stat, 1)}
                    className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-700 disabled:opacity-40"
                  >
                    +1
                  </button>
                  <button
                    type="button"
                    disabled={!unlocked || self.paragonPoints < 10}
                    onClick={() => zoneClient.sendAllocateParagon(node.stat, 10)}
                    className="rounded-lg bg-purple-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-purple-500 disabled:opacity-40"
                  >
                    +10
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
