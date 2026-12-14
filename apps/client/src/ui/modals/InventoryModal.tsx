import { useState } from 'react';
import {
  BLADE_LEGENDARY_AFFIXES,
  FACTION_LABELS,
  GENDER_LABELS,
  ITEM_TEMPLATES,
  MAX_INVENTORY_SLOTS,
  RARITY_COLORS,
  RARITY_LABELS,
  SECT_CONFIGS,
  getEnhanceVfxSpec,
  type EquipmentSlot,
  type ItemInstance,
} from '@inksnow/shared';
import { zoneClient } from '../../net/colyseusClient.js';
import { useHudStore } from '../../state/hudStore.js';
import { ModalFrame, SealStamp } from '../components/WuxiaChrome.js';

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

  const weaponEnhance = self.equipped.weapon?.enhanceLevel ?? 0;
  const armorEnhance = Math.max(
    self.equipped.armor?.enhanceLevel ?? 0,
    self.equipped.gloves?.enhanceLevel ?? 0,
    self.equipped.boots?.enhanceLevel ?? 0,
    self.equipped.accessory?.enhanceLevel ?? 0,
  );
  const weaponGlowSpec = getEnhanceVfxSpec(weaponEnhance, self.faction);

  return (
    <ModalFrame
      title="侠客行囊与神兵装备"
      subtitle={
        <>
          包裹 {self.inventory.length} / {MAX_INVENTORY_SLOTS} · 碎银{' '}
          <span className="font-semibold text-[#f2cf82]">
            {self.gold.toLocaleString()} 两
          </span>
        </>
      }
      sealText="行囊"
      sealTone="gold"
      closeLabel="关闭 (B)"
      maxWidthClass="max-w-2xl"
      placement="right-dock"
      onClose={() => setActiveModal(null)}
      headerActions={
        <button
          type="button"
          onClick={() => setActiveModal('forge')}
          className="inksnow-btn-gold rounded-lg px-3 py-1.5 text-xs font-bold"
        >
          前往百炼坊淬锋
        </button>
      }
    >
      <div className="inksnow-scroll flex-1 space-y-4 overflow-y-auto p-5">
        {/* 实时 3D 试衣外观摘要栏（左侧主镜头已拉近，右键可旋转观赏） */}
        <div className="inksnow-lacquer-subcard flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3 text-xs">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 font-semibold text-[#f6dfad]">
              <span>{GENDER_LABELS[self.gender ?? 'male']}</span>
              <span className="text-[#8a7d68]">·</span>
              <span>
                {self.jobTier}转{' '}
                {self.faction === 'none'
                  ? '初入江湖常服'
                  : `${FACTION_LABELS[self.faction]}战袍`}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#b6aa96]">
              <span>
                兵器流光：
                <strong className="text-[#9de1f5]">
                  {weaponEnhance > 0 ? `+${weaponEnhance} ${weaponGlowSpec.label}` : '未淬锋'}
                </strong>
              </span>
              <span>
                防具护体：
                <strong className={armorEnhance >= 7 ? 'text-[#9ae3c8]' : 'text-[#948977]'}>
                  {armorEnhance >= 7 ? `+${armorEnhance} 已激活` : '防具 +7 激活'}
                </strong>
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => zoneClient.sendSetHideCloak(!self.hideCloak)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              self.hideCloak
                ? 'inksnow-btn-ink text-[#d6cbb7]'
                : 'inksnow-btn-azure'
            }`}
          >
            {self.hideCloak ? '披风已隐藏 · 点击显示' : '披风显示中 · 点击隐藏'}
          </button>
        </div>

        <div className="grid gap-5 md:grid-cols-12">
          {/* 左侧 6 槽装备栏与选中详情 */}
          <div className="space-y-3.5 md:col-span-5">
            <div className="font-serif-wuxia text-xs font-bold text-[#f2cf82]">已穿戴六槽</div>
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
                        ? 'border-[#f2cf82] bg-[#d9a74a]/15 shadow-[0_0_12px_rgba(217,167,74,0.2)]'
                        : 'inksnow-lacquer-subcard hover:border-[rgba(242,207,130,0.45)]'
                    }`}
                  >
                    <div className="text-[11px] text-[#b6aa96]">{displayLabel}</div>
                    {eq && tpl ? (
                      <div
                        className="mt-1 truncate text-xs font-semibold"
                        style={{ color: RARITY_COLORS[eq.rarity] }}
                      >
                        {eq.enhanceLevel > 0 ? `+${eq.enhanceLevel} ` : ''}
                        {tpl.name}
                      </div>
                    ) : (
                      <div className="mt-1 text-xs text-[#6f675a]">未装备</div>
                    )}
                  </button>
                );
              })}
            </div>

          {selectedItem && selectedTpl && (
            <div className="inksnow-lacquer-subcard rounded-xl p-4 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span
                  className="font-serif-wuxia text-sm font-bold"
                  style={{ color: RARITY_COLORS[selectedItem.rarity] }}
                >
                  {selectedItem.enhanceLevel > 0
                    ? `+${selectedItem.enhanceLevel} `
                    : ''}
                  {selectedTpl.name}
                </span>
                <SealStamp
                  text={RARITY_LABELS[selectedItem.rarity]}
                  tone="gold"
                  size="sm"
                />
              </div>

              <p className="mt-1.5 leading-relaxed text-[#b6aa96]">
                {selectedTpl.description}
              </p>

              <div className="mt-2.5 space-y-0.5 text-[#f4ede0]">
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
                  <div className="text-[#b6aa96]">需求等级：Lv.{selectedTpl.levelReq}</div>
                )}
              </div>

              {selectedItem.affixes.length > 0 && (
                <div className="mt-2.5 border-t border-[rgba(216,178,108,0.16)] pt-2">
                  <div className="mb-1 text-[11px] font-semibold text-[#9de1f5]">
                    附加词条：
                  </div>
                  {selectedItem.affixes.map((ax, i) => (
                    <div key={i} className="text-[#9ae3c8]">
                      · {AFFIX_NAMES[ax.type] ?? ax.type} +{ax.value}
                    </div>
                  ))}
                </div>
              )}

              {selectedItem.legendaryAffixId && (
                <div className="mt-2.5 rounded-lg border border-[#d9a74a]/45 bg-[#d9a74a]/12 p-2.5 text-[#f6dfad]">
                  <div className="font-semibold">
                    绝世专属 ·{' '}
                    {BLADE_LEGENDARY_AFFIXES[selectedItem.legendaryAffixId]?.name}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#e5d5b3]">
                    {BLADE_LEGENDARY_AFFIXES[selectedItem.legendaryAffixId]?.description}
                  </div>
                </div>
              )}

              {!isEquipped &&
                selectedTpl.category !== 'consumable' &&
                selectedTpl.category !== 'material' &&
                selectedTpl.category !== 'quest' &&
                self.equipped[selectedTpl.category as EquipmentSlot] &&
                (() => {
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
                          ? 'bg-[#215e49]/50 text-[#9ae3c8]'
                          : val < 0
                            ? 'bg-[#6b2019]/55 text-[#ffb4a9]'
                            : 'bg-[#1a2227] text-[#948977]'
                      }`}
                    >
                      {label} {val > 0 ? `+${val}` : val}
                    </span>
                  );
                  return (
                    <div className="mt-2.5 rounded-lg border border-[#5ec2dc]/35 bg-[#16313d]/45 p-2.5 text-[11px]">
                      <div className="text-[#bce7f5]">
                        对比已穿戴：{curEq.enhanceLevel > 0 ? `+${curEq.enhanceLevel} ` : ''}
                        {curTpl?.name ?? curEq.itemId}
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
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

              <div className="mt-3.5 flex flex-wrap gap-2">
                {isEquipped ? (
                  <button
                    type="button"
                    onClick={() =>
                      selectedItem.equippedSlot &&
                      zoneClient.sendUnequipSlot(selectedItem.equippedSlot)
                    }
                    className="inksnow-btn-ink rounded-lg px-3 py-1.5 font-semibold"
                  >
                    卸下至背包
                  </button>
                ) : (
                  <>
                    {selectedTpl.category === 'consumable' && (
                      <button
                        type="button"
                        onClick={() => zoneClient.sendUseItem(selectedItem.itemId)}
                        className="inksnow-btn-jade rounded-lg px-3.5 py-1.5 font-semibold"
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
                          className="inksnow-btn-azure rounded-lg px-3.5 py-1.5 font-semibold"
                        >
                          穿戴
                        </button>
                      )}
                    {selectedTpl.sellPrice > 0 && (
                      <button
                        type="button"
                        onClick={() => zoneClient.sendSellItem(selectedItem.uid, 1)}
                        className="inksnow-btn-ink rounded-lg border-[#e05a47]/45 px-3 py-1.5 text-[#ffb4a9] hover:border-[#e05a47]"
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

        {/* 右侧 60 格随身包裹 */}
        <div className="md:col-span-7">
          <div className="font-serif-wuxia mb-2.5 text-xs font-bold text-[#f2cf82]">
            随身包裹
          </div>
          {self.inventory.length === 0 ? (
            <div className="inksnow-lacquer-subcard rounded-xl border-dashed p-10 text-center text-sm text-[#948977]">
              包裹空空如也，去青墨镇外历练打宝或拜会聚宝斋掌柜吧。
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {self.inventory.map((item) => {
                const tpl = ITEM_TEMPLATES[item.itemId];
                const active = selectedItem?.uid === item.uid;
                return (
                  <button
                    key={item.uid}
                    type="button"
                    onClick={() => setSelectedUid(item.uid)}
                    className={`flex flex-col justify-between rounded-xl border p-2.5 text-left transition ${
                      active
                        ? 'border-[#f2cf82] bg-[#d9a74a]/16 shadow-[0_0_12px_rgba(217,167,74,0.22)]'
                        : 'inksnow-lacquer-subcard hover:border-[rgba(242,207,130,0.45)]'
                    }`}
                  >
                    <div
                      className="truncate text-xs font-semibold"
                      style={{ color: RARITY_COLORS[item.rarity] }}
                    >
                      {item.enhanceLevel > 0 ? `+${item.enhanceLevel} ` : ''}
                      {tpl?.name ?? item.itemId}
                    </div>
                    <div className="mt-1.5 flex items-center justify-between text-[10px] text-[#b6aa96]">
                      <span>{RARITY_LABELS[item.rarity]}</span>
                      {item.quantity > 1 && (
                        <span className="font-semibold text-[#f2cf82]">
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
    </ModalFrame>
  );
}
