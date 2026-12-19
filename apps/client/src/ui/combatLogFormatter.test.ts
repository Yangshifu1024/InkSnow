import { describe, expect, it } from 'vitest';
import type { CombatEvent } from '@inksnow/shared';
import {
  formatCombatEventToLog,
  formatCombatLogTime,
} from './combatLogFormatter.js';

const baseEvent = {
  id: 'ev_1',
  mapId: 'starter_village',
  x: 0,
  z: 0,
} as const;

const names: Record<string, string> = {
  me: '你',
  m_boar: '野猪',
  p_other: '青衣客',
};
const resolveName = (id?: string) => (id ? (names[id] ?? '未知目标') : '未知目标');
const fixedNow = new Date(2026, 11, 19, 9, 5, 7).getTime();

describe('combatLogFormatter', () => {
  it('formats timestamps as zero-padded HH:mm:ss', () => {
    expect(formatCombatLogTime(fixedNow)).toBe('09:05:07');
  });

  it('formats outgoing damage (normal, crit, miss, skill, reflect)', () => {
    const crit = formatCombatEventToLog(
      {
        ...baseEvent,
        kind: 'damage',
        sourceId: 'me',
        targetId: 'm_boar',
        skillId: 'blade_duanshan_zhongpi',
        amount: 128,
        isCrit: true,
      },
      { myId: 'me', resolveName, now: fixedNow },
    );
    expect(crit?.tone).toBe('dealt');
    expect(crit?.text).toContain('断山重劈');
    expect(crit?.text).toContain('野猪');
    expect(crit?.text).toContain('128 点伤害（暴击）');

    const miss = formatCombatEventToLog(
      {
        ...baseEvent,
        kind: 'damage',
        sourceId: 'me',
        targetId: 'm_boar',
        isMiss: true,
      },
      { myId: 'me', resolveName, now: fixedNow },
    );
    expect(miss?.tone).toBe('dealt');
    expect(miss?.text).toBe('你的攻击被 野猪 闪避');

    const reflect = formatCombatEventToLog(
      {
        ...baseEvent,
        kind: 'damage',
        sourceId: 'me',
        targetId: 'm_boar',
        amount: 22,
        label: '借力反震',
      },
      { myId: 'me', resolveName, now: fixedNow },
    );
    expect(reflect?.text).toBe('你触发「借力反震」对 野猪 造成 22 点伤害');
  });

  it('formats incoming damage (normal, crit, miss, shield absorb)', () => {
    const hit = formatCombatEventToLog(
      {
        ...baseEvent,
        kind: 'damage',
        sourceId: 'm_boar',
        targetId: 'me',
        amount: 35,
        isCrit: true,
      },
      { myId: 'me', resolveName, now: fixedNow },
    );
    expect(hit?.tone).toBe('taken');
    expect(hit?.text).toBe('野猪 对你造成 35 点伤害（暴击）');

    const miss = formatCombatEventToLog(
      {
        ...baseEvent,
        kind: 'damage',
        sourceId: 'm_boar',
        targetId: 'me',
        isMiss: true,
      },
      { myId: 'me', resolveName, now: fixedNow },
    );
    expect(miss?.text).toBe('你闪避了 野猪 的攻击');

    const shielded = formatCombatEventToLog(
      {
        ...baseEvent,
        kind: 'damage',
        sourceId: 'm_boar',
        targetId: 'me',
        amount: 0,
        label: '护盾抵消',
      },
      { myId: 'me', resolveName, now: fixedNow },
    );
    expect(shielded?.text).toBe('野猪 的攻击被你的护盾抵消');
  });

  it('formats heal, shield, death, levelup, self-burst skill and ignores unrelated events', () => {
    expect(
      formatCombatEventToLog(
        { ...baseEvent, kind: 'heal', sourceId: 'me', targetId: 'me', amount: 80 },
        { myId: 'me', resolveName, now: fixedNow },
      )?.text,
    ).toBe('你恢复了 80 点气血');

    expect(
      formatCombatEventToLog(
        {
          ...baseEvent,
          kind: 'heal',
          sourceId: 'me',
          targetId: 'me',
          amount: 120,
          label: '灵盾',
        },
        { myId: 'me', resolveName, now: fixedNow },
      )?.text,
    ).toBe('你获得 120 点灵盾护体');

    expect(
      formatCombatEventToLog(
        {
          ...baseEvent,
          kind: 'death',
          sourceId: 'm_boar',
          targetId: 'me',
          label: '经验 -10',
        },
        { myId: 'me', resolveName, now: fixedNow },
      ),
    ).toMatchObject({
      tone: 'death',
      text: '你不敌 野猪，重伤倒地（经验 -10）',
    });

    expect(
      formatCombatEventToLog(
        { ...baseEvent, kind: 'levelup', sourceId: 'me', label: 'Lv.12!' },
        { myId: 'me', resolveName, now: fixedNow },
      )?.text,
    ).toBe('境界突破！Lv.12!');

    expect(
      formatCombatEventToLog(
        {
          ...baseEvent,
          kind: 'skill',
          sourceId: 'me',
          skillId: 'blade_duanshan_zhongpi',
        },
        { myId: 'me', resolveName, now: fixedNow },
      )?.text,
    ).toBe('你施展「断山重劈」');

    // Targeted attack skill event omitted (damage event carries skillId)
    expect(
      formatCombatEventToLog(
        {
          ...baseEvent,
          kind: 'skill',
          sourceId: 'me',
          targetId: 'm_boar',
          skillId: 'blade_duanshan_zhongpi',
        } as CombatEvent,
        { myId: 'me', resolveName, now: fixedNow },
      ),
    ).toBeNull();

    // Unrelated third-party event ignored
    expect(
      formatCombatEventToLog(
        {
          ...baseEvent,
          kind: 'damage',
          sourceId: 'p_other',
          targetId: 'm_boar',
          amount: 50,
        },
        { myId: 'me', resolveName, now: fixedNow },
      ),
    ).toBeNull();
  });
});
