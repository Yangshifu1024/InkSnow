import { useEffect, useRef, useState } from 'react';
import {
  ENHANCE_STEPS,
  FRAGMENTS_PER_STONE,
  ITEM_TEMPLATES,
  MAX_BLESSING,
  MAX_ENHANCE_LEVEL,
  SECT_LABELS,
  computeSalvageYield,
  getItemDisplayName,
  getRerollCost,
  previewBatchSalvage,
  type BatchSalvageMaxRarity,
  type ItemInstance,
} from '@inksnow/shared';
import { zoneClient } from '../../net/colyseusClient.js';
import { useHudStore } from '../../state/hudStore.js';
import { ModalFrame, SealStamp } from '../components/WuxiaChrome.js';
import { getItemIconUrl } from '../itemIcons.js';
import { PAPER_RARITY_COLORS } from '../rarityColors.js';
import {
  buildForgeMaterialSourceGuide,
  buildForgeStatPreview,
  type ForgeGuideMaterialId,
} from './forgeHelpers.js';

type ForgeTab = 'enhance' | 'inherit' | 'salvage' | 'reroll';

interface ForgeModalProps {
  onMoveToWorld?: (x: number, z: number) => void;
}

export function ForgeModal({ onMoveToWorld }: ForgeModalProps) {
  const { self, lastEnhanceResult, setActiveModal } = useHudStore();
  const [tab, setTab] = useState<ForgeTab>('enhance');
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  const [inheritSrcUid, setInheritSrcUid] = useState<string>('');
  const [inheritDstUid, setInheritDstUid] = useState<string>('');
  const [useProtectCharm, setUseProtectCharm] = useState(false);
  const [luckCharm, setLuckCharm] = useState<
    'luck_charm_small' | 'luck_charm_mid' | 'luck_charm_large' | null
  >(null);
  const [batchMaxRarity, setBatchMaxRarity] = useState<BatchSalvageMaxRarity>('rare');
  const [batchOtherSectOnly, setBatchOtherSectOnly] = useState(false);
  const [confirmBatchSalvage, setConfirmBatchSalvage] = useState(false);
  const [activeMaterialGuide, setActiveMaterialGuide] = useState<ForgeGuideMaterialId | null>(null);
  const bodyScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bodyScrollRef.current?.scrollTo({ top: 0 });
    setConfirmBatchSalvage(false);
    setActiveMaterialGuide(null);
  }, [tab]);

  useEffect(() => {
    setConfirmBatchSalvage(false);
  }, [batchMaxRarity, batchOtherSectOnly, self?.inventory.length]);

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
  const statPreview =
    targetItem && targetTpl
      ? buildForgeStatPreview(targetTpl, targetItem.enhanceLevel)
      : null;

  const countMat = (id: string) =>
    self.inventory
      .filter((x) => x.itemId === id && !x.locked)
      .reduce((s, x) => s + x.quantity, 0);

  const fragments = countMat('enhance_fragment');
  const enhanceStones = countMat('enhance_stone');
  const refinedIron = countMat('refined_iron');
  const coldCrystal = countMat('cold_crystal');
  const rerollStones = countMat('reroll_stone');
  const protectCharmId =
    nextStep && nextStep.targetLevel > 10 ? 'protect_charm_high' : 'protect_charm_mid';
  const protectCharmCount = countMat(protectCharmId);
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
    <>
    <ModalFrame
      title="百炼坊 · 神兵淬锋"
      sealText="百炼"
      sealTone="vermilion"
      maxWidthClass="max-w-4xl"
      heightClass="h-[min(680px,84vh)]"
      onClose={() => {
        if (activeMaterialGuide) setActiveMaterialGuide(null);
        else setActiveModal(null);
      }}
    >
      <div className="flex shrink-0 gap-2 border-b border-[rgba(107,82,52,0.22)] bg-[#eadbc0]/75 px-6 py-2.5 text-xs">
        {(
          [
            ['enhance', '+1~+15 淬锋强化'],
            ['inherit', '强化继承'],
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

      <div
        ref={bodyScrollRef}
        className="inksnow-scroll min-h-0 flex-1 overflow-y-auto p-5 text-xs"
      >
        {tab === 'enhance' && (
          <div className="grid gap-4 md:grid-cols-12">
            <div className="space-y-2 md:col-span-5">
              <div className="font-serif-wuxia font-bold text-[#f2cf82]">
                选择可淬锋装备
              </div>
              <div className="inksnow-scroll max-h-[460px] space-y-1.5 overflow-y-auto pr-1">
                {allEquip.map((it) => {
                  const tpl = ITEM_TEMPLATES[it.itemId];
                  const active = targetItem?.uid === it.uid;
                  const iconUrl = getItemIconUrl(it.itemId, self.faction);
                  return (
                    <button
                      key={it.uid}
                      type="button"
                      onClick={() => setSelectedUid(it.uid)}
                      className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition ${
                        active
                          ? 'border-[#f2cf82] bg-[#d9a74a]/16'
                          : 'inksnow-lacquer-subcard hover:border-[rgba(242,207,130,0.45)]'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-1.5">
                        {iconUrl && (
                          <img
                            src={iconUrl}
                            alt=""
                            className="h-6 w-6 shrink-0 rounded border border-[rgba(107,82,52,0.3)] bg-[#efe4cb] p-0.5 object-contain"
                          />
                        )}
                        <span
                          className="truncate font-semibold"
                          style={{ color: PAPER_RARITY_COLORS[it.rarity] }}
                        >
                          {it.enhanceLevel > 0 ? `+${it.enhanceLevel} ` : ''}
                          {getItemDisplayName(tpl, self.faction)}
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1.5 text-[10px] text-[#b6aa96]">
                        {it.locked && (
                          <span className="rounded border border-[#b8842d]/60 bg-[#f5e3b8] px-1 font-semibold text-[#784e0e]">
                            已锁定
                          </span>
                        )}
                        {tpl?.sectReq && (
                          <span
                            className={
                              tpl.sectReq !== self.sect
                                ? 'text-[#e08b7e]'
                                : 'text-[#9ae3c8]'
                            }
                          >
                            {SECT_LABELS[tpl.sectReq]}
                          </span>
                        )}
                        <span>{it.equippedSlot ? '已穿戴' : '背包'}</span>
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
                      <span className="flex min-w-0 items-center gap-2">
                        {getItemIconUrl(targetItem.itemId, self.faction) && (
                          <img
                            src={getItemIconUrl(targetItem.itemId, self.faction)!}
                            alt=""
                            className="h-8 w-8 shrink-0 rounded-lg border border-[rgba(107,82,52,0.35)] bg-[#efe4cb] p-0.5 object-contain"
                          />
                        )}
                        <span
                          className="truncate font-serif-wuxia text-base font-bold"
                          style={{ color: PAPER_RARITY_COLORS[targetItem.rarity] }}
                        >
                          +{targetItem.enhanceLevel} → +{nextStep.targetLevel}{' '}
                          {getItemDisplayName(targetTpl, self.faction)}
                        </span>
                      </span>
                      <SealStamp text={nextStep.tier} tone="gold" size="sm" />
                    </div>

                    {statPreview && (
                      <div className="rounded-xl border border-[rgba(107,82,52,0.3)] bg-[#f4ebda]/90 p-3">
                        <div className="mb-1.5 grid grid-cols-[76px_1fr_auto_1fr] items-center gap-2 text-[10px] font-semibold text-[#948977]">
                          <span>属性项</span>
                          <span className="text-right">当前 (+{statPreview.currentLevel})</span>
                          <span aria-hidden="true">→</span>
                          <span>下一级 (+{statPreview.nextLevel})</span>
                        </div>
                        <div className="space-y-1 text-[11px] tabular-nums">
                          {statPreview.rows.map((row) => (
                            <div
                              key={row.label}
                              className="grid grid-cols-[76px_1fr_auto_1fr] items-center gap-2"
                            >
                              <span className="font-medium text-[#4f4130]">{row.label}</span>
                              <span className="text-right text-[#f4ede0]">
                                {row.currentText}
                              </span>
                              <span className="text-[#8a7d68]" aria-hidden="true">
                                →
                              </span>
                              <span className="flex flex-wrap items-center gap-1.5 font-semibold text-[#9ae3c8]">
                                <span>{row.nextText}</span>
                                {row.deltaText && (
                                  <span className="rounded bg-[#d6ece2] px-1 py-0.5 text-[10px] font-bold leading-none text-[#1c6247]">
                                    {row.deltaText}
                                  </span>
                                )}
                              </span>
                            </div>
                          ))}
                        </div>
                        {statPreview.newlyUnlockedMilestones.length > 0 && (
                          <div className="mt-2 rounded-lg border border-[#d9a74a]/45 bg-[#d9a74a]/14 px-2.5 py-1 text-[10px] font-semibold text-[#f6dfad]">
                            +{statPreview.nextLevel} 突破解锁：{statPreview.newlyUnlockedMilestones.join(' · ')}
                          </div>
                        )}
                      </div>
                    )}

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

                    <div className="grid grid-cols-2 gap-2 rounded-xl border border-[rgba(107,82,52,0.28)] bg-[#f6eedc] p-3 text-[#2a2016] tabular-nums">
                      <div>
                        基础成功率：
                        <span className="font-bold text-[#9ae3c8]">
                          {Math.round(nextStep.baseChance * 100)}%
                        </span>
                      </div>
                      <div>
                        消耗碎银：
                        <span className="font-bold text-[#f2cf82]">
                          {nextStep.silverCost.toLocaleString()} 两
                        </span>
                        <span
                          className={
                            self.gold < nextStep.silverCost
                              ? 'ml-1 font-semibold text-[#b52c1e]'
                              : 'ml-1 text-[#655644]'
                          }
                        >
                          ({self.gold.toLocaleString()})
                        </span>
                      </div>
                      <div>
                        强化石 ×{nextStep.stones}
                        <span
                          className={
                            enhanceStones < nextStep.stones
                              ? 'ml-1 font-semibold text-[#b52c1e]'
                              : 'ml-1 text-[#655644]'
                          }
                        >
                          ({enhanceStones})
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1">
                        <button
                          type="button"
                          aria-label="查看精铁出处"
                          aria-expanded={activeMaterialGuide === 'refined_iron'}
                          onClick={() =>
                            setActiveMaterialGuide((cur) =>
                              cur === 'refined_iron' ? null : 'refined_iron',
                            )
                          }
                          className={`inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-left underline decoration-dotted decoration-[#8a6a3f] underline-offset-4 transition ${
                            activeMaterialGuide === 'refined_iron'
                              ? 'bg-[#e5d1ab] ring-1 ring-[#8c6b43]'
                              : 'hover:bg-[#eadbc0]'
                          }`}
                        >
                          <span>精铁 ×{nextStep.refinedIron}</span>
                          <span
                            className={
                              refinedIron < nextStep.refinedIron
                                ? 'ml-0.5 font-semibold text-[#b52c1e]'
                                : 'ml-0.5 text-[#655644]'
                            }
                          >
                            ({refinedIron})
                          </span>
                          <span className="ml-0.5 inline-flex h-3.5 w-3.5 items-center justify-center rounded-full border border-[#8a6a3f]/60 bg-[#fffaf0] text-[9px] font-bold leading-none text-[#7c5211] no-underline">
                            ?
                          </span>
                        </button>
                        <span className="text-[#8a7558]">·</span>
                        <button
                          type="button"
                          aria-label="查看玄冰晶出处"
                          aria-expanded={activeMaterialGuide === 'cold_crystal'}
                          onClick={() =>
                            setActiveMaterialGuide((cur) =>
                              cur === 'cold_crystal' ? null : 'cold_crystal',
                            )
                          }
                          className={`inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-left underline decoration-dotted decoration-[#8a6a3f] underline-offset-4 transition ${
                            activeMaterialGuide === 'cold_crystal'
                              ? 'bg-[#e5d1ab] ring-1 ring-[#8c6b43]'
                              : 'hover:bg-[#eadbc0]'
                          }`}
                        >
                          <span>玄冰晶 ×{nextStep.coldCrystal}</span>
                          <span
                            className={
                              coldCrystal < nextStep.coldCrystal
                                ? 'ml-0.5 font-semibold text-[#b52c1e]'
                                : 'ml-0.5 text-[#655644]'
                            }
                          >
                            ({coldCrystal})
                          </span>
                          <span className="ml-0.5 inline-flex h-3.5 w-3.5 items-center justify-center rounded-full border border-[#8a6a3f]/60 bg-[#fffaf0] text-[9px] font-bold leading-none text-[#7c5211] no-underline">
                            ?
                          </span>
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-4">
                      <label className="flex items-center gap-1.5 font-medium text-[#2c2218]">
                        <input
                          type="checkbox"
                          checked={useProtectCharm}
                          onChange={(e) => setUseProtectCharm(e.target.checked)}
                          className="accent-[#d9a74a]"
                        />
                        {nextStep.targetLevel > 10
                          ? '使用天工护心符（+11起防降级）'
                          : '使用固本护符（+6起防降级）'}{' '}
                        ({protectCharmCount})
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
                            ? 'border-[#3f7c66]/55 bg-[#deeee7] text-[#1c5e46]'
                            : 'border-[#e05a47]/45 bg-[#6b2019]/40 text-[#ffb4a9]'
                        }`}
                      >
                        {lastEnhanceResult.message}
                      </div>
                    )}

                    <button
                      type="button"
                      disabled={Boolean(targetItem.locked)}
                      onClick={() =>
                        zoneClient.sendEnhance({
                          itemUid: targetItem.uid,
                          useProtectCharm,
                          luckCharmItemId: luckCharm,
                        })
                      }
                      className="inksnow-btn-gold w-full rounded-xl py-2.5 text-xs font-bold tracking-wider disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {targetItem.locked ? '装备已锁定（请先在背包解锁）' : '开始淬锋强化'}
                    </button>
                  </div>
                ) : (
                  <div className="space-y-4 py-4">
                    <div className="text-center font-serif-wuxia text-sm font-bold text-[#f2cf82]">
                      该神兵已达最高 +{MAX_ENHANCE_LEVEL} 满淬境界！
                    </div>
                    {statPreview && (
                      <div className="rounded-xl border border-[rgba(107,82,52,0.3)] bg-[#f4ebda]/90 p-3.5 text-[11px]">
                        <div className="mb-2 text-[10px] font-semibold text-[#f2cf82]">
                          当前满淬属性 (+{statPreview.currentLevel})
                        </div>
                        <div className="space-y-1 tabular-nums">
                          {statPreview.rows.map((row) => (
                            <div
                              key={row.label}
                              className="flex items-center justify-between gap-2"
                            >
                              <span className="font-medium text-[#4f4130]">{row.label}</span>
                              <span className="font-semibold text-[#f4ede0]">
                                {row.currentText}
                              </span>
                            </div>
                          ))}
                        </div>
                        {statPreview.currentMilestones.length > 0 && (
                          <div className="mt-2.5 rounded-lg border border-[#d9a74a]/40 bg-[#d9a74a]/12 px-2.5 py-1 text-[10px] text-[#f6dfad]">
                            已激活突破：{statPreview.currentMilestones.join(' · ')}
                          </div>
                        )}
                      </div>
                    )}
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
              全阶段同部位强化继承（100% 转移等级与祝福）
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
                        {it.locked ? '[已锁定] ' : ''}+{it.enhanceLevel}{' '}
                        {getItemDisplayName(ITEM_TEMPLATES[it.itemId], self.faction)} (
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
                        {it.locked ? '[已锁定] ' : ''}+{it.enhanceLevel}{' '}
                        {getItemDisplayName(ITEM_TEMPLATES[it.itemId], self.faction)} (
                        {it.slotType})
                      </option>
                    ))}
                </select>
              </div>
            </div>
            {(() => {
              const srcLocked = Boolean(allEquip.find((it) => it.uid === inheritSrcUid)?.locked);
              const dstLocked = Boolean(allEquip.find((it) => it.uid === inheritDstUid)?.locked);
              const anyLocked = srcLocked || dstLocked;
              return (
                <button
                  type="button"
                  disabled={!inheritSrcUid || !inheritDstUid || anyLocked}
                  onClick={() => zoneClient.sendInherit(inheritSrcUid, inheritDstUid)}
                  className="inksnow-btn-jade rounded-xl px-6 py-2.5 font-bold disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {anyLocked ? '所选装备已锁定（请先解锁）' : '立即继承强化'}
                </button>
              );
            })()}
          </div>
        )}

        {tab === 'salvage' && (() => {
          const maxCraftableStones = Math.floor(fragments / FRAGMENTS_PER_STONE);
          const batchPreview = previewBatchSalvage(self.inventory, batchMaxRarity, {
            sect: self.sect,
            otherSectOnly: batchOtherSectOnly,
          });
          const yieldParts: string[] = [];
          if (batchPreview.fragments > 0) yieldParts.push(`碎片×${batchPreview.fragments}`);
          if (batchPreview.rerollStones > 0) yieldParts.push(`洗练石×${batchPreview.rerollStones}`);
          if (batchPreview.refinedIron > 0) yieldParts.push(`精铁×${batchPreview.refinedIron}`);
          if (batchPreview.coldCrystal > 0) yieldParts.push(`玄冰晶×${batchPreview.coldCrystal}`);
          if (batchPreview.silver > 0) yieldParts.push(`碎银+${batchPreview.silver.toLocaleString()}`);
          return (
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
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  disabled={maxCraftableStones < 1}
                  onClick={() => zoneClient.sendCraftStone(1)}
                  className="inksnow-btn-azure rounded-xl px-4 py-2 font-semibold disabled:opacity-40"
                >
                  合成强化石 ({FRAGMENTS_PER_STONE}→1)
                </button>
                <button
                  type="button"
                  disabled={maxCraftableStones < 1}
                  onClick={() => zoneClient.sendCraftStone(maxCraftableStones)}
                  className="inksnow-btn-gold rounded-xl px-4 py-2 font-semibold disabled:opacity-40"
                >
                  合成全部{maxCraftableStones > 0 ? ` (${maxCraftableStones}颗)` : ''}
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-[rgba(107,82,52,0.3)] bg-[#f6eedc] p-4 text-[#2b2016]">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-serif-wuxia text-sm font-bold text-[#2b2016]">
                      一键批量拆解
                    </span>
                    <div className="flex items-center gap-1">
                      {(
                        [
                          ['common', '仅白装'],
                          ['uncommon', '白+绿（优秀）'],
                          ['rare', '白+绿+蓝（精良）'],
                        ] as const
                      ).map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setBatchMaxRarity(key)}
                          className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                            batchMaxRarity === key
                              ? 'inksnow-btn-jade border-[#255d49]'
                              : 'inksnow-paper-btn border-[#a58a66] text-[#4a3b2a]'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <label className="ml-1 flex cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-[#4a3b2a]">
                      <input
                        type="checkbox"
                        checked={batchOtherSectOnly}
                        onChange={(e) => setBatchOtherSectOnly(e.target.checked)}
                        className="accent-[#367a62]"
                      />
                      仅拆非本门派/甲系
                    </label>
                  </div>
                  <div className="text-[11px] text-[#5c4934] tabular-nums">
                    {batchPreview.count > 0 ? (
                      <>
                        符合条件 <span className="font-bold text-[#9e2b1f]">{batchPreview.count}</span> 件 · 预计可得：
                        <span className="font-semibold text-[#1c5e46]">{yieldParts.join('、')}</span>
                      </>
                    ) : (
                      '背包中暂无符合条件的可拆解装备'
                    )}
                    <span className="ml-2 text-[#735f48]">
                      （已锁定、+1以上强化及史诗/绝世装备自动跳过）
                    </span>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {confirmBatchSalvage && batchPreview.count > 0 ? (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          zoneClient.sendBatchSalvage(batchMaxRarity, batchOtherSectOnly);
                          setConfirmBatchSalvage(false);
                        }}
                        className="inksnow-btn-vermilion rounded-xl px-4 py-2 text-xs font-bold"
                      >
                        确认拆解 {batchPreview.count} 件
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmBatchSalvage(false)}
                        className="inksnow-paper-btn rounded-xl border border-[#9d815c] px-3 py-2 text-xs font-bold text-[#4a3b2a]"
                      >
                        取消
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={batchPreview.count === 0}
                      onClick={() => setConfirmBatchSalvage(true)}
                      className="inksnow-btn-gold rounded-xl px-4 py-2 text-xs font-bold disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      一键批量拆解{batchPreview.count > 0 ? ` (${batchPreview.count}件)` : ''}
                    </button>
                  )}
                </div>
              </div>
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
                        className="flex flex-wrap items-center gap-1.5 font-semibold"
                        style={{ color: PAPER_RARITY_COLORS[it.rarity] }}
                      >
                        <span>
                          {it.enhanceLevel > 0 ? `+${it.enhanceLevel} ` : ''}
                          {getItemDisplayName(tpl, self.faction)}
                        </span>
                        {tpl?.sectReq && (
                          <span
                            className={`text-[10px] font-medium ${
                              tpl.sectReq !== self.sect
                                ? 'text-[#e08b7e]'
                                : 'text-[#9ae3c8]'
                            }`}
                          >
                            [{SECT_LABELS[tpl.sectReq]}]
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[#b6aa96]">
                        可得：碎片×{yld.fragments}、洗练石×{yld.rerollStones}、碎银+
                        {yld.silver}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={Boolean(it.locked)}
                      onClick={() => zoneClient.sendSalvage(it.uid)}
                      className={`rounded-lg px-3 py-1.5 font-semibold ${
                        it.locked
                          ? 'cursor-not-allowed border border-[#b8842d]/45 bg-[#efe4cb] text-[#8a7048]'
                          : 'inksnow-btn-vermilion'
                      }`}
                    >
                      {it.locked ? '已锁定' : '拆解'}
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
          );
        })()}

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
                  <span style={{ color: PAPER_RARITY_COLORS[it.rarity] }}>
                    {getItemDisplayName(ITEM_TEMPLATES[it.itemId], self.faction)}
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5 text-[11px] text-[#b6aa96]">
                    {it.locked && (
                      <span className="rounded border border-[#b8842d]/60 bg-[#f5e3b8] px-1 font-semibold text-[#784e0e]">
                        已锁定
                      </span>
                    )}
                    <span>{it.affixes.length} 条词缀</span>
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
              {rerollTarget && (() => {
                const rerollCost = getRerollCost(
                  ITEM_TEMPLATES[rerollTarget.itemId]?.levelReq ?? 1,
                );
                return (
                  <div className="space-y-3">
                    <div className="font-serif-wuxia font-bold text-[#9de1f5]">
                      选定单条词缀重铸（其余词条自动永久锁定）：
                    </div>
                    <div className="text-[#dcd1bf] tabular-nums">
                      消耗：洗练石 ×{rerollCost.rerollStones}
                      <span
                        className={
                          rerollStones < rerollCost.rerollStones
                            ? 'ml-1 text-[#ff8f80]'
                            : 'ml-1 text-[#b6aa96]'
                        }
                      >
                        ({rerollStones})
                      </span>
                      {' · '}
                      碎银{' '}
                      <span className="font-bold text-[#f2cf82]">
                        {rerollCost.silver.toLocaleString()} 两
                      </span>
                      <span
                        className={
                          self.gold < rerollCost.silver
                            ? 'ml-1 text-[#ff8f80]'
                            : 'ml-1 text-[#b6aa96]'
                        }
                      >
                        ({self.gold.toLocaleString()})
                      </span>
                    </div>
                    {rerollTarget.affixes.map((ax, idx) => {
                      const canClick =
                        rerollTarget.lockedRerollIndex === null ||
                        rerollTarget.lockedRerollIndex === idx;
                      return (
                        <div
                          key={idx}
                          className="flex items-center justify-between rounded-lg border border-[rgba(107,82,52,0.28)] bg-[#faf3e2] p-3"
                        >
                          <span className="text-[#9ae3c8]">
                            词条 {idx + 1}：{ax.type} +{ax.value}
                          </span>
                          <button
                            type="button"
                            disabled={!canClick || Boolean(rerollTarget.locked)}
                            onClick={() =>
                              zoneClient.sendRerollAffix(rerollTarget.uid, idx)
                            }
                            className="inksnow-btn-azure rounded-lg px-3 py-1 font-semibold disabled:cursor-not-allowed disabled:opacity-35"
                          >
                            {rerollTarget.locked
                              ? '装备已锁定'
                              : canClick
                                ? '洗练此条'
                                : '已锁定'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
          </div>
        )}
      </div>
    </ModalFrame>

      {activeMaterialGuide && (() => {
        const guide = buildForgeMaterialSourceGuide(activeMaterialGuide, self.mapId);
        const ownedQty = activeMaterialGuide === 'refined_iron' ? refinedIron : coldCrystal;
        const iconUrl = getItemIconUrl(guide.itemId, self.faction);
        return (
          <div
            role="dialog"
            aria-label={`${guide.shortLabel}出处提示`}
            className="pointer-events-auto fixed inset-0 z-[70] flex items-center justify-center bg-black/35 p-4"
            onClick={() => setActiveMaterialGuide(null)}
          >
            <div
              className="inksnow-theme-paper inksnow-scroll-modal pointer-events-auto relative flex max-h-[min(560px,84vh)] w-full max-w-lg flex-col overflow-hidden rounded-xl border-2 border-[#7b5d38] bg-[#f7eedb] text-[#2b2016] shadow-[0_18px_44px_rgba(20,14,8,0.45)]"
              onClick={(e) => e.stopPropagation()}
              onWheel={(e) => e.stopPropagation()}
            >
              <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[rgba(107,82,52,0.28)] bg-[#eadbc0] px-4 py-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  {iconUrl && (
                    <img
                      src={iconUrl}
                      alt={guide.officialName}
                      className="h-9 w-9 shrink-0 rounded-lg border border-[rgba(107,82,52,0.35)] bg-[#fffaf0] p-0.5 object-contain"
                    />
                  )}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-serif-wuxia text-base font-bold text-[#241b12]">
                        {guide.shortLabel} · {guide.officialName}
                      </h3>
                      <span className="rounded-full border border-[#8a6a3f]/45 bg-[#fffaf0] px-2 py-0.5 text-[10.5px] font-bold text-[#5a4326] tabular-nums">
                        背包持有 {ownedQty}
                      </span>
                    </div>
                    {guide.usageSummary && (
                      <p className="mt-0.5 text-[11px] text-[#5c4934]">{guide.usageSummary}</p>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="关闭出处提示"
                  onClick={() => setActiveMaterialGuide(null)}
                  className="inksnow-close-seal h-7 w-7 shrink-0 rounded-full text-xs font-bold leading-none"
                >
                  ✕
                </button>
              </div>

              <div className="inksnow-scroll min-h-0 flex-1 space-y-3 overflow-y-auto p-4 text-xs">
                <section className="rounded-lg border border-[rgba(107,82,52,0.25)] bg-[#fffaf0] p-3">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <h4 className="font-serif-wuxia font-bold text-[#2b2016]">各地行商直购</h4>
                    <span className="rounded bg-[#f4e4bf] px-2 py-0.5 text-[10.5px] font-bold text-[#7c5211] tabular-nums">
                      单价 {guide.buyPrice.toLocaleString()} 两 / 颗
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {guide.merchants.map((m) => (
                      <div
                        key={m.npcId}
                        className={`flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 ${
                          m.isCurrentMap
                            ? 'border-[#367a62]/55 bg-[#e6f3ec]'
                            : 'border-[rgba(107,82,52,0.16)] bg-[#faf4e6]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 text-[11.5px] font-semibold text-[#2b2016]">
                            <span>{m.mapName}</span>
                            <span className="text-[#8a7558]">·</span>
                            <span>{m.npcName}</span>
                            <span className="text-[10.5px] font-normal text-[#665541]">
                              （{m.npcTitle}）
                            </span>
                            {m.isCurrentMap && (
                              <span className="rounded bg-[#2f7159] px-1.5 py-px text-[9.5px] font-bold text-[#fffaf0]">
                                当前地图
                              </span>
                            )}
                          </div>
                        </div>
                        {m.isCurrentMap && onMoveToWorld && (
                          <button
                            type="button"
                            onClick={() => {
                              onMoveToWorld(m.x, m.z);
                              setActiveMaterialGuide(null);
                              setActiveModal(null);
                            }}
                            className="inksnow-btn-jade shrink-0 rounded-md px-2.5 py-1 text-[10.5px] font-bold leading-none"
                          >
                            寻路前往
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </section>

                <section className="rounded-lg border border-[rgba(107,82,52,0.25)] bg-[#fffaf0] p-3">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <h4 className="font-serif-wuxia font-bold text-[#2b2016]">野外怪物与首领掉落</h4>
                    <span className="text-[10.5px] text-[#665541]">共覆盖 {guide.dropMaps.length} 个域</span>
                  </div>
                  <div className="space-y-1.5">
                    {guide.dropMaps.map((dm) => (
                      <div
                        key={dm.mapId}
                        className={`rounded-md border px-2.5 py-1.5 ${
                          dm.isCurrentMap
                            ? 'border-[#367a62]/55 bg-[#e6f3ec]'
                            : 'border-[rgba(107,82,52,0.16)] bg-[#faf4e6]'
                        }`}
                      >
                        <div className="mb-1 flex items-center gap-1.5 text-[11.5px] font-bold text-[#2b2016]">
                          <span>{dm.mapName}</span>
                          {dm.isCurrentMap && (
                            <span className="rounded bg-[#2f7159] px-1.5 py-px text-[9.5px] font-bold text-[#fffaf0]">
                              当前地图
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {dm.monsters.map((mon) => (
                            <span
                              key={mon.id}
                              className={`rounded border px-1.5 py-0.5 text-[10.5px] font-medium tabular-nums ${
                                mon.isBoss
                                  ? 'border-[#b84635]/45 bg-[#fce8e4] font-bold text-[#8e2418]'
                                  : 'border-[rgba(107,82,52,0.22)] bg-[#fffaf0] text-[#4a3b2a]'
                              }`}
                            >
                              {mon.name} Lv.{mon.level}
                            </span>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>

                <section className="rounded-lg border border-[rgba(107,82,52,0.25)] bg-[#fffaf0] p-3">
                  <h4 className="mb-1.5 font-serif-wuxia font-bold text-[#2b2016]">百炼拆解与任务奖励</h4>
                  <ul className="space-y-1 text-[11.5px] leading-relaxed text-[#4a3b2a]">
                    <li>· {guide.salvageRule}</li>
                    {guide.extraSources.map((src) => (
                      <li key={src}>· {src}</li>
                    ))}
                  </ul>
                </section>
              </div>
            </div>
          </div>
        );
      })()}
    </>
  );
}
