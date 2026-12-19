import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ITEM_TEMPLATES,
  MAX_INVENTORY_SLOTS,
  QUEST_DEFS,
  RARITY_LABELS,
  SECT_LABELS,
  computeItemUnitSellPrice,
  formatPoolAmount,
  getItemDisplayName,
  isBatchSellableJunkItem,
  type ItemCategory,
  type ItemInstance,
  type ItemTemplate,
  type PlayerSelfSnapshot,
} from '@inksnow/shared';
import { zoneClient } from '../../net/colyseusClient.js';
import { getItemIconUrl } from '../itemIcons.js';
import { PAPER_RARITY_COLORS } from '../rarityColors.js';

type ShopModeTab = 'buy' | 'sell';
type BuyCategoryKey = 'all' | 'consumable' | 'material' | 'weapon' | 'armor' | 'accessory';
type SellCategoryKey = 'all' | 'equipment' | 'material' | 'consumable';

const BUY_CATEGORY_TABS: Array<{ key: BuyCategoryKey; label: string }> = [
  { key: 'all', label: '全部' },
  { key: 'consumable', label: '补给丹药' },
  { key: 'material', label: '锻造材料' },
  { key: 'weapon', label: '神兵兵器' },
  { key: 'armor', label: '衣甲防具' },
  { key: 'accessory', label: '玉佩披风' },
];

const SELL_CATEGORY_TABS: Array<{ key: SellCategoryKey; label: string }> = [
  { key: 'all', label: '全部可卖' },
  { key: 'equipment', label: '装备' },
  { key: 'material', label: '材料战利品' },
  { key: 'consumable', label: '消耗品' },
];

const EQUIPMENT_CATEGORIES = new Set<ItemCategory>([
  'weapon',
  'armor',
  'gloves',
  'boots',
  'accessory',
  'cloak',
]);

const CATEGORY_BADGE: Record<ItemCategory, { text: string; cls: string }> = {
  consumable: { text: '药', cls: 'text-[#1c6247] border-[#3f7c66]/45 bg-[#e2f0e8]' },
  material: { text: '材', cls: 'text-[#7c5211] border-[#b8842d]/45 bg-[#f5e7c6]' },
  weapon: { text: '兵', cls: 'text-[#9e2b1f] border-[#c84333]/45 bg-[#f8dfdc]' },
  armor: { text: '甲', cls: 'text-[#1b5e7a] border-[#2f7f9e]/45 bg-[#e2f0f6]' },
  gloves: { text: '腕', cls: 'text-[#1b5e7a] border-[#2f7f9e]/45 bg-[#e2f0f6]' },
  boots: { text: '靴', cls: 'text-[#1b5e7a] border-[#2f7f9e]/45 bg-[#e2f0f6]' },
  accessory: { text: '玉', cls: 'text-[#5b3d96] border-[#7f5ec2]/45 bg-[#eee8fa]' },
  cloak: { text: '披', cls: 'text-[#1e6048] border-[#3f7c66]/45 bg-[#e2f0e8]' },
  quest: { text: '任', cls: 'text-[#7c5211] border-[#b8842d]/48 bg-[#f5e8c8]' },
};

function mapBuyCategory(category: ItemCategory): BuyCategoryKey {
  if (category === 'consumable') return 'consumable';
  if (category === 'material') return 'material';
  if (category === 'weapon') return 'weapon';
  if (category === 'armor' || category === 'gloves' || category === 'boots') return 'armor';
  if (category === 'accessory' || category === 'cloak') return 'accessory';
  return 'material';
}

function mapSellCategory(category: ItemCategory): SellCategoryKey {
  if (EQUIPMENT_CATEGORIES.has(category)) return 'equipment';
  if (category === 'material') return 'material';
  return 'consumable';
}

function formatStatSummary(tpl: ItemTemplate): string {
  const parts: string[] = [];
  if (tpl.atkMin || tpl.atkMax) parts.push(`攻 ${tpl.atkMin ?? 0}-${tpl.atkMax ?? 0}`);
  if (tpl.def) parts.push(`防 +${tpl.def}`);
  if (tpl.hpBonus) parts.push(`气血 +${tpl.hpBonus}`);
  if (tpl.mpBonus) parts.push(`内力 +${tpl.mpBonus}`);
  if (tpl.healHp) parts.push(`回血 +${tpl.healHp.toLocaleString()}`);
  if (tpl.healMp) parts.push(`回蓝 +${tpl.healMp.toLocaleString()}`);
  if (tpl.poolCapacity) {
    parts.push(
      `${tpl.consumableEffect === 'hp_pool' ? '气血池' : '内力池'} ${formatPoolAmount(tpl.poolCapacity)}`,
    );
  }
  if (tpl.moveSpeedPct) parts.push(`移速 +${tpl.moveSpeedPct}%`);
  if (tpl.damageReductionPct) parts.push(`减伤 +${tpl.damageReductionPct}%`);
  if (tpl.critRateBonus) parts.push(`暴击 +${tpl.critRateBonus}%`);
  return parts.join(' · ');
}

function needsSellConfirm(item: ItemInstance, tpl: ItemTemplate, isQuestCollect: boolean): boolean {
  if (isQuestCollect) return true;
  if (tpl.poolCapacity && tpl.poolCapacity > 0) return true;
  if (item.enhanceLevel > 0) return true;
  if (item.legendaryAffixId) return true;
  if (
    EQUIPMENT_CATEGORIES.has(tpl.category) &&
    (item.rarity === 'rare' || item.rarity === 'epic' || item.rarity === 'legendary')
  ) {
    return true;
  }
  return false;
}

interface NpcShopPanelProps {
  npcId: string;
  shopItems: string[];
  self: PlayerSelfSnapshot;
}

export function NpcShopPanel({ npcId, shopItems, self }: NpcShopPanelProps) {
  const [mode, setMode] = useState<ShopModeTab>('buy');
  const [buyCat, setBuyCat] = useState<BuyCategoryKey>('all');
  const [sellCat, setSellCat] = useState<SellCategoryKey>('all');
  const [onlyMySect, setOnlyMySect] = useState(false);
  const [confirmSellUid, setConfirmSellUid] = useState<string | null>(null);
  const [confirmSellQty, setConfirmSellQty] = useState<number>(1);
  const [confirmJunk, setConfirmJunk] = useState(false);
  const listScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setMode('buy');
    setBuyCat('all');
    setSellCat('all');
    setOnlyMySect(false);
    setConfirmSellUid(null);
    setConfirmJunk(false);
  }, [npcId]);

  useEffect(() => {
    listScrollRef.current?.scrollTo({ top: 0 });
  }, [npcId, mode, buyCat, sellCat, onlyMySect]);

  const ownedCountByItemId = useMemo(() => {
    const map = new Map<string, number>();
    for (const inv of self.inventory) {
      map.set(inv.itemId, (map.get(inv.itemId) ?? 0) + inv.quantity);
    }
    return map;
  }, [self.inventory]);

  const activeCollectTargetIds = useMemo(() => {
    const ids = new Set<string>();
    for (const q of self.quests) {
      if (q.status !== 'active') continue;
      const def = QUEST_DEFS[q.questId];
      if (!def) continue;
      for (const obj of def.objectives) {
        if (obj.type === 'collect') ids.add(obj.targetId);
      }
    }
    return ids;
  }, [self.quests]);

  const shopEntries = useMemo(
    () =>
      shopItems
        .map((itemId) => {
          const tpl = ITEM_TEMPLATES[itemId];
          return tpl ? { itemId, tpl, buyGroup: mapBuyCategory(tpl.category) } : null;
        })
        .filter((x): x is { itemId: string; tpl: ItemTemplate; buyGroup: BuyCategoryKey } => x !== null),
    [shopItems],
  );

  const hasMultiSectEquip = useMemo(() => {
    const sects = new Set<string>();
    for (const e of shopEntries) {
      if (e.tpl.sectReq) sects.add(e.tpl.sectReq);
    }
    return sects.size >= 2;
  }, [shopEntries]);

  const buySectFiltered = useMemo(
    () =>
      onlyMySect
        ? shopEntries.filter((e) => !e.tpl.sectReq || e.tpl.sectReq === self.sect)
        : shopEntries,
    [shopEntries, onlyMySect, self.sect],
  );

  const buyCategoryCounts = useMemo(() => {
    const counts: Record<BuyCategoryKey, number> = {
      all: buySectFiltered.length,
      consumable: 0,
      material: 0,
      weapon: 0,
      armor: 0,
      accessory: 0,
    };
    for (const e of buySectFiltered) {
      counts[e.buyGroup] += 1;
    }
    return counts;
  }, [buySectFiltered]);

  const visibleBuyEntries = useMemo(
    () =>
      buyCat === 'all' ? buySectFiltered : buySectFiltered.filter((e) => e.buyGroup === buyCat),
    [buySectFiltered, buyCat],
  );

  const sellableEntries = useMemo(
    () =>
      self.inventory
        .map((item) => {
          if (item.equippedSlot !== null) return null;
          const tpl = ITEM_TEMPLATES[item.itemId];
          if (!tpl || tpl.sellPrice <= 0) return null;
          const isQuestCollect = activeCollectTargetIds.has(item.itemId);
          return {
            item,
            tpl,
            sellGroup: mapSellCategory(tpl.category),
            isQuestCollect,
            isJunk: isBatchSellableJunkItem(item, activeCollectTargetIds),
          };
        })
        .filter(
          (
            x,
          ): x is {
            item: ItemInstance;
            tpl: ItemTemplate;
            sellGroup: SellCategoryKey;
            isQuestCollect: boolean;
            isJunk: boolean;
          } => x !== null,
        ),
    [self.inventory, activeCollectTargetIds],
  );

  const sellCategoryCounts = useMemo(() => {
    const counts: Record<SellCategoryKey, number> = {
      all: sellableEntries.length,
      equipment: 0,
      material: 0,
      consumable: 0,
    };
    for (const e of sellableEntries) {
      counts[e.sellGroup] += 1;
    }
    return counts;
  }, [sellableEntries]);

  const visibleSellEntries = useMemo(
    () =>
      sellCat === 'all'
        ? sellableEntries
        : sellableEntries.filter((e) => e.sellGroup === sellCat),
    [sellableEntries, sellCat],
  );

  const junkSummary = useMemo(() => {
    let stacks = 0;
    let totalGold = 0;
    for (const e of sellableEntries) {
      if (e.isJunk) {
        stacks += 1;
        totalGold += e.tpl.sellPrice * e.item.quantity;
      }
    }
    return { stacks, totalGold };
  }, [sellableEntries]);

  useEffect(() => {
    if (junkSummary.stacks === 0 && confirmJunk) {
      setConfirmJunk(false);
    }
  }, [junkSummary.stacks, confirmJunk]);

  const renderIcon = (itemId: string, category: ItemCategory) => {
    const iconUrl = getItemIconUrl(itemId, self.faction);
    if (iconUrl) {
      return (
        <img
          src={iconUrl}
          alt=""
          className="h-9 w-9 shrink-0 rounded-lg border border-[rgba(107,82,52,0.34)] bg-[#efe4cb] p-0.5 object-contain"
        />
      );
    }
    const badge = CATEGORY_BADGE[category];
    return (
      <div
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border font-serif-wuxia text-xs font-bold ${badge.cls}`}
      >
        {badge.text}
      </div>
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2.5">
      {/* 顶部固定区：双页签 + 碎银包裹 + 当前模式分类筛选栏（不随列表滚动） */}
      <div className="shrink-0 space-y-2.5 border-b border-[rgba(216,178,108,0.22)] pb-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setMode('buy');
                setConfirmSellUid(null);
                setConfirmJunk(false);
              }}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
                mode === 'buy' ? 'inksnow-btn-gold' : 'inksnow-btn-ink text-[#d6cbb7]'
              }`}
            >
              购买货物 ({shopEntries.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('sell');
                setConfirmSellUid(null);
              }}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
                mode === 'sell' ? 'inksnow-btn-vermilion' : 'inksnow-btn-ink text-[#d6cbb7]'
              }`}
            >
              出售行囊 ({sellableEntries.length})
            </button>
          </div>

          <div className="flex items-center gap-3 text-[11px] text-[#c7bca7]">
            <span>
              碎银{' '}
              <strong className="font-semibold tabular-nums text-[#f2cf82]">
                {self.gold.toLocaleString()} 两
              </strong>
            </span>
            <span className="text-[#5e564a]">|</span>
            <span>
              包裹{' '}
              <strong className="font-semibold tabular-nums text-[#f4ede0]">
                {self.inventory.length}/{MAX_INVENTORY_SLOTS}
              </strong>
            </span>
          </div>
        </div>

        {mode === 'buy' ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {BUY_CATEGORY_TABS.filter(
                (t) => t.key === 'all' || buyCategoryCounts[t.key] > 0,
              ).map((t) => {
                const active = buyCat === t.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setBuyCat(t.key)}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                      active
                        ? 'border-[#f2cf82] bg-[#d9a74a]/22 text-[#fff8ea]'
                        : 'border-[rgba(107,82,52,0.32)] bg-[#efe4cc]/85 text-[#5c4c39] hover:border-[#3f7c66] hover:text-[#241b12]'
                    }`}
                  >
                    {t.label}
                    <span className="ml-1 text-[10px] opacity-80">{buyCategoryCounts[t.key]}</span>
                  </button>
                );
              })}
            </div>

            {hasMultiSectEquip && (
              <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-[rgba(107,82,52,0.32)] bg-[#f4ebda] px-2.5 py-1 text-[11px] text-[#3a2e20]">
                <input
                  type="checkbox"
                  checked={onlyMySect}
                  onChange={(e) => {
                    setOnlyMySect(e.target.checked);
                    setBuyCat('all');
                  }}
                  className="accent-[#d9a74a]"
                />
                仅看本门派（{SECT_LABELS[self.sect]}）
              </label>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {SELL_CATEGORY_TABS.map((t) => {
                const active = sellCat === t.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => {
                      setSellCat(t.key);
                      setConfirmSellUid(null);
                    }}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                      active
                        ? 'border-[#f2cf82] bg-[#d9a74a]/22 text-[#fff8ea]'
                        : 'border-[rgba(107,82,52,0.32)] bg-[#efe4cc]/85 text-[#5c4c39] hover:border-[#3f7c66] hover:text-[#241b12]'
                    }`}
                  >
                    {t.label}
                    <span className="ml-1 text-[10px] opacity-80">{sellCategoryCounts[t.key]}</span>
                  </button>
                );
              })}
            </div>

            {/* 一键出售普通战利品/白装（防误卖保护 + 二次确认） */}
            <div className="flex items-center gap-1.5">
              {confirmJunk ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      zoneClient.sendSellJunkItems();
                      setConfirmJunk(false);
                    }}
                    className="inksnow-btn-vermilion rounded-lg px-2.5 py-1 text-[11px] font-bold"
                  >
                    确认清杂 (+{junkSummary.totalGold.toLocaleString()} 两)
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmJunk(false)}
                    className="inksnow-btn-ink rounded-lg px-2 py-1 text-[11px]"
                  >
                    取消
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={junkSummary.stacks === 0}
                  title="仅出售未强化的普通白装与无售价战利品，自动跳过锻造材料、高品质装备与收集任务物品"
                  onClick={() => setConfirmJunk(true)}
                  className="inksnow-btn-gold rounded-lg px-2.5 py-1 text-[11px] font-bold disabled:opacity-40"
                >
                  {junkSummary.stacks > 0
                    ? `一键清杂 (${junkSummary.stacks}组 · +${junkSummary.totalGold.toLocaleString()}两)`
                    : '一键清杂 (无普通杂物)'}
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* 下方独立滚动列表区 */}
      <div
        ref={listScrollRef}
        className="inksnow-scroll min-h-0 flex-1 overflow-y-auto pr-1"
      >
        {mode === 'buy' &&
          (visibleBuyEntries.length === 0 ? (
            <div className="inksnow-lacquer-subcard flex h-full min-h-40 items-center justify-center rounded-xl px-4 text-center text-[#9e9482]">
              当前分类暂无在售货物
            </div>
          ) : (
            <div className="grid gap-2 pb-1 sm:grid-cols-2">
              {visibleBuyEntries.map(({ itemId, tpl }) => {
                const owned = ownedCountByItemId.get(itemId) ?? 0;
                const statText = formatStatSummary(tpl);
                const levelMismatch = tpl.levelReq > self.level;
                const sectMismatch = Boolean(tpl.sectReq && tpl.sectReq !== self.sect);
                const qtyOptions = tpl.stackable ? [1, 5, 20] : [1];
                const cantAffordOne = self.gold < tpl.buyPrice;

                return (
                  <div
                    key={itemId}
                    className="inksnow-lacquer-subcard flex flex-col justify-between gap-2 rounded-xl p-3"
                  >
                    <div className="flex items-start gap-2.5">
                      {renderIcon(itemId, tpl.category)}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1.5">
                          <span
                            className="truncate font-semibold"
                            style={{ color: PAPER_RARITY_COLORS[tpl.rarity] }}
                          >
                            {getItemDisplayName(tpl, self.faction)}
                          </span>
                          <span className="shrink-0 text-[11px] font-semibold tabular-nums text-[#f2cf82]">
                            {tpl.buyPrice.toLocaleString()} 两
                          </span>
                        </div>

                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px]">
                          <span className={levelMismatch ? 'text-[#e08b7e]' : 'text-[#b6aa96]'}>
                            Lv.{tpl.levelReq}
                          </span>
                          {tpl.sectReq && (
                            <span className={sectMismatch ? 'text-[#e08b7e]' : 'text-[#9ae3c8]'}>
                              {SECT_LABELS[tpl.sectReq]}
                            </span>
                          )}
                          {owned > 0 && (
                            <span className="text-[#9de1f5]">持有 {owned}</span>
                          )}
                          {cantAffordOne && (
                            <span className="text-[#e08b7e]">
                              差 {(tpl.buyPrice - self.gold).toLocaleString()} 两
                            </span>
                          )}
                        </div>

                        <div className="mt-1 line-clamp-2 text-[11px] leading-snug text-[#a99e8c]">
                          {statText ? (
                            <span className="mr-1.5 text-[#dcd1bf]">{statText}</span>
                          ) : null}
                          {tpl.description}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-1.5 border-t border-[rgba(216,178,108,0.12)] pt-2">
                      {qtyOptions.map((qty) => {
                        const totalCost = tpl.buyPrice * qty;
                        const disabled = self.gold < totalCost;
                        return (
                          <button
                            key={qty}
                            type="button"
                            disabled={disabled}
                            title={`花费 ${totalCost.toLocaleString()} 两购买 ${qty} 件`}
                            onClick={() => zoneClient.sendBuyItem(npcId, itemId, qty)}
                            className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition disabled:opacity-40 ${
                              qty === 1 ? 'inksnow-btn-azure' : 'inksnow-btn-ink text-[#d6cbb7]'
                            }`}
                          >
                            {tpl.stackable ? `买 ×${qty}` : '购买'}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          ))}

        {mode === 'sell' &&
          (visibleSellEntries.length === 0 ? (
            <div className="inksnow-lacquer-subcard flex h-full min-h-40 items-center justify-center rounded-xl px-4 text-center text-[#9e9482]">
              当前分类没有可卖店物品（已穿戴装备与任务道具自动隐藏）
            </div>
          ) : (
            <div className="grid gap-2 pb-1 sm:grid-cols-2">
              {visibleSellEntries.map(({ item, tpl, isQuestCollect }) => {
                const guarded = needsSellConfirm(item, tpl, isQuestCollect);
                const isConfirming = confirmSellUid === item.uid;
                const unitSellPrice = computeItemUnitSellPrice(item, tpl);
                const totalPrice = unitSellPrice * item.quantity;
                const poolRem =
                  tpl.poolCapacity && tpl.poolCapacity > 0
                    ? Math.max(0, Math.min(tpl.poolCapacity, item.poolRemaining ?? tpl.poolCapacity))
                    : null;

                const triggerSell = (qty: number) => {
                  if (guarded) {
                    setConfirmSellUid(item.uid);
                    setConfirmSellQty(qty);
                    return;
                  }
                  zoneClient.sendSellItem(item.uid, qty);
                };

                return (
                  <div
                    key={item.uid}
                    className="inksnow-lacquer-subcard flex flex-col justify-between gap-2 rounded-xl p-3"
                  >
                    <div className="flex items-start gap-2.5">
                      {renderIcon(item.itemId, tpl.category)}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1.5">
                          <span
                            className="truncate font-semibold"
                            style={{ color: PAPER_RARITY_COLORS[item.rarity] }}
                          >
                            {item.enhanceLevel > 0 ? `+${item.enhanceLevel} ` : ''}
                            {getItemDisplayName(tpl, self.faction)}
                          </span>
                          <span className="shrink-0 text-[11px] font-semibold tabular-nums text-[#f2cf82]">
                            {unitSellPrice.toLocaleString()} 两/件
                          </span>
                        </div>

                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px]">
                          <span className="text-[#b6aa96]">{RARITY_LABELS[item.rarity]}</span>
                          {tpl.sectReq && (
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
                          {poolRem !== null && tpl.poolCapacity && (
                            <span className={tpl.consumableEffect === 'hp_pool' ? 'text-[#f8b4aa]' : 'text-[#9de1f5]'}>
                              余量 {formatPoolAmount(poolRem)}/{formatPoolAmount(tpl.poolCapacity)}
                            </span>
                          )}
                          {item.quantity > 1 && (
                            <span className="text-[#9de1f5]">×{item.quantity}</span>
                          )}
                          {item.legendaryAffixId && (
                            <span className="rounded border border-amber-400/40 bg-amber-500/15 px-1 text-amber-200">
                              绝世
                            </span>
                          )}
                          {item.locked && (
                            <span className="rounded border border-[#b8842d]/60 bg-[#f5e3b8] px-1 font-semibold text-[#784e0e]">
                              已锁定
                            </span>
                          )}
                          {isQuestCollect && (
                            <span className="rounded border border-[#3f7c66]/45 bg-[#e2f0e8] px-1 font-semibold text-[#1c6247]">
                              任务需用
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-1.5 border-t border-[rgba(216,178,108,0.12)] pt-2">
                      {item.locked ? (
                        <button
                          type="button"
                          disabled
                          className="cursor-not-allowed rounded-lg border border-[#b8842d]/45 bg-[#efe4cb] px-3 py-1 text-[11px] font-semibold text-[#8a7048]"
                        >
                          已锁定（请先在背包解锁）
                        </button>
                      ) : isConfirming ? (
                        <>
                          <span className="mr-auto text-[10px] text-[#ffb4a9]">
                            确认卖 ×{confirmSellQty}？
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              zoneClient.sendSellItem(item.uid, confirmSellQty);
                              setConfirmSellUid(null);
                            }}
                            className="inksnow-btn-vermilion rounded-lg px-2.5 py-1 text-[11px] font-bold"
                          >
                            确认出售 (+{(unitSellPrice * confirmSellQty).toLocaleString()})
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmSellUid(null)}
                            className="inksnow-btn-ink rounded-lg px-2 py-1 text-[11px]"
                          >
                            取消
                          </button>
                        </>
                      ) : item.quantity > 1 ? (
                        <>
                          <button
                            type="button"
                            onClick={() => triggerSell(1)}
                            className="inksnow-btn-ink rounded-lg px-2.5 py-1 text-[11px] text-[#d6cbb7]"
                          >
                            卖 1 个
                          </button>
                          <button
                            type="button"
                            onClick={() => triggerSell(item.quantity)}
                            className="inksnow-btn-gold rounded-lg px-2.5 py-1 text-[11px] font-bold"
                          >
                            全卖 (+{totalPrice.toLocaleString()} 两)
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => triggerSell(1)}
                          className={`rounded-lg px-3 py-1 text-[11px] font-semibold ${
                            guarded ? 'inksnow-btn-ink text-[#ffb4a9]' : 'inksnow-btn-gold font-bold'
                          }`}
                        >
                          出售 (+{unitSellPrice.toLocaleString()} 两)
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
      </div>
    </div>
  );
}
