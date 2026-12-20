import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ITEM_TEMPLATES,
  MAX_INVENTORY_SLOTS,
  formatPoolAmount,
  getItemDisplayName,
  previewBatchSalvage,
  type BatchSalvageMaxRarity,
} from '@inksnow/shared';
import { zoneClient } from '../../net/colyseusClient.js';
import { useHudStore } from '../../state/hudStore.js';
import { CornerOrnaments, SealStamp } from '../components/WuxiaChrome.js';
import { getItemIconUrl } from '../itemIcons.js';
import { PAPER_RARITY_COLORS } from '../rarityColors.js';
import {
  ItemDetailCard,
  getItemFallbackGlyph,
  isEquippableCategory,
} from './bagItemShared.js';
import {
  compareEquipmentToEquipped,
  getItemUnusableReason,
  resolveInventoryTooltipTarget,
} from './inventoryHelpers.js';

const TOOLTIP_WIDTH = 296;
const TOOLTIP_GAP = 10;
const TOOLTIP_VIEWPORT_MARGIN = 12;
const TOOLTIP_ESTIMATED_HEIGHT = 360;

interface TooltipAnchor {
  left: number;
  top: number;
}

function computeTooltipPosition(
  panelRect: DOMRect | undefined,
  slotRect: DOMRect,
): TooltipAnchor {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 720;

  // 若同时打开人物面板，则锚定在最左侧面板外沿，避免遮挡人物属性文字
  const charEl =
    typeof document !== 'undefined'
      ? document.querySelector('[aria-label="人物面板"]')
      : null;
  const charRect = charEl?.getBoundingClientRect();
  const leftEdge = charRect ? Math.min(panelRect?.left ?? slotRect.left, charRect.left) : (panelRect?.left ?? slotRect.left);

  let left = leftEdge - TOOLTIP_WIDTH - TOOLTIP_GAP;
  if (left < TOOLTIP_VIEWPORT_MARGIN) {
    const rightSide = (panelRect ? panelRect.right : slotRect.right) + TOOLTIP_GAP;
    if (rightSide + TOOLTIP_WIDTH <= vw - TOOLTIP_VIEWPORT_MARGIN) {
      left = rightSide;
    } else {
      left = Math.max(TOOLTIP_VIEWPORT_MARGIN, vw - TOOLTIP_WIDTH - TOOLTIP_VIEWPORT_MARGIN);
    }
  }

  const maxTop = Math.max(
    TOOLTIP_VIEWPORT_MARGIN,
    vh - TOOLTIP_ESTIMATED_HEIGHT - TOOLTIP_VIEWPORT_MARGIN,
  );
  const top = Math.max(TOOLTIP_VIEWPORT_MARGIN, Math.min(maxTop, slotRect.top - 8));
  return { left, top };
}

export function InventoryPanel() {
  const { self, setInventoryPanelOpen, setActiveModal } = useHudStore();
  const [hoveredUid, setHoveredUid] = useState<string | null>(null);
  const [pinnedUid, setPinnedUid] = useState<string | null>(null);
  const [anchor, setAnchor] = useState<TooltipAnchor>({ left: 16, top: 96 });
  const [batchMaxRarity, setBatchMaxRarity] = useState<BatchSalvageMaxRarity>('rare');
  const [batchOtherSectOnly, setBatchOtherSectOnly] = useState(false);
  const [confirmBatch, setConfirmBatch] = useState(false);

  const panelRef = useRef<HTMLElement | null>(null);
  const tooltipRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setConfirmBatch(false);
  }, [batchMaxRarity, batchOtherSectOnly, self?.inventory.length]);

  const updateAnchorFromElement = useCallback((el: HTMLElement) => {
    const panelRect = panelRef.current?.getBoundingClientRect();
    const slotRect = el.getBoundingClientRect();
    setAnchor(computeTooltipPosition(panelRect, slotRect));
  }, []);

  // 物品被消耗/穿戴/出售离开背包时自动清理失效的固定或悬停 ID
  useEffect(() => {
    if (!self) return;
    if (pinnedUid && !self.inventory.some((x) => x.uid === pinnedUid)) {
      setPinnedUid(null);
    }
    if (hoveredUid && !self.inventory.some((x) => x.uid === hoveredUid)) {
      setHoveredUid(null);
    }
  }, [self, pinnedUid, hoveredUid]);

  // 固定态下点击背包面板与信息框外部区域时取消固定
  useEffect(() => {
    if (!pinnedUid) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (panelRef.current?.contains(target)) return;
      if (tooltipRef.current?.contains(target)) return;
      setPinnedUid(null);
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [pinnedUid]);

  if (!self) return null;

  const tooltipTarget = resolveInventoryTooltipTarget(
    self.inventory,
    hoveredUid,
    pinnedUid,
  );

  const slots = Array.from(
    { length: MAX_INVENTORY_SLOTS },
    (_, idx) => self.inventory[idx] ?? null,
  );

  const batchPreview = previewBatchSalvage(self.inventory, batchMaxRarity, {
    sect: self.sect,
    otherSectOnly: batchOtherSectOnly,
  });
  const batchYieldText = [
    batchPreview.fragments > 0 ? `碎片×${batchPreview.fragments}` : '',
    batchPreview.rerollStones > 0 ? `洗练石×${batchPreview.rerollStones}` : '',
    batchPreview.refinedIron > 0 ? `精铁×${batchPreview.refinedIron}` : '',
    batchPreview.coldCrystal > 0 ? `玄冰晶×${batchPreview.coldCrystal}` : '',
    batchPreview.silver > 0 ? `碎银+${batchPreview.silver.toLocaleString()}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <>
      <section
        ref={panelRef}
        role="dialog"
        aria-label="背包面板"
        className="inksnow-scroll-modal inksnow-theme-paper inksnow-fade-up pointer-events-auto relative flex h-auto max-h-[calc(100vh-168px)] w-[356px] max-w-[calc(100vw-1.5rem)] flex-col overflow-hidden rounded-xl border-x-[3px] border-[#6c5132]"
      >
        <CornerOrnaments tone="jade" />

        <div className="relative flex shrink-0 items-center justify-between gap-2 border-b border-[rgba(107,82,52,0.26)] bg-gradient-to-b from-[#efe3c6]/90 to-[#e7d6b1]/60 px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <SealStamp text="行囊" tone="gold" />
            <div className="min-w-0">
              <h2 className="font-serif-wuxia truncate text-base font-bold tracking-wide text-[#241b12]">
                随身背包
              </h2>
              <p className="mt-0.5 truncate text-[11px] text-[#665540]">
                格位 {self.inventory.length} / {MAX_INVENTORY_SLOTS} · 碎银{' '}
                <span className="font-bold text-[#7c5211]">
                  {self.gold.toLocaleString()} 两
                </span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setInventoryPanelOpen(false)}
            aria-label="关闭背包面板"
            className="inksnow-close-seal h-7 w-7 shrink-0 rounded-full text-xs font-bold leading-none"
          >
            ✕
          </button>
        </div>

        {/* 固定 60 格（6 列 × 10 行） */}
        <div
          className="inksnow-scroll min-h-0 flex-1 overflow-y-auto px-4 py-3"
          onMouseLeave={() => setHoveredUid(null)}
        >
          <div className="grid grid-cols-6 gap-[5px]">
            {slots.map((item, idx) => {
              if (!item) {
                return (
                  <button
                    key={`empty-${idx}`}
                    type="button"
                    aria-label={`空格子 ${idx + 1}`}
                    onClick={() => setPinnedUid(null)}
                    onMouseEnter={() => {
                      if (!pinnedUid) setHoveredUid(null);
                    }}
                    className="h-[46px] rounded-lg border border-[rgba(107,82,52,0.22)] bg-[#e8dcc2]/72 shadow-[inset_0_1px_3px_rgba(64,48,26,0.12)] transition hover:border-[#3f7c66]/60"
                  />
                );
              }

              const tpl = ITEM_TEMPLATES[item.itemId];
              const displayName = tpl ? getItemDisplayName(tpl, self.faction) : item.itemId;
              const iconUrl = getItemIconUrl(item.itemId, self.faction);
              const isPinned = pinnedUid === item.uid;
              const isHovered = !pinnedUid && hoveredUid === item.uid;
              const rarityHex = PAPER_RARITY_COLORS[item.rarity];
              const unusableReason = tpl
                ? getItemUnusableReason(tpl, self.sect, self.level)
                : null;
              const isUnusable = Boolean(unusableReason);
              const compare = isUnusable
                ? 'none'
                : compareEquipmentToEquipped(item, self.sect, self.equipped);

              const borderColor = isUnusable
                ? isPinned
                  ? '#ff7b6b'
                  : '#e05a47'
                : isPinned
                  ? '#f2cf82'
                  : isHovered
                    ? '#f2cf82aa'
                    : `${rarityHex}66`;

              const slotBgClass = isUnusable
                ? isPinned
                  ? 'bg-[#d96152]/40 shadow-[0_0_8px_rgba(200,67,51,0.38)]'
                  : 'bg-[#e37365]/26 hover:bg-[#d96152]/36'
                : isPinned
                  ? 'bg-[#f4dfb0] shadow-[0_0_10px_rgba(184,132,45,0.35)]'
                  : 'bg-[#faf3e2]/92 shadow-[inset_0_1px_0_rgba(255,255,255,0.75)] hover:bg-[#fffaf0]';

              return (
                <button
                  key={item.uid}
                  type="button"
                  aria-label={`${item.enhanceLevel > 0 ? `+${item.enhanceLevel} ` : ''}${displayName}${item.locked ? '（已锁定）' : ''}${unusableReason ? `（${unusableReason}）` : ''}`}
                  onMouseEnter={(e) => {
                    if (!pinnedUid) {
                      setHoveredUid(item.uid);
                      updateAnchorFromElement(e.currentTarget);
                    }
                  }}
                  onMouseLeave={() => {
                    setHoveredUid((cur) => (cur === item.uid ? null : cur));
                  }}
                  onClick={(e) => {
                    if (pinnedUid === item.uid) {
                      setPinnedUid(null);
                    } else {
                      setPinnedUid(item.uid);
                      updateAnchorFromElement(e.currentTarget);
                    }
                  }}
                  onDoubleClick={() => {
                    if (!tpl) return;
                    if (tpl.category === 'consumable') {
                      zoneClient.sendUseItem(item.itemId);
                    } else if (isEquippableCategory(tpl.category)) {
                      zoneClient.sendEquipItem(item.uid);
                    }
                  }}
                  style={{ borderColor }}
                  className={`relative flex h-[46px] items-center justify-center rounded-lg border transition ${slotBgClass}`}
                >
                  {iconUrl ? (
                    <img
                      src={iconUrl}
                      alt={displayName}
                      className="h-8 w-8 object-contain"
                    />
                  ) : (
                    <span
                      className="font-serif-wuxia text-sm font-bold"
                      style={{ color: rarityHex }}
                    >
                      {tpl ? getItemFallbackGlyph(tpl.category) : '物'}
                    </span>
                  )}

                  {item.enhanceLevel > 0 && (
                    <span className="pointer-events-none absolute left-0.5 top-0.5 rounded px-1 py-px text-[9px] font-bold leading-none inksnow-slot-pill-gold">
                      +{item.enhanceLevel}
                    </span>
                  )}

                  {item.locked && (
                    <span
                      aria-label="已锁定"
                      className="pointer-events-none absolute bottom-0.5 left-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-full border border-[#f2cf82]/80 bg-[#2b2012]/90 shadow-[0_1px_2px_rgba(0,0,0,0.6)]"
                    >
                      <svg viewBox="0 0 12 12" className="h-2.5 w-2.5" aria-hidden="true">
                        <path
                          d="M3.5 5V3.8a2.5 2.5 0 0 1 5 0V5h.7c.44 0 .8.36.8.8v4.1a.8.8 0 0 1-.8.8H2.8a.8.8 0 0 1-.8-.8V5.8c0-.44.36-.8.8-.8h.7Zm1.2 0h2.6V3.8a1.3 1.3 0 0 0-2.6 0V5Z"
                          fill="#f6dfad"
                        />
                      </svg>
                    </span>
                  )}

                  {compare === 'better' && (
                    <span
                      aria-label="优于当前装备"
                      className="pointer-events-none absolute right-0.5 top-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-[#091812]/85 drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]"
                    >
                      <svg viewBox="0 0 12 12" className="h-2.5 w-2.5" aria-hidden="true">
                        <path d="M6 1.5L10.5 7H7.4V10.5H4.6V7H1.5L6 1.5Z" fill="#4ade80" />
                      </svg>
                    </span>
                  )}

                  {compare === 'worse' && (
                    <span
                      aria-label="弱于当前装备"
                      className="pointer-events-none absolute right-0.5 top-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-[#200b0a]/85 drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]"
                    >
                      <svg viewBox="0 0 12 12" className="h-2.5 w-2.5" aria-hidden="true">
                        <path d="M6 10.5L1.5 5H4.6V1.5H7.4V5H10.5L6 10.5Z" fill="#f87171" />
                      </svg>
                    </span>
                  )}

                  {item.quantity > 1 && (
                    <span className="pointer-events-none absolute bottom-0.5 right-0.5 rounded px-1 py-px text-[10px] font-bold leading-none tabular-nums inksnow-slot-pill-qty">
                      {item.quantity}
                    </span>
                  )}

                  {tpl?.poolCapacity && tpl.poolCapacity > 0 && (() => {
                    const rem = Math.max(
                      0,
                      Math.min(tpl.poolCapacity, item.poolRemaining ?? tpl.poolCapacity),
                    );
                    const pct = Math.max(0, Math.min(100, (rem / tpl.poolCapacity) * 100));
                    const isHpPool = tpl.consumableEffect === 'hp_pool';
                    return (
                      <>
                        <span
                          className={`pointer-events-none absolute bottom-1.5 right-0.5 rounded px-1 py-px text-[9px] font-bold leading-none tabular-nums ${
                            isHpPool ? 'inksnow-slot-pill-hp' : 'inksnow-slot-pill-mp'
                          }`}
                        >
                          {formatPoolAmount(rem)}
                        </span>
                        <span className="pointer-events-none absolute bottom-0.5 left-1 right-1 h-1 overflow-hidden rounded-full bg-[#090e12]/90">
                          <span
                            className={`block h-full ${
                              isHpPool ? 'bg-[#ef5d4f]' : 'bg-[#45bae0]'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </span>
                      </>
                    );
                  })()}
                </button>
              );
            })}
          </div>
        </div>

        {/* 底部一键批量分解栏 */}
        <div className="shrink-0 space-y-1.5 border-t border-[rgba(107,82,52,0.26)] bg-[#eadbc0]/90 px-3.5 py-2.5 text-[#2b2016]">
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1">
              {(
                [
                  ['common', '白'],
                  ['uncommon', '≤绿'],
                  ['rare', '≤蓝'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setBatchMaxRarity(key)}
                  className={`rounded border px-1.5 py-0.5 text-[10.5px] font-bold leading-none transition ${
                    batchMaxRarity === key
                      ? 'inksnow-btn-jade border-[#255d49]'
                      : 'inksnow-paper-btn border-[#a58a66] text-[#4a3b2a]'
                  }`}
                >
                  {label}
                </button>
              ))}
              <label className="ml-1 flex cursor-pointer items-center gap-1 text-[10.5px] font-semibold text-[#4a3b2a]">
                <input
                  type="checkbox"
                  checked={batchOtherSectOnly}
                  onChange={(e) => setBatchOtherSectOnly(e.target.checked)}
                  className="h-3 w-3 accent-[#367a62]"
                />
                仅异派
              </label>
            </div>

            {confirmBatch && batchPreview.count > 0 ? (
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    zoneClient.sendBatchSalvage(batchMaxRarity, batchOtherSectOnly);
                    setConfirmBatch(false);
                  }}
                  className="inksnow-btn-vermilion rounded-md px-2 py-1 text-[10.5px] font-bold leading-none"
                >
                  确认({batchPreview.count})
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmBatch(false)}
                  className="inksnow-paper-btn rounded-md border border-[#9d815c] px-1.5 py-1 text-[10.5px] font-bold leading-none text-[#4a3b2a]"
                >
                  取消
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={batchPreview.count === 0}
                onClick={() => setConfirmBatch(true)}
                className="inksnow-btn-gold shrink-0 rounded-md px-2.5 py-1 text-[11px] font-bold leading-none disabled:cursor-not-allowed disabled:opacity-45"
              >
                一键分解{batchPreview.count > 0 ? ` (${batchPreview.count})` : ''}
              </button>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 text-[10.5px] leading-tight text-[#5a4732] tabular-nums">
            <span className="truncate">
              {batchPreview.count > 0
                ? `预计：${batchYieldText}（锁/强化/紫橙保留）`
                : '无可分解低阶装（锁/+1强化/紫橙保护）'}
            </span>
            <button
              type="button"
              onClick={() => setActiveModal('forge')}
              className="shrink-0 font-bold text-[#1c5e46] underline decoration-[#1c5e46]/45 underline-offset-2 hover:text-[#124030]"
            >
              百炼坊
            </button>
          </div>
        </div>
      </section>

      {tooltipTarget && (
        <div
          ref={tooltipRef}
          role="tooltip"
          style={{
            left: anchor.left,
            top: anchor.top,
            width: TOOLTIP_WIDTH,
          }}
          className={`inksnow-theme-paper fixed z-[60] max-h-[calc(100vh-24px)] overflow-y-auto inksnow-scroll shadow-[0_14px_34px_rgba(24,20,14,0.38)] rounded-xl ${
            tooltipTarget.pinned ? 'pointer-events-auto' : 'pointer-events-none'
          }`}
        >
          <ItemDetailCard
            item={tooltipTarget.item}
            faction={self.faction}
            equipped={self.equipped}
            sect={self.sect}
            playerLevel={self.level}
            opaque
            pinned={tooltipTarget.pinned}
            interactive={tooltipTarget.pinned}
            onDismiss={tooltipTarget.pinned ? () => setPinnedUid(null) : undefined}
          />
        </div>
      )}
    </>
  );
}
