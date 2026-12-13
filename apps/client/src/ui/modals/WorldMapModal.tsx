import { WORLD_MAPS, getNpcsForMap, type MapId } from '@inksnow/shared';
import { zoneClient } from '../../net/colyseusClient.js';
import { useHudStore } from '../../state/hudStore.js';

export function WorldMapModal() {
  const { self, setActiveModal } = useHudStore();
  if (!self) return null;

  const mapIds: MapId[] = ['starter_village', 'taoxi_road'];

  return (
    <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm">
      <div className="w-full max-w-3xl overflow-hidden rounded-2xl border border-emerald-500/40 bg-slate-900/95 text-slate-100 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div>
            <h2 className="text-lg font-bold text-emerald-300">墨雪九州 · 世界舆图</h2>
            <p className="text-xs text-slate-400">
              完成 Lv.10 一转分宗后可经由官道自由往返青墨镇与桃溪古道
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

        <div className="grid gap-4 p-5 md:grid-cols-2">
          {mapIds.map((mId) => {
            const cfg = WORLD_MAPS[mId];
            const isCurrent = self.mapId === mId;
            const npcs = getNpcsForMap(mId);
            const canEnter =
              self.level >= cfg.minLevelReq &&
              (!cfg.requiresTransfer1 || self.jobTier >= 1);

            return (
              <div
                key={mId}
                className={`flex flex-col justify-between rounded-2xl border p-4 ${
                  isCurrent
                    ? 'border-emerald-400 bg-emerald-950/25'
                    : 'border-slate-700 bg-slate-950/75'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-bold text-amber-200">{cfg.name}</h3>
                    {isCurrent && (
                      <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
                        当前所在
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-slate-400">{cfg.subtitle}</p>
                  <div className="mt-3 space-y-1 text-xs text-slate-300">
                    <div>
                      推荐等级：Lv.{cfg.recommendedLevelMin}–{cfg.recommendedLevelMax}
                    </div>
                    <div>
                      区域规则：
                      {cfg.allMonstersPassive
                        ? '全图怪物仅被动反击 · 严禁PK'
                        : '含主动怪 · 野外支持自愿PK (+50%经验/+20%爆率)'}
                    </div>
                    <div>本地图 NPC ({npcs.length} 位)：</div>
                    <div className="flex flex-wrap gap-1 pt-1">
                      {npcs.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          disabled={!isCurrent}
                          onClick={() => zoneClient.sendNpcInteract(n.id)}
                          className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px] text-amber-100 hover:border-amber-400 disabled:opacity-60"
                        >
                          {n.name}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={isCurrent || !canEnter}
                  onClick={() => {
                    zoneClient.sendSwitchMap(mId);
                    setActiveModal(null);
                  }}
                  className="mt-4 w-full rounded-xl bg-emerald-600 py-2 text-xs font-bold text-white hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-500"
                >
                  {isCurrent
                    ? '已在此地'
                    : canEnter
                      ? `立即传送前往「${cfg.name}」`
                      : `需 Lv.${cfg.minLevelReq} 且一转后解锁`}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
