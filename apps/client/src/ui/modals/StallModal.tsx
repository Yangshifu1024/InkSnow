import { useEffect, useState } from 'react';
import {
  BLADE_LEGENDARY_AFFIXES,
  ITEM_TEMPLATES,
  RARITY_COLORS,
  RARITY_LABELS,
  STALL_MAX_PRICE,
  STALL_MAX_SLOTS,
  STALL_MIN_PRICE,
  STALL_TAX_RATE,
  STALL_TITLE_MAX_LEN,
  isInsideSafeZone,
  type ItemInstance,
  type StallSlotDTO,
} from '@inksnow/shared';
import { zoneClient } from '../../net/colyseusClient.js';
import { useHudStore } from '../../state/hudStore.js';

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
      <div className="space-y-1 text-[11px] text-slate-300">
        {tpl?.atkMin !== undefined && (
          <div>
            攻击：{tpl.atkMin}–{tpl.atkMax}
          </div>
        )}
        {tpl?.def !== undefined && <div>防御：+{tpl.def}</div>}
        {tpl?.hpBonus !== undefined && <div>气血：+{tpl.hpBonus}</div>}
        {slot.item.affixes.length > 0 && (
          <div className="text-emerald-300">
            词条：{slot.item.affixes.map((a) => `${a.type}+${a.value}`).join(' / ')}
          </div>
        )}
        {slot.item.legendaryAffixId && (
          <div className="text-orange-300">
            绝世：{BLADE_LEGENDARY_AFFIXES[slot.item.legendaryAffixId]?.name}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm">
      <div className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-900/95 text-slate-100 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div>
            <h2 className="text-lg font-bold text-amber-200">青墨镇自由摆摊交易街</h2>
            <p className="text-xs text-slate-400">
              12 格个人货架 · 成交扣除 3% 交易税 · 全程 SQLite 事务防双花 · 碎银{' '}
              <span className="font-semibold text-amber-300">
                {self.gold.toLocaleString()} 两
              </span>
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTab('mine')}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                tab === 'mine'
                  ? 'bg-amber-500 text-slate-950'
                  : 'border border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700'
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
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                tab === 'street'
                  ? 'bg-sky-500 text-slate-950'
                  : 'border border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              逛青墨集市 ({otherStalls.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveModal(null)}
              className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
            >
              关闭
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {tab === 'mine' ? (
            <div className="grid gap-4 md:grid-cols-12">
              {/* 左侧：摊位招牌与 12 格货架 */}
              <div className="space-y-3 md:col-span-7">
                {!inStarterSafeZone && (
                  <div className="rounded-xl border border-rose-500/50 bg-rose-950/40 px-3.5 py-2 text-xs text-rose-200">
                    当前不在青墨镇安全区广场（110m 内），请回青墨镇广场后再开摊营业。
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-800 bg-slate-950/75 p-3">
                  <input
                    value={titleInput}
                    maxLength={STALL_TITLE_MAX_LEN}
                    onChange={(e) => setTitleInput(e.target.value)}
                    placeholder="输入摊位招牌..."
                    className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-100 outline-none focus:border-amber-400"
                  />
                  <button
                    type="button"
                    disabled={!inStarterSafeZone}
                    onClick={() => zoneClient.sendStallOpen(titleInput)}
                    className="rounded-lg bg-amber-500 px-3.5 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {self.stall ? '更新招牌' : '开摊营业'}
                  </button>
                  {self.stall && (
                    <button
                      type="button"
                      onClick={() => zoneClient.sendStallClose()}
                      className="rounded-lg border border-rose-500/50 bg-rose-950/50 px-3 py-1.5 text-xs font-semibold text-rose-200 hover:bg-rose-900/60"
                    >
                      收摊退货
                    </button>
                  )}
                </div>

                <div>
                  <div className="mb-2 flex items-center justify-between text-xs text-slate-300">
                    <span className="font-semibold">
                      货架陈列（{self.stall?.slots.length ?? 0} / {STALL_MAX_SLOTS}）
                    </span>
                    <span className="text-[11px] text-slate-400">
                      上架物品将暂存于摊位托管，收摊/离线自动退回背包
                    </span>
                  </div>

                  {!self.stall ? (
                    <div className="rounded-xl border border-dashed border-slate-700 p-8 text-center text-xs text-slate-500">
                      点击上方「开摊营业」即可在青墨镇支起摊位招牌，吸引往来侠客购买。
                    </div>
                  ) : self.stall.slots.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-700 p-8 text-center text-xs text-slate-500">
                      摊位暂空，从右侧随身行囊中挑选物品标价上架吧。
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {self.stall.slots.map((slot) => {
                        const tpl = ITEM_TEMPLATES[slot.item.itemId];
                        return (
                          <div
                            key={slot.slotIndex}
                            className="flex flex-col justify-between rounded-xl border border-slate-700/80 bg-slate-950/80 p-3 text-xs"
                          >
                            <div>
                              <div className="flex items-center justify-between gap-2">
                                <span
                                  className="truncate font-bold"
                                  style={{ color: RARITY_COLORS[slot.item.rarity] }}
                                >
                                  {slot.item.enhanceLevel > 0
                                    ? `+${slot.item.enhanceLevel} `
                                    : ''}
                                  {tpl?.name ?? slot.item.itemId}
                                  {slot.item.quantity > 1 ? ` ×${slot.item.quantity}` : ''}
                                </span>
                                <span className="text-[10px] text-slate-400">
                                  #{slot.slotIndex + 1}
                                </span>
                              </div>
                              <div className="mt-1">{renderItemDetails(slot)}</div>
                            </div>
                            <div className="mt-2.5 flex items-center justify-between border-t border-slate-800 pt-2">
                              <span className="font-bold text-amber-300">
                                {slot.price.toLocaleString()} 两
                              </span>
                              <button
                                type="button"
                                onClick={() => zoneClient.sendStallRemoveItem(slot.slotIndex)}
                                className="rounded bg-slate-800 px-2.5 py-1 text-[11px] text-slate-200 hover:bg-slate-700"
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
                <div className="text-xs font-semibold text-slate-300">选择行囊物品上架</div>
                <div className="grid max-h-56 grid-cols-2 gap-1.5 overflow-y-auto pr-1">
                  {listableItems.length === 0 ? (
                    <div className="col-span-2 rounded-xl border border-dashed border-slate-700 p-4 text-center text-xs text-slate-500">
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
                              ? 'border-amber-400 bg-amber-500/15'
                              : 'border-slate-800 bg-slate-950/70 hover:border-slate-600'
                          }`}
                        >
                          <div
                            className="truncate font-semibold"
                            style={{ color: RARITY_COLORS[item.rarity] }}
                          >
                            {item.enhanceLevel > 0 ? `+${item.enhanceLevel} ` : ''}
                            {tpl?.name ?? item.itemId}
                          </div>
                          <div className="mt-0.5 flex justify-between text-[10px] text-slate-400">
                            <span>{RARITY_LABELS[item.rarity]}</span>
                            {item.quantity > 1 && <span>×{item.quantity}</span>}
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>

                {activeBagItem && activeBagTpl && (
                  <div className="space-y-2.5 rounded-xl border border-slate-700 bg-slate-950/85 p-3.5 text-xs">
                    <div
                      className="font-bold"
                      style={{ color: RARITY_COLORS[activeBagItem.rarity] }}
                    >
                      准备上架：{activeBagItem.enhanceLevel > 0 ? `+${activeBagItem.enhanceLevel} ` : ''}
                      {activeBagTpl.name}
                    </div>
                    {activeBagTpl.stackable && activeBagItem.quantity > 1 && (
                      <label className="block text-[11px] text-slate-300">
                        上架数量（持有 {activeBagItem.quantity}）：
                        <input
                          type="number"
                          min={1}
                          max={activeBagItem.quantity}
                          value={qtyInput}
                          onChange={(e) => setQtyInput(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs outline-none focus:border-amber-400"
                        />
                      </label>
                    )}
                    <label className="block text-[11px] text-slate-300">
                      总标价（碎银/两）：
                      <input
                        type="number"
                        min={STALL_MIN_PRICE}
                        max={STALL_MAX_PRICE}
                        value={priceInput}
                        onChange={(e) => setPriceInput(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs outline-none focus:border-amber-400"
                      />
                    </label>
                    <div className="text-[11px] text-slate-400">
                      预计扣税（3%）：{previewTax.toLocaleString()} 两 · 实得{' '}
                      <span className="font-semibold text-emerald-300">
                        {previewNet.toLocaleString()} 两
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={!self.stall}
                      onClick={() =>
                        zoneClient.sendStallAddItem(
                          activeBagItem.uid,
                          parsedPrice,
                          activeBagTpl.stackable && activeBagItem.quantity > 1
                            ? Math.max(1, Math.min(activeBagItem.quantity, Math.floor(Number(qtyInput) || 1)))
                            : 1,
                        )
                      }
                      className="w-full rounded-lg bg-emerald-600 py-2 font-bold text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {self.stall ? '标价上架' : '请先点击左侧开摊营业'}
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
                  <span className="font-semibold text-slate-300">当前在线摊位</span>
                  <button
                    type="button"
                    onClick={() => zoneClient.sendStallList()}
                    className="rounded bg-slate-800 px-2.5 py-1 text-[11px] text-sky-300 hover:bg-slate-700"
                  >
                    刷新列表
                  </button>
                </div>

                {stallList.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-700 p-6 text-center text-xs text-slate-500">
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
                              ? 'border-sky-400 bg-sky-500/15'
                              : 'border-slate-800 bg-slate-950/75 hover:border-slate-600'
                          }`}
                        >
                          <div className="font-bold text-amber-200">{st.title}</div>
                          <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400">
                            <span>
                              摊主：{st.ownerName} (Lv.{st.ownerLevel})
                            </span>
                            <span className="text-sky-300">{st.itemCount} 件</span>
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
                  <div className="rounded-xl border border-dashed border-slate-700 p-10 text-center text-xs text-slate-500">
                    点击左侧摊位列表，或在场景中左键点击其他侠客的摆摊招牌，即可查看货物并购买。
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/80 px-4 py-3 text-xs">
                      <div>
                        <span className="text-sm font-bold text-amber-200">
                          {inspectedStall.title}
                        </span>
                        <span className="ml-2 text-slate-400">
                          摊主：{inspectedStall.ownerName} (Lv.{inspectedStall.ownerLevel})
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => zoneClient.sendStallInspect(inspectedStall.ownerCharacterId)}
                        className="rounded bg-slate-800 px-2.5 py-1 text-[11px] text-slate-300 hover:bg-slate-700"
                      >
                        刷新货架
                      </button>
                    </div>

                    {inspectedStall.slots.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-slate-700 p-8 text-center text-xs text-slate-500">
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
                              className="flex flex-col justify-between rounded-xl border border-slate-700 bg-slate-950/80 p-3 text-xs"
                            >
                              <div>
                                <div className="flex items-center justify-between">
                                  <span
                                    className="font-bold"
                                    style={{ color: RARITY_COLORS[slot.item.rarity] }}
                                  >
                                    {slot.item.enhanceLevel > 0
                                      ? `+${slot.item.enhanceLevel} `
                                      : ''}
                                    {tpl?.name ?? slot.item.itemId}
                                    {slot.item.quantity > 1 ? ` ×${slot.item.quantity}` : ''}
                                  </span>
                                  <span className="text-[10px] text-slate-400">
                                    {RARITY_LABELS[slot.item.rarity]}
                                  </span>
                                </div>
                                <div className="mt-1">{renderItemDetails(slot)}</div>
                              </div>
                              <div className="mt-3 flex items-center justify-between border-t border-slate-800 pt-2">
                                <span className="font-bold text-amber-300">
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
                                  className="rounded-lg bg-sky-600 px-3 py-1 font-semibold text-white hover:bg-sky-500 disabled:cursor-not-allowed disabled:opacity-45"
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
      </div>
    </div>
  );
}
