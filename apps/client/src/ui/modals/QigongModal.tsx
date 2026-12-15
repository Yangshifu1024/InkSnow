import {
  ALL_QIGONGS,
  QIGONG_ORDER_BY_SECT,
  SECT_CONFIGS,
  SECT_LABELS,
} from '@inksnow/shared';
import { zoneClient } from '../../net/colyseusClient.js';
import { useHudStore } from '../../state/hudStore.js';
import { ModalFrame, SealStamp } from '../components/WuxiaChrome.js';

export function QigongModal() {
  const { self, setActiveModal } = useHudStore();
  if (!self) return null;
  const order = QIGONG_ORDER_BY_SECT[self.sect];
  const sectCfg = SECT_CONFIGS[self.sect];

  return (
    <ModalFrame
      title={`${SECT_LABELS[self.sect]}武学气功谱（十二重境）`}
      subtitle={
        <>
          剩余可用气功点：
          <span className="ml-1 font-bold text-[#f2cf82]">{self.qigongPoints} 点</span>
          {self.stats.extraQigongLevels > 0 && (
            <span className="ml-2 text-[#f6dfad]">
              （绝世神兵全已点气功 +{self.stats.extraQigongLevels} 级）
            </span>
          )}
        </>
      }
      sealText="心法"
      sealTone="azure"
      closeLabel="关闭 (K)"
      onClose={() => setActiveModal(null)}
      headerActions={
        <button
          type="button"
          onClick={() => zoneClient.sendResetQigong()}
          className="inksnow-btn-ink rounded-lg px-3 py-1.5 text-xs font-semibold text-[#f2cf82]"
        >
          免费重置洗点
        </button>
      }
    >
      {sectCfg && (
        <div className="mx-5 mt-4 flex flex-wrap items-center justify-center gap-x-5 gap-y-1 rounded-xl border border-[rgba(242,207,130,0.22)] bg-[rgba(242,207,130,0.06)] px-4 py-2 font-serif-wuxia text-xs tracking-[0.18em] text-[#f2cf82]">
          <span>{sectCfg.poem[0]}</span>
          <span>{sectCfg.poem[1]}</span>
        </div>
      )}
      <div className="inksnow-scroll grid flex-1 gap-3 overflow-y-auto p-5 sm:grid-cols-2 lg:grid-cols-3">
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
              className={`inksnow-lacquer-subcard flex flex-col justify-between rounded-xl p-4 transition ${
                unlocked
                  ? 'hover:border-[rgba(242,207,130,0.45)]'
                  : 'opacity-55'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-serif-wuxia text-sm font-bold text-[#f6dfad]">
                    {def.name}
                  </span>
                  <SealStamp
                    text={`${cur} / ${def.maxLevel}`}
                    tone={cur >= def.maxLevel ? 'jade' : 'azure'}
                    size="sm"
                  />
                </div>
                <div className="mt-1 text-[11px] text-[#b6aa96]">
                  解锁条件：{def.requiredJobTier}转 · Lv.{def.unlockLevel}
                </div>
                <p className="mt-2 text-xs leading-relaxed text-[#dcd1bf]">
                  {def.description}
                </p>
              </div>

              <button
                type="button"
                disabled={!canUpgrade}
                onClick={() => zoneClient.sendUpgradeQigong(qId)}
                className={`mt-3 rounded-lg py-1.5 text-xs font-semibold transition ${
                  canUpgrade
                    ? 'inksnow-btn-azure'
                    : 'inksnow-btn-ink cursor-not-allowed text-[#787064]'
                }`}
              >
                {cur >= def.maxLevel ? '已圆满' : unlocked ? '+1 修炼' : '尚未解锁'}
              </button>
            </div>
          );
        })}
      </div>
    </ModalFrame>
  );
}
