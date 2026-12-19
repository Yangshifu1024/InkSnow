import { describe, expect, it } from 'vitest';
import { MAX_CHARACTERS_PER_ACCOUNT } from '@inksnow/shared';
import {
  STAGE_SEATS,
  computeStageSeatMetrics,
  getDepthSortedSeatIndices,
  pickStageSeatAt,
} from './characterStageLayout.js';

describe('@inksnow/client character stage 6-seat layout', () => {
  it('aligns STAGE_SEATS count with MAX_CHARACTERS_PER_ACCOUNT (6)', () => {
    expect(MAX_CHARACTERS_PER_ACCOUNT).toBe(6);
    expect(STAGE_SEATS).toHaveLength(MAX_CHARACTERS_PER_ACCOUNT);
  });

  it('sorts seat indices strictly by yPct ascending for back-to-front rendering', () => {
    const order = getDepthSortedSeatIndices();
    expect(order).toHaveLength(STAGE_SEATS.length);
    for (let i = 1; i < order.length; i++) {
      const prev = STAGE_SEATS[order[i - 1]!]!;
      const curr = STAGE_SEATS[order[i]!]!;
      expect(prev.yPct).toBeLessThanOrEqual(curr.yPct);
    }
  });

  it('picks occupied front-row seats, empty medallions, and prioritizes front over back', () => {
    const metrics = computeStageSeatMetrics(1280, 720, true);
    const frontSeat = metrics[0]!;
    const emptySeat = metrics[4]!;

    // Clicking center of front occupied hero hits seat 0 as occupied
    const hitOccupied = pickStageSeatAt(
      frontSeat.footX,
      frontSeat.footY - frontSeat.drawSize * 0.3,
      metrics,
      2,
    );
    expect(hitOccupied).toEqual({ index: 0, occupied: true });

    // Clicking an unoccupied medallion hits seat 4 as empty
    const hitEmpty = pickStageSeatAt(
      emptySeat.footX,
      emptySeat.footY,
      metrics,
      2,
    );
    expect(hitEmpty).toEqual({ index: 4, occupied: false });

    // Clicking the floating badge above an unoccupied seat also hits it as empty
    const hitEmptyBadge = pickStageSeatAt(
      emptySeat.footX,
      emptySeat.footY - emptySeat.drawSize * 0.22,
      metrics,
      2,
    );
    expect(hitEmptyBadge).toEqual({ index: 4, occupied: false });

    // Overlapping hitbox test between front seat 0 and back seat 4 when both occupied
    const syntheticMetrics = metrics.map((m, idx) =>
      idx === 4
        ? {
            ...m,
            footX: frontSeat.footX,
            footY: frontSeat.footY - 12,
            hitTopY: frontSeat.hitTopY - 12,
            hitBottomY: frontSeat.hitBottomY - 12,
          }
        : m,
    );
    const overlapHit = pickStageSeatAt(
      frontSeat.footX,
      frontSeat.footY - frontSeat.drawSize * 0.25,
      syntheticMetrics,
      6,
    );
    expect(overlapHit).toEqual({ index: 0, occupied: true });
  });
});
