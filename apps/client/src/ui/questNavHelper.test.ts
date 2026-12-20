import { describe, expect, it } from 'vitest';
import { QUEST_DEFS, getNpcsForMap, getSpawnZonesForMap } from '@inksnow/shared';
import {
  hasQuestObjectiveNavOnMap,
  resolveQuestObjectiveNavTarget,
  resolveQuestTurnInNavTarget,
} from './questNavHelper.js';

describe('questNavHelper', () => {
  it('resolves single-zone monster objective center coordinates', () => {
    const q2 = QUEST_DEFS.Q2!;
    const obj = q2.objectives[0]!;
    expect(hasQuestObjectiveNavOnMap(obj, 'starter_village')).toBe(true);

    const target = resolveQuestObjectiveNavTarget(obj, 'starter_village', { x: 0, z: 0 });
    const toadZones = getSpawnZonesForMap('starter_village').filter((z) => z.monsterId === 'toad');
    const toadZone = toadZones.reduce((best, cur) => {
      const bd = Math.hypot((best.xMin + best.xMax) * 0.5, (best.zMin + best.zMax) * 0.5);
      const cd = Math.hypot((cur.xMin + cur.xMax) * 0.5, (cur.zMin + cur.zMax) * 0.5);
      return cd < bd ? cur : best;
    });
    expect(target).not.toBeNull();
    expect(target!.x).toBeCloseTo((toadZone.xMin + toadZone.xMax) * 0.5, 1);
    expect(target!.z).toBeCloseTo((toadZone.zMin + toadZone.zMax) * 0.5, 1);
    expect(target!.label).toBe(toadZone.name);
  });

  it('picks the nearest spawn zone when a monster has multiple zones', () => {
    const boarObj = QUEST_DEFS.Q5!.objectives.find((o) => o.targetId === 'boar')!;
    const boarZones = getSpawnZonesForMap('starter_village').filter((z) => z.monsterId === 'boar');
    expect(boarZones.length).toBeGreaterThanOrEqual(2);

    const z0 = boarZones[0]!;
    const z1 = boarZones[1]!;
    const c0 = { x: (z0.xMin + z0.xMax) * 0.5, z: (z0.zMin + z0.zMax) * 0.5 };
    const c1 = { x: (z1.xMin + z1.xMax) * 0.5, z: (z1.zMin + z1.zMax) * 0.5 };

    expect(resolveQuestObjectiveNavTarget(boarObj, 'starter_village', c0)?.label).toBe(z0.name);
    expect(resolveQuestObjectiveNavTarget(boarObj, 'starter_village', c1)?.label).toBe(z1.name);
  });

  it('supports starter_any wildcard kill objective on starter_village', () => {
    const b0 = QUEST_DEFS.B0;
    if (!b0) return;
    const obj = b0.objectives[0]!;
    expect(hasQuestObjectiveNavOnMap(obj, 'starter_village')).toBe(true);
    const target = resolveQuestObjectiveNavTarget(obj, 'starter_village', { x: 0, z: 0 });
    expect(target).not.toBeNull();
  });

  it('returns null when objective monster or NPC is not on current map', () => {
    const q2Obj = QUEST_DEFS.Q2!.objectives[0]!;
    expect(hasQuestObjectiveNavOnMap(q2Obj, 'taoxi_road')).toBe(false);
    expect(resolveQuestObjectiveNavTarget(q2Obj, 'taoxi_road', { x: 0, z: 0 })).toBeNull();

    const q1TalkObj = QUEST_DEFS.Q1!.objectives[0]!;
    expect(hasQuestObjectiveNavOnMap(q1TalkObj, 'taoxi_road')).toBe(false);
    expect(resolveQuestObjectiveNavTarget(q1TalkObj, 'taoxi_road', { x: 0, z: 0 })).toBeNull();
  });

  it('resolves talk objective and ready turn-in NPC coordinates on current map', () => {
    const q1 = QUEST_DEFS.Q1!;
    const qian = getNpcsForMap('starter_village').find((n) => n.id === 'qian_manguan')!;
    const talkTarget = resolveQuestObjectiveNavTarget(q1.objectives[0]!, 'starter_village', {
      x: 0,
      z: 0,
    });
    expect(talkTarget).toEqual({ x: qian.x, z: qian.z, label: qian.name });

    const turnIn = resolveQuestTurnInNavTarget(q1, 'starter_village');
    expect(turnIn).toEqual({ x: qian.x, z: qian.z, label: qian.name });
  });
});
