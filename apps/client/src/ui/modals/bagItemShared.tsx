import {
  BLADE_LEGENDARY_AFFIXES,
  ITEM_TEMPLATES,
  RARITY_LABELS,
  computeItemUnitSellPrice,
  getItemDisplayName,
  type EquipmentSlot,
  type Faction,
  type ItemCategory,
  type ItemInstance,
  type SectId,
} from '@inksnow/shared';
import { zoneClient } from '../../net/colyseusClient.js';
import { SealStamp } from '../components/WuxiaChrome.js';
import { getItemIconUrl } from '../itemIcons.js';
import { PAPER_RARITY_COLORS } from '../rarityColors.js';
import {
  buildEquipmentComparison,
  getEquipmentSectLabel,
  getItemUnusableReason,
  getUnusableSectReason,
} from './inventoryHelpers.js';

export { getEquipmentSectLabel };

export const SLOT_LABELS: Array<{ slot: EquipmentSlot; label: string }> = [
  { slot: 'weapon', label: '主手重刀' },
  { slot: 'armor', label: '江湖战袍' },
  { slot: 'gloves', label: '护腕臂铠' },
  { slot: 'boots', label: '疾风战靴' },
  { slot: 'accessory', label: '护心玉佩' },
  { slot: 'cloak', label: '侠客披风' },
];

export const AFFIX_NAMES: Record<string, string> = {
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

export function getItemFallbackGlyph(category: ItemCategory): string {
  switch (category) {
    case 'consumable':
      return '丹';
    case 'material':
      return '材';
    case 'quest':
      return '任';
    case 'weapon':
      return '兵';
    case 'armor':
      return '袍';
    case 'gloves':
      return '腕';
    case 'boots':
      return '靴';
    case 'accessory':
      return '玉';
    case 'cloak':
      return '披';
  }
}

export function isEquippableCategory(category: ItemCategory): category is EquipmentSlot {
  return (
    category !== 'consumable' &&
    category !== 'material' &&
    category !== 'quest'
  );
}

interface ItemDetailCardProps {
  item: ItemInstance;
  faction: Faction;
  equipped: Partial<Record<EquipmentSlot, ItemInstance>>;
  sect?: SectId;
  playerLevel?: number;
  pinned?: boolean;
  interactive?: boolean;
  readOnlyInspect?: boolean;
  compact?: boolean;
  opaque?: boolean;
  onDismiss?: () => void;
}

export function ItemDetailCard({
  item,
  faction,
  equipped,
  sect,
  playerLevel,
  pinned = false,
  interactive = true,
  readOnlyInspect = false,
  compact = false,
  opaque = false,
  onDismiss,
}: ItemDetailCardProps) {
  const tpl = ITEM_TEMPLATES[item.itemId];
  if (!tpl) return null;

  const isEquipped = Boolean(item.equippedSlot);
  const iconUrl = getItemIconUrl(item.itemId, faction);
  const canEquip = !isEquipped && isEquippableCategory(tpl.category);
  const sectUnusableReason = canEquip && sect ? getUnusableSectReason(tpl, sect) : null;
  const unusableReason =
    !isEquipped && sect ? getItemUnusableReason(tpl, sect, playerLevel) : null;
  const comparedEq =
    canEquip && !sectUnusableReason && !readOnlyInspect
      ? equipped[tpl.category as EquipmentSlot]
      : undefined;
  const unitSellPrice = computeItemUnitSellPrice(item, tpl);
  const sectLabel = getEquipmentSectLabel(tpl);
  const sectMismatch = Boolean(sectUnusableReason);
  const levelMismatch = Boolean(
    playerLevel !== undefined &&
      tpl.levelReq > 1 &&
      playerLevel < tpl.levelReq &&
      (canEquip || tpl.category === 'consumable'),
  );
  const poolCap = tpl.poolCapacity ?? 0;
  const isPoolItem = poolCap > 0 && (tpl.consumableEffect === 'hp_pool' || tpl.consumableEffect === 'mp_pool');
  const poolRem = isPoolItem ? Math.max(0, Math.min(poolCap, item.poolRemaining ?? poolCap)) : 0;
  const poolPct = poolCap > 0 ? Math.max(0, Math.min(100, (poolRem / poolCap) * 100)) : 0;

  return (
    <div
      className={
        compact
          ? 'text-[11px] leading-snug'
          : opaque
            ? 'inksnow-paper-panel inksnow-theme-paper rounded-xl border-[#6b5234] p-3 text-xs shadow-[0_14px_34px_rgba(24,20,14,0.38)]'
            : 'inksnow-lacquer-subcard rounded-xl p-3 text-xs'
      }
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {iconUrl ? (
            <img
              src={iconUrl}
              alt=""
              className={`${compact ? 'h-8 w-8' : 'h-9 w-9'} shrink-0 rounded-lg border border-[rgba(107,82,52,0.35)] bg-[#efe4cb] object-contain p-0.5`}
            />
          ) : (
            <span
              className={`${compact ? 'h-8 w-8 text-xs' : 'h-9 w-9 text-sm'} flex shrink-0 items-center justify-center rounded-lg border border-[rgba(107,82,52,0.35)] bg-[#efe4cb] font-serif-wuxia font-bold`}
              style={{ color: PAPER_RARITY_COLORS[item.rarity] }}
            >
              {getItemFallbackGlyph(tpl.category)}
            </span>
          )}
          <div className="min-w-0">
            <div
              className={`${compact ? 'text-xs' : 'text-sm'} truncate font-serif-wuxia font-bold`}
              style={{ color: PAPER_RARITY_COLORS[item.rarity] }}
            >
              {item.enhanceLevel > 0 ? `+${item.enhanceLevel} ` : ''}
              {getItemDisplayName(tpl, faction)}
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-[#b6aa96]">
              <span>{RARITY_LABELS[item.rarity]}</span>
              {tpl.levelReq > 1 && (
                <span className={levelMismatch ? 'font-semibold text-[#ff9c90]' : undefined}>
                  · Lv.{tpl.levelReq}
                </span>
              )}
              {item.quantity > 1 && <span>· 数量 {item.quantity}</span>}
              {item.locked && (
                <span className="rounded border border-[#b8842d]/60 bg-[#f5e3b8] px-1.5 py-0.5 font-semibold text-[#784e0e]">
                  已锁定
                </span>
              )}
              {sectLabel && (
                <span
                  className={`rounded border px-1.5 py-0.5 font-medium ${
                    sectMismatch
                      ? 'border-[#c84333]/55 bg-[#f7dad6] text-[#962519]'
                      : 'border-[#3f7c66]/45 bg-[#e1efe8] text-[#1f5e46]'
                  }`}
                >
                  {sectLabel}
                </span>
              )}
            </div>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {pinned && (
            <span className="rounded border border-[#f2cf82]/45 bg-[#d9a74a]/20 px-1.5 py-0.5 text-[10px] font-medium text-[#f6dfad]">
              已固定
            </span>
          )}
          {!compact && !pinned && (
            <SealStamp text={RARITY_LABELS[item.rarity]} tone="gold" size="sm" />
          )}
          {onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              className="inksnow-paper-btn rounded px-1.5 py-0.5 text-[10px] font-semibold"
            >
              收起
            </button>
          )}
        </div>
      </div>

      {unusableReason && (
        <div className="mt-1.5 rounded-lg border border-[#c84333]/55 bg-[#f9deda] px-2 py-1 text-[10px] font-bold text-[#942216]">
          {unusableReason}
        </div>
      )}

      <p className={`${compact ? 'mt-1.5 text-[10px]' : 'mt-1.5 text-[11px]'} leading-relaxed text-[#b6aa96]`}>
        {tpl.description}
      </p>

      {isPoolItem && (
        <div
          className={`mt-2 rounded-lg border px-2 py-1.5 text-[10px] ${
            tpl.consumableEffect === 'hp_pool'
              ? 'border-[#c84333]/40 bg-[#fae5e2] text-[#8f271b]'
              : 'border-[#2f7f9e]/40 bg-[#e2f0f6] text-[#1a566e]'
          }`}
        >
          <div className="flex items-center justify-between gap-2 font-semibold tabular-nums">
            <span>{tpl.consumableEffect === 'hp_pool' ? '气血储备' : '内力储备'}</span>
            <span>
              {poolRem.toLocaleString()} / {poolCap.toLocaleString()}
            </span>
          </div>
          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[#3b3024]/80">
            <div
              className={`h-full transition-all ${
                tpl.consumableEffect === 'hp_pool'
                  ? 'bg-gradient-to-r from-[#b83227] to-[#f27163]'
                  : 'bg-gradient-to-r from-[#267ea0] to-[#6cd2ee]'
              }`}
              style={{ width: `${poolPct}%` }}
            />
          </div>
        </div>
      )}

      {tpl.factionNames && !compact && (
        <p className="mt-1 text-[10px] font-medium text-[#9de1f5]">
          正邪通用 · 随阵营幻化形态（青云：{tpl.factionNames.righteous} / 赤霄：{tpl.factionNames.evil}）
        </p>
      )}

      <div className={`${compact ? 'mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[10px]' : 'mt-2 space-y-0.5 text-[11px]'} text-[#f4ede0]`}>
        {tpl.atkMin !== undefined && (
          <div>
            攻击：{tpl.atkMin}–{tpl.atkMax}
          </div>
        )}
        {tpl.def !== undefined && <div>防御：+{tpl.def}</div>}
        {tpl.hpBonus !== undefined && <div>气血：+{tpl.hpBonus}</div>}
        {tpl.mpBonus !== undefined && <div>内力：+{tpl.mpBonus}</div>}
      </div>

      {item.affixes.length > 0 && (
        <div className={`${compact ? 'mt-1.5 flex flex-wrap gap-x-2.5 gap-y-0.5 text-[10px]' : 'mt-2 border-t border-[rgba(216,178,108,0.16)] pt-1.5 text-[11px]'}`}>
          {!compact && (
            <div className="mb-0.5 text-[10px] font-semibold text-[#9de1f5]">
              附加词条：
            </div>
          )}
          {item.affixes.map((ax, i) => (
            <div key={i} className="text-[#9ae3c8]">
              · {AFFIX_NAMES[ax.type] ?? ax.type} +{ax.value}
            </div>
          ))}
        </div>
      )}

      {item.legendaryAffixId && (
        <div className={`${compact ? 'mt-1.5 p-1.5 text-[10px]' : 'mt-2 p-2 text-[11px]'} rounded-lg border border-[#d9a74a]/45 bg-[#d9a74a]/12 text-[#f6dfad]`}>
          <div className="font-semibold">
            绝世专属 · {BLADE_LEGENDARY_AFFIXES[item.legendaryAffixId]?.name}
          </div>
          {!compact && (
            <div className="mt-0.5 text-[10px] text-[#e5d5b3]">
              {BLADE_LEGENDARY_AFFIXES[item.legendaryAffixId]?.description}
            </div>
          )}
        </div>
      )}

      {comparedEq &&
        (() => {
          const curTpl = ITEM_TEMPLATES[comparedEq.itemId];
          const comparison = buildEquipmentComparison(item, comparedEq);
          const absScore = Math.abs(comparison.scoreDiff);
          const scoreDisplay =
            absScore < 1
              ? Math.round(absScore * 10) / 10
              : Math.max(1, Math.round(absScore));
          return (
            <div className={`${compact ? 'mt-1.5 p-1.5' : 'mt-2 p-2'} rounded-lg border border-[#2f7f9e]/38 bg-[#e5f1f6] text-[10px]`}>
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0 truncate font-semibold text-[#1a566e]">
                  对比已穿戴（原始属性）：{comparedEq.enhanceLevel > 0 ? `+${comparedEq.enhanceLevel} ` : ''}
                  {curTpl ? getItemDisplayName(curTpl, faction) : comparedEq.itemId}
                </div>
                <span
                  className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                    comparison.verdict === 'better'
                      ? 'bg-[#d5ece1] text-[#1a6247]'
                      : comparison.verdict === 'worse'
                        ? 'bg-[#f8dad6] text-[#9e261a]'
                        : 'bg-[#e3dac4] text-[#5e5242]'
                  }`}
                >
                  {comparison.verdict === 'better'
                    ? `评分 +${scoreDisplay}`
                    : comparison.verdict === 'worse'
                      ? `评分 -${scoreDisplay}`
                      : '评分持平'}
                </span>
              </div>
              <div className="mt-1 flex flex-wrap gap-1">
                {comparison.deltas.length === 0 ? (
                  <span className="rounded bg-[#e3dac4] px-1.5 py-0.5 text-[10px] font-semibold text-[#5e5242]">
                    原始属性完全一致
                  </span>
                ) : (
                  comparison.deltas.map((d) => (
                    <span
                      key={d.key}
                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                        d.delta > 0
                          ? 'bg-[#d5ece1] text-[#1a6247]'
                          : 'bg-[#f8dad6] text-[#9e261a]'
                      }`}
                    >
                      {d.label} {d.delta > 0 ? `+${d.delta}` : d.delta}
                      {d.suffix ?? ''}
                    </span>
                  ))
                )}
              </div>
            </div>
          );
        })()}

      {interactive ? (
        <div className={`${compact ? 'mt-2' : 'mt-2.5'} flex flex-wrap gap-1.5`}>
          {isEquipped ? (
            <>
              <button
                type="button"
                onClick={() =>
                  item.equippedSlot && zoneClient.sendUnequipSlot(item.equippedSlot)
                }
                className="inksnow-btn-ink rounded-lg px-2.5 py-1 text-[11px] font-semibold"
              >
                卸下至背包
              </button>
              <button
                type="button"
                onClick={() => zoneClient.sendToggleItemLock(item.uid, !item.locked)}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                  item.locked ? 'inksnow-btn-gold' : 'inksnow-btn-ink'
                }`}
              >
                {item.locked ? '解锁' : '锁定'}
              </button>
            </>
          ) : (
            <>
              {tpl.category === 'consumable' && (
                <button
                  type="button"
                  disabled={Boolean(unusableReason)}
                  onClick={() => zoneClient.sendUseItem(item.itemId)}
                  className={`rounded-lg px-3 py-1 text-[11px] font-semibold ${
                    unusableReason
                      ? 'cursor-not-allowed border border-[#c84333]/40 bg-[#f6dad6] text-[#942216]'
                      : 'inksnow-btn-jade'
                  }`}
                >
                  {unusableReason ? `需 Lv.${tpl.levelReq}` : '使用'}
                </button>
              )}
              {canEquip && (
                <button
                  type="button"
                  disabled={Boolean(unusableReason)}
                  onClick={() => zoneClient.sendEquipItem(item.uid)}
                  className={`rounded-lg px-3 py-1 text-[11px] font-semibold ${
                    unusableReason
                      ? 'cursor-not-allowed border border-[#c84333]/40 bg-[#f6dad6] text-[#942216]'
                      : 'inksnow-btn-azure'
                  }`}
                >
                  {sectUnusableReason
                    ? '无法穿戴'
                    : levelMismatch
                      ? `需 Lv.${tpl.levelReq}`
                      : '穿戴'}
                </button>
              )}
              <button
                type="button"
                onClick={() => zoneClient.sendToggleItemLock(item.uid, !item.locked)}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                  item.locked ? 'inksnow-btn-gold' : 'inksnow-btn-ink'
                }`}
              >
                {item.locked ? '解锁' : '锁定'}
              </button>
              {unitSellPrice > 0 &&
                (item.locked ? (
                  <button
                    type="button"
                    disabled
                    className="cursor-not-allowed rounded-lg border border-[#b8842d]/45 bg-[#efe4cb] px-2.5 py-1 text-[11px] text-[#8a7048]"
                  >
                    已锁定不可卖
                  </button>
                ) : item.quantity > 1 ? (
                  <>
                    <button
                      type="button"
                      onClick={() => zoneClient.sendSellItem(item.uid, 1)}
                      className="inksnow-btn-ink rounded-lg border-[#e05a47]/45 px-2.5 py-1 text-[11px] text-[#ffb4a9] hover:border-[#e05a47]"
                    >
                      卖 1 个 (+{unitSellPrice.toLocaleString()}两)
                    </button>
                    <button
                      type="button"
                      onClick={() => zoneClient.sendSellItem(item.uid, item.quantity)}
                      className="inksnow-btn-vermilion rounded-lg px-2.5 py-1 text-[11px] font-semibold"
                    >
                      卖出全部 (+{(unitSellPrice * item.quantity).toLocaleString()}两)
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => zoneClient.sendSellItem(item.uid, 1)}
                    className="inksnow-btn-ink rounded-lg border-[#e05a47]/45 px-2.5 py-1 text-[11px] text-[#ffb4a9] hover:border-[#e05a47]"
                  >
                    卖店 (+{unitSellPrice.toLocaleString()}两)
                  </button>
                ))}
            </>
          )}
        </div>
      ) : readOnlyInspect ? null : (
        <div className="mt-2 border-t border-[rgba(216,178,108,0.14)] pt-1.5 text-[10px] text-[#948977]">
          点击物品格可固定信息框并操作 · 双击快速穿戴/使用
        </div>
      )}
    </div>
  );
}
