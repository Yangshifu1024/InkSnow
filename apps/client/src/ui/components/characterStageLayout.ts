export interface StageSeatSpec {
  index: number;
  numeral: '壹' | '贰' | '叁' | '肆' | '伍' | '陆';
  xPct: number;
  yPct: number;
  scale: number;
  defaultDir: number;
}

export interface StageSeatMetric {
  seat: StageSeatSpec;
  footX: number;
  footY: number;
  drawSize: number;
  hitHalfW: number;
  hitTopY: number;
  hitBottomY: number;
}

/**
 * Six staggered seats positioned across the sunlit flagstones of `character_bg.webp`.
 * Front row (壹/贰/叁) stands closest to the camera; back row (肆/伍/陆) stands further back.
 */
export const STAGE_SEATS: readonly StageSeatSpec[] = [
  { index: 0, numeral: '壹', xPct: 0.47, yPct: 0.78, scale: 1.04, defaultDir: 0 },
  { index: 1, numeral: '贰', xPct: 0.33, yPct: 0.8, scale: 0.98, defaultDir: 7 },
  { index: 2, numeral: '叁', xPct: 0.61, yPct: 0.77, scale: 0.98, defaultDir: 1 },
  { index: 3, numeral: '肆', xPct: 0.39, yPct: 0.69, scale: 0.87, defaultDir: 7 },
  { index: 4, numeral: '伍', xPct: 0.53, yPct: 0.66, scale: 0.86, defaultDir: 0 },
  { index: 5, numeral: '陆', xPct: 0.66, yPct: 0.68, scale: 0.87, defaultDir: 1 },
] as const;

/** Computes CSS-pixel coordinates and hitboxes for all 6 stage seats. */
export function computeStageSeatMetrics(
  width: number,
  height: number,
  hasRightPanel: boolean,
): StageSeatMetric[] {
  const safeW = Math.max(320, width);
  const safeH = Math.max(240, height);
  const xShift = hasRightPanel ? 0 : 0.03;
  const unitSize = Math.max(152, Math.min(220, Math.min(safeW * 0.165, safeH * 0.29)));

  return STAGE_SEATS.map((seat) => {
    const footX = safeW * (seat.xPct + xShift);
    const footY = safeH * seat.yPct;
    const drawSize = unitSize * seat.scale;
    return {
      seat,
      footX,
      footY,
      drawSize,
      hitHalfW: drawSize * 0.28,
      hitTopY: footY - drawSize * 0.66,
      hitBottomY: footY + drawSize * 0.1,
    };
  });
}

/** Returns seat indices sorted back-to-front by `yPct` ascending for painter's algorithm rendering. */
export function getDepthSortedSeatIndices(): number[] {
  return [...STAGE_SEATS]
    .sort((a, b) => a.yPct - b.yPct || a.index - b.index)
    .map((s) => s.index);
}

/**
 * Picks the topmost seat under CSS-pixel coordinates `(px, py)`,
 * checking front-row seats before back-row seats on overlap.
 */
export function pickStageSeatAt(
  px: number,
  py: number,
  metrics: readonly StageSeatMetric[],
  occupiedCount: number,
): { index: number; occupied: boolean } | null {
  const frontToBack = [...STAGE_SEATS]
    .sort((a, b) => b.yPct - a.yPct || a.index - b.index)
    .map((s) => s.index);

  for (const idx of frontToBack) {
    const m = metrics[idx];
    if (!m) continue;
    const occupied = idx < occupiedCount;
    if (occupied) {
      if (
        px >= m.footX - m.hitHalfW &&
        px <= m.footX + m.hitHalfW &&
        py >= m.hitTopY &&
        py <= m.hitBottomY
      ) {
        return { index: idx, occupied: true };
      }
    } else {
      const rx = m.drawSize * 0.26;
      const ry = rx * 0.52;
      const dx = px - m.footX;
      const dy = py - m.footY;
      const insideEllipse = (dx * dx) / (rx * rx) + (dy * dy) / (ry * ry) <= 1;
      const insideBadgeBand =
        Math.abs(dx) <= Math.max(rx * 1.05, 52) &&
        py >= m.footY - m.drawSize * 0.34 &&
        py <= m.footY + ry;
      if (insideEllipse || insideBadgeBand) {
        return { index: idx, occupied: false };
      }
    }
  }
  return null;
}
