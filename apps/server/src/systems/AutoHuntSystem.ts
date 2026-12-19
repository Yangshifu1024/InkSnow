import {
  HP_POTION_IDS,
  ITEM_TEMPLATES,
  MP_POTION_IDS,
  QUEST_DEFS,
  SECT_CONFIGS,
  computeItemUnitSellPrice,
  computeSalvageYield,
  isBatchSellableJunkItem,
  isEquipmentCategory,
  resolveAutoPotionItemId,
} from '@inksnow/shared';
import type { GameRepository } from '../db/repository.js';
import { persistFullPlayer } from './ForgeSystem.js';
import { addInventoryById, countInventoryItem } from './InventoryHelper.js';
import type { ServerPlayerRuntime } from './types.js';

export const AUTO_BUY_COOLDOWN_MS = 1_500;
export const AUTO_BUY_WARN_COOLDOWN_MS = 30_000;

export function collectActiveQuestItemIds(player: ServerPlayerRuntime): Set<string> {
  const result = new Set<string>();
  for (const q of player.quests) {
    if (q.status !== 'active') continue;
    const def = QUEST_DEFS[q.questId];
    if (!def) continue;
    for (const obj of def.objectives) {
      if (obj.type === 'collect') {
        result.add(obj.targetId);
      }
    }
  }
  return result;
}

export function countPotionFamily(
  player: ServerPlayerRuntime,
  kind: 'hp' | 'mp',
): number {
  const ids = kind === 'hp' ? HP_POTION_IDS : MP_POTION_IDS;
  let total = 0;
  for (const id of ids) {
    total += countInventoryItem(player, id, true);
  }
  return total;
}

export interface AutoBuyResult {
  bought: boolean;
  qty: number;
  spentGold: number;
  outOfGold: boolean;
  bagFull: boolean;
  itemName?: string;
}

/**
 * 随身远程自动买药（按商店原价扣碎银）：
 * - 当对应药水（含全部档位）持有总量 < minQty 时自动补买至 targetQty；
 * - 碎银不足以买满时尽力购入当前碎银能买的最大数量（至少 1 瓶）；
 * - 碎银连 1 瓶都买不起时返回 outOfGold: true，由调用方按 30s 节流提示并触发补给耗尽保护。
 */
export function tryAutoBuyPotions(params: {
  repo: GameRepository;
  player: ServerPlayerRuntime;
  kind: 'hp' | 'mp';
  now: number;
  force?: boolean;
  onNotice?: (message: string) => void;
  onError?: (message: string) => void;
}): AutoBuyResult {
  const { repo, player, kind, now, force, onNotice, onError } = params;
  const cfg = player.autoSettings;
  const enabled = kind === 'hp' ? cfg.autoBuyHpPotion : cfg.autoBuyMpPotion;
  if (!enabled) {
    return { bought: false, qty: 0, spentGold: 0, outOfGold: false, bagFull: false };
  }
  if (!force && now - (player.lastAutoBuyAt ?? 0) < AUTO_BUY_COOLDOWN_MS) {
    return { bought: false, qty: 0, spentGold: 0, outOfGold: false, bagFull: false };
  }

  const minQty = kind === 'hp' ? cfg.autoBuyHpMinQty : cfg.autoBuyMpMinQty;
  const targetQty = kind === 'hp' ? cfg.autoBuyHpTargetQty : cfg.autoBuyMpTargetQty;
  const tier = kind === 'hp' ? cfg.autoBuyHpTier : cfg.autoBuyMpTier;
  const currentCount = countPotionFamily(player, kind);
  if (currentCount >= minQty) {
    return { bought: false, qty: 0, spentGold: 0, outOfGold: false, bagFull: false };
  }

  const itemId = resolveAutoPotionItemId(kind, tier, player.level);
  const tpl = ITEM_TEMPLATES[itemId];
  if (!tpl || tpl.buyPrice <= 0) {
    return { bought: false, qty: 0, spentGold: 0, outOfGold: false, bagFull: false };
  }

  const desiredQty = Math.max(1, targetQty - currentCount);
  const affordableQty = Math.floor(player.gold / tpl.buyPrice);
  if (affordableQty <= 0) {
    if (now - (player.lastAutoBuyWarnAt ?? 0) >= AUTO_BUY_WARN_COOLDOWN_MS) {
      player.lastAutoBuyWarnAt = now;
      onError?.(`碎银不足，无法自动购买「${tpl.name}」（单价 ${tpl.buyPrice} 两）`);
    }
    return { bought: false, qty: 0, spentGold: 0, outOfGold: true, bagFull: false, itemName: tpl.name };
  }

  const buyQty = Math.min(desiredQty, affordableQty);
  const totalCost = tpl.buyPrice * buyQty;
  const added = addInventoryById(player, itemId, buyQty);
  if (!added) {
    if (now - (player.lastAutoBuyWarnAt ?? 0) >= AUTO_BUY_WARN_COOLDOWN_MS) {
      player.lastAutoBuyWarnAt = now;
      onError?.(`背包空间不足，无法自动购买「${tpl.name}」`);
    }
    return { bought: false, qty: 0, spentGold: 0, outOfGold: false, bagFull: true, itemName: tpl.name };
  }

  player.gold -= totalCost;
  player.lastAutoBuyAt = now;
  persistFullPlayer(repo, player);
  onNotice?.(`自动补药：购入「${tpl.name}」×${buyQty}，花费 ${totalCost} 两碎银`);
  return {
    bought: true,
    qty: buyQty,
    spentGold: totalCost,
    outOfGold: false,
    bagFull: false,
    itemName: tpl.name,
  };
}

export interface AutoDisposeOutcome {
  action: 'keep' | 'salvage' | 'sell';
  soldQty: number;
  goldGained: number;
  fragmentsGained: number;
  rerollGained: number;
  ironGained: number;
  crystalGained: number;
  itemName: string;
}

/**
 * 拾取入包后即时自动分解 / 自动卖出单件物品（仅作用于传入的刚拾取 uid；可传 maxQty 仅卖出并入堆叠的新增数量）：
 * - 铁律保护：已穿戴、已锁定(locked)、已强化(enhanceLevel>0)、含绝世词缀、史诗/绝世装备、以及进行中任务所需收集物绝不处理；
 * - 装备类严格按 common/uncommon/rare 三态策略互斥执行（keep/salvage/sell）；
 * - 非装备战利品杂物仅在 autoSellJunk 开启且通过 isBatchSellableJunkItem 校验时卖出。
 */
export function processAutoDisposeItem(params: {
  player: ServerPlayerRuntime;
  itemUid: string;
  activeCollectItemIds: ReadonlySet<string>;
  maxQty?: number;
}): AutoDisposeOutcome {
  const { player, itemUid, activeCollectItemIds, maxQty } = params;
  const idx = player.inventory.findIndex((x) => x.uid === itemUid);
  if (idx === -1) {
    return { action: 'keep', soldQty: 0, goldGained: 0, fragmentsGained: 0, rerollGained: 0, ironGained: 0, crystalGained: 0, itemName: '' };
  }
  const item = player.inventory[idx];
  const tpl = ITEM_TEMPLATES[item.itemId];
  if (!tpl) {
    return { action: 'keep', soldQty: 0, goldGained: 0, fragmentsGained: 0, rerollGained: 0, ironGained: 0, crystalGained: 0, itemName: item.itemId };
  }

  const keepResult: AutoDisposeOutcome = {
    action: 'keep',
    soldQty: 0,
    goldGained: 0,
    fragmentsGained: 0,
    rerollGained: 0,
    ironGained: 0,
    crystalGained: 0,
    itemName: tpl.name,
  };

  // 严格保护：已穿戴 / 已锁定 / 已强化 / 绝世词缀 / 任务材料
  if (
    item.equippedSlot !== null ||
    item.locked ||
    item.enhanceLevel > 0 ||
    item.legendaryAffixId !== null ||
    activeCollectItemIds.has(item.itemId)
  ) {
    return keepResult;
  }

  const cfg = player.autoSettings;
  if (isEquipmentCategory(tpl.category)) {
    // 若仅是既有堆叠新增差额，装备不可堆叠，直接跳过
    if (maxQty !== undefined) {
      return keepResult;
    }
    // 史诗(epic) 与绝世(legendary) 强制保留
    if (item.rarity !== 'common' && item.rarity !== 'uncommon' && item.rarity !== 'rare') {
      return keepResult;
    }
    const policy = cfg.autoEquipPolicy[item.rarity];
    if (policy === 'keep') {
      return keepResult;
    }
    if (cfg.autoProcessOtherSectOnly) {
      const ownArmorClass = SECT_CONFIGS[player.sect].armorClass;
      const isOtherSect =
        (tpl.sectReq !== undefined && tpl.sectReq !== player.sect) ||
        (tpl.armorClassReq !== undefined && tpl.armorClassReq !== ownArmorClass);
      if (!isOtherSect) {
        return keepResult;
      }
    }

    if (policy === 'salvage') {
      const yieldRes = computeSalvageYield(item);
      player.inventory.splice(idx, 1);
      if (yieldRes.fragments > 0) addInventoryById(player, 'enhance_fragment', yieldRes.fragments);
      if (yieldRes.rerollStones > 0) addInventoryById(player, 'reroll_stone', yieldRes.rerollStones);
      if (yieldRes.refinedIron > 0) addInventoryById(player, 'refined_iron', yieldRes.refinedIron);
      if (yieldRes.coldCrystal > 0) addInventoryById(player, 'cold_crystal', yieldRes.coldCrystal);
      player.gold += yieldRes.silver;
      player.dirty = true;
      return {
        action: 'salvage',
        soldQty: 0,
        goldGained: yieldRes.silver,
        fragmentsGained: yieldRes.fragments,
        rerollGained: yieldRes.rerollStones,
        ironGained: yieldRes.refinedIron,
        crystalGained: yieldRes.coldCrystal,
        itemName: tpl.name,
      };
    }

    const unitSell = computeItemUnitSellPrice(item, tpl);
    if (unitSell <= 0) return keepResult;
    const goldGained = unitSell * item.quantity;
    player.inventory.splice(idx, 1);
    player.gold += goldGained;
    player.dirty = true;
    return {
      action: 'sell',
      soldQty: item.quantity,
      goldGained,
      fragmentsGained: 0,
      rerollGained: 0,
      ironGained: 0,
      crystalGained: 0,
      itemName: tpl.name,
    };
  }

  // 非装备普通战利品杂物自动卖出（支持仅卖出并入既有堆叠的新增数量）
  if (cfg.autoSellJunk && isBatchSellableJunkItem(item)) {
    const unitSell = computeItemUnitSellPrice(item, tpl);
    if (unitSell <= 0) return keepResult;
    const sellQty =
      maxQty !== undefined
        ? Math.min(item.quantity, Math.max(0, Math.floor(maxQty)))
        : item.quantity;
    if (sellQty <= 0) return keepResult;
    const goldGained = unitSell * sellQty;
    item.quantity -= sellQty;
    if (item.quantity <= 0) {
      player.inventory.splice(idx, 1);
    }
    player.gold += goldGained;
    player.dirty = true;
    return {
      action: 'sell',
      soldQty: sellQty,
      goldGained,
      fragmentsGained: 0,
      rerollGained: 0,
      ironGained: 0,
      crystalGained: 0,
      itemName: tpl.name,
    };
  }

  return keepResult;
}
