import {
  CLOAK_DYE_LABELS,
  CLOAK_DYE_PALETTE,
  ITEM_TEMPLATES,
  OUT_OF_COMBAT_DELAY_MS,
  QUEST_DEFS,
  RECALL_SKILL_COOLDOWN_MS,
  SECT_CONFIGS,
  SECT_LABELS,
  WORLD_MAPS,
  WORLD_NPCS,
  computeItemUnitSellPrice,
  formatPoolAmount,
  getNpcShopItems,
  isBatchSellableJunkItem,
  isInsideSafeZone,
  type CloakDye,
  type EquipmentSlot,
  type MapId,
  type SectId,
} from '@inksnow/shared';
import type { GameRepository } from '../db/repository.js';
import { persistFullPlayer } from './ForgeSystem.js';
import {
  addInventoryById,
  consumeInventoryItem,
  countInventoryItem,
  findItemByUid,
} from './InventoryHelper.js';
import { recalculatePlayerStats } from './ProgressionSystem.js';
import type { ServerMonsterRuntime, ServerPlayerRuntime } from './types.js';

export { OUT_OF_COMBAT_DELAY_MS };

export function getBossChest10EquipPool(sect: SectId): string[] {
  const weaponId = `${sect}_wp_lv10`;
  const armorId = sect === 'blade' ? 'iron_armor' : `${sect}_ar_lv7`;
  return [weaponId, armorId, 'wind_boots'];
}

export function buyShopItem(params: {
  repo: GameRepository;
  player: ServerPlayerRuntime;
  npcId: string;
  itemId: string;
  quantity?: number;
}): { ok: boolean; message: string } {
  const { repo, player, npcId, itemId } = params;
  const qty = Math.max(1, Math.min(99, Math.floor(params.quantity ?? 1)));
  const shopList = getNpcShopItems(npcId, player.sect);
  if (!shopList.includes(itemId)) {
    return { ok: false, message: '该商人未出售此商品' };
  }
  const tpl = ITEM_TEMPLATES[itemId];
  if (!tpl || tpl.buyPrice <= 0) {
    return { ok: false, message: '商品不可购买' };
  }

  const totalCost = tpl.buyPrice * qty;
  if (player.gold < totalCost) {
    return { ok: false, message: `碎银不足，需要 ${totalCost} 两` };
  }

  const added = addInventoryById(player, itemId, qty);
  if (!added) {
    return { ok: false, message: '背包空间不足' };
  }
  player.gold -= totalCost;
  persistFullPlayer(repo, player);
  return {
    ok: true,
    message: `购买「${tpl.name}」×${qty}，花费 ${totalCost} 两碎银`,
  };
}

export function toggleItemLock(params: {
  repo: GameRepository;
  player: ServerPlayerRuntime;
  itemUid: string;
  locked?: boolean;
}): { ok: boolean; locked?: boolean; message: string } {
  const { repo, player, itemUid } = params;
  const found = findItemByUid(player, itemUid);
  if (!found) {
    return { ok: false, message: '未找到指定物品' };
  }
  const { item } = found;
  const nextLocked = params.locked !== undefined ? Boolean(params.locked) : !Boolean(item.locked);
  item.locked = nextLocked ? true : undefined;
  persistFullPlayer(repo, player);
  const tpl = ITEM_TEMPLATES[item.itemId];
  const name = tpl?.name ?? item.itemId;
  return {
    ok: true,
    locked: nextLocked,
    message: nextLocked
      ? `已锁定「${name}」，无法卖出、拆解、强化、洗练或上架摆摊`
      : `已解锁「${name}」`,
  };
}

export function sellInventoryItem(params: {
  repo: GameRepository;
  player: ServerPlayerRuntime;
  itemUid: string;
  quantity?: number;
}): { ok: boolean; message: string } {
  const { repo, player, itemUid } = params;
  const idx = player.inventory.findIndex((x) => x.uid === itemUid);
  if (idx === -1) {
    return { ok: false, message: '未找到待出售物品' };
  }
  const item = player.inventory[idx];
  if (item.locked) {
    return { ok: false, message: '该物品已锁定，请先在背包中解锁后再出售' };
  }
  const tpl = ITEM_TEMPLATES[item.itemId];
  const unitSellPrice = tpl ? computeItemUnitSellPrice(item, tpl) : 0;
  if (!tpl || unitSellPrice <= 0) {
    return { ok: false, message: '该物品不可卖店' };
  }
  const qty = Math.max(1, Math.min(item.quantity, Math.floor(params.quantity ?? item.quantity)));
  const gain = unitSellPrice * qty;

  item.quantity -= qty;
  if (item.quantity <= 0) {
    player.inventory.splice(idx, 1);
  }
  player.gold += gain;
  persistFullPlayer(repo, player);
  return { ok: true, message: `出售「${tpl.name}」×${qty}，获得 ${gain} 两碎银` };
}

export function sellJunkInventoryItems(params: {
  repo: GameRepository;
  player: ServerPlayerRuntime;
}): { ok: boolean; message: string; soldStacks: number; totalGain: number } {
  const { repo, player } = params;
  const activeCollectTargetIds = new Set<string>();
  for (const q of player.quests) {
    if (q.status !== 'active') continue;
    const def = QUEST_DEFS[q.questId];
    if (!def) continue;
    for (const obj of def.objectives) {
      if (obj.type === 'collect') {
        activeCollectTargetIds.add(obj.targetId);
      }
    }
  }

  let soldStacks = 0;
  let soldCount = 0;
  let totalGain = 0;
  const remaining = [];
  for (const item of player.inventory) {
    if (isBatchSellableJunkItem(item, activeCollectTargetIds)) {
      const tpl = ITEM_TEMPLATES[item.itemId];
      if (tpl && tpl.sellPrice > 0) {
        soldStacks += 1;
        soldCount += item.quantity;
        totalGain += tpl.sellPrice * item.quantity;
        continue;
      }
    }
    remaining.push(item);
  }

  if (soldStacks === 0) {
    return {
      ok: false,
      message: '行囊中没有可一键出售的普通战利品或白装',
      soldStacks: 0,
      totalGain: 0,
    };
  }

  player.inventory = remaining;
  player.gold += totalGain;
  persistFullPlayer(repo, player);
  repo.writeAuditLog(player.characterId, 'sell_junk_items', {
    soldStacks,
    soldCount,
    totalGain,
  });
  return {
    ok: true,
    message: `一键出售 ${soldStacks} 组普通战利品/白装，获得 ${totalGain} 两碎银`,
    soldStacks,
    totalGain,
  };
}

export function equipInventoryItem(params: {
  repo: GameRepository;
  player: ServerPlayerRuntime;
  itemUid: string;
}): { ok: boolean; message: string } {
  const { repo, player, itemUid } = params;
  const idx = player.inventory.findIndex((x) => x.uid === itemUid);
  if (idx === -1) {
    return { ok: false, message: '背包中未找到该装备' };
  }
  const item = player.inventory[idx];
  const tpl = ITEM_TEMPLATES[item.itemId];
  if (
    !tpl ||
    (tpl.category !== 'weapon' &&
      tpl.category !== 'armor' &&
      tpl.category !== 'gloves' &&
      tpl.category !== 'boots' &&
      tpl.category !== 'accessory' &&
      tpl.category !== 'cloak')
  ) {
    return { ok: false, message: '该物品不可穿戴' };
  }
  if (player.level < tpl.levelReq) {
    return { ok: false, message: `需要达到 Lv.${tpl.levelReq} 才可穿戴「${tpl.name}」` };
  }
  if (tpl.sectReq && tpl.sectReq !== player.sect) {
    return {
      ok: false,
      message: `「${tpl.name}」仅限「${SECT_LABELS[tpl.sectReq]}」穿戴`,
    };
  }
  const playerArmorClass = SECT_CONFIGS[player.sect].armorClass;
  if (tpl.armorClassReq && tpl.armorClassReq !== playerArmorClass) {
    return {
      ok: false,
      message: `「${tpl.name}」防具系别与当前门派不符，无法穿戴`,
    };
  }

  const slot = tpl.category as EquipmentSlot;
  const prev = player.equipped[slot];
  player.inventory.splice(idx, 1);
  if (prev) {
    prev.equippedSlot = null;
    player.inventory.push(prev);
  }
  item.equippedSlot = slot;
  player.equipped[slot] = item;

  recalculatePlayerStats(player);
  persistFullPlayer(repo, player);
  return { ok: true, message: `已装备「${tpl.name}」` };
}

export function unequipSlot(params: {
  repo: GameRepository;
  player: ServerPlayerRuntime;
  slot: EquipmentSlot;
}): { ok: boolean; message: string } {
  const { repo, player, slot } = params;
  const current = player.equipped[slot];
  if (!current) {
    return { ok: false, message: '该槽位未穿戴装备' };
  }
  if (player.inventory.length >= 60) {
    return { ok: false, message: '背包已满，无法卸下' };
  }
  delete player.equipped[slot];
  current.equippedSlot = null;
  player.inventory.push(current);
  recalculatePlayerStats(player);
  persistFullPlayer(repo, player);
  return { ok: true, message: '已卸下装备' };
}

export function healAtNpc(
  player: ServerPlayerRuntime,
  npcId: string,
): { ok: boolean; message: string } {
  const npc = WORLD_NPCS[npcId];
  if (!npc || !npc.services.includes('heal') || npc.mapId !== player.mapId) {
    return { ok: false, message: '附近没有提供免费疗伤的茶娘/酒楼掌柜' };
  }
  player.hp = player.stats.maxHp;
  player.mp = player.stats.maxMp;
  player.isDead = false;
  player.dirty = true;
  return { ok: true, message: `${npc.name}为你端来热茶，气血与内力已瞬间回满！` };
}

export function dyeCloak(params: {
  repo: GameRepository;
  player: ServerPlayerRuntime;
  dye: CloakDye;
}): { ok: boolean; message: string } {
  const { repo, player, dye } = params;
  const spec = CLOAK_DYE_PALETTE[dye];
  if (!spec) {
    return { ok: false, message: '未知的披风染色配方' };
  }
  if (player.faction === 'none' && dye !== 'default') {
    return { ok: false, message: '完成 Lv.10 一转分宗后方可染制正邪披风配色' };
  }
  if (spec.faction !== 'any' && spec.faction !== player.faction) {
    return {
      ok: false,
      message: `「${spec.label}」为${spec.faction === 'righteous' ? '青云正盟' : '赤霄豪盟'}专属染制配色`,
    };
  }
  player.cloakDye = dye;
  persistFullPlayer(repo, player);
  return {
    ok: true,
    message: `苏锦娘巧手染制完成：当前披风「${CLOAK_DYE_LABELS[dye]}」`,
  };
}

export function setHideCloak(params: {
  repo: GameRepository;
  player: ServerPlayerRuntime;
  hide: boolean;
}): { ok: boolean; message: string } {
  const { repo, player, hide } = params;
  player.hideCloak = Boolean(hide);
  persistFullPlayer(repo, player);
  return {
    ok: true,
    message: player.hideCloak ? '已隐藏披风外观（属性加成依然保留）' : '已重新显示披风外观',
  };
}

export function isPlayerInCombat(
  player: ServerPlayerRuntime,
  now: number,
  monsters?: Iterable<ServerMonsterRuntime>,
): boolean {
  const lastCombatAt = player.lastCombatAt ?? 0;
  if (lastCombatAt > 0 && now - lastCombatAt < OUT_OF_COMBAT_DELAY_MS) {
    return true;
  }
  if (monsters) {
    for (const m of monsters) {
      if (m.state !== 'dead' && m.targetPlayerSessionId === player.sessionId) {
        return true;
      }
    }
  }
  return false;
}

export function canStartRecallSkill(
  player: ServerPlayerRuntime,
  now: number,
  monsters?: Iterable<ServerMonsterRuntime>,
): { ok: boolean; message?: string } {
  if (player.isDead) {
    return { ok: false, message: '重伤状态无法施展回城' };
  }
  if (player.stall) {
    return { ok: false, message: '摆摊中请先收摊再施展回城' };
  }
  if (isPlayerInCombat(player, now, monsters)) {
    return { ok: false, message: '战斗中无法施展回城' };
  }
  const cdRemain = (player.recallCooldownEndsAt ?? 0) - now;
  if (cdRemain > 0) {
    return { ok: false, message: `回城调息中，还需 ${Math.ceil(cdRemain / 1000)} 秒` };
  }
  return { ok: true };
}

export function completeRecallSkill(params: {
  repo: GameRepository;
  player: ServerPlayerRuntime;
  now: number;
  monsters?: Iterable<ServerMonsterRuntime>;
}): { ok: boolean; message: string } {
  const { repo, player, now, monsters } = params;
  if (player.isDead) {
    return { ok: false, message: '重伤状态无法施展回城' };
  }
  if (player.stall) {
    return { ok: false, message: '摆摊中请先收摊再施展回城' };
  }
  if (isPlayerInCombat(player, now, monsters)) {
    return { ok: false, message: '进入战斗，回城吟唱被打断' };
  }
  const mapCfg = WORLD_MAPS[player.mapId];
  player.x = mapCfg.spawnPoint.x;
  player.z = mapCfg.spawnPoint.z;
  player.pendingMove = null;
  player.isMeditating = false;
  player.isDancing = false;
  player.pkMode = false;
  player.recallCooldownEndsAt = now + RECALL_SKILL_COOLDOWN_MS;
  player.dirty = true;
  persistFullPlayer(repo, player);
  return { ok: true, message: `回城成功，已返回「${mapCfg.name}」主城安全区` };
}

export function useConsumableItem(params: {
  repo: GameRepository;
  player: ServerPlayerRuntime;
  itemId: string;
}): { ok: boolean; message: string } {
  const { repo, player, itemId } = params;
  const tpl = ITEM_TEMPLATES[itemId];
  if (!tpl || tpl.category !== 'consumable') {
    return { ok: false, message: '该道具不可直接使用' };
  }
  if (player.isDead) {
    return { ok: false, message: '重伤状态请先回城复活' };
  }
  if (player.level < tpl.levelReq) {
    return {
      ok: false,
      message: `需要达到 Lv.${tpl.levelReq} 才可使用「${tpl.name}」`,
    };
  }

  if (tpl.consumableEffect === 'hp_pool' || tpl.consumableEffect === 'mp_pool') {
    const isHp = tpl.consumableEffect === 'hp_pool';
    const cap = tpl.poolCapacity ?? 0;
    const candidates = player.inventory
      .filter((x) => x.itemId === itemId && !x.locked)
      .sort(
        (a, b) =>
          (a.poolRemaining ?? cap) - (b.poolRemaining ?? cap),
      );
    const target = candidates[0];
    if (!target) {
      return { ok: false, message: `背包中没有「${tpl.name}」` };
    }
    const deficit = isHp
      ? Math.max(0, player.stats.maxHp - player.hp)
      : Math.max(0, player.stats.maxMp - player.mp);
    if (deficit <= 0) {
      return {
        ok: false,
        message: isHp ? '气血已满，无需服用' : '内力已满，无需服用',
      };
    }
    const rem = Math.max(0, target.poolRemaining ?? cap);
    const used = Math.min(deficit, rem);
    if (used <= 0) {
      const idx = player.inventory.indexOf(target);
      if (idx !== -1) player.inventory.splice(idx, 1);
      player.dirty = true;
      return { ok: false, message: `「${tpl.name}」储备已耗尽` };
    }
    if (isHp) {
      player.hp = Math.min(player.stats.maxHp, player.hp + used);
    } else {
      player.mp = Math.min(player.stats.maxMp, player.mp + used);
    }
    const nextRem = rem - used;
    if (nextRem <= 0) {
      const idx = player.inventory.indexOf(target);
      if (idx !== -1) player.inventory.splice(idx, 1);
    } else {
      target.poolRemaining = nextRem;
    }
    player.dirty = true;
    return {
      ok: true,
      message:
        nextRem <= 0
          ? `服用「${tpl.name}」${isHp ? '气血' : '内力'} +${used.toLocaleString()}，储备已耗尽消散`
          : `服用「${tpl.name}」${isHp ? '气血' : '内力'} +${used.toLocaleString()}（剩余 ${formatPoolAmount(nextRem)}）`,
    };
  }

  if (!consumeInventoryItem(player, itemId, 1)) {
    return { ok: false, message: `背包中没有「${tpl.name}」` };
  }

  if (tpl.consumableEffect === 'potion') {
    const healedHp = tpl.healHp ?? 0;
    const healedMp = tpl.healMp ?? 0;
    player.hp = Math.min(player.stats.maxHp, player.hp + healedHp);
    player.mp = Math.min(player.stats.maxMp, player.mp + healedMp);
    player.dirty = true;
    return {
      ok: true,
      message: `服用「${tpl.name}」${healedHp > 0 ? `气血 +${healedHp}` : ''}${healedMp > 0 ? `内力 +${healedMp}` : ''}`,
    };
  }

  if (tpl.consumableEffect === 'boss_chest_10') {
    player.gold += 120;
    addInventoryById(player, 'enhance_stone', 2);
    let bonus = '';
    if (Math.random() < 0.15) {
      const pool = getBossChest10EquipPool(player.sect);
      const picked = pool[Math.floor(Math.random() * pool.length)];
      addInventoryById(player, picked, 1, 'rare');
      bonus = `、${ITEM_TEMPLATES[picked].name}`;
    }
    persistFullPlayer(repo, player);
    return { ok: true, message: `开启狂牛赏格箱：强化石×2、120碎银${bonus}` };
  }

  if (tpl.consumableEffect === 'boss_chest_20') {
    player.gold += 300;
    addInventoryById(player, 'enhance_stone', 3);
    let bonus = '';
    if (Math.random() < 0.25) {
      const pool = ['blade_wp_lv20', 'blade_ar_lv20', 'heavy_gl_lv20', 'heavy_bt_lv20'];
      const picked = pool[Math.floor(Math.random() * pool.length)];
      addInventoryById(player, picked, 1, 'rare');
      bonus += `、${ITEM_TEMPLATES[picked].name}`;
    }
    if (Math.random() < 0.2) {
      addInventoryById(player, 'protect_charm_mid', 1);
      bonus += '、固本护符×1';
    }
    persistFullPlayer(repo, player);
    return { ok: true, message: `开启青峰寨赏格箱：强化石×3、300碎银${bonus}` };
  }

  return { ok: true, message: `使用了「${tpl.name}」` };
}

export function canSwitchToMap(
  player: ServerPlayerRuntime,
  targetMapId: MapId,
): { ok: boolean; reason?: string } {
  const cfg = WORLD_MAPS[targetMapId];
  if (!cfg) return { ok: false, reason: '未知地图' };
  if (player.level < cfg.minLevelReq) {
    return { ok: false, reason: `进入「${cfg.name}」需要达到 Lv.${cfg.minLevelReq}` };
  }
  if (cfg.requiresTransfer1 && player.jobTier < 1) {
    return {
      ok: false,
      reason: `请先在青墨镇完成 Lv.10「一转 · 淬脉分宗」再前往「${cfg.name}」`,
    };
  }
  return { ok: true };
}

export const SAFE_ZONE_REGEN_RATE = 0.1;
export const MEDITATE_REGEN_RATE = 0.05;
export const WILD_OUT_OF_COMBAT_REGEN_RATE = 0.01;

export function tickMeditationAndSafeRegen(
  player: ServerPlayerRuntime,
  now: number,
): boolean {
  if (player.isDead) return false;
  if (now - player.lastMeditateTickAt < 1000) return false;

  const inSafe = isInsideSafeZone(player.mapId, player.x, player.z);
  const outOfCombat = now - (player.lastCombatAt ?? 0) >= OUT_OF_COMBAT_DELAY_MS;
  let rate = 0;
  if (inSafe) {
    rate = SAFE_ZONE_REGEN_RATE;
  } else if (player.isMeditating) {
    rate = MEDITATE_REGEN_RATE;
  } else if (outOfCombat) {
    rate = WILD_OUT_OF_COMBAT_REGEN_RATE;
  }
  if (rate <= 0) return false;

  player.lastMeditateTickAt = now;
  const hpGain = Math.max(1, Math.round(player.stats.maxHp * rate));
  const mpGain = Math.max(1, Math.round(player.stats.maxMp * rate));
  const nextHp = Math.min(player.stats.maxHp, player.hp + hpGain);
  const nextMp = Math.min(player.stats.maxMp, player.mp + mpGain);
  const changed = nextHp !== player.hp || nextMp !== player.mp;
  player.hp = nextHp;
  player.mp = nextMp;
  if (changed) player.dirty = true;
  return changed;
}
