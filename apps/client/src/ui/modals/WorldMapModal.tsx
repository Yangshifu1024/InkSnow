import { useState } from 'react';
import { MAP_ORDER, WORLD_MAPS, getNpcsForMap } from '@inksnow/shared';
import { zoneClient } from '../../net/colyseusClient.js';
import { useHudStore } from '../../state/hudStore.js';
import { ModalFrame, SealStamp } from '../components/WuxiaChrome.js';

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
    <ModalFrame
      title="墨雪九州 · 十域与无极雪境舆图"
      subtitle="完成 Lv.10 一转分宗后可经由驿站传送阵按等级阶梯自由前往江湖十域与巅峰「无极雪境」"
      sealText="舆图"
      sealTone="jade"
      maxWidthClass="max-w-5xl"
      closeLabel="关闭 (M)"
      onClose={() => setActiveModal(null)}
    >
      <div className="inksnow-scroll grid flex-1 gap-3.5 overflow-y-auto p-5 md:grid-cols-2 lg:grid-cols-3">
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
              className={`flex flex-col justify-between rounded-2xl border p-4 transition ${
                isCurrent
                  ? 'border-[#6ec6a6] bg-[#162822]/55'
                  : isParagon
                    ? 'border-[#5ec2dc]/50 bg-[#14252e]/55'
                    : 'inksnow-lacquer-subcard'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-serif-wuxia text-sm font-bold text-[#f6dfad]">
                    {cfg.name}
                  </h3>
                  <SealStamp
                    text={
                      isCurrent
                        ? isParagon && self.paragonTier
                          ? `当前 T${self.paragonTier}`
                          : '当前所在'
                        : isParagon
                          ? '巅峰 1+'
                          : `Lv.${cfg.recommendedLevelMin}–${cfg.recommendedLevelMax}`
                    }
                    tone={isCurrent ? 'jade' : isParagon ? 'azure' : 'gold'}
                    size="sm"
                  />
                </div>
                <p className="mt-1 text-[11px] text-[#b6aa96]">{cfg.subtitle}</p>
                <div className="mt-2.5 space-y-1 text-[11px] text-[#dcd1bf]">
                  <div className="flex items-center justify-between text-[#b6aa96]">
                    <span>地形：{PARADIGM_LABELS[cfg.terrainParadigm]}</span>
                    <span>
                      {cfg.allMonstersPassive ? '安全区外被动怪' : '含主动怪 · 可PK'}
                    </span>
                  </div>
                  <div className="pt-1 text-[#b6aa96]">本地图 NPC ({npcs.length} 位)：</div>
                  <div className="flex flex-wrap gap-1">
                    {npcs.map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        disabled={!isCurrent}
                        onClick={() => zoneClient.sendNpcInteract(n.id)}
                        className="inksnow-btn-ink rounded px-1.5 py-0.5 text-[10px] text-[#f6dfad] disabled:opacity-55"
                      >
                        {n.name}
                      </button>
                    ))}
                  </div>
                </div>

                {isParagon && (
                  <div className="mt-3 rounded-xl border border-[#5ec2dc]/35 bg-[#101c22]/85 p-2.5 text-[11px]">
                    <div className="mb-1.5 flex items-center justify-between text-[#bce7f5]">
                      <span>选择雪境层数 (Lv.{100 + 10 * (selectedTier - 1)})</span>
                      <span className="font-mono font-bold text-[#9de1f5]">T{selectedTier}</span>
                    </div>
                    <div className="flex items-center gap-1">
                      {[1, 2, 5, 10].map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setSelectedTier(t)}
                          className={`flex-1 rounded px-1.5 py-1 text-[10px] font-semibold ${
                            selectedTier === t
                              ? 'inksnow-btn-azure'
                              : 'inksnow-btn-ink text-[#dcd1bf]'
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
                        className="inksnow-input-ink w-14 rounded px-1.5 py-1 text-center text-[10px]"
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
                className={`mt-3 w-full rounded-xl py-2 text-xs font-bold disabled:opacity-45 ${
                  isParagon ? 'inksnow-btn-azure' : 'inksnow-btn-jade'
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
    </ModalFrame>
  );
}
