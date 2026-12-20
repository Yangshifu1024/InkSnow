import { describe, expect, it } from 'vitest';
import { isoScreenDirToWorld } from '@inksnow/shared';
import {
  DEFAULT_2TO1_DIAMOND_UV,
  buildProjectedNavPath,
  computeCalibratedImageRect,
  getIsoMapPixelsPerMeter,
  isoMapPointToWorld,
  isoMapPointToWorld2To1,
  isoRadarPointToWorld,
  isoRadarPointToWorld2To1,
  worldToIsoMapPoint,
  worldToIsoMapPoint2To1,
  worldToIsoRadarPoint,
  worldToIsoRadarPoint2To1,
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

  it('projects auto-pathfinding routes consistently for empty, single, and multi-waypoint paths', () => {
    const projectFull = (x: number, z: number) => worldToIsoMapPoint(x, z, 320, 500);
    const projectRadar = (x: number, z: number) =>
      worldToIsoRadarPoint(x, z, 0, 0, 130, 156);

    expect(buildProjectedNavPath({ x: 0, z: 0 }, [], projectFull)).toBeNull();

    const single = buildProjectedNavPath({ x: 0, z: 0 }, [{ x: 40, z: -20 }], projectFull);
    expect(single).not.toBeNull();
    expect(single!.points).toHaveLength(2);
    expect(single!.dest).toEqual(projectFull(40, -20));
    expect(single!.pointsAttr).toBe(
      `0.0,0.0 ${single!.dest.mx.toFixed(1)},${single!.dest.my.toFixed(1)}`,
    );

    const multi = buildProjectedNavPath(
      { x: 0, z: 0 },
      [
        { x: 20, z: 0 },
        { x: 20, z: 30 },
        { x: -10, z: 30 },
      ],
      projectRadar,
    );
    expect(multi).not.toBeNull();
    expect(multi!.points).toHaveLength(4);
    expect(multi!.dest).toEqual(projectRadar(-10, 30));
    expect(multi!.pointsAttr.split(' ')).toHaveLength(4);
  });

  it('round-trips strict 2:1 isometric map & radar projections and calibrates margin rects', () => {
    const mapPt = worldToIsoMapPoint2To1(64, -128, 320, 640);
    // 2:1 aspect: vertical component is half of the 1:1 diamond projection
    const mapPt1To1 = worldToIsoMapPoint(64, -128, 320, 640);
    expect(mapPt.mx).toBeCloseTo(mapPt1To1.mx, 5);
    expect(mapPt.my).toBeCloseTo(mapPt1To1.my * 0.5, 5);
    const mapBack = isoMapPointToWorld2To1(mapPt.mx, mapPt.my, 320, 640);
    expect(mapBack.x).toBeCloseTo(64, 5);
    expect(mapBack.z).toBeCloseTo(-128, 5);

    const radarPt = worldToIsoRadarPoint2To1(40, -18, 12, 16, 130, 166);
    const radarBack = isoRadarPointToWorld2To1(radarPt.mx, radarPt.my, 12, 16, 130, 166, 320);
    expect(radarBack.x).toBeCloseTo(40, 5);
    expect(radarBack.z).toBeCloseTo(-18, 5);

    const rect = computeCalibratedImageRect(-320, 320, -160, 160, DEFAULT_2TO1_DIAMOND_UV);
    expect(rect.x + DEFAULT_2TO1_DIAMOND_UV.left[0] * rect.w).toBeCloseTo(-320, 5);
    expect(rect.x + DEFAULT_2TO1_DIAMOND_UV.right[0] * rect.w).toBeCloseTo(320, 5);
    expect(rect.y + DEFAULT_2TO1_DIAMOND_UV.top[1] * rect.h).toBeCloseTo(-160, 5);
    expect(rect.y + DEFAULT_2TO1_DIAMOND_UV.bottom[1] * rect.h).toBeCloseTo(160, 5);
  });
});
