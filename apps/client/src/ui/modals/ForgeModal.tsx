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
    <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm">
      <div className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-amber-500/40 bg-slate-900/95 text-slate-100 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div>
            <h2 className="text-lg font-bold text-amber-300">
              百炼坊 · 神兵淬锋（永不碎装 · 0 碎银无损继承）
            </h2>
            <p className="text-xs text-slate-400">
              碎银 {self.gold.toLocaleString()} · 强化石 {countMat('enhance_stone')} · 精铁{' '}
              {countMat('refined_iron')} · 玄冰晶 {countMat('cold_crystal')} · 洗练石{' '}
              {countMat('reroll_stone')}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActiveModal(null)}
            className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
          >
            关闭
          </button>
        </div>

        <div className="flex gap-2 border-b border-slate-800 bg-slate-950/50 px-5 py-2 text-xs">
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
                tab === key
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-5 text-xs">
          {tab === 'enhance' && (
            <div className="grid gap-4 md:grid-cols-12">
              <div className="space-y-2 md:col-span-5">
                <div className="font-semibold text-slate-300">选择可强化装备</div>
                <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
                  {allEquip.map((it) => {
                    const tpl = ITEM_TEMPLATES[it.itemId];
                    const active = targetItem?.uid === it.uid;
                    return (
                      <button
                        key={it.uid}
                        type="button"
                        onClick={() => setSelectedUid(it.uid)}
                        className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left ${
                          active
                            ? 'border-amber-400 bg-amber-500/15'
                            : 'border-slate-800 bg-slate-950/60 hover:border-slate-600'
                        }`}
                      >
                        <span style={{ color: RARITY_COLORS[it.rarity] }}>
                          {it.enhanceLevel > 0 ? `+${it.enhanceLevel} ` : ''}
                          {tpl?.name}
                        </span>
                        <span className="text-[10px] text-slate-400">
                          {it.equippedSlot ? '已穿戴' : '背包'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 md:col-span-7">
                {targetItem && targetTpl ? (
                  nextStep ? (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <span
                          className="text-base font-bold"
                          style={{ color: RARITY_COLORS[targetItem.rarity] }}
                        >
                          +{targetItem.enhanceLevel} → +{nextStep.targetLevel}{' '}
                          {targetTpl.name}
                        </span>
                        <span className="rounded bg-amber-500/20 px-2 py-0.5 text-amber-200">
                          {nextStep.tier}
                        </span>
                      </div>

                      <div>
                        <div className="mb-1 flex justify-between text-slate-300">
                          <span>神兵祝福值（满 {MAX_BLESSING} 必成）</span>
                          <span>
                            {targetItem.blessing} / {MAX_BLESSING}
                          </span>
                        </div>
                        <div className="h-2.5 overflow-hidden rounded-full bg-slate-800">
                          <div
                            className="h-full bg-amber-400 transition-all"
                            style={{
                              width: `${Math.min(100, (targetItem.blessing / MAX_BLESSING) * 100)}%`,
                            }}
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 rounded-lg bg-slate-900/90 p-3 text-slate-200">
                        <div>基础成功率：{Math.round(nextStep.baseChance * 100)}%</div>
                        <div>消耗碎银：{nextStep.silverCost} 两</div>
                        <div>强化石 ×{nextStep.stones}</div>
                        <div>
                          精铁 ×{nextStep.refinedIron} · 玄冰晶 ×{nextStep.coldCrystal}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-4">
                        <label className="flex items-center gap-1.5 text-slate-200">
                          <input
                            type="checkbox"
                            checked={useProtectCharm}
                            onChange={(e) => setUseProtectCharm(e.target.checked)}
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
                          className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1"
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
                          className={`rounded-lg px-3 py-2 ${
                            lastEnhanceResult.success
                              ? 'bg-emerald-950/60 text-emerald-200'
                              : 'bg-rose-950/60 text-rose-200'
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
                        className="w-full rounded-xl bg-amber-500 py-2.5 font-bold text-slate-950 hover:bg-amber-400"
                      >
                        开始淬锋强化（永不碎装）
                      </button>
                    </div>
                  ) : (
                    <div className="py-10 text-center text-amber-300">
                      该神兵已达最高 +{MAX_ENHANCE_LEVEL} 满淬境界！
                    </div>
                  )
                ) : (
                  <div className="py-10 text-center text-slate-500">
                    暂无可淬锋装备
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'inherit' && (
            <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-950/70 p-4">
              <div className="text-sm font-bold text-emerald-300">
                全阶段同部位无损继承（永远 0 碎银 · 100% 转移等级与祝福）
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <label className="mb-1 block text-slate-300">
                    源装备（提供强化等级）
                  </label>
                  <select
                    value={inheritSrcUid}
                    onChange={(e) => setInheritSrcUid(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 p-2"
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
                  <label className="mb-1 block text-slate-300">
                    目标新装备（同部位接收）
                  </label>
                  <select
                    value={inheritDstUid}
                    onChange={(e) => setInheritDstUid(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 p-2"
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
                className="rounded-xl bg-emerald-600 px-6 py-2 font-bold text-white hover:bg-emerald-500 disabled:opacity-40"
              >
                0 碎银立即无损继承
              </button>
            </div>
          )}

          {tab === 'salvage' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/70 p-4">
                <div>
                  <div className="font-semibold text-sky-300">
                    当前强化石碎片：{fragments} 颗
                  </div>
                  <div className="text-slate-400">
                    每 {FRAGMENTS_PER_STONE} 颗强化石碎片可合成 1 颗完整「强化石」
                  </div>
                </div>
                <button
                  type="button"
                  disabled={fragments < FRAGMENTS_PER_STONE}
                  onClick={() => zoneClient.sendCraftStone()}
                  className="rounded-xl bg-sky-600 px-4 py-2 font-semibold text-white hover:bg-sky-500 disabled:opacity-40"
                >
                  合成强化石 ({FRAGMENTS_PER_STONE}→1)
                </button>
              </div>

              <div className="grid gap-2 sm:grid-cols-2">
                {bagSalvageables.map((it) => {
                  const tpl = ITEM_TEMPLATES[it.itemId];
                  const yld = computeSalvageYield(it);
                  return (
                    <div
                      key={it.uid}
                      className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/70 p-3"
                    >
                      <div>
                        <div
                          className="font-semibold"
                          style={{ color: RARITY_COLORS[it.rarity] }}
                        >
                          {it.enhanceLevel > 0 ? `+${it.enhanceLevel} ` : ''}
                          {tpl?.name}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          可得：碎片×{yld.fragments}、洗练石×{yld.rerollStones}、碎银+
                          {yld.silver}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => zoneClient.sendSalvage(it.uid)}
                        className="rounded-lg bg-rose-600/80 px-3 py-1.5 font-semibold text-white hover:bg-rose-500"
                      >
                        拆解
                      </button>
                    </div>
                  );
                })}
                {bagSalvageables.length === 0 && (
                  <div className="col-span-2 py-8 text-center text-slate-500">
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
                    className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left ${
                      rerollTarget?.uid === it.uid
                        ? 'border-sky-400 bg-sky-500/15'
                        : 'border-slate-800 bg-slate-950/70'
                    }`}
                  >
                    <span style={{ color: RARITY_COLORS[it.rarity] }}>
                      {ITEM_TEMPLATES[it.itemId]?.name}
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {it.affixes.length} 条词缀
                    </span>
                  </button>
                ))}
                {rerollCandidates.length === 0 && (
                  <div className="py-8 text-center text-slate-500">
                    暂无带随机词条的精良以上装备
                  </div>
                )}
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 md:col-span-7">
                {rerollTarget && (
                  <div className="space-y-3">
                    <div className="font-semibold text-sky-300">
                      选定单条词缀重铸（其余词条自动永久锁定）：
                    </div>
                    <div className="text-slate-400">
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
                          className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900 p-2.5"
                        >
                          <span className="text-emerald-300">
                            词条 {idx + 1}：{ax.type} +{ax.value}
                          </span>
                          <button
                            type="button"
                            disabled={!canClick}
                            onClick={() =>
                              zoneClient.sendRerollAffix(rerollTarget.uid, idx)
                            }
                            className="rounded-lg bg-sky-600 px-3 py-1 font-semibold text-white hover:bg-sky-500 disabled:opacity-35"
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
      </div>
    </div>
  );
}
