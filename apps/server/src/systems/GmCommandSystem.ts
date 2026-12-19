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
import { addInventoryById, addInventoryItem, createItemInstance } from './InventoryHelper.js';
import { recalculatePlayerStats } from './ProgressionSystem.js';
import type { ServerPlayerRuntime } from './types.js';

export interface GmCommandResult {
  handled: boolean;
  ok: boolean;
  message: string;
  noticeMessage?: string;
  chatLines?: string[];
  switchMapTo?: MapId;
  switchParagonTier?: number;
}

export interface GmCommandSpec {
  cmd: string;
  usage: string;
  summary: string;
  examples: readonly string[];
}

export const GM_COMMAND_SPECS: readonly GmCommandSpec[] = [
  {
    cmd: 'help',
    usage: '/gm help [子命令]',
    summary: '查看全部 GM 指令与示例，或查询单条指令详细用法',
    examples: ['/gm help', '/gm help tp', '/gm help item'],
  },
  {
    cmd: 'level',
    usage: '/gm level <1-100>',
    summary: '设置角色等级（重置当前经验，自动重算气功点并回满气血内力）',
    examples: ['/gm level 20', '/gm level 100'],
  },
  {
    cmd: 'transfer',
    usage: '/gm transfer <0-5> [zheng|xie]',
    summary: '切换转职阶数与正邪阵营（0 重置无门派；zheng/righteous 青云，xie/evil 赤霄）',
    examples: ['/gm transfer 1 zheng', '/gm transfer 5 xie', '/gm transfer 0'],
  },
  {
    cmd: 'paragon',
    usage: '/gm paragon <0-999>',
    summary: '直升 Lv.100 五转并设置巅峰等级与潜能点',
    examples: ['/gm paragon 10'],
  },
  {
    cmd: 'gold',
    usage: '/gm gold [数额]',
    summary: '增减碎银（省略默认 +10000，支持负数扣减）',
    examples: ['/gm gold 50000', '/gm gold -1000'],
  },
  {
    cmd: 'item',
    usage: '/gm item <物品ID> [数量] [品质]',
    summary: '发放物品或装备到背包；品质可选 common|uncommon|rare|epic|legendary',
    examples: ['/gm item hp_potion_large 20', '/gm item blade_wp_lv10 1 legendary'],
  },
  {
    cmd: 'equip',
    usage: '/gm equip <物品ID> [品质]',
    summary: '直接生成并立即穿戴指定装备（无视等级限制，旧装备自动退回背包）',
    examples: ['/gm equip blade_wp_lv10', '/gm equip blade_wp_lv100 legendary'],
  },
  {
    cmd: 'enhance',
    usage: '/gm enhance <部位> <0-15>',
    summary: '设置已穿戴装备淬锋等级；部位：weapon|armor|gloves|boots|accessory',
    examples: ['/gm enhance weapon 12', '/gm enhance armor 8'],
  },
  {
    cmd: 'heal',
    usage: '/gm heal',
    summary: '复活并回满气血、内力及 100% 怒气',
    examples: ['/gm heal'],
  },
  {
    cmd: 'tp',
    usage: '/gm tp <地图ID> [x|层数] [z]',
    summary: '传送至指定大域、同图瞬移坐标 (x, z)，或进入无极雪境指定层',
    examples: ['/gm tp taoxi_road', '/gm tp starter_village 0 -54', '/gm tp paragon_realm 5'],
  },
];

/** Formats full or per-command `/gm help` output for chat and toast display. */
export function formatGmHelp(topic?: string): {
  ok: boolean;
  noticeMessage: string;
  lines: string[];
} {
  const cleanTopic = topic?.trim().toLowerCase();
  if (!cleanTopic) {
    const lines: string[] = [
      `=== GM 指令帮助（共 ${GM_COMMAND_SPECS.length} 条，输入 /gm help <子命令> 查看详情）===`,
    ];
    for (const spec of GM_COMMAND_SPECS) {
      lines.push(`• ${spec.usage} — ${spec.summary}`);
      lines.push(`  示例: ${spec.examples.join(' | ')}`);
    }
    lines.push(`可用地图ID: ${Object.keys(WORLD_MAPS).join(', ')}`);
    return {
      ok: true,
      noticeMessage: '[GM] 已在聊天栏输出全部 GM 指令与示例（输入 /gm help <子命令> 查详情）',
      lines,
    };
  }

  const spec = GM_COMMAND_SPECS.find((s) => s.cmd === cleanTopic);
  if (!spec) {
    return {
      ok: false,
      noticeMessage: `未知 GM 指令「${cleanTopic}」，可用指令: ${GM_COMMAND_SPECS.map((s) => s.cmd).join(', ')}`,
      lines: [],
    };
  }

  const lines: string[] = [
    `=== /gm ${spec.cmd} 指令详情 ===`,
    `用法: ${spec.usage}`,
    `说明: ${spec.summary}`,
    `示例: ${spec.examples.join(' | ')}`,
  ];

  if (spec.cmd === 'tp') {
    lines.push(
      `地图列表: ${Object.values(WORLD_MAPS)
        .map((m) => `${m.id}(${m.name})`)
        .join('、')}`,
    );
  } else if (spec.cmd === 'item') {
    lines.push(
      '可选品质: common(凡品) | uncommon(良品) | rare(珍品) | epic(极品) | legendary(绝世)',
    );
  } else if (spec.cmd === 'enhance') {
    lines.push(
      '可选部位: weapon(兵器) | armor(衣甲) | gloves(护腕) | boots(战靴) | accessory(护心玉)',
    );
  }

  return {
    ok: true,
    noticeMessage: `[GM] 已在聊天栏输出 /gm ${spec.cmd} 用法说明`,
    lines,
  };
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

    case 'equip': {
      const itemId = parts[2];
      const rawRarity = parts[3] as ItemRarity | undefined;
      const validRarities = new Set<ItemRarity>([
        'common',
        'uncommon',
        'rare',
        'epic',
        'legendary',
      ]);
      const rarity = rawRarity && validRarities.has(rawRarity) ? rawRarity : undefined;
      const tpl = itemId ? ITEM_TEMPLATES[itemId] : undefined;
      if (!itemId || !tpl) {
        return {
          handled: true,
          ok: false,
          message: `用法: /gm equip <物品ID> [品质]（未知物品: ${itemId ?? '(空)'}）`,
        };
      }
      const equipSlots = new Set<EquipmentSlot>([
        'weapon',
        'armor',
        'gloves',
        'boots',
        'accessory',
        'cloak',
      ]);
      if (!equipSlots.has(tpl.category as EquipmentSlot)) {
        return {
          handled: true,
          ok: false,
          message: `「${tpl.name}」不是可穿戴装备，请改用 /gm item`,
        };
      }
      const slot = tpl.category as EquipmentSlot;
      const prev = player.equipped[slot];
      if (prev) {
        addInventoryItem(player, { ...prev, equippedSlot: null });
      }
      const nextItem = createItemInstance({
        itemId,
        quantity: 1,
        rarity,
        sect: player.sect,
      });
      nextItem.equippedSlot = slot;
      player.equipped[slot] = nextItem;
      recalculatePlayerStats(player);
      persistFullPlayer(repo, player);
      repo.writeAuditLog(player.characterId, 'gm_equip', {
        itemId,
        slot,
        rarity: nextItem.rarity,
      });
      return {
        handled: true,
        ok: true,
        message: `[GM] 已直接装备「${tpl.name}」`,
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

    case '':
    case 'help':
    case 'h':
    case '?': {
      const help = formatGmHelp(parts[2]?.toLowerCase());
      return {
        handled: true,
        ok: help.ok,
        message: help.lines.length > 0 ? help.lines.join('\n') : help.noticeMessage,
        noticeMessage: help.noticeMessage,
        chatLines: help.lines.length > 0 ? help.lines : undefined,
      };
    }

    default:
      return {
        handled: true,
        ok: false,
        message: `未知 GM 指令「${sub}」，输入 /gm help 查看全部指令与示例（可用: ${GM_COMMAND_SPECS.map((s) => s.cmd).join(' | ')}）`,
      };
  }
}
