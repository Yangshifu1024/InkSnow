import { describe, expect, it } from 'vitest';
import {
  computeWasdWorldDirection,
  pickNextTabMonsterId,
  resolveStickyTarget,
  type TabCandidateMonster,
} from './IsoWorldEngine.js';
import { resolveBakedIsoCharacterKey } from './IsoSpriteRegistry.js';

describe('@inksnow/client PixiJS 2D isometric engine helpers', () => {
  it('converts WASD key combinations into isometric unit movement vectors', () => {
    const up = computeWasdWorldDirection(new Set(['KeyW']));
    expect(Math.hypot(up.dx, up.dz)).toBeCloseTo(1, 6);
    expect(up.dx).toBeLessThan(0);
    expect(up.dz).toBeLessThan(0);

    const right = computeWasdWorldDirection(new Set(['KeyD']));
    expect(Math.hypot(right.dx, right.dz)).toBeCloseTo(1, 6);
    expect(right.dx).toBeGreaterThan(0);
    expect(right.dz).toBeLessThan(0);

    const cancelled = computeWasdWorldDirection(new Set(['KeyW', 'KeyS']));
    expect(cancelled).toEqual({ dx: 0, dz: 0 });
  });

  it('cycles nearest alive monsters with Tab while skipping dead or out-of-range foes', () => {
    const monsters: TabCandidateMonster[] = [
      { id: 'm_dead', x: 1, z: 1, hp: 0, state: 'dead' },
      { id: 'm_far', x: 90, z: 0, hp: 100, state: 'idle' },
      { id: 'm_mid', x: 10, z: 0, hp: 80, state: 'idle' },
      { id: 'm_near', x: 4, z: 0, hp: 75, state: 'idle' },
    ];

    const first = pickNextTabMonsterId(monsters, 0, 0, null);
    expect(first).toBe('m_near');

    const second = pickNextTabMonsterId(monsters, 0, 0, first);
    expect(second).toBe('m_mid');

    const wrap = pickNextTabMonsterId(monsters, 0, 0, second);
    expect(wrap).toBe('m_near');
  });

  it('preserves selection on ground clicks (Sticky Targeting) and clears on Escape', () => {
    const target = { kind: 'monster' as const, id: 'm_1' };
    expect(resolveStickyTarget(target, { type: 'ground' })).toEqual(target);
    expect(
      resolveStickyTarget(target, {
        type: 'select',
        target: { kind: 'npc', id: 'shen_qingya' },
      }),
    ).toEqual({ kind: 'npc', id: 'shen_qingya' });
    expect(resolveStickyTarget(target, { type: 'clear' })).toBeNull();
  });

  it('resolves baked 8-direction character sheets with graceful 5-tier fallback', () => {
    const baked = [
      'blade_male_t0',
      'blade_female_t0',
      'blade_male_t1_righteous',
      'blade_male_t4_righteous',
    ];
    expect(resolveBakedIsoCharacterKey('blade', 'male', 4, 'righteous', baked)).toBe(
      'blade_male_t4_righteous',
    );
    // Unbaked t3 righteous steps down to baked t1 righteous
    expect(resolveBakedIsoCharacterKey('blade', 'male', 3, 'righteous', baked)).toBe(
      'blade_male_t1_righteous',
    );
    // Extended sect falls back cleanly to blade hero sheet of matching gender/tier
    expect(resolveBakedIsoCharacterKey('sword', 'female', 0, 'none', baked)).toBe(
      'blade_female_t0',
    );
  });
});
