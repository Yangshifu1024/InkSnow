import {
  ENHANCE_STEPS,
  FRAGMENTS_PER_STONE,
  INHERIT_SILVER_COST,
  ITEM_TEMPLATES,
  MAX_BLESSING,
  MAX_ENHANCE_LEVEL,
  MAX_INVENTORY_SLOTS,
  computeSalvageYield,
  getRerollCost,
  isBatchSalvageableEquipment,
  rollSingleAffix,
  type BatchSalvageMaxRarity,
} from '@inksnow/shared';
import type { GameRepository } from '../db/repository.js';
import {
  addInventoryById,
  consumeInventoryItem,
  findAllPlayerItems,
  findItemByUid,
} from './InventoryHelper.js';
import { recalculatePlayerStats } from './ProgressionSystem.js';
import { advanceEnhanceQuest } from './QuestSystem.js';
import type { ServerPlayerRuntime } from './types.js';

export function buildCharacterSnapshotForDb(player: ServerPlayerRuntime) {
  return {
    characterId: player.characterId,
    characterPatch: {
      faction: player.faction,
      jobTier: player.jobTier,
      level: player.level,
      exp: player.exp,
      paragonLevel: player.paragonLevel,
      paragonExp: player.paragonExp,
      paragonPoints: player.paragonPoints,
      paragonJson: JSON.stringify(player.paragon),
      qigongPoints: player.qigongPoints,
      qigongJson: JSON.stringify(player.qigong),
      gold: player.gold,
      mapId: player.mapId,
      x: player.x,
      z: player.z,
      hp: player.hp,
      mp: player.mp,
      rage: player.rage,
      pkMode: player.pkMode ? 1 : 0,
      pkEnabledAt: player.pkEnabledAt,
      cloakDye: player.cloakDye,
      hideCloak: player.hideCloak ? 1 : 0,
      cosmeticOverridesJson: JSON.stringify(player.cosmeticOverrides ?? {}),
      hotbarJson: JSON.stringify(player.hotbar),
      autoSettingsJson: JSON.stringify({ ...player.autoSettings, autoHunt: false }),
      activeTitle: player.activeTitle,
    },
    items: findAllPlayerItems(player),
    quests: player.quests,
  };
}

export function persistFullPlayer(
  repo: GameRepository,
  player: ServerPlayerRuntime,
): void {
  repo.saveFullCharacterTransaction(buildCharacterSnapshotForDb(player));
  player.dirty = false;
}

export function enhanceEquipment(params: {
  repo: GameRepository;
  player: ServerPlayerRuntime;
  itemUid: string;
  useProtectCharm?: boolean;
  luckCharmItemId?: 'luck_charm_small' | 'luck_charm_mid' | 'luck_charm_large' | null;
  rng?: () => number;
}): {
  success: boolean;
  message: string;
  newLevel: number;
  blessing: number;
} {
  const { repo, player, itemUid } = params;
  const rng = params.rng ?? Math.random;
  const found = findItemByUid(player, itemUid);
  if (!found) {
    return { success: false, message: '未找到指定装备', newLevel: 0, blessing: 0 };
  }
  const { item } = found;
  if (item.locked) {
    return {
      success: false,
      message: '该装备已锁定，请先解锁后再淬锋强化',
      newLevel: item.enhanceLevel,
      blessing: item.blessing,
    };
  }
  const tpl = ITEM_TEMPLATES[item.itemId];
  if (!tpl || !tpl.enhanceable) {
    return {
      success: false,
      message: '披风与消耗品不参与淬锋强化',
      newLevel: item.enhanceLevel,
      blessing: item.blessing,
    };
  }
  if (item.enhanceLevel >= MAX_ENHANCE_LEVEL) {
    return {
      success: false,
      message: `该装备已达最高 +${MAX_ENHANCE_LEVEL} 淬锋境界`,
      newLevel: item.enhanceLevel,
      blessing: item.blessing,
    };
  }

  const targetLevel = item.enhanceLevel + 1;
  const step = ENHANCE_STEPS[targetLevel - 1];
  if (!step) {
    return {
      success: false,
      message: '无效强化等级',
      newLevel: item.enhanceLevel,
      blessing: item.blessing,
    };
  }

  if (player.gold < step.silverCost) {
    return {
      success: false,
      message: `碎银不足，需要 ${step.silverCost} 两`,
      newLevel: item.enhanceLevel,
      blessing: item.blessing,
    };
  }

  // 校验材料
  if (step.stones > 0 && !consumeInventoryItem(player, 'enhance_stone', step.stones)) {
    return {
      success: false,
      message: `强化石不足，需要 ${step.stones} 颗`,
      newLevel: item.enhanceLevel,
      blessing: item.blessing,
    };
  }
  if (
    step.refinedIron > 0 &&
    !consumeInventoryItem(player, 'refined_iron', step.refinedIron)
  ) {
    if (step.stones > 0) addInventoryById(player, 'enhance_stone', step.stones);
    return {
      success: false,
      message: `玄铁精炼石不足，需要 ${step.refinedIron} 颗`,
      newLevel: item.enhanceLevel,
      blessing: item.blessing,
    };
  }
  if (
    step.coldCrystal > 0 &&
    !consumeInventoryItem(player, 'cold_crystal', step.coldCrystal)
  ) {
    if (step.stones > 0) addInventoryById(player, 'enhance_stone', step.stones);
    if (step.refinedIron > 0) addInventoryById(player, 'refined_iron', step.refinedIron);
    return {
      success: false,
      message: `天外寒铁晶不足，需要 ${step.coldCrystal} 颗`,
      newLevel: item.enhanceLevel,
      blessing: item.blessing,
    };
  }

  // 护符与鸿运符消耗
  let protectedFail = false;
  if (params.useProtectCharm && step.downgradeOnFail) {
    const charmId = targetLevel <= 10 ? 'protect_charm_mid' : 'protect_charm_high';
    if (!consumeInventoryItem(player, charmId, 1)) {
      if (step.stones > 0) addInventoryById(player, 'enhance_stone', step.stones);
      if (step.refinedIron > 0) addInventoryById(player, 'refined_iron', step.refinedIron);
      if (step.coldCrystal > 0) addInventoryById(player, 'cold_crystal', step.coldCrystal);
      return {
        success: false,
        message: `缺少保护符「${ITEM_TEMPLATES[charmId].name}」`,
        newLevel: item.enhanceLevel,
        blessing: item.blessing,
      };
    }
    protectedFail = true;
  }

  let luckBonus = 0;
  if (params.luckCharmItemId) {
    if (!consumeInventoryItem(player, params.luckCharmItemId, 1)) {
      if (step.stones > 0) addInventoryById(player, 'enhance_stone', step.stones);
      if (step.refinedIron > 0) addInventoryById(player, 'refined_iron', step.refinedIron);
      if (step.coldCrystal > 0) addInventoryById(player, 'cold_crystal', step.coldCrystal);
      if (protectedFail) {
        const charmId = targetLevel <= 10 ? 'protect_charm_mid' : 'protect_charm_high';
        addInventoryById(player, charmId, 1);
      }
      return {
        success: false,
        message: `缺少鸿运符「${ITEM_TEMPLATES[params.luckCharmItemId].name}」`,
        newLevel: item.enhanceLevel,
        blessing: item.blessing,
      };
    }
    luckBonus =
      params.luckCharmItemId === 'luck_charm_large'
        ? 0.15
        : params.luckCharmItemId === 'luck_charm_mid'
          ? 0.1
          : 0.05;
  }

  player.gold -= step.silverCost;

  const isPityGuaranteed = item.blessing >= MAX_BLESSING;
  const effectiveChance = isPityGuaranteed
    ? 1
    : Math.min(1, step.baseChance + luckBonus);
  const succeeded = rng() <= effectiveChance;

  if (succeeded) {
    item.enhanceLevel = targetLevel;
    item.blessing = 0;
    recalculatePlayerStats(player);
    advanceEnhanceQuest(player);
    persistFullPlayer(repo, player);

    if (targetLevel >= 10) {
      repo.writeAuditLog(player.characterId, 'enhance_success', {
        itemId: item.itemId,
        targetLevel,
        pity: isPityGuaranteed,
      });
    }

    return {
      success: true,
      message: isPityGuaranteed
        ? `祝福圆满触发必成！「${tpl.name}」成功淬锋至 +${targetLevel}！`
        : `淬锋成功！「${tpl.name}」升至 +${targetLevel}！`,
      newLevel: item.enhanceLevel,
      blessing: item.blessing,
    };
  }

  // 永不碎装：+1~+5 不降级，+6~+15 仅降 1 级（有护符则不降级）并累计祝福
  if (step.downgradeOnFail && !protectedFail) {
    item.enhanceLevel = Math.max(0, item.enhanceLevel - 1);
  }
  item.blessing = Math.min(MAX_BLESSING, item.blessing + step.blessingOnFail);
  recalculatePlayerStats(player);
  persistFullPlayer(repo, player);

  return {
    success: false,
    message: protectedFail
      ? `淬锋失败（护符生效未降级），「${tpl.name}」维持 +${item.enhanceLevel}，祝福 +${step.blessingOnFail} (${item.blessing}/100)`
      : step.downgradeOnFail
        ? `淬锋惜败，「${tpl.name}」降至 +${item.enhanceLevel}，祝福 +${step.blessingOnFail} (${item.blessing}/100)`
        : `淬锋未成，「${tpl.name}」安全维持 +${item.enhanceLevel}`,
    newLevel: item.enhanceLevel,
    blessing: item.blessing,
  };
}

export function inheritEnhancement(params: {
  repo: GameRepository;
  player: ServerPlayerRuntime;
  sourceUid: string;
  targetUid: string;
}): { ok: boolean; message: string } {
  const { repo, player, sourceUid, targetUid } = params;
  if (sourceUid === targetUid) {
    return { ok: false, message: '源装备与目标装备不能是同一件' };
  }
  const srcFound = findItemByUid(player, sourceUid);
  const dstFound = findItemByUid(player, targetUid);
  if (!srcFound || !dstFound) {
    return { ok: false, message: '未找到待继承的装备' };
  }
  if (srcFound.item.locked || dstFound.item.locked) {
    return { ok: false, message: '已锁定的装备无法参与强化继承，请先解锁' };
  }

  const srcTpl = ITEM_TEMPLATES[srcFound.item.itemId];
  const dstTpl = ITEM_TEMPLATES[dstFound.item.itemId];
  if (!srcTpl || !dstTpl || !srcTpl.enhanceable || !dstTpl.enhanceable) {
    return { ok: false, message: '仅支持可强化的前 5 槽位同部位继承' };
  }
  if (srcTpl.category !== dstTpl.category) {
    return { ok: false, message: '必须为同一部位装备才可继承强化' };
  }
  if (srcFound.item.enhanceLevel <= dstFound.item.enhanceLevel) {
    return { ok: false, message: '源装备强化等级须高于目标新装备' };
  }

  // 全阶段 0 碎银 100% 免费无损继承
  const transferredLevel = srcFound.item.enhanceLevel;
  dstFound.item.enhanceLevel = transferredLevel;
  srcFound.item.enhanceLevel = 0;

  if (INHERIT_SILVER_COST > 0) {
    player.gold -= INHERIT_SILVER_COST;
  }

  recalculatePlayerStats(player);
  persistFullPlayer(repo, player);

  return {
    ok: true,
    message: `强化继承成功！「${dstTpl.name}」已继承 +${transferredLevel}！`,
  };
}

export function salvageEquipment(params: {
  repo: GameRepository;
  player: ServerPlayerRuntime;
  itemUid: string;
}): { ok: boolean; message: string } {
  const { repo, player, itemUid } = params;
  const idx = player.inventory.findIndex((i) => i.uid === itemUid);
  if (idx === -1) {
    return { ok: false, message: '仅可拆解背包内未穿戴的装备' };
  }
  const item = player.inventory[idx];
  if (item.locked) {
    return { ok: false, message: '该装备已锁定，请先解锁后再拆解' };
  }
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
    return { ok: false, message: '该物品不可拆解' };
  }

  const yieldRes = computeSalvageYield(item);
  player.inventory.splice(idx, 1);

  if (yieldRes.fragments > 0) {
    addInventoryById(player, 'enhance_fragment', yieldRes.fragments);
  }
  if (yieldRes.rerollStones > 0) {
    addInventoryById(player, 'reroll_stone', yieldRes.rerollStones);
  }
  if (yieldRes.refinedIron > 0) {
    addInventoryById(player, 'refined_iron', yieldRes.refinedIron);
  }
  if (yieldRes.coldCrystal > 0) {
    addInventoryById(player, 'cold_crystal', yieldRes.coldCrystal);
  }
  player.gold += yieldRes.silver;
  persistFullPlayer(repo, player);

  return {
    ok: true,
    message: `拆解「${tpl.name}」获得：强化石碎片×${yieldRes.fragments}、洗练石×${yieldRes.rerollStones}、碎银 +${yieldRes.silver}`,
  };
}

export function batchSalvageEquipment(params: {
  repo: GameRepository;
  player: ServerPlayerRuntime;
  maxRarity?: BatchSalvageMaxRarity;
  otherSectOnly?: boolean;
}): { ok: boolean; count: number; message: string } {
  const { repo, player } = params;
  const safeMaxRarity: BatchSalvageMaxRarity =
    params.maxRarity === 'common' ||
    params.maxRarity === 'uncommon' ||
    params.maxRarity === 'rare'
      ? params.maxRarity
      : 'rare';
  const otherSectOnly = Boolean(params.otherSectOnly);

  const toSalvage = [];
  const remaining = [];
  for (const item of player.inventory) {
    if (
      isBatchSalvageableEquipment(item, safeMaxRarity, {
        sect: player.sect,
        otherSectOnly,
      })
    ) {
      toSalvage.push(item);
    } else {
      remaining.push(item);
    }
  }

  if (toSalvage.length === 0) {
    return {
      ok: false,
      count: 0,
      message: '背包中没有符合条件的可批量拆解装备（锁定、+1以上强化及史诗/绝世装备自动保护）',
    };
  }

  let fragments = 0;
  let rerollStones = 0;
  let refinedIron = 0;
  let coldCrystal = 0;
  let silver = 0;
  for (const item of toSalvage) {
    const yld = computeSalvageYield(item);
    fragments += yld.fragments;
    rerollStones += yld.rerollStones;
    refinedIron += yld.refinedIron;
    coldCrystal += yld.coldCrystal;
    silver += yld.silver;
  }

  // 满包溢出预检：确保拆解后的所有材料能完整存入 remaining
  const materialGains: Array<[string, number]> = [
    ['enhance_fragment', fragments],
    ['reroll_stone', rerollStones],
    ['refined_iron', refinedIron],
    ['cold_crystal', coldCrystal],
  ];
  let totalNewSlots = 0;
  for (const [matId, qty] of materialGains) {
    if (qty <= 0) continue;
    const tpl = ITEM_TEMPLATES[matId];
    if (!tpl) continue;
    let freeCap = 0;
    for (const existing of remaining) {
      if (
        !existing.locked &&
        existing.itemId === matId &&
        existing.quantity < tpl.maxStack
      ) {
        freeCap += tpl.maxStack - existing.quantity;
      }
    }
    const overflow = Math.max(0, qty - freeCap);
    if (overflow > 0) {
      totalNewSlots += Math.ceil(overflow / tpl.maxStack);
    }
  }
  if (remaining.length + totalNewSlots > MAX_INVENTORY_SLOTS) {
    return {
      ok: false,
      count: 0,
      message: '背包剩余空间不足以存放拆解材料，请先腾出至少 1 格空位',
    };
  }

  player.inventory = remaining;
  for (const [matId, qty] of materialGains) {
    if (qty > 0) {
      addInventoryById(player, matId, qty);
    }
  }
  player.gold += silver;
  persistFullPlayer(repo, player);
  repo.writeAuditLog(player.characterId, 'batch_salvage', {
    count: toSalvage.length,
    maxRarity: safeMaxRarity,
    otherSectOnly,
    fragments,
    rerollStones,
    refinedIron,
    coldCrystal,
    silver,
  });

  const parts: string[] = [];
  if (fragments > 0) parts.push(`强化石碎片×${fragments}`);
  if (rerollStones > 0) parts.push(`洗练石×${rerollStones}`);
  if (refinedIron > 0) parts.push(`精铁×${refinedIron}`);
  if (coldCrystal > 0) parts.push(`玄冰晶×${coldCrystal}`);
  if (silver > 0) parts.push(`碎银 +${silver.toLocaleString()}`);

  return {
    ok: true,
    count: toSalvage.length,
    message: `一键拆解 ${toSalvage.length} 件装备，获得：${parts.join('、')}`,
  };
}

export function craftEnhanceStoneFromFragments(
  repo: GameRepository,
  player: ServerPlayerRuntime,
  count = 1,
): { ok: boolean; message: string } {
  const n = Math.max(1, Math.floor(count));
  const needed = n * FRAGMENTS_PER_STONE;
  if (!consumeInventoryItem(player, 'enhance_fragment', needed)) {
    return {
      ok: false,
      message: `合成 ${n} 颗强化石需要 ${needed} 颗强化石碎片`,
    };
  }
  addInventoryById(player, 'enhance_stone', n);
  persistFullPlayer(repo, player);
  return {
    ok: true,
    message: `成功合成「强化石」×${n}！`,
  };
}

export function rerollEquipmentAffix(params: {
  repo: GameRepository;
  player: ServerPlayerRuntime;
  itemUid: string;
  slotIndex: number;
  rng?: () => number;
}): { ok: boolean; message: string } {
  const { repo, player, itemUid, slotIndex } = params;
  const found = findItemByUid(player, itemUid);
  if (!found) {
    return { ok: false, message: '未找到指定装备' };
  }
  const { item } = found;
  if (item.locked) {
    return { ok: false, message: '该装备已锁定，请先解锁后再洗练词条' };
  }
  const tpl = ITEM_TEMPLATES[item.itemId];
  if (!tpl || item.rarity === 'common' || item.affixes.length === 0) {
    return {
      ok: false,
      message: '普通品质或无随机词条的装备无法进行洗练',
    };
  }
  if (slotIndex < 0 || slotIndex >= item.affixes.length) {
    return { ok: false, message: '词条槽位索引无效（绝世专属词缀不可重铸）' };
  }
  if (
    item.lockedRerollIndex !== null &&
    item.lockedRerollIndex !== slotIndex
  ) {
    return {
      ok: false,
      message: `该装备已锁定其余词条，仅允许重铸第 ${item.lockedRerollIndex + 1} 条词缀`,
    };
  }

  const cost = getRerollCost(tpl.levelReq);
  if (player.gold < cost.silver) {
    return { ok: false, message: `碎银不足，需 ${cost.silver} 两` };
  }
  if (!consumeInventoryItem(player, 'reroll_stone', cost.rerollStones)) {
    return {
      ok: false,
      message: `洗练石不足，需 ${cost.rerollStones} 颗`,
    };
  }
  player.gold -= cost.silver;

  const oldAffix = item.affixes[slotIndex];
  const otherTypes = new Set<string>();
  item.affixes.forEach((a, i) => {
    if (i !== slotIndex) otherTypes.add(a.type);
  });

  const nextAffix = rollSingleAffix({
    slot: tpl.category as Exclude<typeof item.slotType, 'consumable' | 'material' | 'quest'>,
    levelReq: tpl.levelReq,
    excludeTypes: otherTypes,
    notEqualTo: oldAffix,
    rng: params.rng,
  });

  item.lockedRerollIndex = slotIndex;
  item.affixes[slotIndex] = nextAffix;
  recalculatePlayerStats(player);
  persistFullPlayer(repo, player);

  return {
    ok: true,
    message: `定向重铸完成！已锁定其他词条，新属性：${nextAffix.type} +${nextAffix.value}`,
  };
}
