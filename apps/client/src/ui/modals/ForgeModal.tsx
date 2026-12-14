import { useState } from 'react';
import {
  ENHANCE_STEPS,
  FRAGMENTS_PER_STONE,
  ITEM_TEMPLATES,
  MAX_BLESSING,
  MAX_ENHANCE_LEVEL,
  RARITY_COLORS,
  computeSalvageYield,
  getRerollCost,
  type ItemInstance,
} from '@inksnow/shared';
import { zoneClient } from '../../net/colyseusClient.js';
import { useHudStore } from '../../state/hudStore.js';
import { ModalFrame, SealStamp } from '../components/WuxiaChrome.js';

type ForgeTab = 'enhance' | 'inherit' | 'salvage' | 'reroll';

export function ForgeModal() {
  const { self, lastEnhanceResult, setActiveModal } = useHudStore();
  const [tab, setTab] = useState<ForgeTab>('enhance');
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [inheritSrcUid, setInheritSrcUid] = useState<string>('');
  const [inheritDstUid, setInheritDstUid] = useState<string>('');
  const [useProtectCharm, setUseProtectCharm] = useState(false);
  const [luckCharm, setLuckCharm] = useState<
    'luck_charm_small' | 'luck_charm_mid' | 'luck_charm_large' | null
  >(null);

  if (!self) return null;

  const allEquip = [
    ...Object.values(self.equipped).filter((x): x is ItemInstance => Boolean(x)),
    ...self.inventory,
  ].filter((it) => {
    const tpl = ITEM_TEMPLATES[it.itemId];
    return tpl?.enhanceable;
  });

  const targetItem =
    allEquip.find((x) => x.uid === selectedUid) ?? allEquip[0] ?? null;
  const targetTpl = targetItem ? ITEM_TEMPLATES[targetItem.itemId] : null;
  const nextStep =
    targetItem && targetItem.enhanceLevel < MAX_ENHANCE_LEVEL
      ? ENHANCE_STEPS[targetItem.enhanceLevel]
      : null;

  const countMat = (id: string) =>
    self.inventory
      .filter((x) => x.itemId === id)
      .reduce((s, x) => s + x.quantity, 0);

  const fragments = countMat('enhance_fragment');
  const bagSalvageables = self.inventory.filter((it) => {
    const c = ITEM_TEMPLATES[it.itemId]?.category;
    return (
      c === 'weapon' ||
      c === 'armor' ||
      c === 'gloves' ||
      c === 'boots' ||
      c === 'accessory' ||
      c === 'cloak'
    );
  });

  const rerollCandidates = allEquip.filter(
    (it) => it.rarity !== 'common' && it.affixes.length > 0,
  );
  const rerollTarget =
    rerollCandidates.find((x) => x.uid === selectedUid) ??
    rerollCandidates[0] ??
    null;

  return (
    <ModalFrame
      title="百炼坊 · 神兵淬锋"
      subtitle={`永不碎装 · 0 碎银无损继承 · 碎银 ${self.gold.toLocaleString()} · 强化石 ${countMat('enhance_stone')} · 精铁 ${countMat('refined_iron')} · 玄冰晶 ${countMat('cold_crystal')} · 洗练石 ${countMat('reroll_stone')}`}
      sealText="百炼"
      sealTone="vermilion"
      onClose={() => setActiveModal(null)}
    >
      <div className="flex gap-2 border-b border-[rgba(216,178,108,0.18)] bg-[#10161a]/80 px-6 py-2.5 text-xs">
        {(
          [
            ['enhance', '+1~+15 淬锋强化'],
            ['inherit', '0碎银无损继承'],
            ['salvage', '拆解与碎片合成'],
            ['reroll', '定向锁定洗练'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`rounded-lg px-3.5 py-1.5 font-semibold transition ${
              tab === key ? 'inksnow-btn-gold' : 'inksnow-btn-ink text-[#b6aa96]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="inksnow-scroll flex-1 overflow-y-auto p-5 text-xs">
        {tab === 'enhance' && (
          <div className="grid gap-4 md:grid-cols-12">
            <div className="space-y-2 md:col-span-5">
              <div className="font-serif-wuxia font-bold text-[#f2cf82]">
                选择可淬锋装备
              </div>
              <div className="inksnow-scroll max-h-72 space-y-1.5 overflow-y-auto pr-1">
                {allEquip.map((it) => {
                  const tpl = ITEM_TEMPLATES[it.itemId];
                  const active = targetItem?.uid === it.uid;
                  return (
                    <button
                      key={it.uid}
                      type="button"
                      onClick={() => setSelectedUid(it.uid)}
                      className={`flex w-full items-center justify-between rounded-xl border px-3 py-2.5 text-left transition ${
                        active
                          ? 'border-[#f2cf82] bg-[#d9a74a]/16'
                          : 'inksnow-lacquer-subcard hover:border-[rgba(242,207,130,0.45)]'
                      }`}
                    >
                      <span
                        className="font-semibold"
                        style={{ color: RARITY_COLORS[it.rarity] }}
                      >
                        {it.enhanceLevel > 0 ? `+${it.enhanceLevel} ` : ''}
                        {tpl?.name}
                      </span>
                      <span className="text-[10px] text-[#b6aa96]">
                        {it.equippedSlot ? '已穿戴' : '背包'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="inksnow-lacquer-subcard rounded-xl p-5 md:col-span-7">
              {targetItem && targetTpl ? (
                nextStep ? (
                  <div className="space-y-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="font-serif-wuxia text-base font-bold"
                        style={{ color: RARITY_COLORS[targetItem.rarity] }}
                      >
                        +{targetItem.enhanceLevel} → +{nextStep.targetLevel}{' '}
                        {targetTpl.name}
                      </span>
                      <SealStamp text={nextStep.tier} tone="gold" size="sm" />
                    </div>

                    <div>
                      <div className="mb-1 flex justify-between text-[#dcd1bf]">
                        <span>神兵祝福值（满 {MAX_BLESSING} 必成）</span>
                        <span className="font-semibold text-[#f2cf82]">
                          {targetItem.blessing} / {MAX_BLESSING}
                        </span>
                      </div>
                      <div className="inksnow-gauge-track h-2.5 overflow-hidden rounded-full">
                        <div
                          className="inksnow-gauge-exp h-full transition-all"
                          style={{
                            width: `${Math.min(100, (targetItem.blessing / MAX_BLESSING) * 100)}%`,
                          }}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 rounded-xl border border-[rgba(216,178,108,0.18)] bg-[#11171a] p-3 text-[#f4ede0]">
                      <div>
                        基础成功率：
                        <span className="font-bold text-[#9ae3c8]">
                          {Math.round(nextStep.baseChance * 100)}%
                        </span>
                      </div>
                      <div>
                        消耗碎银：
                        <span className="font-bold text-[#f2cf82]">
                          {nextStep.silverCost} 两
                        </span>
                      </div>
                      <div>强化石 ×{nextStep.stones}</div>
                      <div>
                        精铁 ×{nextStep.refinedIron} · 玄冰晶 ×{nextStep.coldCrystal}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-4">
                      <label className="flex items-center gap-1.5 text-[#ece3d3]">
                        <input
                          type="checkbox"
                          checked={useProtectCharm}
                          onChange={(e) => setUseProtectCharm(e.target.checked)}
                          className="accent-[#d9a74a]"
                        />
                        使用固本护符（+6起防降级）
                      </label>
                      <select
                        value={luckCharm ?? ''}
                        onChange={(e) =>
                          setLuckCharm(
                            (e.target.value || null) as typeof luckCharm,
                          )
                        }
                        className="inksnow-input-ink rounded-lg px-2.5 py-1.5 text-xs"
                      >
                        <option value="">不用幸运符</option>
                        <option value="luck_charm_small">
                          微光幸运符 +5% ({countMat('luck_charm_small')})
                        </option>
                        <option value="luck_charm_mid">
                          星辉幸运符 +10% ({countMat('luck_charm_mid')})
                        </option>
                        <option value="luck_charm_large">
                          天工鸿运符 +15% ({countMat('luck_charm_large')})
                        </option>
                      </select>
                    </div>

                    {lastEnhanceResult?.itemUid === targetItem.uid && (
                      <div
                        className={`rounded-lg border px-3 py-2 font-medium ${
                          lastEnhanceResult.success
                            ? 'border-[#6ec6a6]/45 bg-[#215e49]/40 text-[#9ae3c8]'
                            : 'border-[#e05a47]/45 bg-[#6b2019]/40 text-[#ffb4a9]'
                        }`}
                      >
                        {lastEnhanceResult.message}
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() =>
                        zoneClient.sendEnhance({
                          itemUid: targetItem.uid,
                          useProtectCharm,
                          luckCharmItemId: luckCharm,
                        })
                      }
                      className="inksnow-btn-gold w-full rounded-xl py-2.5 text-xs font-bold tracking-wider"
                    >
                      开始淬锋强化（永不碎装）
                    </button>
                  </div>
                ) : (
                  <div className="py-10 text-center font-serif-wuxia text-sm font-bold text-[#f2cf82]">
                    该神兵已达最高 +{MAX_ENHANCE_LEVEL} 满淬境界！
                  </div>
                )
              ) : (
                <div className="py-10 text-center text-[#948977]">暂无可淬锋装备</div>
              )}
            </div>
          </div>
        )}

        {tab === 'inherit' && (
          <div className="inksnow-lacquer-subcard space-y-4 rounded-xl p-5">
            <div className="font-serif-wuxia text-sm font-bold text-[#9ae3c8]">
              全阶段同部位无损继承（永远 0 碎银 · 100% 转移等级与祝福）
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-[#dcd1bf]">
                  源装备（提供强化等级）
                </label>
                <select
                  value={inheritSrcUid}
                  onChange={(e) => setInheritSrcUid(e.target.value)}
                  className="inksnow-input-ink w-full rounded-lg p-2.5"
                >
                  <option value="">-- 请选择已强化装备 --</option>
                  {allEquip
                    .filter((it) => it.enhanceLevel > 0)
                    .map((it) => (
                      <option key={it.uid} value={it.uid}>
                        +{it.enhanceLevel} {ITEM_TEMPLATES[it.itemId]?.name} (
                        {it.slotType})
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-[#dcd1bf]">
                  目标新装备（同部位接收）
                </label>
                <select
                  value={inheritDstUid}
                  onChange={(e) => setInheritDstUid(e.target.value)}
                  className="inksnow-input-ink w-full rounded-lg p-2.5"
                >
                  <option value="">-- 请选择接收装备 --</option>
                  {allEquip
                    .filter((it) => it.uid !== inheritSrcUid)
                    .map((it) => (
                      <option key={it.uid} value={it.uid}>
                        +{it.enhanceLevel} {ITEM_TEMPLATES[it.itemId]?.name} (
                        {it.slotType})
                      </option>
                    ))}
                </select>
              </div>
            </div>
            <button
              type="button"
              disabled={!inheritSrcUid || !inheritDstUid}
              onClick={() => zoneClient.sendInherit(inheritSrcUid, inheritDstUid)}
              className="inksnow-btn-jade rounded-xl px-6 py-2.5 font-bold disabled:opacity-40"
            >
              0 碎银立即无损继承
            </button>
          </div>
        )}

        {tab === 'salvage' && (
          <div className="space-y-4">
            <div className="inksnow-lacquer-subcard flex items-center justify-between gap-4 rounded-xl p-4">
              <div>
                <div className="font-serif-wuxia text-sm font-bold text-[#9de1f5]">
                  当前强化石碎片：{fragments} 颗
                </div>
                <div className="mt-0.5 text-[#b6aa96]">
                  每 {FRAGMENTS_PER_STONE} 颗强化石碎片可合成 1 颗完整「强化石」
                </div>
              </div>
              <button
                type="button"
                disabled={fragments < FRAGMENTS_PER_STONE}
                onClick={() => zoneClient.sendCraftStone()}
                className="inksnow-btn-azure rounded-xl px-4 py-2 font-semibold disabled:opacity-40"
              >
                合成强化石 ({FRAGMENTS_PER_STONE}→1)
              </button>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2">
              {bagSalvageables.map((it) => {
                const tpl = ITEM_TEMPLATES[it.itemId];
                const yld = computeSalvageYield(it);
                return (
                  <div
                    key={it.uid}
                    className="inksnow-lacquer-subcard flex items-center justify-between rounded-xl p-3.5"
                  >
                    <div>
                      <div
                        className="font-semibold"
                        style={{ color: RARITY_COLORS[it.rarity] }}
                      >
                        {it.enhanceLevel > 0 ? `+${it.enhanceLevel} ` : ''}
                        {tpl?.name}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[#b6aa96]">
                        可得：碎片×{yld.fragments}、洗练石×{yld.rerollStones}、碎银+
                        {yld.silver}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => zoneClient.sendSalvage(it.uid)}
                      className="inksnow-btn-vermilion rounded-lg px-3 py-1.5 font-semibold"
                    >
                      拆解
                    </button>
                  </div>
                );
              })}
              {bagSalvageables.length === 0 && (
                <div className="col-span-2 py-8 text-center text-[#948977]">
                  背包中没有待拆解的多余装备
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'reroll' && (
          <div className="grid gap-4 md:grid-cols-12">
            <div className="space-y-1.5 md:col-span-5">
              {rerollCandidates.map((it) => (
                <button
                  key={it.uid}
                  type="button"
                  onClick={() => setSelectedUid(it.uid)}
                  className={`flex w-full items-center justify-between rounded-xl border px-3 py-2.5 text-left transition ${
                    rerollTarget?.uid === it.uid
                      ? 'border-[#5ec2dc] bg-[#3a8fb0]/18'
                      : 'inksnow-lacquer-subcard hover:border-[rgba(242,207,130,0.45)]'
                  }`}
                >
                  <span style={{ color: RARITY_COLORS[it.rarity] }}>
                    {ITEM_TEMPLATES[it.itemId]?.name}
                  </span>
                  <span className="text-[11px] text-[#b6aa96]">
                    {it.affixes.length} 条词缀
                  </span>
                </button>
              ))}
              {rerollCandidates.length === 0 && (
                <div className="py-8 text-center text-[#948977]">
                  暂无带随机词条的精良以上装备
                </div>
              )}
            </div>
            <div className="inksnow-lacquer-subcard rounded-xl p-4 md:col-span-7">
              {rerollTarget && (
                <div className="space-y-3">
                  <div className="font-serif-wuxia font-bold text-[#9de1f5]">
                    选定单条词缀重铸（其余词条自动永久锁定）：
                  </div>
                  <div className="text-[#b6aa96]">
                    消耗：{getRerollCost(ITEM_TEMPLATES[rerollTarget.itemId]?.levelReq ?? 1).rerollStones}{' '}
                    洗练石 +{' '}
                    {getRerollCost(ITEM_TEMPLATES[rerollTarget.itemId]?.levelReq ?? 1).silver}{' '}
                    碎银
                  </div>
                  {rerollTarget.affixes.map((ax, idx) => {
                    const canClick =
                      rerollTarget.lockedRerollIndex === null ||
                      rerollTarget.lockedRerollIndex === idx;
                    return (
                      <div
                        key={idx}
                        className="flex items-center justify-between rounded-lg border border-[rgba(216,178,108,0.2)] bg-[#11171a] p-3"
                      >
                        <span className="text-[#9ae3c8]">
                          词条 {idx + 1}：{ax.type} +{ax.value}
                        </span>
                        <button
                          type="button"
                          disabled={!canClick}
                          onClick={() =>
                            zoneClient.sendRerollAffix(rerollTarget.uid, idx)
                          }
                          className="inksnow-btn-azure rounded-lg px-3 py-1 font-semibold disabled:opacity-35"
                        >
                          {canClick ? '洗练此条' : '已锁定'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </ModalFrame>
  );
}
