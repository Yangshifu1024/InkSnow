import { describe, expect, it } from 'vitest';
import {
  IsoCellFlag,
  IsoNavGrid,
  buildIsoMapData,
  getNpcsForMap,
  getStarterVillageCreekCenterX,
  isPointInsideStaticCollider,
  isoDirToWorldYaw,
  isoScreenDirToWorld,
  isoScreenToWorld,
  resolveMapMovement,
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

    // Moon gate moved to (0, 59): archway center open, flanking solid walls blocked
    const moonGate = data.props.find((p) => p.kind === 'moon_gate');
    expect(moonGate).toBeDefined();
    expect(moonGate!.x).toBe(0);
    expect(moonGate!.z).toBe(59);
    expect(nav.isWalkable(0, 59)).toBe(true);
    expect(isPointInsideStaticCollider('starter_village', -4, 59)).toBe(true);
    expect(isPointInsideStaticCollider('starter_village', 4, 59)).toBe(true);
    expect(nav.isWalkable(-4, 59)).toBe(false);
    expect(nav.isWalkable(4, 59)).toBe(false);

    // All 7 main town buildings (including 晴雪亭) block their interiors & leave outer edges clear
    const buildingChecks = [
      { id: 'sv_moxue_hall', in: [0, -54], out: [0, -47] },
      { id: 'sv_bailian_forge', in: [-55, -2], out: [-48, -2] },
      { id: 'sv_jubao_shop', in: [54, -2], out: [46, -2] },
      { id: 'sv_chunfeng_inn', in: [-47, 44], out: [-40, 44] },
      { id: 'sv_jinxiu_dye', in: [-47, -42], out: [-41, -42] },
      { id: 'sv_yizhan_pavilion', in: [48.4, -43.6], out: [40, -43.6] },
      { id: 'sv_gaze_pavilion', in: [44.2, 44.1], out: [38, 44.1] },
    ] as const;
    for (const bc of buildingChecks) {
      expect(
        isPointInsideStaticCollider('starter_village', bc.in[0], bc.in[1]),
        `${bc.id} interior should collide`,
      ).toBe(true);
      expect(nav.isWalkable(bc.in[0], bc.in[1]), `${bc.id} interior nav cell should be blocked`).toBe(false);
      expect(
        isPointInsideStaticCollider('starter_village', bc.out[0], bc.out[1]),
        `${bc.id} exterior should be clear`,
      ).toBe(false);
      expect(nav.isWalkable(bc.out[0], bc.out[1]), `${bc.id} exterior nav cell should be walkable`).toBe(true);
    }

    // All 4 town gate pillar pairs block while center corridors stay open
    for (const [px, pz] of [
      [-3.2, -95],
      [3.8, -96],
      [-3.2, 97],
      [3.8, 96],
      [-96, 3.8],
      [-95, -3.2],
      [96, 3.8],
      [97, -3.2],
    ] as const) {
      expect(isPointInsideStaticCollider('starter_village', px, pz)).toBe(true);
    }

    // All 8 Qingmo Town NPCs remain completely clear of static building colliders
    for (const npc of getNpcsForMap('starter_village')) {
      expect(
        isPointInsideStaticCollider('starter_village', npc.x, npc.z),
        `NPC ${npc.id} should not overlap any building collider`,
      ).toBe(false);
    }

    // Continuous sliding & push-out along Moxue Hall front wall (z = -48.3)
    const slid = resolveMapMovement('starter_village', 0, -47, 2.5, -50);
    expect(slid.x).toBeCloseTo(2.5, 4);
    expect(slid.z).toBeCloseTo(-47.75, 4);

    const pushedOut = resolveMapMovement('starter_village', 0, -54, 0, -54);
    expect(isPointInsideStaticCollider('starter_village', pushedOut.x, pushedOut.z)).toBe(false);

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

    // Biome decals, winding dirt paths, terrain landmarks & outer cliff colliders
    expect(data.decals.filter((d) => d.kind === 'biome_autumn')).toHaveLength(2);
    expect(data.decals.filter((d) => d.kind === 'biome_barren')).toHaveLength(2);
    expect(data.decals.filter((d) => d.kind === 'dirt_path').length).toBeGreaterThanOrEqual(6);
    expect(data.props.filter((p) => p.kind === 'terrain_landmark').length).toBeGreaterThanOrEqual(21);
    expect(isPointInsideStaticCollider('starter_village', -296, -296)).toBe(true);
    expect(isPointInsideStaticCollider('starter_village', 298, -288)).toBe(true);
    expect(isPointInsideStaticCollider('starter_village', -300, -135)).toBe(true);
    expect(isPointInsideStaticCollider('starter_village', -26, 152)).toBe(false);
    expect(isPointInsideStaticCollider('starter_village', -252, -76)).toBe(false);
    const bambooInZones = data.props.filter((p) => p.kind === 'bamboo' && inBamboo(p.x, p.z));
    expect(bambooInZones.length).toBeGreaterThanOrEqual(50);

    // West pine forest & sunlit meadows use upgraded Low-Poly sv_low_hill landmarks
    const hills = data.props.filter((p) => p.assetKey === 'sv_low_hill');
    expect(hills.length).toBeGreaterThanOrEqual(5);
  });
});
