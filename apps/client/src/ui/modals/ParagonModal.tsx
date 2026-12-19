import { MAX_LEVEL, type ParagonAllocation } from '@inksnow/shared';
import { zoneClient } from '../../net/colyseusClient.js';
import { useHudStore } from '../../state/hudStore.js';
import { ModalFrame, SealStamp } from '../components/WuxiaChrome.js';

const NODES: Array<{
  stat: keyof ParagonAllocation;
  name: string;
  seal: string;
  tone: 'jade' | 'vermilion' | 'gold';
  desc: string;
  cardCls: string;
  titleCls: string;
}> = [
  {
    stat: 'vitality',
    name: '生存星脉 · 磐石长生',
    seal: '磐石',
    tone: 'jade',
    desc: '每点永久提供：+65 气血上限、+8 基础防御',
    cardCls: 'border-[#3f7c66]/45 bg-[#e5f1eb]',
    titleCls: 'text-[#9ae3c8]',
  },
  {
    stat: 'might',
    name: '输出星脉 · 碎岳断浪',
    seal: '断浪',
    tone: 'vermilion',
    desc: '每点永久提供：+6 最小攻击、+9 最大攻击、+0.15% 暴击率（超出100%暴击率按1:2折算暴伤）',
    cardCls: 'border-[#e05a47]/38 bg-[#311b18]/55',
    titleCls: 'text-[#f8c2ba]',
  },
  {
    stat: 'fortune',
    name: '机缘星脉 · 踏雪逢春',
    seal: '逢春',
    tone: 'gold',
    desc: '每点永久提供：+0.25% 移速（上限+60%）、+0.6% 碎银、+0.3% 掉落爆率',
    cardCls: 'border-[#b8842d]/48 bg-[#f5e7c4]',
    titleCls: 'text-[#f6dfad]',
  },
];

export function ParagonModal() {
  const { self, setActiveModal } = useHudStore();
  if (!self) return null;
  const unlocked = self.level >= MAX_LEVEL;

  return (
    <ModalFrame
      title="墨雪巅峰星盘（Lv.100 后无上限线性成长）"
      subtitle={
        <>
          巅峰等级：<span className="font-semibold text-[#c8e4ee]">{self.paragonLevel}</span> ·
          可分配潜能点：
          <span className="ml-1 font-bold text-[#f2cf82]">{self.paragonPoints} 点</span>
        </>
      }
      sealText="巅峰"
      sealTone="gold"
      maxWidthClass="max-w-2xl"
      closeLabel="关闭 (P)"
      onClose={() => setActiveModal(null)}
      headerActions={
        <button
          type="button"
          disabled={!unlocked}
          onClick={() => zoneClient.sendResetParagon()}
          className="inksnow-btn-ink rounded-lg px-3 py-1.5 text-xs font-semibold text-[#c8e4ee] disabled:opacity-40"
        >
          免费洗点
        </button>
      }
    >
      <div className="inksnow-scroll space-y-3 overflow-y-auto p-5">
        {!unlocked && (
          <div className="rounded-xl border border-[#b8842d]/50 bg-[#f6e8c5] p-3.5 text-xs font-medium text-[#5c3e0d]">
            尚未达到 Lv.100 满级（当前 Lv.{self.level}），满百级后所有溢出经验将自动转化为巅峰星盘潜能。
          </div>
        )}

        {NODES.map((node) => {
          const val = self.paragon[node.stat] ?? 0;
          return (
            <div
              key={node.stat}
              className={`flex items-center justify-between gap-4 rounded-xl border p-4 ${node.cardCls}`}
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <SealStamp text={node.seal} tone={node.tone} size="sm" />
                  <span className={`font-serif-wuxia text-sm font-bold ${node.titleCls}`}>
                    {node.name}（已投 {val} 点）
                  </span>
                </div>
                <div className="text-xs text-[#dcd1bf]">{node.desc}</div>
              </div>
              <div className="flex shrink-0 gap-2">
                <button
                  type="button"
                  disabled={!unlocked || self.paragonPoints < 1}
                  onClick={() => zoneClient.sendAllocateParagon(node.stat, 1)}
                  className="inksnow-btn-ink rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-40"
                >
                  +1
                </button>
                <button
                  type="button"
                  disabled={!unlocked || self.paragonPoints < 10}
                  onClick={() => zoneClient.sendAllocateParagon(node.stat, 10)}
                  className="inksnow-btn-gold rounded-lg px-3 py-1.5 text-xs font-bold disabled:opacity-40"
                >
                  +10
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </ModalFrame>
  );
}
