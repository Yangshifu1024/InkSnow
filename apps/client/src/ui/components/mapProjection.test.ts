import { describe, expect, it } from 'vitest';
import { isoScreenDirToWorld } from '@inksnow/shared';
import {
  getIsoMapPixelsPerMeter,
  isoMapPointToWorld,
  isoRadarPointToWorld,
  worldToIsoMapPoint,
  worldToIsoRadarPoint,
  yawToIsoMapHeadingDeg,
} from './mapProjection.js';

describe('@inksnow/client 2.5D isometric map projection', () => {
  it('aligns isometric screen movement directions with 2.5D map heading and SVG axes', () => {
    const cases: Array<{
      sx: number;
      sy: number;
      expectedDeg: number;
      checkMapPt: (mx: number, my: number) => void;
    }> = [
      {
        sx: 0,
        sy: -1,
        expectedDeg: 0,
        checkMapPt: (mx, my) => {
          expect(mx).toBeCloseTo(0, 5);
          expect(my).toBeLessThan(0);
        },
      },
      {
        sx: 1,
        sy: 0,
        expectedDeg: 90,
        checkMapPt: (mx, my) => {
          expect(mx).toBeGreaterThan(0);
          expect(my).toBeCloseTo(0, 5);
        },
      },
      {
        sx: 0,
        sy: 1,
        expectedDeg: 180,
        checkMapPt: (mx, my) => {
          expect(mx).toBeCloseTo(0, 5);
          expect(my).toBeGreaterThan(0);
        },
      },
      {
        sx: -1,
        sy: 0,
        expectedDeg: 270,
        checkMapPt: (mx, my) => {
          expect(mx).toBeLessThan(0);
          expect(my).toBeCloseTo(0, 5);
        },
      },
    ];

    for (const c of cases) {
      const dir = isoScreenDirToWorld(c.sx, c.sy);
      const yaw = Math.atan2(dir.x, dir.z);
      expect(yawToIsoMapHeadingDeg(yaw)).toBeCloseTo(c.expectedDeg, 5);

      const fullPt = worldToIsoMapPoint(dir.x * 100, dir.z * 100, 300, 500);
      c.checkMapPt(fullPt.mx, fullPt.my);

      const radarPt = worldToIsoRadarPoint(dir.x * 50, dir.z * 50, 0, 0, 130, 156);
      c.checkMapPt(radarPt.mx, radarPt.my);
    }
  });

  it('places world North (-Z) at top-right (45 deg) in the 2.5D diamond map', () => {
    const northPt = worldToIsoMapPoint(0, -300, 300, 500);
    expect(northPt.mx).toBeCloseTo(125, 5);
    expect(northPt.my).toBeCloseTo(-125, 5);
    expect(yawToIsoMapHeadingDeg(Math.PI)).toBeCloseTo(45, 5);
  });

  it('round-trips world <-> 2.5D full map and radar coordinates accurately', () => {
    const fullPt = worldToIsoMapPoint(54, -96, 320, 500);
    const fullBack = isoMapPointToWorld(fullPt.mx, fullPt.my, 320, 500);
    expect(fullBack.x).toBeCloseTo(54, 5);
    expect(fullBack.z).toBeCloseTo(-96, 5);

    const radarPt = worldToIsoRadarPoint(32, -30, 12, 18, 130, 156);
    const radarBack = isoRadarPointToWorld(radarPt.mx, radarPt.my, 12, 18, 130, 156, 320);
    expect(radarBack.x).toBeCloseTo(32, 5);
    expect(radarBack.z).toBeCloseTo(-30, 5);
  });

  it('keeps Euclidean circle radius consistent with getIsoMapPixelsPerMeter', () => {
    const radius = 110;
    const pt = worldToIsoMapPoint(radius, 0, 320, 500);
    expect(Math.hypot(pt.mx, pt.my)).toBeCloseTo(
      radius * getIsoMapPixelsPerMeter(320, 500),
      5,
    );
  });
});
