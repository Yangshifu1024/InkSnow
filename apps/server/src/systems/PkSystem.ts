import { PK_COOLDOWN_MS, WORLD_MAPS, isInsideSafeZone } from '@inksnow/shared';
import type { GameRepository } from '../db/repository.js';
import { persistFullPlayer } from './ForgeSystem.js';
import type { ServerPlayerRuntime } from './types.js';

export function togglePkMode(params: {
  repo: GameRepository;
  player: ServerPlayerRuntime;
  enable: boolean;
  now?: number;
}): { ok: boolean; message: string } {
  const { repo, player, enable } = params;
  const now = params.now ?? Date.now();
  const map = WORLD_MAPS[player.mapId];

  if (enable) {
    if (!map.pkAllowed) {
      return {
        ok: false,
        message: `「${map.name}」为新手和平区，严禁开启 PK 模式`,
      };
    }
    if (player.faction === 'none') {
      return {
        ok: false,
        message: '未分正邪的初入门弟子不可开启 PK 模式，请先完成 Lv.10 一转分宗',
      };
    }
    if (player.pkMode) {
      return { ok: true, message: 'PK 模式已处于开启状态（经验 +50% / 爆率 +20%）' };
    }
    player.pkMode = true;
    player.pkEnabledAt = now;
    persistFullPlayer(repo, player);
    return {
      ok: true,
      message: '已开启江湖争锋模式！经验 +50%、爆率 +20%（野外需 10 分钟或回安全区方可关闭）',
    };
  }

  if (!player.pkMode) {
    return { ok: true, message: 'PK 模式已处于关闭状态' };
  }

  const inSafe = isInsideSafeZone(player.mapId, player.x, player.z);
  const elapsed = now - player.pkEnabledAt;
  if (!inSafe && elapsed < PK_COOLDOWN_MS) {
    const remainSec = Math.ceil((PK_COOLDOWN_MS - elapsed) / 1000);
    const min = Math.floor(remainSec / 60);
    const sec = remainSec % 60;
    return {
      ok: false,
      message: `野外关闭 PK 模式冷却中（剩余 ${min}分${sec}秒），或返回安全营地可立即免冷却关闭`,
    };
  }

  player.pkMode = false;
  persistFullPlayer(repo, player);
  return {
    ok: true,
    message: inSafe ? '在安全区免冷却关闭 PK 模式' : '已关闭 PK 模式',
  };
}
