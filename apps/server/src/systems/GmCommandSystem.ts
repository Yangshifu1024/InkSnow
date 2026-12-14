import {
  ITEM_TEMPLATES,
  MAX_ENHANCE_LEVEL,
  MAX_LEVEL,
  WORLD_MAPS,
  clampToMap,
  totalQigongPointsForLevel,
  type EquipmentSlot,
  type ItemRarity,
  type MapId,
} from '@inksnow/shared';
import type { GameRepository } from '../db/repository.js';
import { persistFullPlayer } from './ForgeSystem.js';
import { addInventoryById } from './InventoryHelper.js';
import { recalculatePlayerStats } from './ProgressionSystem.js';
import type { ServerPlayerRuntime } from './types.js';

export interface GmCommandResult {
  handled: boolean;
  ok: boolean;
  message: string;
  switchMapTo?: MapId;
  switchParagonTier?: number;
}

export function executeGmCommand(params: {
  enabled: boolean;
  repo: GameRepository;
  player: ServerPlayerRuntime;
  rawText: string;
}): GmCommandResult {
  const trimmed = params.rawText.trim();
  if (!trimmed.startsWith('/gm')) {
    return { handled: false, ok: false, message: '' };
  }
  if (!params.enabled) {
    return { handled: true, ok: false, message: '当前环境未启用 GM 指令' };
  }

  const parts = trimmed.split(/\s+/);
  const sub = parts[1]?.toLowerCase() ?? '';
  const { player, repo } = params;

  switch (sub) {
    case 'level': {
      const target = Math.max(1, Math.min(MAX_LEVEL, Number(parts[2] ?? 1)));
      if (!Number.isFinite(target)) {
        return { handled: true, ok: false, message: '用法: /gm level <1-100>' };
      }
      player.level = Math.floor(target);
      player.exp = 0;
      const spent = Object.values(player.qigong).reduce((a, b) => a + b, 0);
      const total = totalQigongPointsForLevel(player.level, player.jobTier);
      player.qigongPoints = Math.max(0, total - spent);
      recalculatePlayerStats(player);
      player.hp = player.stats.maxHp;
      player.mp = player.stats.maxMp;
      persistFullPlayer(repo, player);
      repo.writeAuditLog(player.characterId, 'gm_level', { level: player.level });
      return {
        handled: true,
        ok: true,
        message: `[GM] 等级已设为 Lv.${player.level}，当前可用气功点 ${player.qigongPoints}`,
      };
    }

    case 'transfer': {
      const rawTier = Number(parts[2] ?? 1);
      if (!Number.isFinite(rawTier)) {
        return {
          handled: true,
          ok: false,
          message: '用法: /gm transfer <0-5> [zheng|xie]',
        };
      }
      const tier = Math.max(0, Math.min(5, Math.floor(rawTier)));
      if (tier === 0) {
        player.jobTier = 0;
        player.faction = 'none';
        player.cloakDye = 'default';
      } else {
        const minLevelForTier = [1, 10, 20, 40, 60, 80][tier] ?? 10;
        player.jobTier = tier;
        player.level = Math.max(player.level, minLevelForTier);
        player.exp = 0;
        const explicitCamp = parts[3]?.toLowerCase();
        if (explicitCamp || player.faction === 'none') {
          const nextFaction =
            explicitCamp === 'xie' || explicitCamp === 'evil' ? 'evil' : 'righteous';
          if (player.faction !== nextFaction) {
            player.faction = nextFaction;
            player.cloakDye =
              nextFaction === 'righteous' ? 'qingyun_blue' : 'chixiao_red';
          }
        }
      }
      const spent = Object.values(player.qigong).reduce((a, b) => a + b, 0);
      player.qigongPoints = Math.max(
        0,
        totalQigongPointsForLevel(player.level, player.jobTier) - spent,
      );
      recalculatePlayerStats(player);
      player.hp = player.stats.maxHp;
      player.mp = player.stats.maxMp;
      persistFullPlayer(repo, player);
      repo.writeAuditLog(player.characterId, 'gm_transfer', {
        tier,
        faction: player.faction,
      });
      return {
        handled: true,
        ok: true,
        message:
          tier === 0
            ? `[GM] 已重置为 0 转无门派（Lv.${player.level}）`
            : `[GM] 已切换至 ${tier} 转（Lv.${player.level} · ${player.faction === 'righteous' ? '青云正盟' : '赤霄豪盟'}）`,
      };
    }

    case 'paragon': {
      const pLevel = Math.max(0, Math.min(999, Math.floor(Number(parts[2] ?? 1))));
      player.level = MAX_LEVEL;
      player.exp = 0;
      player.jobTier = 5;
      if (player.faction === 'none') {
        player.faction = 'righteous';
        player.cloakDye = 'qingyun_blue';
      }
      player.paragonLevel = pLevel;
      player.paragonExp = 0;
      const spentP =
        player.paragon.vitality + player.paragon.might + player.paragon.fortune;
      player.paragonPoints = Math.max(0, pLevel - spentP);
      const spentQ = Object.values(player.qigong).reduce((a, b) => a + b, 0);
      player.qigongPoints = Math.max(
        0,
        totalQigongPointsForLevel(MAX_LEVEL, 5) - spentQ,
      );
      recalculatePlayerStats(player);
      player.hp = player.stats.maxHp;
      player.mp = player.stats.maxMp;
      persistFullPlayer(repo, player);
      repo.writeAuditLog(player.characterId, 'gm_paragon', { paragonLevel: pLevel });
      return {
        handled: true,
        ok: true,
        message: `[GM] 已直升 Lv.100 · 巅峰 ${pLevel}（潜能点 ${player.paragonPoints}）`,
      };
    }

    case 'gold': {
      const amount = Math.floor(Number(parts[2] ?? 10000));
      if (!Number.isFinite(amount)) {
        return { handled: true, ok: false, message: '用法: /gm gold <amount>' };
      }
      player.gold = Math.max(0, player.gold + amount);
      persistFullPlayer(repo, player);
      return {
        handled: true,
        ok: true,
        message: `[GM] 碎银增加 ${amount}，当前 ${player.gold} 两`,
      };
    }

    case 'item': {
      const itemId = parts[2];
      const count = Math.max(1, Math.min(999, Math.floor(Number(parts[3] ?? 1))));
      const rarity = parts[4] as ItemRarity | undefined;
      if (!itemId || !ITEM_TEMPLATES[itemId]) {
        return {
          handled: true,
          ok: false,
          message: `未知物品 ID: ${itemId ?? '(空)'}`,
        };
      }
      const ok = addInventoryById(player, itemId, count, rarity);
      if (!ok) {
        return { handled: true, ok: false, message: '[GM] 背包已满，发放失败' };
      }
      persistFullPlayer(repo, player);
      return {
        handled: true,
        ok: true,
        message: `[GM] 已发放「${ITEM_TEMPLATES[itemId].name}」×${count}`,
      };
    }

    case 'enhance': {
      const slot = parts[2] as EquipmentSlot;
      const lvl = Math.max(0, Math.min(MAX_ENHANCE_LEVEL, Math.floor(Number(parts[3] ?? 0))));
      const target = player.equipped[slot];
      if (!target) {
        return {
          handled: true,
          ok: false,
          message: `用法: /gm enhance <weapon|armor|gloves|boots|accessory> <0-15>（请先穿戴对应部位）`,
        };
      }
      if (!ITEM_TEMPLATES[target.itemId]?.enhanceable) {
        return { handled: true, ok: false, message: '该部位不支持强化' };
      }
      target.enhanceLevel = lvl;
      recalculatePlayerStats(player);
      persistFullPlayer(repo, player);
      return {
        handled: true,
        ok: true,
        message: `[GM] ${slot} 已设为 +${lvl}`,
      };
    }

    case 'heal': {
      player.isDead = false;
      player.hp = player.stats.maxHp;
      player.mp = player.stats.maxMp;
      player.rage = 100;
      player.dirty = true;
      return {
        handled: true,
        ok: true,
        message: '[GM] 已恢复满气血、内力并攒满 100% 怒气',
      };
    }

    case 'tp': {
      const targetMap = parts[2] as MapId;
      if (!WORLD_MAPS[targetMap]) {
        return {
          handled: true,
          ok: false,
          message: `用法: /gm tp <${Object.keys(WORLD_MAPS).join('|')}> [x|tier] [z]`,
        };
      }
      if (
        targetMap === 'paragon_realm' &&
        parts[3] !== undefined &&
        parts[4] === undefined &&
        Number.isFinite(Number(parts[3]))
      ) {
        const tier = Math.max(1, Math.min(999, Math.floor(Number(parts[3]))));
        return {
          handled: true,
          ok: true,
          message: `[GM] 正在传送至 ${WORLD_MAPS[targetMap].name}（第 ${tier} 层）`,
          switchMapTo: targetMap,
          switchParagonTier: tier,
        };
      }
      const hasCoords =
        parts[3] !== undefined &&
        parts[4] !== undefined &&
        Number.isFinite(Number(parts[3])) &&
        Number.isFinite(Number(parts[4]));
      if (hasCoords && targetMap === player.mapId) {
        const clamped = clampToMap(targetMap, Number(parts[3]), Number(parts[4]));
        player.x = clamped.x;
        player.z = clamped.z;
        persistFullPlayer(repo, player);
        return {
          handled: true,
          ok: true,
          message: `[GM] 已瞬移至 ${WORLD_MAPS[targetMap].name} (${Math.round(clamped.x)}, ${Math.round(clamped.z)})`,
        };
      }
      return {
        handled: true,
        ok: true,
        message: `[GM] 正在传送至 ${WORLD_MAPS[targetMap].name}`,
        switchMapTo: targetMap,
        ...(targetMap === 'paragon_realm' ? { switchParagonTier: 1 } : {}),
      };
    }

    default:
      return {
        handled: true,
        ok: false,
        message:
          '可用 GM 指令: /gm level <1-100> | /gm transfer <1-5> [zheng|xie] | /gm paragon <N> | /gm gold <n> | /gm item <id> [qty] [rarity] | /gm enhance <slot> <0-15> | /gm heal | /gm tp <mapId>',
      };
  }
}
