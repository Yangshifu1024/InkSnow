import {
  ALL_QIGONGS,
  MAX_LEVEL,
  WORLD_MAPS,
  autoFillUnlockedHotbarSkills,
  computeDeathExpPenalty,
  computeDerivedStats,
  createDefaultParagon,
  createDefaultQigongForSect,
  expRequiredForParagon,
  expToNextLevel,
  isLevelLockedByTier,
  qigongPointsPerLevel,
  totalQigongPointsForLevel,
  type AnyQigongId,
  type ParagonAllocation,
} from '@inksnow/shared';
import type { ServerPlayerRuntime } from './types.js';

export function recalculatePlayerStats(
  player: ServerPlayerRuntime,
  now = Date.now(),
): void {
  player.stats = computeDerivedStats({
    sect: player.sect,
    level: player.level,
    jobTier: player.jobTier,
    qigong: player.qigong,
    paragon: player.paragon,
    equipped: player.equipped,
    isRageActive: player.isRageActive && player.rageEndsAt > now,
    isQinggongActive: player.isQinggongActive,
    hasBattleShoutBuff: player.battleShoutBuffEndsAt > now,
  });
  player.hp = Math.min(player.hp, player.stats.maxHp);
  player.mp = Math.min(player.mp, player.stats.maxMp);
}

export function grantPlayerExp(
  player: ServerPlayerRuntime,
  rawAmount: number,
  emitLevelUp?: (newLevel: number, isParagon: boolean) => void,
): { gained: number; locked: boolean; leveledUp: boolean } {
  const amount = Math.max(0, Math.floor(rawAmount));
  if (amount <= 0) {
    return { gained: 0, locked: false, leveledUp: false };
  }

  // 满百级后转入无上限巅峰经验池
  if (player.level >= MAX_LEVEL) {
    player.paragonExp += amount;
    let leveledUp = false;
    while (player.paragonExp >= expRequiredForParagon(player.paragonLevel)) {
      player.paragonExp -= expRequiredForParagon(player.paragonLevel);
      player.paragonLevel += 1;
      player.paragonPoints += 1;
      leveledUp = true;
      emitLevelUp?.(player.paragonLevel, true);
    }
    player.dirty = true;
    return { gained: amount, locked: false, leveledUp };
  }

  // 严格卡级：10/20/40/60/80 达到节点未转职时，不再获取任何经验
  if (isLevelLockedByTier(player.level, player.jobTier)) {
    player.exp = 0;
    return { gained: 0, locked: true, leveledUp: false };
  }

  player.exp += amount;
  let leveledUp = false;

  while (player.level < MAX_LEVEL) {
    if (isLevelLockedByTier(player.level, player.jobTier)) {
      player.exp = 0;
      break;
    }
    const req = expToNextLevel(player.level);
    if (player.exp < req) break;
    player.exp -= req;
    player.level += 1;
    player.qigongPoints += qigongPointsPerLevel(player.jobTier);
    autoFillUnlockedHotbarSkills(
      player.hotbar,
      player.sect,
      player.level,
      player.jobTier,
    );
    leveledUp = true;
    recalculatePlayerStats(player);
    player.hp = player.stats.maxHp;
    player.mp = player.stats.maxMp;
    emitLevelUp?.(player.level, false);

    if (player.level >= MAX_LEVEL || isLevelLockedByTier(player.level, player.jobTier)) {
      player.exp = 0;
      break;
    }
  }

  player.dirty = true;
  return {
    gained: amount,
    locked: isLevelLockedByTier(player.level, player.jobTier) && player.level < MAX_LEVEL,
    leveledUp,
  };
}

export function upgradeQigong(
  player: ServerPlayerRuntime,
  qigongId: AnyQigongId | string,
): { ok: boolean; message: string } {
  const def = ALL_QIGONGS[qigongId as AnyQigongId];
  if (!def) return { ok: false, message: '未知气功' };
  if (def.sect !== player.sect) {
    return { ok: false, message: `「${def.name}」不属于当前门派，无法修炼` };
  }
  if (player.level < def.unlockLevel || player.jobTier < def.requiredJobTier) {
    return {
      ok: false,
      message: `需要 Lv.${def.unlockLevel} 且完成 ${def.requiredJobTier} 转才可修炼「${def.name}」`,
    };
  }
  if (player.qigongPoints <= 0) {
    return { ok: false, message: '剩余气功点不足' };
  }
  const cur = player.qigong[qigongId] ?? 0;
  if (cur >= def.maxLevel) {
    return { ok: false, message: `「${def.name}」已修至满级 (${def.maxLevel})` };
  }

  player.qigong[qigongId] = cur + 1;
  player.qigongPoints -= 1;
  recalculatePlayerStats(player);
  player.dirty = true;
  return { ok: true, message: `「${def.name}」提升至 Lv.${cur + 1}` };
}

export function resetQigong(player: ServerPlayerRuntime): { ok: boolean; message: string } {
  const totalEarned = totalQigongPointsForLevel(player.level, player.jobTier);
  player.qigong = createDefaultQigongForSect(player.sect);
  player.qigongPoints = totalEarned;
  recalculatePlayerStats(player);
  player.dirty = true;
  return { ok: true, message: `已重置全部气功，返还 ${totalEarned} 点气功点` };
}

export function allocateParagon(
  player: ServerPlayerRuntime,
  stat: keyof ParagonAllocation,
  points = 1,
): { ok: boolean; message: string } {
  const pts = Math.max(1, Math.floor(points));
  if (player.level < MAX_LEVEL) {
    return { ok: false, message: '达到 Lv.100 满级后才可开启墨雪巅峰' };
  }
  if (player.paragonPoints < pts) {
    return { ok: false, message: '巅峰潜能点不足' };
  }
  player.paragon[stat] += pts;
  player.paragonPoints -= pts;
  recalculatePlayerStats(player);
  player.dirty = true;
  return { ok: true, message: '巅峰星盘强化成功' };
}

export function resetParagon(player: ServerPlayerRuntime): { ok: boolean; message: string } {
  player.paragon = createDefaultParagon();
  player.paragonPoints = player.paragonLevel;
  recalculatePlayerStats(player);
  player.dirty = true;
  return {
    ok: true,
    message: `已免费重置巅峰星盘，返还 ${player.paragonLevel} 点潜能点`,
  };
}

export function handlePlayerDeath(player: ServerPlayerRuntime): {
  lostExp: number;
} {
  const penalty = computeDeathExpPenalty(
    player.level,
    player.exp,
    player.paragonLevel,
    player.paragonExp,
  );
  player.exp = penalty.newExp;
  player.paragonExp = penalty.newParagonExp;
  player.isDead = true;
  player.isRageActive = false;
  player.isQinggongActive = false;
  player.isMeditating = false;
  player.isDancing = false;
  player.autoSettings.autoHunt = false;
  player.autoTargetMonsterId = null;
  player.autoHuntOrigin = null;
  player.autoHuntReturning = false;
  player.hp = 0;
  player.dirty = true;
  return { lostExp: penalty.lost };
}

export function respawnPlayerAtSafeZone(player: ServerPlayerRuntime): void {
  const spawn = WORLD_MAPS[player.mapId].spawnPoint;
  player.x = spawn.x;
  player.z = spawn.z;
  player.isDead = false;
  player.hp = player.stats.maxHp;
  player.mp = player.stats.maxMp;
  player.dirty = true;
}
