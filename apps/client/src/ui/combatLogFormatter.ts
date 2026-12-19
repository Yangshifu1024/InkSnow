import { ALL_SKILLS, type CombatEvent } from '@inksnow/shared';

export const MAX_COMBAT_LOG_ENTRIES = 1000;

export type CombatLogTone = 'dealt' | 'taken' | 'heal' | 'system' | 'death';

export interface CombatLogEntry {
  id: string;
  timestamp: number;
  tone: CombatLogTone;
  text: string;
}

export function formatCombatLogTime(timestamp: number): string {
  const d = new Date(timestamp);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export function formatCombatEventToLog(
  ev: CombatEvent,
  ctx: {
    myId: string;
    resolveName: (id?: string) => string;
    now?: number;
  },
): CombatLogEntry | null {
  if (ev.sourceId !== ctx.myId && ev.targetId !== ctx.myId) {
    return null;
  }

  const timestamp = ctx.now ?? Date.now();
  const id = ev.id || `combat_${timestamp}_${Math.random()}`;

  switch (ev.kind) {
    case 'damage': {
      if (ev.sourceId === ctx.myId) {
        const targetName = ctx.resolveName(ev.targetId);
        const skillName = ev.skillId ? ALL_SKILLS[ev.skillId]?.name : undefined;
        if (ev.isMiss) {
          return {
            id,
            timestamp,
            tone: 'dealt',
            text: `你${skillName ? `的「${skillName}」` : '的攻击'}被 ${targetName} 闪避`,
          };
        }
        const actionPart = skillName
          ? `施展「${skillName}」`
          : ev.label
            ? `触发「${ev.label}」`
            : '';
        return {
          id,
          timestamp,
          tone: 'dealt',
          text: `你${actionPart}对 ${targetName} 造成 ${ev.amount ?? 0} 点伤害${ev.isCrit ? '（暴击）' : ''}`,
        };
      }

      const sourceName = ctx.resolveName(ev.sourceId);
      if (ev.isMiss) {
        return {
          id,
          timestamp,
          tone: 'taken',
          text: `你闪避了 ${sourceName} 的攻击`,
        };
      }
      if ((ev.amount ?? 0) === 0 && ev.label) {
        return {
          id,
          timestamp,
          tone: 'taken',
          text: `${sourceName} 的攻击被你的${ev.label}`,
        };
      }
      return {
        id,
        timestamp,
        tone: 'taken',
        text: `${sourceName} 对你造成 ${ev.amount ?? 0} 点伤害${ev.isCrit ? '（暴击）' : ''}${ev.label ? `（${ev.label}）` : ''}`,
      };
    }

    case 'heal': {
      if (ev.label === '灵盾') {
        return {
          id,
          timestamp,
          tone: 'heal',
          text: `你获得 ${ev.amount ?? 0} 点灵盾护体`,
        };
      }
      if (ev.targetId === ctx.myId) {
        if (ev.label?.startsWith('自动内力·')) {
          return {
            id,
            timestamp,
            tone: 'heal',
            text: `自动服用「${ev.label.slice(5)}」，恢复 ${ev.amount ?? 0} 点内力`,
          };
        }
        if (ev.label?.startsWith('自动·')) {
          return {
            id,
            timestamp,
            tone: 'heal',
            text: `自动服用「${ev.label.slice(3)}」，恢复 ${ev.amount ?? 0} 点气血`,
          };
        }
        return {
          id,
          timestamp,
          tone: 'heal',
          text: `你恢复了 ${ev.amount ?? 0} 点气血${ev.label ? `（${ev.label}）` : ''}`,
        };
      }
      return {
        id,
        timestamp,
        tone: 'heal',
        text: `你为 ${ctx.resolveName(ev.targetId)} 恢复了 ${ev.amount ?? 0} 点气血`,
      };
    }

    case 'death': {
      if (ev.targetId === ctx.myId) {
        return {
          id,
          timestamp,
          tone: 'death',
          text: `你不敌 ${ctx.resolveName(ev.sourceId)}，重伤倒地${ev.label ? `（${ev.label}）` : ''}`,
        };
      }
      return {
        id,
        timestamp,
        tone: 'system',
        text: `你击败了 ${ctx.resolveName(ev.targetId)}${ev.label ? `（${ev.label}）` : ''}`,
      };
    }

    case 'levelup': {
      if (ev.sourceId !== ctx.myId) return null;
      return {
        id,
        timestamp,
        tone: 'system',
        text: `境界突破！${ev.label || '修为提升'}`,
      };
    }

    case 'skill': {
      if (ev.sourceId === ctx.myId && !ev.targetId) {
        const skillName = ev.skillId ? ALL_SKILLS[ev.skillId]?.name : undefined;
        const label = skillName ?? ev.label;
        if (!label) return null;
        return {
          id,
          timestamp,
          tone: 'system',
          text: `你施展「${label}」`,
        };
      }
      return null;
    }

    default:
      return null;
  }
}
