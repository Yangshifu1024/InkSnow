import { useEffect, useState } from 'react';
import {
  BLADE_LEGENDARY_AFFIXES,
  ITEM_TEMPLATES,
  RARITY_LABELS,
  STALL_MAX_PRICE,
  STALL_MAX_SLOTS,
  STALL_MIN_PRICE,
  STALL_TAX_RATE,
  STALL_TITLE_MAX_LEN,
  SECT_LABELS,
  getItemDisplayName,
  isInsideSafeZone,
  type ItemInstance,
  type StallSlotDTO,
} from '@inksnow/shared';
import { zoneClient } from '../../net/colyseusClient.js';
import { useHudStore } from '../../state/hudStore.js';
import { ModalFrame } from '../components/WuxiaChrome.js';
import { PAPER_RARITY_COLORS } from '../rarityColors.js';

export function StallModal() {
  const { self, inspectedStall, stallList, setActiveModal } = useHudStore();
  const [tab, setTab] = useState<'mine' | 'street'>(() =>
    inspectedStall && self && inspectedStall.ownerCharacterId !== self.id ? 'street' : 'mine',
  );
  const [titleInput, setTitleInput] = useState(
    () => self?.stall?.title ?? `${self?.name ?? '侠客'}的江湖小摊`,
  );
  const [selectedBagUid, setSelectedBagUid] = useState<string>('');
  const [priceInput, setPriceInput] = useState<string>('100');
  const [qtyInput, setQtyInput] = useState<string>('1');

  useEffect(() => {
    zoneClient.sendStallList();
  }, []);

  useEffect(() => {
    if (inspectedStall && self && inspectedStall.ownerCharacterId !== self.id) {
      setTab('street');
    }
  }, [inspectedStall, self]);

  useEffect(() => {
    if (self?.stall?.title) {
      setTitleInput(self.stall.title);
    }
  }, [self?.stall?.title]);

  if (!self) return null;

  const inStarterSafeZone =
    self.mapId === 'starter_village' &&
    isInsideSafeZone('starter_village', self.x, self.z);

  const listableItems = self.inventory.filter((it) => {
    const tpl = ITEM_TEMPLATES[it.itemId];
    return tpl && tpl.category !== 'quest';
  });

  const activeBagItem: ItemInstance | null =
    listableItems.find((x) => x.uid === selectedBagUid) ?? listableItems[0] ?? null;
  const activeBagTpl = activeBagItem ? ITEM_TEMPLATES[activeBagItem.itemId] : null;
  const parsedPrice = Math.max(
    STALL_MIN_PRICE,
    Math.min(STALL_MAX_PRICE, Math.floor(Number(priceInput) || 0)),
  );
  const previewTax = Math.floor(parsedPrice * STALL_TAX_RATE);
  const previewNet = Math.max(0, parsedPrice - previewTax);

  const otherStalls = stallList.filter((s) => s.ownerCharacterId !== self.id);

  function handleSelectBagItem(item: ItemInstance) {
    setSelectedBagUid(item.uid);
    const tpl = ITEM_TEMPLATES[item.itemId];
    setQtyInput(String(item.quantity));
    const suggested = Math.max(10, (tpl?.sellPrice ?? 25) * 3);
    setPriceInput(String(suggested));
  }

  function renderItemDetails(slot: StallSlotDTO) {
    const tpl = ITEM_TEMPLATES[slot.item.itemId];
    return (
      <div className="space-y-1 text-[11px] text-[#dcd1bf]">
        {tpl?.atkMin !== undefined && (
          <div>
            攻击：{tpl.atkMin}–{tpl.atkMax}
          </div>
        )}
        {tpl?.def !== undefined && <div>防御：+{tpl.def}</div>}
        {tpl?.hpBonus !== undefined && <div>气血：+{tpl.hpBonus}</div>}
        {slot.item.affixes.length > 0 && (
          <div className="text-[#9ae3c8]">
            词条：{slot.item.affixes.map((a) => `${a.type}+${a.value}`).join(' / ')}
          </div>
        )}
        {slot.item.legendaryAffixId && (
          <div className="text-[#f2cf82]">
            绝世：{BLADE_LEGENDARY_AFFIXES[slot.item.legendaryAffixId]?.name}
          </div>
        )}
      </div>
    );
  }

  return (
    <ModalFrame
      title="青墨镇自由摆摊交易街"
      subtitle={
        <>
          12 格个人货架 · 成交扣除 3% 交易税 · 全程 SQLite 事务防双花 · 碎银{' '}
          <span className="font-semibold text-[#f2cf82]">
            {self.gold.toLocaleString()} 两
          </span>
        </>
      }
      sealText="市集"
      sealTone="gold"
      onClose={() => setActiveModal(null)}
    >
      <div className="flex gap-2 border-b border-[rgba(107,82,52,0.22)] bg-[#eadbc0]/75 px-6 py-2.5 text-xs">
        <button
          type="button"
          onClick={() => setTab('mine')}
          className={`rounded-lg px-3.5 py-1.5 font-semibold transition ${
            tab === 'mine' ? 'inksnow-btn-gold' : 'inksnow-btn-ink text-[#b6aa96]'
          }`}
        >
          我的摊位 {self.stall ? `(${self.stall.slots.length}/12)` : ''}
        </button>
        <button
          type="button"
          onClick={() => {
            setTab('street');
            zoneClient.sendStallList();
          }}
          className={`rounded-lg px-3.5 py-1.5 font-semibold transition ${
            tab === 'street' ? 'inksnow-btn-azure' : 'inksnow-btn-ink text-[#b6aa96]'
          }`}
        >
          逛青墨集市 ({otherStalls.length})
        </button>
      </div>

      <div className="inksnow-scroll flex-1 overflow-y-auto p-5">
        {tab === 'mine' ? (
          <div className="grid gap-4 md:grid-cols-12">
            {/* 左侧：摊位招牌与 12 格货架 */}
            <div className="space-y-3 md:col-span-7">
              {!inStarterSafeZone && (
                <div className="rounded-xl border border-[#c84333]/50 bg-[#f9deda] px-3.5 py-2 text-xs font-medium text-[#942216]">
                  当前不在青墨镇安全区广场（110m 内），请回青墨镇广场后再开摊营业。
                </div>
              )}

              <div className="inksnow-lacquer-subcard flex flex-wrap items-center gap-2 rounded-xl p-3">
                <input
                  value={titleInput}
                  maxLength={STALL_TITLE_MAX_LEN}
                  onChange={(e) => setTitleInput(e.target.value)}
                  placeholder="输入摊位招牌..."
                  className="inksnow-input-ink flex-1 rounded-lg px-3 py-1.5 text-xs"
                />
                <button
                  type="button"
                  disabled={!inStarterSafeZone}
                  onClick={() => zoneClient.sendStallOpen(titleInput)}
                  className="inksnow-btn-gold rounded-lg px-3.5 py-1.5 text-xs font-bold disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {self.stall ? '更新招牌' : '开摊营业'}
                </button>
                {self.stall && (
                  <button
                    type="button"
                    onClick={() => zoneClient.sendStallClose()}
                    className="inksnow-btn-vermilion rounded-lg px-3 py-1.5 text-xs font-semibold"
                  >
                    收摊退货
                  </button>
                )}
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between text-xs text-[#dcd1bf]">
                  <span className="font-serif-wuxia font-bold text-[#f2cf82]">
                    货架陈列（{self.stall?.slots.length ?? 0} / {STALL_MAX_SLOTS}）
                  </span>
                  <span className="text-[11px] text-[#b6aa96]">
                    上架物品将暂存于摊位托管，收摊/离线自动退回背包
                  </span>
                </div>

                {!self.stall ? (
                  <div className="inksnow-lacquer-subcard rounded-xl border-dashed p-8 text-center text-xs text-[#948977]">
                    点击上方「开摊营业」即可在青墨镇支起摊位招牌，吸引往来侠客购买。
                  </div>
                ) : self.stall.slots.length === 0 ? (
                  <div className="inksnow-lacquer-subcard rounded-xl border-dashed p-8 text-center text-xs text-[#948977]">
                    摊位暂空，从右侧随身行囊中挑选物品标价上架吧。
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {self.stall.slots.map((slot) => {
                      const tpl = ITEM_TEMPLATES[slot.item.itemId];
                      return (
                        <div
                          key={slot.slotIndex}
                          className="inksnow-lacquer-subcard flex flex-col justify-between rounded-xl p-3 text-xs"
                        >
                          <div>
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className="truncate font-bold"
                                style={{ color: PAPER_RARITY_COLORS[slot.item.rarity] }}
                              >
                                {slot.item.enhanceLevel > 0
                                  ? `+${slot.item.enhanceLevel} `
                                  : ''}
                                {tpl?.name ?? slot.item.itemId}
                                {slot.item.quantity > 1 ? ` ×${slot.item.quantity}` : ''}
                              </span>
                              <span className="text-[10px] text-[#b6aa96]">
                                #{slot.slotIndex + 1}
                              </span>
                            </div>
                            <div className="mt-1">{renderItemDetails(slot)}</div>
                          </div>
                          <div className="mt-2.5 flex items-center justify-between border-t border-[rgba(216,178,108,0.16)] pt-2">
                            <span className="font-bold text-[#f2cf82]">
                              {slot.price.toLocaleString()} 两
                            </span>
                            <button
                              type="button"
                              onClick={() => zoneClient.sendStallRemoveItem(slot.slotIndex)}
                              className="inksnow-btn-ink rounded px-2.5 py-1 text-[11px]"
                            >
                              下架
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* 右侧：随身行囊快速上架 */}
            <div className="space-y-3 md:col-span-5">
              <div className="font-serif-wuxia text-xs font-bold text-[#f2cf82]">
                选择行囊物品上架
              </div>
              <div className="inksnow-scroll grid max-h-56 grid-cols-2 gap-1.5 overflow-y-auto pr-1">
                {listableItems.length === 0 ? (
                  <div className="inksnow-lacquer-subcard col-span-2 rounded-xl border-dashed p-4 text-center text-xs text-[#948977]">
                    背包内暂无可交易物品
                  </div>
                ) : (
                  listableItems.map((item) => {
                    const tpl = ITEM_TEMPLATES[item.itemId];
                    const active = activeBagItem?.uid === item.uid;
                    return (
                      <button
                        key={item.uid}
                        type="button"
                        onClick={() => handleSelectBagItem(item)}
                        className={`rounded-lg border p-2 text-left text-xs transition ${
                          active
                            ? 'border-[#f2cf82] bg-[#d9a74a]/16'
                            : 'inksnow-lacquer-subcard hover:border-[rgba(242,207,130,0.45)]'
                        }`}
                      >
                        <div
                          className="truncate font-semibold"
                          style={{ color: PAPER_RARITY_COLORS[item.rarity] }}
                        >
                          {item.enhanceLevel > 0 ? `+${item.enhanceLevel} ` : ''}
                          {tpl ? getItemDisplayName(tpl, self.faction) : item.itemId}
                        </div>
                        <div className="mt-0.5 flex justify-between gap-1 text-[10px] text-[#b6aa96]">
                          <span className="flex min-w-0 items-center gap-1">
                            <span>{RARITY_LABELS[item.rarity]}</span>
                            {item.locked && (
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
                                [{SECT_LABELS[tpl.sectReq]}]
                              </span>
                            )}
                          </span>
                          {item.quantity > 1 && <span>×{item.quantity}</span>}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>

              {activeBagItem && activeBagTpl && (
                <div className="inksnow-lacquer-subcard space-y-2.5 rounded-xl p-3.5 text-xs">
                  <div
                    className="font-bold"
                    style={{ color: PAPER_RARITY_COLORS[activeBagItem.rarity] }}
                  >
                    准备上架：{activeBagItem.enhanceLevel > 0 ? `+${activeBagItem.enhanceLevel} ` : ''}
                    {getItemDisplayName(activeBagTpl, self.faction)}
                  </div>
                  {activeBagTpl.stackable && activeBagItem.quantity > 1 && (
                    <label className="block text-[11px] text-[#dcd1bf]">
                      上架数量（持有 {activeBagItem.quantity}）：
                      <input
                        type="number"
                        min={1}
                        max={activeBagItem.quantity}
                        value={qtyInput}
                        onChange={(e) => setQtyInput(e.target.value)}
                        className="inksnow-input-ink mt-1 w-full rounded-lg px-2.5 py-1.5 text-xs"
                      />
                    </label>
                  )}
                  <label className="block text-[11px] text-[#dcd1bf]">
                    总标价（碎银/两）：
                    <input
                      type="number"
                      min={STALL_MIN_PRICE}
                      max={STALL_MAX_PRICE}
                      value={priceInput}
                      onChange={(e) => setPriceInput(e.target.value)}
                      className="inksnow-input-ink mt-1 w-full rounded-lg px-2.5 py-1.5 text-xs"
                    />
                  </label>
                  <div className="text-[11px] text-[#b6aa96]">
                    预计扣税（3%）：{previewTax.toLocaleString()} 两 · 实得{' '}
                    <span className="font-semibold text-[#9ae3c8]">
                      {previewNet.toLocaleString()} 两
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={!self.stall || Boolean(activeBagItem.locked)}
                    onClick={() =>
                      zoneClient.sendStallAddItem(
                        activeBagItem.uid,
                        parsedPrice,
                        activeBagTpl.stackable && activeBagItem.quantity > 1
                          ? Math.max(1, Math.min(activeBagItem.quantity, Math.floor(Number(qtyInput) || 1)))
                          : 1,
                      )
                    }
                    className="inksnow-btn-jade w-full rounded-lg py-2 font-bold disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {activeBagItem.locked
                      ? '物品已锁定，请先在背包解锁'
                      : self.stall
                        ? '标价上架'
                        : '请先点击左侧开摊营业'}
                  </button>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-12">
            {/* 左侧：同图在线摊位列表 */}
            <div className="space-y-2.5 md:col-span-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-serif-wuxia font-bold text-[#f2cf82]">
                  当前在线摊位
                </span>
                <button
                  type="button"
                  onClick={() => zoneClient.sendStallList()}
                  className="inksnow-btn-ink rounded px-2.5 py-1 text-[11px] text-[#9de1f5]"
                >
                  刷新列表
                </button>
              </div>

              {stallList.length === 0 ? (
                <div className="inksnow-lacquer-subcard rounded-xl border-dashed p-6 text-center text-xs text-[#948977]">
                  青墨镇广场暂无营业摊位，不妨自己先支个摊！
                </div>
              ) : (
                <div className="space-y-2">
                  {stallList.map((st) => {
                    const active = inspectedStall?.ownerCharacterId === st.ownerCharacterId;
                    return (
                      <button
                        key={st.ownerCharacterId}
                        type="button"
                        onClick={() => zoneClient.sendStallInspect(st.ownerCharacterId)}
                        className={`w-full rounded-xl border p-3 text-left text-xs transition ${
                          active
                            ? 'border-[#5ec2dc] bg-[#3a8fb0]/18'
                            : 'inksnow-lacquer-subcard hover:border-[rgba(242,207,130,0.45)]'
                        }`}
                      >
                        <div className="font-bold text-[#f6dfad]">{st.title}</div>
                        <div className="mt-1 flex items-center justify-between text-[11px] text-[#b6aa96]">
                          <span>
                            摊主：{st.ownerName} (Lv.{st.ownerLevel})
                          </span>
                          <span className="text-[#9de1f5]">{st.itemCount} 件</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 右侧：正在浏览的摊位货架 */}
            <div className="md:col-span-8">
              {!inspectedStall ? (
                <div className="inksnow-lacquer-subcard rounded-xl border-dashed p-10 text-center text-xs text-[#948977]">
                  点击左侧摊位列表，或在场景中左键点击其他侠客的摆摊招牌，即可查看货物并购买。
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="inksnow-lacquer-subcard flex items-center justify-between rounded-xl px-4 py-3 text-xs">
                    <div>
                      <span className="font-serif-wuxia text-sm font-bold text-[#f6dfad]">
                        {inspectedStall.title}
                      </span>
                      <span className="ml-2 text-[#b6aa96]">
                        摊主：{inspectedStall.ownerName} (Lv.{inspectedStall.ownerLevel})
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => zoneClient.sendStallInspect(inspectedStall.ownerCharacterId)}
                      className="inksnow-btn-ink rounded px-2.5 py-1 text-[11px]"
                    >
                      刷新货架
                    </button>
                  </div>

                  {inspectedStall.slots.length === 0 ? (
                    <div className="inksnow-lacquer-subcard rounded-xl border-dashed p-8 text-center text-xs text-[#948977]">
                      该摊位目前没有上架任何物品。
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      {inspectedStall.slots.map((slot) => {
                        const tpl = ITEM_TEMPLATES[slot.item.itemId];
                        const isOwn = inspectedStall.ownerCharacterId === self.id;
                        const canAfford = self.gold >= slot.price;
                        return (
                          <div
                            key={slot.slotIndex}
                            className="inksnow-lacquer-subcard flex flex-col justify-between rounded-xl p-3 text-xs"
                          >
                            <div>
                              <div className="flex items-center justify-between">
                                <span
                                  className="font-bold"
                                  style={{ color: PAPER_RARITY_COLORS[slot.item.rarity] }}
                                >
                                  {slot.item.enhanceLevel > 0
                                    ? `+${slot.item.enhanceLevel} `
                                    : ''}
                                  {tpl ? getItemDisplayName(tpl, self.faction) : slot.item.itemId}
                                  {slot.item.quantity > 1 ? ` ×${slot.item.quantity}` : ''}
                                </span>
                                <span className="flex shrink-0 items-center gap-1 text-[10px] text-[#b6aa96]">
                                  {tpl?.sectReq && (
                                    <span
                                      className={
                                        tpl.sectReq !== self.sect
                                          ? 'text-[#e08b7e]'
                                          : 'text-[#9ae3c8]'
                                      }
                                    >
                                      [{SECT_LABELS[tpl.sectReq]}]
                                    </span>
                                  )}
                                  <span>{RARITY_LABELS[slot.item.rarity]}</span>
                                </span>
                              </div>
                              <div className="mt-1">{renderItemDetails(slot)}</div>
                            </div>
                            <div className="mt-3 flex items-center justify-between border-t border-[rgba(216,178,108,0.16)] pt-2">
                              <span className="font-bold text-[#f2cf82]">
                                {slot.price.toLocaleString()} 两
                              </span>
                              <button
                                type="button"
                                disabled={isOwn || !canAfford}
                                onClick={() =>
                                  zoneClient.sendStallBuy(
                                    inspectedStall.ownerCharacterId,
                                    slot.slotIndex,
                                  )
                                }
                                className="inksnow-btn-azure rounded-lg px-3 py-1 font-semibold disabled:cursor-not-allowed disabled:opacity-45"
                              >
                                {isOwn ? '自家货品' : canAfford ? '立即购买' : '碎银不足'}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </ModalFrame>
  );
}
