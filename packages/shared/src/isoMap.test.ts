import { describe, expect, it } from 'vitest';
import {
  IsoCellFlag,
  IsoNavGrid,
  buildIsoMapData,
  getNpcsForMap,
  getStarterVillageCreekCenterX,
  isoDirToWorldYaw,
  isoScreenDirToWorld,
  isoScreenToWorld,
  worldToIsoScreen,
  worldYawToIsoDir,
} from './index.js';

describe('@inksnow/shared isoMap projection & A* navigation', () => {
  it('round-trips world <-> isometric screen coordinates accurately', () => {
    const samples = [
      { x: 0, z: 0 },
      { x: 38, z: -2 },
      { x: -54, z: 44 },
      { x: 145, z: -175 },
    ];
    for (const pt of samples) {
      const scr = worldToIsoScreen(pt.x, pt.z);
      const back = isoScreenToWorld(scr.sx, scr.sy);
      expect(back.x).toBeCloseTo(pt.x, 6);
      expect(back.z).toBeCloseTo(pt.z, 6);
    }
  });

  it('converts WASD screen vectors into unit world movement matching isometric screen directions', () => {
    // Pressing W (screen up: dy=-1) should move toward (-X, -Z), decreasing screen Y
    const up = isoScreenDirToWorld(0, -1);
    expect(Math.hypot(up.x, up.z)).toBeCloseTo(1, 6);
    expect(up.x).toBeLessThan(0);
    expect(up.z).toBeLessThan(0);
    expect(worldToIsoScreen(up.x, up.z).sy).toBeLessThan(0);

    // Pressing D (screen right: dx=+1) should move toward (+X, -Z), increasing screen X
    const right = isoScreenDirToWorld(1, 0);
    expect(Math.hypot(right.x, right.z)).toBeCloseTo(1, 6);
    expect(right.x).toBeGreaterThan(0);
    expect(right.z).toBeLessThan(0);
    expect(worldToIsoScreen(right.x, right.z).sx).toBeGreaterThan(0);
  });

  it('quantizes 8 isometric directions consistently with world yaw', () => {
    for (let dir = 0; dir < 8; dir++) {
      const yaw = isoDirToWorldYaw(dir);
      expect(worldYawToIsoDir(yaw)).toBe(dir);
    }
    // Facing +X,+Z (toward iso camera) must map to dir 0 (front)
    expect(worldYawToIsoDir(Math.PI / 4)).toBe(0);
    // Facing -X,-Z (away from iso camera) must map to dir 4 (back)
    expect(worldYawToIsoDir(-Math.PI * 0.75)).toBe(4);
  });

  it('keeps starter_village NPCs walkable, blocks creek water, opens bridges, and paths around Moxue Hall', () => {
    const data = buildIsoMapData('starter_village');
    const nav = new IsoNavGrid(data);

    for (const npc of getNpcsForMap('starter_village')) {
      expect(nav.isWalkable(npc.x, npc.z), `NPC ${npc.id} should be walkable`).toBe(true);
    }

    // Moxue Hall center (0, -54) should block movement & LOS
    expect(nav.isWalkable(0, -54)).toBe(false);
    expect((nav.getFlag(0, -54) & IsoCellFlag.LOS_BLOCKED) === IsoCellFlag.LOS_BLOCKED).toBe(true);
    expect(nav.hasLineOfSight(0, -36, 0, -72)).toBe(false);

    // Creek water at z=50 should be blocked, while bridge at z=0 should be walkable
    const waterX = getStarterVillageCreekCenterX(50);
    expect(nav.isWalkable(waterX, 50)).toBe(false);
    expect((nav.getFlag(waterX, 50) & IsoCellFlag.WATER) === IsoCellFlag.WATER).toBe(true);

    const bridgeX = getStarterVillageCreekCenterX(0);
    expect(nav.isWalkable(bridgeX, 0)).toBe(true);

    // A* path from front of Moxue Hall (0, -36) to behind it (0, -76) must route around the hall
    const path = nav.findPath(0, -36, 0, -76);
    expect(path.length).toBeGreaterThan(1);
    for (const wp of path) {
      expect(nav.isWalkable(wp.x, wp.z)).toBe(true);
    }

    // Circular town wall blocks diagonal arcs (R=96m) while keeping all 4 gate corridors open
    expect(nav.isWalkable(68, 68)).toBe(false);
    expect((nav.getFlag(68, 68) & IsoCellFlag.LOS_BLOCKED) === IsoCellFlag.LOS_BLOCKED).toBe(true);
    for (const gatePos of [
      { x: 0, z: -96 },
      { x: 0, z: 96 },
      { x: -96, z: 0 },
      { x: 96, z: 0 },
    ]) {
      expect(nav.isWalkable(gatePos.x, gatePos.z)).toBe(true);
    }

    // Dual faction banners and creek waterwheel are registered in starter_village props
    const assetKeys = new Set(data.props.map((p) => p.assetKey));
    expect(assetKeys.has('sv_banner_righteous')).toBe(true);
    expect(assetKeys.has('sv_banner_evil')).toBe(true);
    expect(assetKeys.has('sv_waterwheel')).toBe(true);

    // Moon gate moved to (0, 59) and remains walkable
    const moonGate = data.props.find((p) => p.kind === 'moon_gate');
    expect(moonGate).toBeDefined();
    expect(moonGate!.x).toBe(0);
    expect(moonGate!.z).toBe(59);
    expect(nav.isWalkable(0, 59)).toBe(true);

    // SE & SW boar areas converted into bamboo groves (no non-bamboo wild_tree_* inside)
    const bambooDecals = data.decals.filter((d) => d.kind === 'bamboo_grove');
    expect(bambooDecals).toHaveLength(2);
    const inBamboo = (x: number, z: number) =>
      (x >= 159 && x <= 303 && z >= 88 && z <= 304) ||
      (x >= -291 && x <= -163 && z >= 116 && z <= 299);
    const wrongTrees = data.props.filter(
      (p) => p.id.startsWith('wild_tree_') && inBamboo(p.x, p.z) && p.kind !== 'bamboo',
    );
    expect(wrongTrees).toHaveLength(0);
    const bambooInZones = data.props.filter((p) => p.kind === 'bamboo' && inBamboo(p.x, p.z));
    expect(bambooInZones.length).toBeGreaterThanOrEqual(50);

    // West pine forest contains 5 scenic hill mounds
    const hills = data.decals.filter((d) => d.kind === 'hill_mound');
    expect(hills).toHaveLength(5);
  });
});
