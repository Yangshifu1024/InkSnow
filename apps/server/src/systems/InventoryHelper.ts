import crypto from 'node:crypto';
import {
  ITEM_TEMPLATES,
  LEGENDARY_AFFIXES_BY_SECT,
  MAX_INVENTORY_SLOTS,
  rollItemAffixes,
  type EquipmentSlot,
  type ItemInstance,
  type ItemRarity,
  type LegendaryAffixId,
  type SectId,
} from '@inksnow/shared';
import type { ServerPlayerRuntime } from './types.js';

export function createItemInstance(params: {
  itemId: string;
  quantity?: number;
  rarity?: ItemRarity;
  enhanceLevel?: number;
  sect?: SectId;
  rng?: () => number;
}): ItemInstance {
  const tpl = ITEM_TEMPLATES[params.itemId];
  if (!tpl) {
    throw new Error(`未知物品模板: ${params.itemId}`);
  }
  const rarity = params.rarity ?? tpl.rarity;
  const isEquip =
    tpl.category === 'weapon' ||
    tpl.category === 'armor' ||
    tpl.category === 'gloves' ||
    tpl.category === 'boots' ||
    tpl.category === 'accessory' ||
    tpl.category === 'cloak';

  const affixes = isEquip
    ? rollItemAffixes({
        slot: tpl.category as EquipmentSlot,
        rarity,
        levelReq: tpl.levelReq,
        rng: params.rng,
      })
    : [];

  let legendaryAffixId: LegendaryAffixId | null = null;
  if (
    rarity === 'legendary' &&
    (tpl.category === 'weapon' || tpl.category === 'accessory')
  ) {
    const rng = params.rng ?? Math.random;
    const pool =
      LEGENDARY_AFFIXES_BY_SECT[tpl.sectReq ?? params.sect ?? 'blade'] ??
      LEGENDARY_AFFIXES_BY_SECT.blade;
    legendaryAffixId = pool[Math.floor(rng() * pool.length)];
  }

  return {
    uid: crypto.randomUUID(),
    itemId: tpl.id,
    slotType: tpl.category,
    equippedSlot: null,
    quantity: tpl.stackable ? Math.max(1, params.quantity ?? 1) : 1,
    rarity,
    enhanceLevel: isEquip && tpl.enhanceable ? (params.enhanceLevel ?? 0) : 0,
    blessing: 0,
    affixes,
    legendaryAffixId,
    lockedRerollIndex: null,
    ...(tpl.poolCapacity && tpl.poolCapacity > 0
      ? { poolRemaining: tpl.poolCapacity }
      : {}),
  };
}

export function countInventoryItem(
  player: ServerPlayerRuntime,
  itemId: string,
  includeLocked = false,
): number {
  let total = 0;
  for (const item of player.inventory) {
    if (item.itemId === itemId && (includeLocked || !item.locked)) {
      total += item.quantity;
    }
  }
  return total;
}

export function consumeInventoryItem(
  player: ServerPlayerRuntime,
  itemId: string,
  count: number,
): boolean {
  if (count <= 0) return true;
  if (countInventoryItem(player, itemId) < count) return false;
  let remaining = count;
  for (let i = player.inventory.length - 1; i >= 0 && remaining > 0; i--) {
    const item = player.inventory[i];
    if (item.itemId !== itemId || item.locked) continue;
    const take = Math.min(item.quantity, remaining);
    item.quantity -= take;
    remaining -= take;
    if (item.quantity <= 0) {
      player.inventory.splice(i, 1);
    }
  }
  player.dirty = true;
  return true;
}

export function canAddInventoryItem(
  player: ServerPlayerRuntime,
  item: ItemInstance,
): boolean {
  const tpl = ITEM_TEMPLATES[item.itemId];
  if (!tpl) return false;

  if (tpl.stackable) {
    let remaining = item.quantity;
    for (const existing of player.inventory) {
      if (
        !existing.locked &&
        existing.itemId === item.itemId &&
        existing.quantity < tpl.maxStack
      ) {
        remaining -= tpl.maxStack - existing.quantity;
        if (remaining <= 0) return true;
      }
    }
    const neededSlots = Math.ceil(remaining / tpl.maxStack);
    return player.inventory.length + neededSlots <= MAX_INVENTORY_SLOTS;
  }

  return player.inventory.length < MAX_INVENTORY_SLOTS;
}

export function returnEscrowedItemToInventory(
  player: ServerPlayerRuntime,
  item: ItemInstance,
): void {
  const tpl = ITEM_TEMPLATES[item.itemId];
  if (tpl?.stackable) {
    let remaining = item.quantity;
    for (const existing of player.inventory) {
      if (
        !existing.locked &&
        existing.itemId === item.itemId &&
        existing.quantity < tpl.maxStack
      ) {
        const add = Math.min(tpl.maxStack - existing.quantity, remaining);
        existing.quantity += add;
        remaining -= add;
        if (remaining <= 0) {
          player.dirty = true;
          return;
        }
      }
    }
    while (remaining > 0) {
      const chunk = Math.min(tpl.maxStack, remaining);
      player.inventory.push({
        ...item,
        uid: remaining === item.quantity ? item.uid : crypto.randomUUID(),
        equippedSlot: null,
        quantity: chunk,
      });
      remaining -= chunk;
    }
    player.dirty = true;
    return;
  }
  player.inventory.push({ ...item, equippedSlot: null, quantity: 1 });
  player.dirty = true;
}

export function addInventoryItem(
  player: ServerPlayerRuntime,
  item: ItemInstance,
): boolean {
  const tpl = ITEM_TEMPLATES[item.itemId];
  if (!tpl) return false;

  if (tpl.stackable) {
    let remaining = item.quantity;
    for (const existing of player.inventory) {
      if (
        !existing.locked &&
        existing.itemId === item.itemId &&
        existing.quantity < tpl.maxStack
      ) {
        const space = tpl.maxStack - existing.quantity;
        const add = Math.min(space, remaining);
        existing.quantity += add;
        remaining -= add;
        if (remaining <= 0) {
          player.dirty = true;
          return true;
        }
      }
    }
    while (remaining > 0) {
      if (player.inventory.length >= MAX_INVENTORY_SLOTS) {
        return false;
      }
      const chunk = Math.min(tpl.maxStack, remaining);
      player.inventory.push({
        ...item,
        uid: remaining === item.quantity ? item.uid : crypto.randomUUID(),
        equippedSlot: null,
        quantity: chunk,
      });
      remaining -= chunk;
    }
    player.dirty = true;
    return true;
  }

  if (player.inventory.length >= MAX_INVENTORY_SLOTS) {
    return false;
  }
  player.inventory.push({ ...item, equippedSlot: null, quantity: 1 });
  player.dirty = true;
  return true;
}

export function addInventoryById(
  player: ServerPlayerRuntime,
  itemId: string,
  count = 1,
  rarity?: ItemRarity,
  rng?: () => number,
): boolean {
  const tpl = ITEM_TEMPLATES[itemId];
  if (!tpl) return false;
  if (tpl.stackable) {
    return addInventoryItem(
      player,
      createItemInstance({ itemId, quantity: count, rarity, rng }),
    );
  }
  if (player.inventory.length + count > MAX_INVENTORY_SLOTS) {
    return false;
  }
  for (let i = 0; i < count; i++) {
    const ok = addInventoryItem(
      player,
      createItemInstance({ itemId, quantity: 1, rarity, rng }),
    );
    if (!ok) return false;
  }
  return true;
}

export function findAllPlayerItems(player: ServerPlayerRuntime): ItemInstance[] {
  const all: ItemInstance[] = [];
  for (const eq of Object.values(player.equipped)) {
    if (eq) all.push(eq);
  }
  for (const bag of player.inventory) {
    all.push(bag);
  }
  if (player.stall) {
    for (const slot of player.stall.slots) {
      all.push({ ...slot.item, equippedSlot: null });
    }
  }
  return all;
}

export function findItemByUid(
  player: ServerPlayerRuntime,
  uid: string,
): { item: ItemInstance; location: 'equipped' | 'inventory'; slot?: EquipmentSlot } | null {
  for (const [slot, eq] of Object.entries(player.equipped)) {
    if (eq && eq.uid === uid) {
      return { item: eq, location: 'equipped', slot: slot as EquipmentSlot };
    }
  }
  const bag = player.inventory.find((x) => x.uid === uid);
  if (bag) {
    return { item: bag, location: 'inventory' };
  }
  return null;
}
