import { useState } from 'react';
import {
  BLADE_LEGENDARY_AFFIXES,
  ITEM_TEMPLATES,
  MAX_INVENTORY_SLOTS,
  RARITY_COLORS,
  RARITY_LABELS,
  SECT_CONFIGS,
  type EquipmentSlot,
  type ItemInstance,
} from '@inksnow/shared';
import { zoneClient } from '../../net/colyseusClient.js';
import { useHudStore } from '../../state/hudStore.js';

const SLOT_LABELS: Array<{ slot: EquipmentSlot; label: string }> = [
  { slot: 'weapon', label: '主手重刀' },
  { slot: 'armor', label: '江湖战袍' },
  { slot: 'gloves', label: '护腕臂铠' },
  { slot: 'boots', label: '疾风战靴' },
  { slot: 'accessory', label: '护心玉佩' },
  { slot: 'cloak', label: '侠客披风' },
];

const AFFIX_NAMES: Record<string, string> = {
  atk: '攻击',
  crit_rate: '暴击率%',
  crit_dmg: '暴伤%',
  hit: '命中',
  hp: '气血',
  def: '防御',
  dodge: '闪避',
  move_speed: '移速%',
  drop_bonus: '爆率%',
};

export function InventoryModal() {
  const { self, setActiveModal } = useHudStore();
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  if (!self) return null;

  const equippedList = Object.values(self.equipped).filter(
    (x): x is ItemInstance => Boolean(x),
  );
  const selectedItem =
    equippedList.find((x) => x.uid === selectedUid) ??
    self.inventory.find((x) => x.uid === selectedUid) ??
    equippedList[0] ??
    self.inventory[0] ??
    null;

  const selectedTpl = selectedItem ? ITEM_TEMPLATES[selectedItem.itemId] : null;
  const isEquipped = Boolean(selectedItem?.equippedSlot);

  return (
    <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm">
      <div className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-900/95 text-slate-100 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div>
            <h2 className="text-lg font-bold text-amber-200">侠客行囊与神兵装备</h2>
            <p className="text-xs text-slate-400">
              背包 {self.inventory.length} / {MAX_INVENTORY_SLOTS} · 碎银{' '}
              <span className="font-semibold text-amber-300">
                {self.gold.toLocaleString()} 两
              </span>
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveModal('forge')}
              className="rounded-lg bg-amber-500/20 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/30"
            >
              前往百炼坊淬锋
            </button>
            <button
              type="button"
              onClick={() => setActiveModal(null)}
              className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
            >
              关闭 (B)
            </button>
          </div>
        </div>

        <div className="grid flex-1 gap-4 overflow-y-auto p-5 md:grid-cols-12">
          {/* 左侧 6 槽装备栏 */}
          <div className="space-y-3 md:col-span-4">
            <div className="text-xs font-semibold text-slate-300">已穿戴六槽</div>
            <div className="grid grid-cols-2 gap-2">
              {SLOT_LABELS.map(({ slot, label }) => {
                const displayLabel =
                  slot === 'weapon'
                    ? `主手${SECT_CONFIGS[self.sect]?.weaponLabel ?? '兵器'}`
                    : label;
                const eq = self.equipped[slot];
                const tpl = eq ? ITEM_TEMPLATES[eq.itemId] : null;
                const active = eq && selectedItem?.uid === eq.uid;
                return (
                  <button
                    key={slot}
                    type="button"
                    onClick={() => eq && setSelectedUid(eq.uid)}
                    className={`rounded-xl border p-2.5 text-left transition ${
                      active
                        ? 'border-amber-400 bg-amber-500/10'
                        : 'border-slate-700/80 bg-slate-950/70 hover:border-slate-500'
                    }`}
                  >
                    <div className="text-[11px] text-slate-400">{displayLabel}</div>
                    {eq && tpl ? (
                      <div
                        className="mt-1 truncate text-xs font-semibold"
                        style={{ color: RARITY_COLORS[eq.rarity] }}
                      >
                        {eq.enhanceLevel > 0 ? `+${eq.enhanceLevel} ` : ''}
                        {tpl.name}
                      </div>
                    ) : (
                      <div className="mt-1 text-xs text-slate-600">未装备</div>
                    )}
                  </button>
                );
              })}
            </div>

            {/* 选中详情 */}
            {selectedItem && selectedTpl && (
              <div className="rounded-xl border border-slate-700 bg-slate-950/80 p-3.5 text-xs">
                <div className="flex items-center justify-between">
                  <span
                    className="text-sm font-bold"
                    style={{ color: RARITY_COLORS[selectedItem.rarity] }}
                  >
                    {selectedItem.enhanceLevel > 0
                      ? `+${selectedItem.enhanceLevel} `
                      : ''}
                    {selectedTpl.name}
                  </span>
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
                    {RARITY_LABELS[selectedItem.rarity]}
                  </span>
                </div>
                <p className="mt-1 text-slate-400">{selectedTpl.description}</p>
                <div className="mt-2 space-y-0.5 text-slate-200">
                  {selectedTpl.atkMin !== undefined && (
                    <div>
                      基础攻击：{selectedTpl.atkMin}–{selectedTpl.atkMax}
                    </div>
                  )}
                  {selectedTpl.def !== undefined && <div>基础防御：+{selectedTpl.def}</div>}
                  {selectedTpl.hpBonus !== undefined && (
                    <div>气血上限：+{selectedTpl.hpBonus}</div>
                  )}
                  {selectedTpl.levelReq > 1 && (
                    <div className="text-slate-400">需求等级：Lv.{selectedTpl.levelReq}</div>
                  )}
                </div>

                {selectedItem.affixes.length > 0 && (
                  <div className="mt-2 border-t border-slate-800 pt-2">
                    <div className="mb-1 text-[11px] text-sky-300">附加词条：</div>
                    {selectedItem.affixes.map((ax, i) => (
                      <div key={i} className="text-emerald-300">
                        · {AFFIX_NAMES[ax.type] ?? ax.type} +{ax.value}
                      </div>
                    ))}
                  </div>
                )}

            {selectedItem.legendaryAffixId && (
              <div className="mt-2 rounded-lg border border-orange-500/40 bg-orange-950/40 p-2 text-orange-200">
                <div className="font-semibold">
                  绝世专属 ·{' '}
                  {BLADE_LEGENDARY_AFFIXES[selectedItem.legendaryAffixId]?.name}
                </div>
                <div className="mt-0.5 text-[11px]">
                  {BLADE_LEGENDARY_AFFIXES[selectedItem.legendaryAffixId]?.description}
                </div>
              </div>
            )}

            {!isEquipped &&
              selectedTpl.category !== 'consumable' &&
              selectedTpl.category !== 'material' &&
              selectedTpl.category !== 'quest' &&
              self.equipped[selectedTpl.category as EquipmentSlot] && (() => {
                const curEq = self.equipped[selectedTpl.category as EquipmentSlot]!;
                const curTpl = ITEM_TEMPLATES[curEq.itemId];
                const newAtkAvg =
                  ((selectedTpl.atkMin ?? 0) + (selectedTpl.atkMax ?? 0)) / 2;
                const curAtkAvg =
                  ((curTpl?.atkMin ?? 0) + (curTpl?.atkMax ?? 0)) / 2;
                const dAtk = Math.round(newAtkAvg - curAtkAvg);
                const dDef = (selectedTpl.def ?? 0) - (curTpl?.def ?? 0);
                const dHp = (selectedTpl.hpBonus ?? 0) - (curTpl?.hpBonus ?? 0);
                const fmtDelta = (val: number, label: string) => (
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                      val > 0
                        ? 'bg-emerald-950/70 text-emerald-300'
                        : val < 0
                          ? 'bg-rose-950/70 text-rose-300'
                          : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {label} {val > 0 ? `+${val}` : val}
                  </span>
                );
                return (
                  <div className="mt-2 rounded-lg border border-sky-500/35 bg-sky-950/30 p-2 text-[11px]">
                    <div className="text-sky-200">
                      对比已穿戴：{curEq.enhanceLevel > 0 ? `+${curEq.enhanceLevel} ` : ''}
                      {curTpl?.name ?? curEq.itemId}
                    </div>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {(newAtkAvg !== 0 || curAtkAvg !== 0) && fmtDelta(dAtk, '均攻')}
                      {((selectedTpl.def ?? 0) !== 0 || (curTpl?.def ?? 0) !== 0) &&
                        fmtDelta(dDef, '防御')}
                      {((selectedTpl.hpBonus ?? 0) !== 0 ||
                        (curTpl?.hpBonus ?? 0) !== 0) &&
                        fmtDelta(dHp, '气血')}
                      {fmtDelta(
                        selectedItem.affixes.length - curEq.affixes.length,
                        '词条',
                      )}
                    </div>
                  </div>
                );
              })()}

                <div className="mt-3 flex flex-wrap gap-2">
                  {isEquipped ? (
                    <button
                      type="button"
                      onClick={() =>
                        selectedItem.equippedSlot &&
                        zoneClient.sendUnequipSlot(selectedItem.equippedSlot)
                      }
                      className="rounded-lg bg-slate-700 px-3 py-1.5 font-semibold hover:bg-slate-600"
                    >
                      卸下至背包
                    </button>
                  ) : (
                    <>
                      {selectedTpl.category === 'consumable' && (
                        <button
                          type="button"
                          onClick={() => zoneClient.sendUseItem(selectedItem.itemId)}
                          className="rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-500"
                        >
                          使用
                        </button>
                      )}
                      {selectedTpl.category !== 'consumable' &&
                        selectedTpl.category !== 'material' &&
                        selectedTpl.category !== 'quest' && (
                          <button
                            type="button"
                            onClick={() => zoneClient.sendEquipItem(selectedItem.uid)}
                            className="rounded-lg bg-sky-600 px-3 py-1.5 font-semibold text-white hover:bg-sky-500"
                          >
                            穿戴
                          </button>
                        )}
                      {selectedTpl.sellPrice > 0 && (
                        <button
                          type="button"
                          onClick={() => zoneClient.sendSellItem(selectedItem.uid, 1)}
                          className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-1.5 text-rose-200 hover:bg-rose-900/60"
                        >
                          卖店 (+{selectedTpl.sellPrice}两)
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* 右侧 60 格背包 */}
          <div className="md:col-span-8">
            <div className="mb-2 text-xs font-semibold text-slate-300">随身包裹</div>
            {self.inventory.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-700 p-8 text-center text-sm text-slate-500">
                包裹空空如也，去青墨镇外历练打宝或拜会聚宝斋掌柜吧。
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5">
                {self.inventory.map((item) => {
                  const tpl = ITEM_TEMPLATES[item.itemId];
                  const active = selectedItem?.uid === item.uid;
                  return (
                    <button
                      key={item.uid}
                      type="button"
                      onClick={() => setSelectedUid(item.uid)}
                      className={`flex flex-col justify-between rounded-xl border p-2 text-left transition ${
                        active
                          ? 'border-amber-400 bg-amber-500/15'
                          : 'border-slate-800 bg-slate-950/70 hover:border-slate-600'
                      }`}
                    >
                      <div
                        className="truncate text-xs font-semibold"
                        style={{ color: RARITY_COLORS[item.rarity] }}
                      >
                        {item.enhanceLevel > 0 ? `+${item.enhanceLevel} ` : ''}
                        {tpl?.name ?? item.itemId}
                      </div>
                      <div className="mt-1 flex items-center justify-between text-[10px] text-slate-400">
                        <span>{RARITY_LABELS[item.rarity]}</span>
                        {item.quantity > 1 && (
                          <span className="font-semibold text-amber-200">
                            ×{item.quantity}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
