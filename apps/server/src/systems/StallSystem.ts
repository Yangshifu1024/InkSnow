import crypto from 'node:crypto';
import {
  ITEM_TEMPLATES,
  STALL_MAX_PRICE,
  STALL_MAX_SLOTS,
  STALL_MIN_PRICE,
  STALL_TAX_RATE,
  STALL_TITLE_MAX_LEN,
  distance2D,
  isInsideSafeZone,
  type ItemInstance,
  type StallSnapshotDTO,
  type StallSummaryDTO,
} from '@inksnow/shared';
import type { GameRepository } from '../db/repository.js';
import { buildCharacterSnapshotForDb, persistFullPlayer } from './ForgeSystem.js';
import {
  addInventoryItem,
  canAddInventoryItem,
  returnEscrowedItemToInventory,
} from './InventoryHelper.js';
import type { ServerPlayerRuntime } from './types.js';

function sanitizeStallTitle(playerName: string, rawTitle?: string): string {
  const cleaned = String(rawTitle ?? '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return `${playerName}的江湖小摊`;
  return cleaned.slice(0, STALL_TITLE_MAX_LEN);
}

export function buildStallSnapshot(
  player: ServerPlayerRuntime,
): StallSnapshotDTO | null {
  if (!player.stall) return null;
  return {
    ownerCharacterId: player.characterId,
    ownerName: player.name,
    ownerLevel: player.level,
    title: player.stall.title,
    mapId: player.mapId,
    x: player.x,
    z: player.z,
    slots: player.stall.slots.map((s) => ({
      slotIndex: s.slotIndex,
      item: s.item,
      price: s.price,
    })),
  };
}

export function listActiveStalls(
  players: Iterable<ServerPlayerRuntime>,
): StallSummaryDTO[] {
  const res: StallSummaryDTO[] = [];
  for (const p of players) {
    if (!p.stall) continue;
    res.push({
      ownerCharacterId: p.characterId,
      ownerName: p.name,
      ownerLevel: p.level,
      title: p.stall.title,
      itemCount: p.stall.slots.length,
      x: p.x,
      z: p.z,
    });
  }
  return res;
}

export function openStall(
  player: ServerPlayerRuntime,
  rawTitle?: string,
): { ok: boolean; message: string } {
  if (player.isDead) {
    return { ok: false, message: '重伤状态下无法摆摊' };
  }
  if (
    player.mapId !== 'starter_village' ||
    !isInsideSafeZone('starter_village', player.x, player.z)
  ) {
    return { ok: false, message: '仅可在青墨镇安全区广场摆摊' };
  }
  if (player.autoSettings.autoHunt) {
    return { ok: false, message: '挂机中无法摆摊，请先停止挂机' };
  }

  const title = sanitizeStallTitle(player.name, rawTitle);
  player.pendingMove = null;
  player.isMeditating = false;
  player.isDancing = false;
  player.isQinggongActive = false;

  if (player.stall) {
    player.stall.title = title;
    return { ok: true, message: `摊位招牌已更新为「${title}」` };
  }

  player.stall = {
    title,
    slots: [],
  };
  return { ok: true, message: `已开启个人摊位「${title}」，可上架最多 ${STALL_MAX_SLOTS} 件货品` };
}

export function addStallItem(params: {
  repo: GameRepository;
  player: ServerPlayerRuntime;
  itemUid: string;
  price: number;
  quantity?: number;
}): { ok: boolean; message: string } {
  const { repo, player, itemUid } = params;
  if (!player.stall) {
    return { ok: false, message: '请先开启摊位后再上架货品' };
  }
  if (
    player.mapId !== 'starter_village' ||
    !isInsideSafeZone('starter_village', player.x, player.z)
  ) {
    return { ok: false, message: '仅可在青墨镇安全区广场上架货品' };
  }
  if (player.stall.slots.length >= STALL_MAX_SLOTS) {
    return { ok: false, message: `摊位货架已满（上限 ${STALL_MAX_SLOTS} 格）` };
  }

  const price = Math.floor(Number(params.price));
  if (!Number.isFinite(price) || price < STALL_MIN_PRICE || price > STALL_MAX_PRICE) {
    return {
      ok: false,
      message: `单价需为 ${STALL_MIN_PRICE} ~ ${STALL_MAX_PRICE.toLocaleString()} 两之间的正整数`,
    };
  }

  const bagIndex = player.inventory.findIndex((x) => x.uid === itemUid);
  if (bagIndex === -1) {
    return { ok: false, message: '仅可上架随身背包内未穿戴的物品' };
  }

  const bagItem = player.inventory[bagIndex];
  if (bagItem.locked) {
    return { ok: false, message: '该物品已锁定，请先解锁后再上架摆摊' };
  }
  const tpl = ITEM_TEMPLATES[bagItem.itemId];
  if (!tpl) {
    return { ok: false, message: '未知物品，无法上架' };
  }
  if (tpl.category === 'quest') {
    return { ok: false, message: '任务物品不可摆摊交易' };
  }

  let listedItem: ItemInstance;
  if (tpl.stackable && bagItem.quantity > 1) {
    const requestedQty =
      params.quantity === undefined
        ? bagItem.quantity
        : Math.floor(Number(params.quantity));
    if (!Number.isFinite(requestedQty) || requestedQty < 1 || requestedQty > bagItem.quantity) {
      return { ok: false, message: `上架数量需在 1 ~ ${bagItem.quantity} 之间` };
    }
    if (requestedQty < bagItem.quantity) {
      bagItem.quantity -= requestedQty;
      listedItem = {
        ...bagItem,
        uid: crypto.randomUUID(),
        equippedSlot: null,
        quantity: requestedQty,
      };
    } else {
      player.inventory.splice(bagIndex, 1);
      listedItem = { ...bagItem, equippedSlot: null };
    }
  } else {
    player.inventory.splice(bagIndex, 1);
    listedItem = { ...bagItem, equippedSlot: null, quantity: 1 };
  }

  const usedIndices = new Set(player.stall.slots.map((s) => s.slotIndex));
  let slotIndex = 0;
  while (usedIndices.has(slotIndex) && slotIndex < STALL_MAX_SLOTS) {
    slotIndex++;
  }

  player.stall.slots.push({
    slotIndex,
    item: listedItem,
    price,
  });
  player.stall.slots.sort((a, b) => a.slotIndex - b.slotIndex);
  persistFullPlayer(repo, player);

  return {
    ok: true,
    message: `已上架「${tpl.name}${listedItem.quantity > 1 ? `×${listedItem.quantity}` : ''}」，标价 ${price.toLocaleString()} 两碎银`,
  };
}

export function removeStallItem(params: {
  repo: GameRepository;
  player: ServerPlayerRuntime;
  slotIndex: number;
}): { ok: boolean; message: string } {
  const { repo, player, slotIndex } = params;
  if (!player.stall) {
    return { ok: false, message: '当前未在摆摊' };
  }
  const idx = player.stall.slots.findIndex((s) => s.slotIndex === slotIndex);
  if (idx === -1) {
    return { ok: false, message: '该货架槽位为空或已售出' };
  }
  const [removed] = player.stall.slots.splice(idx, 1);
  returnEscrowedItemToInventory(player, removed.item);
  persistFullPlayer(repo, player);
  const tpl = ITEM_TEMPLATES[removed.item.itemId];
  return {
    ok: true,
    message: `已下架「${tpl?.name ?? removed.item.itemId}」并退回随身背包`,
  };
}

export function closeStall(
  repo: GameRepository,
  player: ServerPlayerRuntime,
): { ok: boolean; message: string } {
  if (!player.stall) {
    return { ok: false, message: '当前未在摆摊' };
  }
  const count = player.stall.slots.length;
  for (const slot of player.stall.slots) {
    returnEscrowedItemToInventory(player, slot.item);
  }
  player.stall = null;
  persistFullPlayer(repo, player);
  return {
    ok: true,
    message: count > 0 ? `已收摊，${count} 格未售货品已全部退回随身背包` : '已收摊休息',
  };
}

export function buyStallItem(params: {
  repo: GameRepository;
  buyer: ServerPlayerRuntime;
  seller: ServerPlayerRuntime;
  slotIndex: number;
}): {
  ok: boolean;
  message: string;
  sellerNotice?: string;
  tax?: number;
  sellerNet?: number;
} {
  const { repo, buyer, seller, slotIndex } = params;
  if (buyer.isDead) {
    return { ok: false, message: '重伤状态下无法购买物品' };
  }
  if (buyer.characterId === seller.characterId) {
    return { ok: false, message: '不能购买自己摊位的货品' };
  }
  if (!seller.stall) {
    return { ok: false, message: '对方已收摊' };
  }
  if (buyer.mapId !== seller.mapId || distance2D(buyer, seller) > 25) {
    return { ok: false, message: '距离摊位太远，请走近后再购买' };
  }

  const slotIdxInArr = seller.stall.slots.findIndex((s) => s.slotIndex === slotIndex);
  if (slotIdxInArr === -1) {
    return { ok: false, message: '该货品已被抢先买走或已下架' };
  }

  const slot = seller.stall.slots[slotIdxInArr];
  if (buyer.gold < slot.price) {
    return { ok: false, message: `碎银不足，需要 ${slot.price.toLocaleString()} 两` };
  }
  if (!canAddInventoryItem(buyer, slot.item)) {
    return { ok: false, message: '随身背包已满，请先清理背包后再购买' };
  }

  const tax = Math.floor(slot.price * STALL_TAX_RATE);
  const sellerNet = slot.price - tax;

  // 事务前快照，确保 DB 异常时双方内存状态可无损回滚
  const buyerGoldPrev = buyer.gold;
  const sellerGoldPrev = seller.gold;
  const buyerInventoryPrev = structuredClone(buyer.inventory);
  const sellerSlotsPrev = structuredClone(seller.stall.slots);

  const purchasedItem: ItemInstance = {
    ...slot.item,
    equippedSlot: null,
  };

  seller.stall.slots.splice(slotIdxInArr, 1);
  buyer.gold -= slot.price;
  seller.gold += sellerNet;
  addInventoryItem(buyer, purchasedItem);

  try {
    repo.executeStallPurchaseTransaction({
      buyer: buildCharacterSnapshotForDb(buyer),
      seller: buildCharacterSnapshotForDb(seller),
      audit: {
        buyerId: buyer.characterId,
        sellerId: seller.characterId,
        itemId: purchasedItem.itemId,
        itemUid: purchasedItem.uid,
        quantity: purchasedItem.quantity,
        price: slot.price,
        tax,
        sellerNet,
      },
    });
  } catch {
    buyer.gold = buyerGoldPrev;
    seller.gold = sellerGoldPrev;
    buyer.inventory = buyerInventoryPrev;
    if (seller.stall) {
      seller.stall.slots = sellerSlotsPrev;
    }
    return { ok: false, message: '交易落盘失败，已安全回滚，请稍后重试' };
  }

  buyer.dirty = false;
  seller.dirty = false;

  const tpl = ITEM_TEMPLATES[purchasedItem.itemId];
  const itemLabel = `${tpl?.name ?? purchasedItem.itemId}${purchasedItem.quantity > 1 ? `×${purchasedItem.quantity}` : ''}`;

  return {
    ok: true,
    message: `购买「${itemLabel}」成功，花费 ${slot.price.toLocaleString()} 两碎银`,
    sellerNotice: `「${buyer.name}」购买了「${itemLabel}」，实得 ${sellerNet.toLocaleString()} 两（已扣 3% 交易税 ${tax.toLocaleString()} 两）`,
    tax,
    sellerNet,
  };
}
