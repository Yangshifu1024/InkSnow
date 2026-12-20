import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Container, Texture } from 'pixi.js';
import {
  BLADE_SKILL_ORDER,
  MAP_ORDER,
  MONSTER_TEMPLATES,
  getNpcsForMap,
  isPointInsideStaticCollider,
  isSelfCenteredAoeSkill,
  worldToIsoScreen,
} from '@inksnow/shared';
import {
  MONSTER_DEATH_FADE_MS,
  MONSTER_DEATH_HOLD_MS,
  MONSTER_RESPAWN_FADE_MS,
  computeBridgeArchLiftPx,
  computeHillMoundLiftPx,
  computeLeapSlamPose,
  computeMonsterLifecycleVisual,
  computeOverheadBarWidths,
  computePlayerSpriteScale,
  pickIsoEntityAt,
  resolveGroundLootVisualSpec,
  resolveMonsterNameplateStyle,
} from './IsoEntityLayer.js';
import {
  AUTO_ATTACK_CD_BUFFER_MS,
  DEFAULT_ISO_CAMERA_ZOOM,
  LOOT_IMMEDIATE_PICKUP_RANGE,
  TRY_ON_CAMERA_ZOOM,
  getClientEffectiveMpCost,
  pickAutoAttackSkillId,
  pickNextTabMonsterId,
  resolveAutoHuntSelectedTarget,
  resolveMonsterAttackSourceId,
  resolveStickyTarget,
  resolveTryOnCameraTransition,
  resolveWorldCursorKind,
  resolveWorldMouseAction,
  shouldStartMonsterAutoAttack,
  shouldWalkToLoot,
  stepIsoCameraFollow,
  stepLocalPlayerReconciliation,
  type TabCandidateMonster,
} from './IsoWorldEngine.js';
import {
  resolveBakedIsoCharacterKey,
  resolveBakedIsoWeaponKey,
  resolveCharacterSheetFrameRect,
  resolveCloakAssetInfo,
  resolveMonsterDirectionRow,
} from './IsoSpriteRegistry.js';
import { resolveNpcQuestIndicator } from './npcQuestIndicator.js';
import {
  intersectsIsoViewBounds,
  isViewportInsideIsoDiamond,
} from './IsoMapRenderer.js';
import {
  resolveFactionSkillPalette,
  resolveQinggongPalette,
  computeIsoAoeEllipseRadii,
  IsoVfxLayer,
} from './IsoVfxLayer.js';
import { getSkillIconUrl } from '../../ui/skillIcons.js';
import { getItemIconUrl } from '../../ui/itemIcons.js';
import { isOpenGmPanelCommand } from '../../ui/gmCommands.js';
import { CALIBRATED_2TO1_MAPS } from '../../ui/components/mapProjection.js';
import {
  computeTerrainWorldPlacement,
  computeVisibleChunkKeys,
  parseChunkRowCol,
} from './IsoChunkedTerrain.js';

describe('@inksnow/client PixiJS 2D isometric engine helpers', () => {
  it('resolves left-click as select-only for NPC/monster/player and right-click as walk/interact/attack', () => {
    // Left-click (button 0)
    expect(resolveWorldMouseAction(0, null)).toEqual({ type: 'none' });
    expect(resolveWorldMouseAction(0, { kind: 'loot', id: 'l1' })).toEqual({ type: 'none' });
    expect(resolveWorldMouseAction(0, { kind: 'waypoint', id: 'w1' })).toEqual({ type: 'none' });
    expect(resolveWorldMouseAction(0, { kind: 'stall', id: 's1' })).toEqual({
      type: 'select',
      target: { kind: 'player', id: 's1' },
    });
    expect(
      resolveWorldMouseAction(0, { kind: 'monster', id: 'm_dead' }, { isMonsterAlive: false }),
    ).toEqual({ type: 'none' });
    expect(resolveWorldMouseAction(0, { kind: 'npc', id: 'shen_qingya' })).toEqual({
      type: 'select',
      target: { kind: 'npc', id: 'shen_qingya' },
    });
    expect(
      resolveWorldMouseAction(0, { kind: 'monster', id: 'm_1' }, { isMonsterAlive: true }),
    ).toEqual({
      type: 'select',
      target: { kind: 'monster', id: 'm_1' },
    });
    expect(resolveWorldMouseAction(0, { kind: 'player', id: 'p_2' })).toEqual({
      type: 'select',
      target: { kind: 'player', id: 'p_2' },
    });

    // Right-click (button 2)
    expect(resolveWorldMouseAction(2, null)).toEqual({ type: 'walk' });
    expect(
      resolveWorldMouseAction(2, { kind: 'monster', id: 'm_dead' }, { isMonsterAlive: false }),
    ).toEqual({ type: 'walk' });
    expect(resolveWorldMouseAction(2, { kind: 'npc', id: 'shen_qingya' })).toEqual({
      type: 'interact_npc',
      id: 'shen_qingya',
    });
    expect(resolveWorldMouseAction(2, { kind: 'loot', id: 'l1' })).toEqual({
      type: 'interact_loot',
      id: 'l1',
    });
    expect(resolveWorldMouseAction(2, { kind: 'waypoint', id: 'w1' })).toEqual({
      type: 'interact_waypoint',
      id: 'w1',
    });
    expect(resolveWorldMouseAction(2, { kind: 'stall', id: 's1' })).toEqual({
      type: 'interact_stall',
      id: 's1',
    });
    expect(
      resolveWorldMouseAction(2, { kind: 'monster', id: 'm_1' }, { isMonsterAlive: true }),
    ).toEqual({
      type: 'attack_monster',
      id: 'm_1',
    });
    expect(resolveWorldMouseAction(2, { kind: 'player', id: 'p_2' })).toEqual({
      type: 'attack_player',
      id: 'p_2',
    });

    // Middle-click (button 1)
    expect(resolveWorldMouseAction(1, { kind: 'monster', id: 'm_1' })).toEqual({ type: 'none' });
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

  it('resolves custom 2.5D world cursor states across all hovered entity kinds', () => {
    expect(resolveWorldCursorKind(null)).toBe('default');
    expect(resolveWorldCursorKind({ kind: 'monster', id: 'm1' }, { isMonsterAlive: true })).toBe(
      'attack',
    );
    expect(resolveWorldCursorKind({ kind: 'monster', id: 'm1' }, { isMonsterAlive: false })).toBe(
      'default',
    );
    expect(resolveWorldCursorKind({ kind: 'npc', id: 'shen_qingya' })).toBe('talk');
    expect(resolveWorldCursorKind({ kind: 'loot', id: 'loot_1' })).toBe('loot');
    expect(resolveWorldCursorKind({ kind: 'stall', id: 'p_2' })).toBe('shop');
    expect(resolveWorldCursorKind({ kind: 'waypoint', id: 'sv_waypoint' })).toBe('portal');
    expect(
      resolveWorldCursorKind({ kind: 'player', id: 'p_2' }, { isHostilePvpPlayer: false }),
    ).toBe('pointer');
    expect(
      resolveWorldCursorKind({ kind: 'player', id: 'p_2' }, { isHostilePvpPlayer: true }),
    ).toBe('attack');
  });

  it('starts monster auto-attack only on right click when alive', () => {
    const alive = { state: 'idle', hp: 50 };
    expect(shouldStartMonsterAutoAttack(0, alive)).toBe(false);
    expect(shouldStartMonsterAutoAttack(2, alive)).toBe(true);
    expect(shouldStartMonsterAutoAttack(1, alive)).toBe(false);
    expect(shouldStartMonsterAutoAttack(0, { state: 'dead', hp: 0 })).toBe(false);
    expect(shouldStartMonsterAutoAttack(2, { state: 'idle', hp: 0 })).toBe(false);
    expect(shouldStartMonsterAutoAttack(2, null)).toBe(false);
  });

  it('picks ready hotbar skills in slot order during right-click auto-attack and falls back to basic attack', () => {
    const now = 100_000;
    const baseState = {
      sect: 'blade' as const,
      hotbar: {
        skills: [
          'blade_duanshan_zhongpi' as const,
          'blade_jifeng_sanlianzhan' as const,
          null,
          null,
          null,
        ] as [
          'blade_duanshan_zhongpi' | null,
          'blade_jifeng_sanlianzhan' | null,
          null,
          null,
          null,
        ],
        mpPotionId: 'mp_potion_small' as const,
        hpPotionId: 'hp_potion_small' as const,
      },
      level: 80,
      jobTier: 5,
      mp: 100,
      cooldowns: {},
    };

    // Prefers slot 1 over slot 2 and never picks unlocked skills not placed on hotbar
    expect(pickAutoAttackSkillId(baseState, now)).toBe('blade_duanshan_zhongpi');
    expect(
      pickAutoAttackSkillId(
        {
          ...baseState,
          hotbar: {
            ...baseState.hotbar,
            skills: [null, null, null, null, null],
          },
        },
        now,
      ),
    ).toBe('blade_putong_zhanji');

    // Rotates to slot 2 when slot 1 is on server cooldown (including buffer) or pending cast lock
    expect(
      pickAutoAttackSkillId(
        {
          ...baseState,
          cooldowns: { blade_duanshan_zhongpi: now - AUTO_ATTACK_CD_BUFFER_MS + 1 },
        },
        now,
      ),
    ).toBe('blade_jifeng_sanlianzhan');
    expect(
      pickAutoAttackSkillId(
        {
          ...baseState,
          pendingCastUntil: new Map([['blade_duanshan_zhongpi', now + 500]]),
        },
        now,
      ),
    ).toBe('blade_jifeng_sanlianzhan');

    // Skips slot when MP is insufficient and picks subsequent affordable skill or basic attack
    expect(
      pickAutoAttackSkillId(
        {
          ...baseState,
          hotbar: {
            ...baseState.hotbar,
            skills: ['blade_duanxue_liedizhan', 'blade_duanshan_zhongpi', null, null, null],
          },
          mp: 15,
        },
        now,
      ),
    ).toBe('blade_duanshan_zhongpi');
    expect(pickAutoAttackSkillId({ ...baseState, mp: 5 }, now)).toBe('blade_putong_zhanji');

    // Returns null when both hotbar skills and basic attack are still cooling down
    expect(
      pickAutoAttackSkillId(
        {
          ...baseState,
          cooldowns: {
            blade_duanshan_zhongpi: now + 300,
            blade_jifeng_sanlianzhan: now + 300,
            blade_putong_zhanji: now + 200,
          },
        },
        now,
      ),
    ).toBeNull();

    // Applies medic taiji & rage MP reduction identically to server
    expect(
      getClientEffectiveMpCost('medic', { mpCost: 20 }, { md_taiji: 40 }, true),
    ).toBe(6);
    expect(
      pickAutoAttackSkillId(
        {
          sect: 'medic',
          hotbar: {
            skills: ['medic_bagua', null, null, null, null],
            mpPotionId: 'mp_potion_small',
            hpPotionId: 'hp_potion_small',
          },
          level: 40,
          jobTier: 3,
          mp: 6,
          qigong: { md_taiji: 40 },
          isRageActive: true,
          cooldowns: {},
        },
        now,
      ),
    ).toBe('medic_bagua');
  });

  it('syncs selectedTarget with auto-hunt monster target without overriding manual selection when idle', () => {
    const manualNpc = { kind: 'npc' as const, id: 'shen_qingya' };
    const manualMonster = { kind: 'monster' as const, id: 'm_manual' };

    // When not auto-hunting, keep manual selection untouched
    expect(resolveAutoHuntSelectedTarget(manualNpc, false, 'm_auto')).toBe(manualNpc);
    expect(resolveAutoHuntSelectedTarget(manualMonster, false, null)).toBe(manualMonster);

    // When auto-hunting with a target, select/switch to it
    expect(resolveAutoHuntSelectedTarget(null, true, 'm_auto_1')).toEqual({
      kind: 'monster',
      id: 'm_auto_1',
    });
    expect(resolveAutoHuntSelectedTarget(manualMonster, true, 'm_auto_2')).toEqual({
      kind: 'monster',
      id: 'm_auto_2',
    });

    // When auto-hunt clears target, clear monster selection but preserve non-monster target
    expect(resolveAutoHuntSelectedTarget(manualMonster, true, null)).toBeNull();
    expect(resolveAutoHuntSelectedTarget(manualNpc, true, null)).toBe(manualNpc);
    const manualPlayer = { kind: 'player' as const, id: 'p_2' };
    expect(resolveAutoHuntSelectedTarget(manualPlayer, true, 'm_auto_3')).toBe(manualPlayer);
    expect(resolveAutoHuntSelectedTarget(manualMonster, true, undefined)).toBe(manualMonster);
  });

  it('picks monsters, NPCs, loots, stalls, and players deterministically by screen & proximity', () => {
    const mBack = { id: 'm_back', x: 10, z: 10, hp: 100, state: 'idle', scale: 1, isBoss: false };
    const mFront = { id: 'm_front', x: 10.6, z: 10.6, hp: 100, state: 'idle', scale: 1, isBoss: false };
    const mDead = { id: 'm_dead', x: 20, z: 20, hp: 0, state: 'dead', scale: 1, isBoss: false };
    const lootUnderDead = { id: 'loot_1', x: 20, z: 20 };
    const npc = { id: 'shen_qingya', x: -12, z: -12 };
    const remotePlayer = { charId: 'p_2', isLocal: false, x: 30, z: 0, stallTitle: '灵宝阁' };
    const localPlayer = { charId: 'p_1', isLocal: true, x: 0, z: 0, stallTitle: '' };

    const entities = {
      monsters: [mBack, mFront, mDead],
      npcs: [npc],
      loots: [lootUnderDead],
      players: [localPlayer, remotePlayer],
    };

    // Clicking monster body/nameplate hits foreground monster (larger sy)
    const frontScr = worldToIsoScreen(mFront.x, mFront.z);
    expect(pickIsoEntityAt(frontScr.sx, frontScr.sy - 30, mFront.x, mFront.z, entities)).toEqual({
      kind: 'monster',
      id: 'm_front',
    });

    // World-space proximity fallback within 1.65m picks alive monster even outside sprite box
    expect(pickIsoEntityAt(9999, 9999, mBack.x - 0.8, mBack.z - 0.8, { ...entities, monsters: [mBack] })).toEqual({
      kind: 'monster',
      id: 'm_back',
    });

    // Dead monster is skipped so loot underneath is picked cleanly
    const deadScr = worldToIsoScreen(mDead.x, mDead.z);
    expect(pickIsoEntityAt(deadScr.sx, deadScr.sy - 10, mDead.x, mDead.z, entities)).toEqual({
      kind: 'loot',
      id: 'loot_1',
    });

    // NPC pick
    const npcScr = worldToIsoScreen(npc.x, npc.z);
    expect(pickIsoEntityAt(npcScr.sx, npcScr.sy - 45, npc.x, npc.z, entities)).toEqual({
      kind: 'npc',
      id: 'shen_qingya',
    });

    // Stall banner vs remote player body
    const playerScr = worldToIsoScreen(remotePlayer.x, remotePlayer.z);
    expect(pickIsoEntityAt(playerScr.sx, playerScr.sy - 114, remotePlayer.x, remotePlayer.z, entities)).toEqual({
      kind: 'stall',
      id: 'p_2',
    });
    expect(pickIsoEntityAt(playerScr.sx, playerScr.sy - 40, remotePlayer.x, remotePlayer.z, entities)).toEqual({
      kind: 'player',
      id: 'p_2',
    });

    // Overhead name/bar pick on a non-stalling remote player
    const plainRemote = { charId: 'p_3', isLocal: false, x: 42, z: -6, stallTitle: '' };
    const plainScr = worldToIsoScreen(plainRemote.x, plainRemote.z);
    const plainEntities = { ...entities, players: [localPlayer, plainRemote] };
    expect(pickIsoEntityAt(plainScr.sx, plainScr.sy - 110, plainRemote.x, plainRemote.z, plainEntities)).toEqual({
      kind: 'player',
      id: 'p_3',
    });
    // World-space proximity fallback picks remote player
    expect(pickIsoEntityAt(9999, 9999, plainRemote.x + 1.0, plainRemote.z + 0.5, plainEntities)).toEqual({
      kind: 'player',
      id: 'p_3',
    });
    // Local player is never picked
    expect(pickIsoEntityAt(9999, 9999, localPlayer.x + 0.2, localPlayer.z + 0.2, { ...entities, monsters: [], npcs: [], loots: [], players: [localPlayer] })).toBeNull();

    // Remote player standing in front of an NPC wins over the NPC
    const playerInFrontOfNpc = { charId: 'p_front', isLocal: false, x: npc.x, z: npc.z + 0.5, stallTitle: '' };
    const frontPlayerScr = worldToIsoScreen(playerInFrontOfNpc.x, playerInFrontOfNpc.z);
    expect(
      pickIsoEntityAt(frontPlayerScr.sx, frontPlayerScr.sy - 45, playerInFrontOfNpc.x, playerInFrontOfNpc.z, {
        ...entities,
        monsters: [],
        loots: [],
        players: [localPlayer, playerInFrontOfNpc],
      }),
    ).toEqual({
      kind: 'player',
      id: 'p_front',
    });

    // Remote player standing on an arched bridge is picked at lifted screen position
    const bridgePlayer = {
      charId: 'p_bridge',
      isLocal: false,
      x: 129,
      z: 0,
      stallTitle: '',
      terrainLiftPx: 94,
    };
    const bridgeScr = worldToIsoScreen(bridgePlayer.x, bridgePlayer.z);
    expect(
      pickIsoEntityAt(bridgeScr.sx, bridgeScr.sy - 94 - 40, bridgePlayer.x, bridgePlayer.z, {
        ...entities,
        monsters: [],
        npcs: [],
        loots: [],
        players: [localPlayer, bridgePlayer],
      }),
    ).toEqual({
      kind: 'player',
      id: 'p_bridge',
    });

    // Wide overhead nameplate click picks remote player
    expect(
      pickIsoEntityAt(plainScr.sx + 52, plainScr.sy - 108, plainRemote.x, plainRemote.z, plainEntities),
    ).toEqual({
      kind: 'player',
      id: 'p_3',
    });

    // Empty ground returns null
    expect(pickIsoEntityAt(-5000, -5000, -90, -90, entities)).toBeNull();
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

  it('resolves independent weapon overlay sheets across all 21 blade keys with faction switching and fallback', () => {
    const weapons = [
      'blade_wp_lv1',
      'blade_wp_lv10_righteous',
      'blade_wp_lv10_evil',
      'blade_wp_lv20_righteous',
      'blade_wp_lv20_evil',
      'blade_wp_lv30_righteous',
      'blade_wp_lv30_evil',
      'blade_wp_lv40_righteous',
      'blade_wp_lv40_evil',
      'blade_wp_lv50_righteous',
      'blade_wp_lv50_evil',
      'blade_wp_lv60_righteous',
      'blade_wp_lv60_evil',
      'blade_wp_lv70_righteous',
      'blade_wp_lv70_evil',
      'blade_wp_lv80_righteous',
      'blade_wp_lv80_evil',
      'blade_wp_lv90_righteous',
      'blade_wp_lv90_evil',
      'blade_wp_lv100_righteous',
      'blade_wp_lv100_evil',
    ];
    expect(resolveBakedIsoWeaponKey('wood_blade', 'blade', 'none', weapons)).toBe('blade_wp_lv1');
    for (let lv = 10; lv <= 100; lv += 10) {
      const id = `blade_wp_lv${lv}`;
      expect(resolveBakedIsoWeaponKey(id, 'blade', 'righteous', weapons)).toBe(`${id}_righteous`);
      expect(resolveBakedIsoWeaponKey(id, 'blade', 'evil', weapons)).toBe(`${id}_evil`);
      expect(resolveBakedIsoWeaponKey(id, 'blade', 'none', weapons)).toBe(`${id}_righteous`);
    }
    expect(resolveBakedIsoWeaponKey('unknown_starter_blade', 'blade', 'none', weapons)).toBe(
      'blade_wp_lv1',
    );
  });

  it('maps cloak equipment ids and factions to baked 8-dir split cloak keys and legendary flags', () => {
    expect(resolveCloakAssetInfo('cloak_lv10', 'righteous')).toEqual({
      key: 'cloak_t1_righteous',
      url: './assets/iso/icons/cloaks/cloak_t1_righteous.png',
      tier: 1,
      isLegendary: false,
    });
    expect(resolveCloakAssetInfo('cloak_lv40', 'evil')).toEqual({
      key: 'cloak_t3_evil',
      url: './assets/iso/icons/cloaks/cloak_t3_evil.png',
      tier: 3,
      isLegendary: false,
    });
    expect(resolveCloakAssetInfo('cloak_lv100', 'evil')).toEqual({
      key: 'cloak_t6_evil',
      url: './assets/iso/icons/cloaks/cloak_t6_evil.png',
      tier: 6,
      isLegendary: true,
    });
    expect(resolveCloakAssetInfo('', 'righteous')).toBeNull();
  });

  it('resolves faction-aware Low-Poly icon URLs for all six sects weapons and cloaks', () => {
    expect(getItemIconUrl('wood_blade', 'none')).toBe('/assets/iso/icons/weapons/wood_blade.png');
    expect(getItemIconUrl('wood_blade', 'evil')).toBe('/assets/iso/icons/weapons/wood_blade.png');
    for (let lv = 10; lv <= 100; lv += 10) {
      const id = `blade_wp_lv${lv}`;
      expect(getItemIconUrl(id, 'righteous')).toBe(`/assets/iso/icons/weapons/${id}_righteous.png`);
      expect(getItemIconUrl(id, 'evil')).toBe(`/assets/iso/icons/weapons/${id}_evil.png`);
      expect(getItemIconUrl(id, 'none')).toBe(`/assets/iso/icons/weapons/${id}_righteous.png`);
      expect(getItemIconUrl(id)).toBe(`/assets/iso/icons/weapons/${id}_righteous.png`);
    }

    for (const sect of ['sword', 'spear', 'medic', 'bow', 'twinblade'] as const) {
      for (const lv of [1, 3, 5, 7, 9]) {
        expect(getItemIconUrl(`${sect}_wp_lv${lv}`, 'none')).toBe(
          `/assets/iso/icons/weapons/${sect}_wp_t0.png`,
        );
        expect(getItemIconUrl(`${sect}_wp_lv${lv}`, 'evil')).toBe(
          `/assets/iso/icons/weapons/${sect}_wp_t0.png`,
        );
      }
      const tierCases: Array<[number, number]> = [
        [10, 1],
        [20, 2],
        [30, 2],
        [40, 3],
        [50, 3],
        [60, 4],
        [70, 4],
        [80, 5],
        [90, 5],
        [100, 5],
      ];
      for (const [lv, tier] of tierCases) {
        expect(getItemIconUrl(`${sect}_wp_lv${lv}`, 'righteous')).toBe(
          `/assets/iso/icons/weapons/${sect}_wp_t${tier}_righteous.png`,
        );
        expect(getItemIconUrl(`${sect}_wp_lv${lv}`, 'evil')).toBe(
          `/assets/iso/icons/weapons/${sect}_wp_t${tier}_evil.png`,
        );
      }
    }

    const cloakCases: Array<[string, number]> = [
      ['cloak_lv10', 1],
      ['cloak_lv20', 2],
      ['cloak_lv40', 3],
      ['cloak_lv60', 4],
      ['cloak_lv80', 5],
      ['cloak_lv100', 6],
    ];
    for (const [id, tier] of cloakCases) {
      expect(getItemIconUrl(id, 'righteous')).toBe(
        `/assets/iso/icons/cloaks/cloak_t${tier}_righteous.png`,
      );
      expect(getItemIconUrl(id, 'evil')).toBe(
        `/assets/iso/icons/cloaks/cloak_t${tier}_evil.png`,
      );
      expect(getItemIconUrl(id, 'none')).toBe(
        `/assets/iso/icons/cloaks/cloak_t${tier}_righteous.png`,
      );
    }

    expect(resolveCloakAssetInfo('cloak_lv80', 'righteous')).toEqual({
      key: 'cloak_t5_righteous',
      url: './assets/iso/icons/cloaks/cloak_t5_righteous.png',
      tier: 5,
      isLegendary: false,
    });
    expect(resolveCloakAssetInfo('cloak_lv100', 'righteous')).toEqual({
      key: 'cloak_t6_righteous',
      url: './assets/iso/icons/cloaks/cloak_t6_righteous.png',
      tier: 6,
      isLegendary: true,
    });
    expect(resolveCloakAssetInfo('cloak_lv100', 'evil')).toEqual({
      key: 'cloak_t6_evil',
      url: './assets/iso/icons/cloaks/cloak_t6_evil.png',
      tier: 6,
      isLegendary: true,
    });

    expect(getItemIconUrl('cloth_robe')).toBe('/assets/iso/icons/armors/cloth_robe.png');
    expect(getItemIconUrl('blade_ar_lv100')).toBe('/assets/iso/icons/armors/blade_ar_t5.png');
    expect(getItemIconUrl('heavy_gl_lv40')).toBe('/assets/iso/icons/equipment/heavy_gl_t3.png');
    expect(getItemIconUrl('robe_bt_lv90')).toBe('/assets/iso/icons/equipment/robe_bt_t5.png');
    expect(getItemIconUrl('nonexistent_item_id')).toBeNull();
    expect(getItemIconUrl(null)).toBeNull();
  });

  it('opens the GM panel on /gm or /gm panel while forwarding subcommands to the server', () => {
    expect(isOpenGmPanelCommand('/gm')).toBe(true);
    expect(isOpenGmPanelCommand('  /GM  ')).toBe(true);
    expect(isOpenGmPanelCommand('/gm panel')).toBe(true);
    expect(isOpenGmPanelCommand('/gm level 10')).toBe(false);
    expect(isOpenGmPanelCommand('/gm help')).toBe(false);
    expect(isOpenGmPanelCommand('hello')).toBe(false);
  });

  it('computes frame rectangles for legacy 22x8 and HD 11x16 spritesheets and dynamic scale', () => {
    expect(
      resolveCharacterSheetFrameRect(
        { frameWidth: 128, frameHeight: 128, cols: 22 },
        2,
        15,
      ),
    ).toEqual({ x: 15 * 128, y: 2 * 128, width: 128, height: 128 });

    expect(
      resolveCharacterSheetFrameRect(
        { frameWidth: 256, frameHeight: 256, cols: 22, colsPerRow: 11 },
        2,
        15,
      ),
    ).toEqual({ x: 4 * 256, y: 5 * 256, width: 256, height: 256 });

    expect(
      computePlayerSpriteScale({ frameHeight: 256, standingHeightPx: 140 }),
    ).toBeCloseTo(80 / 140, 4);
    expect(computePlayerSpriteScale({ frameHeight: 128 })).toBeCloseTo(
      80 / (128 * 0.48),
      4,
    );
  });

  it('requires walking closer to distant loot and picks up when clicking loot name labels', () => {
    expect(shouldWalkToLoot(0, 0, 1.5, 1.5)).toBe(false);
    expect(shouldWalkToLoot(0, 0, LOOT_IMMEDIATE_PICKUP_RANGE, 0)).toBe(false);
    expect(shouldWalkToLoot(0, 0, 6, 0)).toBe(true);
    expect(shouldWalkToLoot(0, 0, 10, 8)).toBe(true);

    const loot = { id: 'loot_label', x: 24, z: 24 };
    const scr = worldToIsoScreen(loot.x, loot.z);
    expect(
      pickIsoEntityAt(scr.sx + 32, scr.sy - 32, loot.x, loot.z, {
        monsters: [],
        npcs: [],
        loots: [loot],
        players: [],
      }),
    ).toEqual({
      kind: 'loot',
      id: 'loot_label',
    });

    const wp = { id: 'sv_waypoint', x: 32, z: -30 };
    const wpScr = worldToIsoScreen(wp.x, wp.z);
    expect(
      pickIsoEntityAt(wpScr.sx, wpScr.sy - 55, wp.x, wp.z, {
        monsters: [],
        npcs: [],
        loots: [],
        waypoints: [wp],
        players: [],
      }),
    ).toEqual({
      kind: 'waypoint',
      id: 'sv_waypoint',
    });
  });

  it('prioritizes NPC quest indicators: quest_done > quest_ready > green_quest_ready', () => {
    // Lv.1 starter player: shen_qingya offers Q1 (main) -> quest_ready
    expect(
      resolveNpcQuestIndicator('shen_qingya', {
        level: 1,
        jobTier: 0,
        faction: 'none',
        quests: [],
        inventory: [],
      }),
    ).toBe('quest_ready');

    // Q1 talk objective turns in at qian_manguan -> quest_done
    expect(
      resolveNpcQuestIndicator('qian_manguan', {
        level: 1,
        jobTier: 0,
        faction: 'none',
        quests: [{ questId: 'Q1', status: 'active', counts: [0], completedCount: 0 }],
        inventory: [],
      }),
    ).toBe('quest_done');

    // At Lv.11 with Q7 completed (before Q8 minLevel 13), zhou_butou offers only bounty B1 -> green_quest_ready
    expect(
      resolveNpcQuestIndicator('zhou_butou', {
        level: 11,
        jobTier: 1,
        faction: 'righteous',
        quests: [{ questId: 'Q7', status: 'completed', counts: [1], completedCount: 1 }],
        inventory: [],
      }),
    ).toBe('green_quest_ready');

    // At Lv.15 with Q7 completed, main quest Q8 takes priority over bounty B1 -> quest_ready
    expect(
      resolveNpcQuestIndicator('zhou_butou', {
        level: 15,
        jobTier: 1,
        faction: 'righteous',
        quests: [{ questId: 'Q7', status: 'completed', counts: [1], completedCount: 1 }],
        inventory: [],
      }),
    ).toBe('quest_ready');
  });

  it('resolves all 9 blade skill icons and 3-faction heavy cleave palettes', () => {
    expect(BLADE_SKILL_ORDER).toHaveLength(9);
    for (const skillId of BLADE_SKILL_ORDER) {
      expect(getSkillIconUrl(skillId)).toBe(
        `/assets/iso/icons/skills/${skillId}.png`,
      );
    }
    expect(getSkillIconUrl('sword_feixue_jianci')).toBeNull();
    expect(getSkillIconUrl(null)).toBeNull();

    expect(resolveFactionSkillPalette('none')).toEqual({
      primary: 0xf2cf82,
      highlight: 0xfff8ea,
      ink: 0x1e293b,
      rock: 0x94a3b8,
    });
    expect(resolveFactionSkillPalette('righteous')).toEqual({
      primary: 0x7dd3fc,
      highlight: 0xffffff,
      ink: 0x0f2942,
      rock: 0xbae6fd,
    });
    expect(resolveFactionSkillPalette('evil')).toEqual({
      primary: 0xff5722,
      highlight: 0xffd54f,
      ink: 0x271717,
      rock: 0xfdba74,
    });
  });

  it('maps 8 isometric directions cleanly to 8-row and 4-row monster sheets', () => {
    for (let d = 0; d < 8; d++) {
      expect(resolveMonsterDirectionRow(d, 8)).toBe(d);
    }
    expect(resolveMonsterDirectionRow(0, 4)).toBe(0); // S -> S
    expect(resolveMonsterDirectionRow(1, 4)).toBe(1); // SW -> W
    expect(resolveMonsterDirectionRow(2, 4)).toBe(1); // W -> W
    expect(resolveMonsterDirectionRow(3, 4)).toBe(1); // NW -> W
    expect(resolveMonsterDirectionRow(4, 4)).toBe(2); // N -> N
    expect(resolveMonsterDirectionRow(5, 4)).toBe(3); // NE -> E
    expect(resolveMonsterDirectionRow(6, 4)).toBe(3); // E -> E
    expect(resolveMonsterDirectionRow(7, 4)).toBe(3); // SE -> E
  });

  it('computes 2:1 isometric AoE ellipse radii and steps blade_duanxue_liedizhan cleanly across ground/air layers', () => {
    const base = computeIsoAoeEllipseRadii(7.5);
    const boosted = computeIsoAoeEllipseRadii(9.0);
    expect(base.rx / base.ry).toBeCloseTo(2, 6);
    expect(boosted.rx / base.rx).toBeCloseTo(9.0 / 7.5, 6);
    expect(boosted.ry / base.ry).toBeCloseTo(9.0 / 7.5, 6);

    const groundContainer = new Container();
    const airContainer = new Container();
    const vfx = new IsoVfxLayer(airContainer, undefined, groundContainer);

    vfx.handleCombatEvent(
      {
        id: 'ev-duanxue-1',
        mapId: 'starter_village',
        kind: 'skill',
        sourceId: 'p1',
        skillId: 'blade_duanxue_liedizhan',
        sect: 'blade',
        faction: 'righteous',
        x: 10,
        z: 10,
        radius: 7.5,
      },
      {
        x: 10,
        z: 10,
        yaw: 0,
        faction: 'righteous',
        targetX: 12,
        targetZ: 12,
      },
    );

    expect(groundContainer.children.length).toBe(1);
    expect(airContainer.children.length).toBe(1);

    // Beat 1 airborne leap & apex blade gleam (0.20s) -> still 1 ground + 1 air
    vfx.update(0.20);
    expect(groundContainer.children.length).toBe(1);
    expect(airContainer.children.length).toBe(1);

    // Beat 2 stage-1 slam (at 0.44s) spawns hit sparks on airContainer
    vfx.update(0.24);
    expect(airContainer.children.length).toBeGreaterThan(1);

    // Beat 3 stage-2 eruption (at 0.68s) spawns additional sparks & pillars
    vfx.update(0.24);
    expect(groundContainer.children.length).toBe(1);

    // Advance past 1.32s total so all bursts & sparks finish cleanly
    for (let i = 0; i < 20; i++) {
      vfx.update(0.06);
    }
    expect(groundContainer.children.length).toBe(0);
    expect(airContainer.children.length).toBe(0);
  });

  it('spawns and cleanly disposes bespoke ground/air VFX for all 8 active and burst blade skills', () => {
    const groundContainer = new Container();
    const airContainer = new Container();
    const vfx = new IsoVfxLayer(airContainer, undefined, groundContainer);

    const bladeSkillEvents: Array<{
      skillId:
        | 'blade_putong_zhanji'
        | 'blade_duanshan_zhongpi'
        | 'blade_jifeng_sanlianzhan'
        | 'blade_jingxue_tucizhan'
        | 'blade_zhenyue_zhanhou'
        | 'blade_moxue_xuanfengzhan'
        | 'blade_duanxue_liedizhan'
        | 'blade_moyan_feixue';
      faction: 'righteous' | 'evil' | 'none';
      radius?: number;
      originX?: number;
      originZ?: number;
    }> = [
      { skillId: 'blade_putong_zhanji', faction: 'none' },
      { skillId: 'blade_duanshan_zhongpi', faction: 'righteous' },
      { skillId: 'blade_jifeng_sanlianzhan', faction: 'evil' },
      { skillId: 'blade_jingxue_tucizhan', faction: 'righteous', originX: 6, originZ: 6 },
      { skillId: 'blade_zhenyue_zhanhou', faction: 'evil', radius: 6.0 },
      { skillId: 'blade_moxue_xuanfengzhan', faction: 'righteous', radius: 5.5 },
      { skillId: 'blade_duanxue_liedizhan', faction: 'evil', radius: 9.0 },
      { skillId: 'blade_moyan_feixue', faction: 'evil' },
    ];

    for (const spec of bladeSkillEvents) {
      vfx.handleCombatEvent(
        {
          id: `ev-${spec.skillId}`,
          mapId: 'starter_village',
          kind: 'skill',
          sourceId: 'p1',
          skillId: spec.skillId,
          sect: 'blade',
          faction: spec.faction,
          x: 10,
          z: 10,
          radius: spec.radius,
          originX: spec.originX,
          originZ: spec.originZ,
        },
        {
          x: 10,
          z: 10,
          yaw: 0.4,
          faction: spec.faction,
          targetX: 12,
          targetZ: 12,
        },
      );
    }

    expect(groundContainer.children.length).toBeGreaterThanOrEqual(6);
    expect(airContainer.children.length).toBeGreaterThanOrEqual(8);

    // Step through mid-animation frames then clean finish (>1.4s)
    for (let i = 0; i < 30; i++) {
      vfx.update(0.06);
    }
    expect(groundContainer.children.length).toBe(0);
    expect(airContainer.children.length).toBe(0);
  });

  it('settles isometric camera cleanly on stop without creeping jitter', () => {
    let camX = 10.0;
    let camZ = 10.0;
    const targetX = 10.8;
    const targetZ = 10.0;
    let settledAtFrame = -1;

    for (let f = 1; f <= 30; f++) {
      const next = stepIsoCameraFollow({
        camX,
        camZ,
        targetX,
        targetZ,
        zoom: 1.05,
        dt: 1 / 60,
        isMoving: false,
      });
      camX = next.x;
      camZ = next.z;
      if (next.settled && settledAtFrame === -1) {
        settledAtFrame = f;
      }
    }

    expect(settledAtFrame).toBeGreaterThan(0);
    expect(settledAtFrame).toBeLessThanOrEqual(25);
    expect(camX).toBe(targetX);
    expect(camZ).toBe(targetZ);

    // Subsequent stationary tick stays exactly locked
    const steady = stepIsoCameraFollow({
      camX,
      camZ,
      targetX,
      targetZ,
      zoom: 1.05,
      dt: 1 / 60,
      isMoving: false,
    });
    expect(steady).toEqual({ x: targetX, z: targetZ, settled: true });
  });

  it('avoids 300ms post-stop yank on normal drift and converges cleanly on large desync', () => {
    // 0.9m residual drift must not yank player backward either at 100ms or 500ms after stop
    const earlyIdle = stepLocalPlayerReconciliation({
      localX: 10.9,
      localZ: 5.0,
      serverX: 10.0,
      serverZ: 5.0,
      dt: 1 / 60,
      isMovingLocal: false,
      msSinceStopped: 100,
      activeStopReconcile: false,
    });
    expect(earlyIdle).toEqual({ x: 10.9, z: 5.0, activeStopReconcile: false });

    const lateIdle = stepLocalPlayerReconciliation({
      localX: 10.9,
      localZ: 5.0,
      serverX: 10.0,
      serverZ: 5.0,
      dt: 1 / 60,
      isMovingLocal: false,
      msSinceStopped: 500,
      activeStopReconcile: false,
    });
    expect(lateIdle).toEqual({ x: 10.9, z: 5.0, activeStopReconcile: false });

    // Large >1.6m desync triggers smooth hysteresis reconciliation down to exact server coords
    let cur = { x: 12.2, z: 5.0, activeStopReconcile: false };
    for (let i = 0; i < 60; i++) {
      cur = stepLocalPlayerReconciliation({
        localX: cur.x,
        localZ: cur.z,
        serverX: 10.0,
        serverZ: 5.0,
        dt: 1 / 60,
        isMovingLocal: false,
        msSinceStopped: 400 + i * 16,
        activeStopReconcile: cur.activeStopReconcile,
      });
    }
    expect(cur.x).toBe(10.0);
    expect(cur.z).toBe(5.0);
    expect(cur.activeStopReconcile).toBe(false);
  });

  it('preserves and restores player camera zoom across try-on and non-try-on modals', () => {
    const customState = {
      tryOnMode: false,
      targetZoom: 0.72,
      zoomBeforeTryOn: null as number | null,
    };

    // Opening/closing non-try-on modal (e.g. Jubaodzai) must not reset custom zoom
    const afterNonTryOn = resolveTryOnCameraTransition(customState, false);
    expect(afterNonTryOn).toEqual({
      tryOnMode: false,
      targetZoom: 0.72,
      zoomBeforeTryOn: null,
    });

    // Entering try-on saves previous custom zoom and moves to try-on zoom
    const entered = resolveTryOnCameraTransition(afterNonTryOn, true);
    expect(entered).toEqual({
      tryOnMode: true,
      targetZoom: TRY_ON_CAMERA_ZOOM,
      zoomBeforeTryOn: 0.72,
    });

    // Re-emitting true while already in try-on must not overwrite saved zoom
    const repeatedTrue = resolveTryOnCameraTransition(entered, true);
    expect(repeatedTrue).toEqual({
      tryOnMode: true,
      targetZoom: TRY_ON_CAMERA_ZOOM,
      zoomBeforeTryOn: 0.72,
    });

    // Exiting try-on restores the exact saved player zoom
    const exited = resolveTryOnCameraTransition(repeatedTrue, false);
    expect(exited).toEqual({
      tryOnMode: false,
      targetZoom: 0.72,
      zoomBeforeTryOn: null,
    });

    // Exiting when no prior zoom was saved falls back cleanly to default zoom
    const fallback = resolveTryOnCameraTransition(
      { tryOnMode: true, targetZoom: TRY_ON_CAMERA_ZOOM, zoomBeforeTryOn: null },
      false,
    );
    expect(fallback.targetZoom).toBe(DEFAULT_ISO_CAMERA_ZOOM);
  });

  it('computes clamped overhead HP and MP bar widths for players', () => {
    expect(
      computeOverheadBarWidths({ hp: 100, maxHp: 100, mp: 60, maxMp: 60, maxWidth: 48 }),
    ).toEqual({ hpWidth: 48, mpWidth: 48 });

    expect(
      computeOverheadBarWidths({ hp: 50, maxHp: 200, mp: 15, maxMp: 60, maxWidth: 48 }),
    ).toEqual({ hpWidth: 12, mpWidth: 12 });

    expect(
      computeOverheadBarWidths({ hp: 0, maxHp: 100, mp: -10, maxMp: 50, maxWidth: 48 }),
    ).toEqual({ hpWidth: 0, mpWidth: 0 });

    // Clamps overflow and guards zero denominators
    expect(
      computeOverheadBarWidths({ hp: 200, maxHp: 0, mp: 120, maxMp: 0, maxWidth: 48 }),
    ).toEqual({ hpWidth: 48, mpWidth: 48 });
  });

  it('triggers monster attack animation on monster damage hits, misses, and skills', () => {
    const monsterIds = new Set(['m_boar_1', 'm_fox_2']);
    const isMonster = (id: string) => monsterIds.has(id);

    // Monster normal attack hitting player
    expect(
      resolveMonsterAttackSourceId(
        { kind: 'damage', sourceId: 'm_boar_1', targetId: 'char_p1' },
        isMonster,
      ),
    ).toBe('m_boar_1');

    // Monster normal attack dodged by player (still plays attack swing)
    expect(
      resolveMonsterAttackSourceId(
        { kind: 'damage', sourceId: 'm_fox_2', targetId: 'char_p1' },
        isMonster,
      ),
    ).toBe('m_fox_2');

    // Monster skill event
    expect(
      resolveMonsterAttackSourceId(
        { kind: 'skill', sourceId: 'm_boar_1', targetId: 'char_p1' },
        isMonster,
      ),
    ).toBe('m_boar_1');

    // Player damage or reflect against monster must not trigger monster attack
    expect(
      resolveMonsterAttackSourceId(
        { kind: 'damage', sourceId: 'char_p1', targetId: 'm_boar_1' },
        isMonster,
      ),
    ).toBeNull();

    // Player vs player damage must not trigger monster attack
    expect(
      resolveMonsterAttackSourceId(
        { kind: 'damage', sourceId: 'char_p1', targetId: 'char_p2' },
        isMonster,
      ),
    ).toBeNull();
  });

  it('computes symmetric cosine bridge arch lift for east-west and north-south spans', () => {
    const ewBridge = [{ x: 128, z: 0, w: 17, d: 9 }];
    expect(computeBridgeArchLiftPx(128, 0, ewBridge, 22)).toBeCloseTo(22, 5);
    expect(computeBridgeArchLiftPx(128 - 8.5, 0, ewBridge, 22)).toBeCloseTo(0, 5);
    expect(computeBridgeArchLiftPx(128 + 8.5, 0, ewBridge, 22)).toBeCloseTo(0, 5);
    expect(computeBridgeArchLiftPx(128, 20, ewBridge, 22)).toBe(0);
    expect(computeBridgeArchLiftPx(128 - 4.25, 0, ewBridge, 22)).toBeCloseTo(
      computeBridgeArchLiftPx(128 + 4.25, 0, ewBridge, 22),
      5,
    );
    expect(computeBridgeArchLiftPx(128 - 4.25, 0, ewBridge, 22)).toBeCloseTo(11, 5);

    const nsBridge = [{ x: 0, z: 50, w: 8, d: 16 }];
    expect(computeBridgeArchLiftPx(0, 50, nsBridge, 20)).toBeCloseTo(20, 5);
    expect(computeBridgeArchLiftPx(0, 58, nsBridge, 20)).toBeCloseTo(0, 5);
    expect(computeBridgeArchLiftPx(0, 42, nsBridge, 20)).toBeCloseTo(0, 5);
    expect(computeBridgeArchLiftPx(0, 46, nsBridge, 20)).toBeCloseTo(10, 5);
  });

  it('computes smooth cosine lift over elliptical low-poly hill mounds', () => {
    const hills = [{ x: -252, z: -76, w: 48, d: 38 }];
    expect(computeHillMoundLiftPx(-252, -76, hills, 22)).toBeCloseTo(22, 5);
    expect(computeHillMoundLiftPx(-252 + 12, -76, hills, 22)).toBeCloseTo(11, 5);
    expect(computeHillMoundLiftPx(-252 + 24, -76, hills, 22)).toBeCloseTo(0, 5);
    expect(computeHillMoundLiftPx(-252, -76 + 19, hills, 22)).toBeCloseTo(0, 5);
    expect(computeHillMoundLiftPx(0, 0, hills, 22)).toBe(0);
  });

  it('drives monster death despawn (hold -> puff fade -> hide) and respawn ease-in cleanly', () => {
    // Already dead on AOI entry -> hidden immediately with no puff
    expect(
      computeMonsterLifecycleVisual({
        isDead: true,
        deadSince: 0,
        despawnPuffPlayed: true,
        spawnedAt: null,
        nowMs: 5000,
      }),
    ).toEqual({
      visible: false,
      rootAlpha: 0,
      scaleMul: 1,
      showOverheadUi: false,
      shouldTriggerDespawnPuff: false,
    });

    // Fresh death hold phase: visible, opaque, overhead UI hidden, no puff yet
    expect(
      computeMonsterLifecycleVisual({
        isDead: true,
        deadSince: 1000,
        despawnPuffPlayed: false,
        spawnedAt: null,
        nowMs: 1000 + MONSTER_DEATH_HOLD_MS - 100,
      }),
    ).toEqual({
      visible: true,
      rootAlpha: 1,
      scaleMul: 1,
      showOverheadUi: false,
      shouldTriggerDespawnPuff: false,
    });

    // Mid fade phase: triggers puff once, fades alpha & shrinks slightly
    const fadeMid = computeMonsterLifecycleVisual({
      isDead: true,
      deadSince: 1000,
      despawnPuffPlayed: false,
      spawnedAt: null,
      nowMs: 1000 + MONSTER_DEATH_HOLD_MS + MONSTER_DEATH_FADE_MS * 0.5,
    });
    expect(fadeMid.visible).toBe(true);
    expect(fadeMid.shouldTriggerDespawnPuff).toBe(true);
    expect(fadeMid.showOverheadUi).toBe(false);
    expect(fadeMid.rootAlpha).toBeCloseTo(0.5, 5);
    expect(fadeMid.scaleMul).toBeCloseTo(0.96, 5);

    // Once puff has been played, does not re-trigger
    expect(
      computeMonsterLifecycleVisual({
        isDead: true,
        deadSince: 1000,
        despawnPuffPlayed: true,
        spawnedAt: null,
        nowMs: 1000 + MONSTER_DEATH_HOLD_MS + MONSTER_DEATH_FADE_MS * 0.5,
      }).shouldTriggerDespawnPuff,
    ).toBe(false);

    // After hold + fade -> hidden completely
    expect(
      computeMonsterLifecycleVisual({
        isDead: true,
        deadSince: 1000,
        despawnPuffPlayed: true,
        spawnedAt: null,
        nowMs: 1000 + MONSTER_DEATH_HOLD_MS + MONSTER_DEATH_FADE_MS + 10,
      }),
    ).toEqual({
      visible: false,
      rootAlpha: 0,
      scaleMul: 1,
      showOverheadUi: false,
      shouldTriggerDespawnPuff: false,
    });

    // Respawn start: pops in from 0.72 scale with delayed overhead UI
    const spawnEarly = computeMonsterLifecycleVisual({
      isDead: false,
      deadSince: null,
      despawnPuffPlayed: false,
      spawnedAt: 4000,
      nowMs: 4000 + MONSTER_RESPAWN_FADE_MS * 0.2,
    });
    expect(spawnEarly.visible).toBe(true);
    expect(spawnEarly.showOverheadUi).toBe(false);
    expect(spawnEarly.rootAlpha).toBeGreaterThan(0);
    expect(spawnEarly.rootAlpha).toBeLessThan(1);
    expect(spawnEarly.scaleMul).toBeGreaterThan(0.72);
    expect(spawnEarly.scaleMul).toBeLessThan(1);

    // Respawn late: overhead UI appears cleanly before fade finishes
    const spawnLate = computeMonsterLifecycleVisual({
      isDead: false,
      deadSince: null,
      despawnPuffPlayed: false,
      spawnedAt: 4000,
      nowMs: 4000 + MONSTER_RESPAWN_FADE_MS * 0.5,
    });
    expect(spawnLate.showOverheadUi).toBe(true);

    // Steady alive
    expect(
      computeMonsterLifecycleVisual({
        isDead: false,
        deadSince: null,
        despawnPuffPlayed: false,
        spawnedAt: null,
        nowMs: 9000,
      }),
    ).toEqual({
      visible: true,
      rootAlpha: 1,
      scaleMul: 1,
      showOverheadUi: true,
      shouldTriggerDespawnPuff: false,
    });
  });

  it('resolves ground loot item icons, faction-aware labels, rarity sizes, and silver ingots', () => {
    // Material drop
    expect(
      resolveGroundLootVisualSpec({
        itemId: 'boar_tusk',
        gold: 0,
        rarity: 'common',
        faction: 'none',
      }),
    ).toEqual({
      kind: 'item',
      iconUrl: '/assets/iso/icons/materials/boar_tusk.png',
      iconSizePx: 30,
      label: '野猪獠牙',
    });

    // Rare armor drop
    expect(
      resolveGroundLootVisualSpec({
        itemId: 'iron_armor',
        gold: 0,
        rarity: 'rare',
        faction: 'righteous',
      }),
    ).toEqual({
      kind: 'item',
      iconUrl: '/assets/iso/icons/armors/iron_armor.png',
      iconSizePx: 33,
      label: '玄铁重甲',
    });

    // Legendary dual-faction weapon drop
    const evilBlade = resolveGroundLootVisualSpec({
      itemId: 'blade_wp_lv100',
      gold: 0,
      rarity: 'legendary',
      faction: 'evil',
    });
    expect(evilBlade.kind).toBe('item');
    expect(evilBlade.iconUrl).toBe('/assets/iso/icons/weapons/blade_wp_lv100_evil.png');
    expect(evilBlade.iconSizePx).toBe(36);

    // Pure silver drop
    expect(
      resolveGroundLootVisualSpec({
        itemId: '',
        gold: 88,
        rarity: 'common',
        faction: 'none',
      }),
    ).toEqual({
      kind: 'silver',
      iconUrl: null,
      iconSizePx: 26,
      label: '88 碎银',
    });

    // Clicking the raised loot label (-50px) picks the loot cleanly
    const loot = { id: 'loot_icon_hit', x: 12, z: 12 };
    const scr = worldToIsoScreen(loot.x, loot.z);
    expect(
      pickIsoEntityAt(scr.sx, scr.sy - 50, loot.x, loot.z, {
        monsters: [],
        npcs: [],
        loots: [loot],
        players: [],
      }),
    ).toEqual({ kind: 'loot', id: 'loot_icon_hit' });
  });

  it('colors monster nameplates by symmetric level-delta threat tiers', () => {
    expect(
      resolveMonsterNameplateStyle({
        name: '蛤蟆',
        level: 1,
        isBoss: false,
        isAggressive: false,
        playerLevel: 10,
      }),
    ).toEqual({ text: '蛤蟆 Lv.1', fill: 0x9ca3af, threat: 'trivial' });

    expect(
      resolveMonsterNameplateStyle({
        name: '野猪',
        level: 6,
        isBoss: false,
        isAggressive: false,
        playerLevel: 6,
      }),
    ).toEqual({ text: '野猪 Lv.6', fill: 0xfef9c3, threat: 'normal' });

    expect(
      resolveMonsterNameplateStyle({
        name: '灰狼',
        level: 8,
        isBoss: false,
        isAggressive: false,
        playerLevel: 4,
      }),
    ).toEqual({ text: '灰狼 Lv.8', fill: 0xfb923c, threat: 'elevated' });

    expect(
      resolveMonsterNameplateStyle({
        name: '狂牛',
        level: 10,
        isBoss: true,
        isAggressive: false,
        playerLevel: 1,
      }),
    ).toEqual({ text: '[险] ★ 狂牛 Lv.10', fill: 0xf87171, threat: 'dangerous' });
  });

  it('spawns and cleans up airy qinggong burst and afterimage step trails safely', () => {
    expect(resolveQinggongPalette('righteous').main).toBe(0x38bdf8);
    expect(resolveQinggongPalette('evil').main).toBe(0xf97316);
    expect(resolveQinggongPalette('none').main).toBe(0x5eead4);

    const vfxContainer = new Container();
    const groundContainer = new Container();
    const layer = new IsoVfxLayer(vfxContainer, undefined, groundContainer);
    layer.spawnQinggongBurst(0, 0, 'righteous');
    layer.spawnQinggongStepTrail({
      x: 2,
      z: 2,
      yaw: 0.4,
      faction: 'evil',
      terrainLiftPx: 4,
      liftY: 6,
    });
    expect(vfxContainer.children.length).toBeGreaterThan(0);
    expect(groundContainer.children.length).toBeGreaterThan(0);

    layer.update(0.25);
    layer.update(0.5);
    expect(vfxContainer.children.length).toBe(0);
    expect(groundContainer.children.length).toBe(0);
    layer.dispose();
  });

  it('classifies Blade self-centered AoE skills, leap-slam kinematics, and safe action afterimages', () => {
    expect(isSelfCenteredAoeSkill('blade_zhenyue_zhanhou')).toBe(true);
    expect(isSelfCenteredAoeSkill('blade_moxue_xuanfengzhan')).toBe(true);
    expect(isSelfCenteredAoeSkill('blade_duanxue_liedizhan')).toBe(true);
    expect(isSelfCenteredAoeSkill('blade_putong_zhanji')).toBe(false);
    expect(isSelfCenteredAoeSkill('blade_duanshan_zhongpi')).toBe(false);
    expect(isSelfCenteredAoeSkill('blade_jifeng_sanlianzhan')).toBe(false);
    expect(isSelfCenteredAoeSkill('blade_jingxue_tucizhan')).toBe(false);

    // High leap-and-slam (blade_duanxue_liedizhan, 66px peak, apex hold)
    const apex = computeLeapSlamPose(0.34, 66, true);
    expect(apex.liftY).toBeCloseTo(66, 2);
    expect(apex.shadowScale).toBeLessThan(0.6);
    expect(apex.isPlunging).toBe(false);

    const plunge = computeLeapSlamPose(0.50, 66, true);
    expect(plunge.isPlunging).toBe(true);
    expect(plunge.liftY).toBeGreaterThan(0);
    expect(plunge.liftY).toBeLessThan(66);

    const settled = computeLeapSlamPose(1.0, 66, true);
    expect(settled.liftY).toBe(0);
    expect(settled.scaleX).toBeCloseTo(1, 5);
    expect(settled.scaleY).toBeCloseTo(1, 5);
    expect(settled.shadowScale).toBeCloseTo(1, 5);

    // Safe action afterimage preserves shared textures
    const vfxContainer = new Container();
    const groundContainer = new Container();
    const layer = new IsoVfxLayer(vfxContainer, undefined, groundContainer);
    const sharedTex = Texture.WHITE;
    layer.spawnActionAfterimage({
      x: 1,
      z: 2,
      faction: 'righteous',
      texture: sharedTex,
      weaponTexture: sharedTex,
      liftY: 20,
      alpha: 0.4,
      maxLife: 0.25,
    });
    expect(groundContainer.children.length).toBe(2);
    layer.update(0.3);
    expect(groundContainer.children.length).toBe(0);
    expect(sharedTex.destroyed).toBe(false);
    layer.dispose();
  });

  it('ships complete 2D hand-painted assets and manifests for all 11 maps, 56 NPCs, and 45 monsters', () => {
    const publicDir = resolve(process.cwd(), 'public');
    const isoDir = resolve(publicDir, 'assets/iso');
    const npcManifest = JSON.parse(readFileSync(resolve(isoDir, 'npcs/npcs_manifest.json'), 'utf8')) as Record<
      string,
      { image: string }
    >;
    const monsterManifest = JSON.parse(
      readFileSync(resolve(isoDir, 'monsters/monsters_manifest.json'), 'utf8'),
    ) as Record<string, { image: string }>;

    expect(MAP_ORDER.length).toBe(11);
    for (const mapId of MAP_ORDER) {
      expect(existsSync(resolve(isoDir, `maps/${mapId}.json`)), `missing maps/${mapId}.json`).toBe(true);
      expect(existsSync(resolve(isoDir, `ui/${mapId}_map.png`)), `missing ui/${mapId}_map.png`).toBe(true);
    }

    const allNpcs = MAP_ORDER.flatMap((m) => getNpcsForMap(m));
    expect(allNpcs.length).toBe(56);
    for (const npc of allNpcs) {
      const entry = npcManifest[npc.id];
      expect(entry, `NPC ${npc.id} missing in npcs_manifest.json`).toBeTruthy();
      expect(existsSync(resolve(publicDir, entry.image.replace(/^\.\//, ''))), `missing ${entry.image}`).toBe(true);
    }

    const monsterIds = Object.keys(MONSTER_TEMPLATES);
    expect(monsterIds.length).toBe(45);
    for (const mid of monsterIds) {
      const entry = monsterManifest[mid];
      expect(entry, `Monster ${mid} missing in monsters_manifest.json`).toBeTruthy();
      expect(existsSync(resolve(publicDir, entry.image.replace(/^\.\//, ''))), `missing ${entry.image}`).toBe(true);
    }
  });

  it('computes calibrated 2:1 chunked terrain placement and viewport chunk culling accurately', () => {
    expect(parseChunkRowCol('chunk_3_5')).toEqual({ row: 3, col: 5 });
    expect(parseChunkRowCol('invalid_name')).toBeNull();

    const placement = computeTerrainWorldPlacement(320, {
      fullWidth: 8192,
      fullHeight: 4096,
      chunkWidth: 1024,
      chunkHeight: 512,
      diamondVerticesUv: {
        top: [0.5, 0.03125],
        right: [0.96875, 0.5],
        bottom: [0.5, 0.96875],
        left: [0.03125, 0.5],
      },
    });
    // Left diamond vertex (0.03125) lands at exact world edge -2 * 320 * 28 = -17920
    expect(placement.originX + 0.03125 * placement.worldImgW).toBeCloseTo(-17920, 4);
    expect(placement.originX + 0.96875 * placement.worldImgW).toBeCloseTo(17920, 4);
    expect(placement.originY + 0.03125 * placement.worldImgH).toBeCloseTo(-8960, 4);
    expect(placement.originY + 0.96875 * placement.worldImgH).toBeCloseTo(8960, 4);

    const sampleChunks = ['chunk_0_3', 'chunk_3_3', 'chunk_3_4', 'chunk_7_4'];
    const visibleAtOrigin = computeVisibleChunkKeys(placement, sampleChunks, -500, 500, -300, 300, 640);
    expect(visibleAtOrigin).toContain('chunk_3_3');
    expect(visibleAtOrigin).toContain('chunk_3_4');
    expect(visibleAtOrigin).not.toContain('chunk_0_3');
    expect(visibleAtOrigin).not.toContain('chunk_7_4');
  });

  it('validates all 11 Tiled-compiled runtime map JSONs and NPC collider clearance', () => {
    const publicDir = resolve(process.cwd(), 'public');
    for (const mapId of MAP_ORDER) {
      const mapPath = resolve(publicDir, `assets/iso/maps/${mapId}.json`);
      expect(existsSync(mapPath), `missing compiled map JSON: ${mapPath}`).toBe(true);
      const data = JSON.parse(readFileSync(mapPath, 'utf8'));
      expect(data.mapId).toBe(mapId);
      expect(Array.isArray(data.zones) && data.zones.length >= 1).toBe(true);
      expect(Array.isArray(data.props) && data.props.length > 0).toBe(true);
      expect(Array.isArray(data.decals) && data.decals.length > 0).toBe(true);
      expect(Array.isArray(data.blockedCells) && data.blockedCells.length > 0).toBe(true);
      for (const npc of getNpcsForMap(mapId)) {
        expect(
          isPointInsideStaticCollider(mapId, npc.x, npc.z),
          `${mapId} NPC ${npc.id} overlaps static collider`,
        ).toBe(false);
      }
    }
  });

  it('validates chunked terrain manifests, chunk files, and calibrated UV alignment', () => {
    const publicDir = resolve(process.cwd(), 'public');
    for (const [mapId, cal] of Object.entries(CALIBRATED_2TO1_MAPS)) {
      if (!cal) continue;
      const terrainDir = resolve(publicDir, `assets/iso/terrain/${mapId}`);
      const manifestPath = resolve(terrainDir, 'terrain_manifest.json');
      expect(existsSync(manifestPath), `missing terrain manifest: ${manifestPath}`).toBe(true);
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
      expect(manifest.mapId).toBe(mapId);
      expect(Array.isArray(manifest.chunks) && manifest.chunks.length > 0).toBe(true);
      for (const chunkKey of manifest.chunks) {
        const chunkPath = resolve(terrainDir, `${chunkKey}.${manifest.format}`);
        expect(existsSync(chunkPath), `missing terrain chunk: ${chunkPath}`).toBe(true);
      }
      if (manifest.waterMask) {
        const maskPath = resolve(terrainDir, manifest.waterMask);
        expect(existsSync(maskPath), `missing water mask: ${maskPath}`).toBe(true);
      }
      for (const v of ['top', 'right', 'bottom', 'left'] as const) {
        expect(manifest.diamondVerticesUv[v][0]).toBeCloseTo(cal.uv[v][0], 4);
        expect(manifest.diamondVerticesUv[v][1]).toBeCloseTo(cal.uv[v][1], 4);
      }
    }
  });

  it('culls off-screen iso ground bounds and skips base stencil mask inside diamond', () => {
    expect(intersectsIsoViewBounds(100, 200, 100, 200, 150, 300, 150, 300)).toBe(true);
    expect(intersectsIsoViewBounds(100, 200, 100, 200, 250, 400, 150, 300)).toBe(false);
    expect(intersectsIsoViewBounds(100, 200, 100, 200, 250, 400, 150, 300, 60)).toBe(true);

    // Center viewport well inside 320m diamond skips stencil mask
    expect(isViewportInsideIsoDiamond(-800, 800, -450, 450, 320, 4)).toBe(true);
    // Corner crossing north vertex (-320, -320) -> sx=0, sy=-8960 must keep mask enabled
    const north = worldToIsoScreen(-320, -320);
    expect(
      isViewportInsideIsoDiamond(north.sx - 800, north.sx + 800, north.sy - 400, north.sy + 400, 320, 4),
    ).toBe(false);
    // Corner crossing east edge (x=320, z=0) -> sx=8960, sy=4480 must keep mask enabled
    const eastEdge = worldToIsoScreen(320, 0);
    expect(
      isViewportInsideIsoDiamond(
        eastEdge.sx - 600,
        eastEdge.sx + 600,
        eastEdge.sy - 400,
        eastEdge.sy + 400,
        320,
        4,
      ),
    ).toBe(false);
    // Non-positive usable extent always returns false
    expect(isViewportInsideIsoDiamond(-10, 10, -10, 10, 4, 4)).toBe(false);
  });
});
