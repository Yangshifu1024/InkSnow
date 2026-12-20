import { Application } from 'pixi.js';
import {
  ALL_SKILLS,
  BASE_MOVE_SPEED,
  IsoNavGrid,
  SKILL_ORDER_BY_SECT,
  canPlayerAttackPlayer,
  clampToMap,
  getBurstSkillForSect,
  getMapStaticColliders,
  isSelfCenteredAoeSkill,
  isoScreenToWorld,
  resolveMapMovement,
  worldToIsoScreen,
  type ActiveCastDTO,
  type AnySkillId,
  type CombatEvent,
  type HotbarConfig,
  type IsoWorldPoint,
  type MapId,
  type SectId,
} from '@inksnow/shared';
import type { ZoneStateLike } from '../../net/colyseusClient.js';
import type {
  CastBarHudState,
  EngineHudSnapshot,
  MinimapEntityDot,
  SelectedTargetHud,
  WorldCallbacks,
  WorldCanvasHandle,
  WorldSelfMeta,
} from '../types.js';
import {
  IsoEntityLayer,
  type IsoPickTarget,
  type IsoPlayerEntity,
} from './IsoEntityLayer.js';
import { IsoMapRenderer } from './IsoMapRenderer.js';
import { IsoSpriteRegistry } from './IsoSpriteRegistry.js';
import { IsoVfxLayer } from './IsoVfxLayer.js';
import type { QuestIndicatorSelfView } from './npcQuestIndicator.js';

export interface TabCandidateMonster {
  id: string;
  x: number;
  z: number;
  hp: number;
  state: string;
}

export type WorldMouseAction =
  | { type: 'none' }
  | { type: 'select'; target: { kind: 'monster' | 'player' | 'npc'; id: string } }
  | { type: 'walk' }
  | { type: 'interact_npc'; id: string }
  | { type: 'interact_loot'; id: string }
  | { type: 'interact_waypoint'; id: string }
  | { type: 'interact_stall'; id: string }
  | { type: 'attack_monster'; id: string }
  | { type: 'attack_player'; id: string };

/**
 * Resolves left-click (select only for NPC/alive monster/player; no-op otherwise)
 * and right-click (walk / interact / attack) actions in the 2.5D world.
 */
export function resolveWorldMouseAction(
  button: number,
  picked: IsoPickTarget | null,
  ctx: { isMonsterAlive?: boolean } = {},
): WorldMouseAction {
  if (button === 0) {
    if (!picked) return { type: 'none' };
    if (picked.kind === 'npc') {
      return { type: 'select', target: { kind: 'npc', id: picked.id } };
    }
    if (picked.kind === 'player' || picked.kind === 'stall') {
      return { type: 'select', target: { kind: 'player', id: picked.id } };
    }
    if (picked.kind === 'monster') {
      if (ctx.isMonsterAlive === false) return { type: 'none' };
      return { type: 'select', target: { kind: 'monster', id: picked.id } };
    }
    return { type: 'none' };
  }
  if (button === 2) {
    if (!picked) return { type: 'walk' };
    switch (picked.kind) {
      case 'npc':
        return { type: 'interact_npc', id: picked.id };
      case 'loot':
        return { type: 'interact_loot', id: picked.id };
      case 'waypoint':
        return { type: 'interact_waypoint', id: picked.id };
      case 'stall':
        return { type: 'interact_stall', id: picked.id };
      case 'monster':
        return ctx.isMonsterAlive === false
          ? { type: 'walk' }
          : { type: 'attack_monster', id: picked.id };
      case 'player':
        return { type: 'attack_player', id: picked.id };
    }
  }
  return { type: 'none' };
}

/**
 * Selects the nearest alive monster within range, or cycles to the next closest
 * when Tab is pressed repeatedly while one is already selected.
 */
export function pickNextTabMonsterId(
  monsters: Iterable<TabCandidateMonster>,
  originX: number,
  originZ: number,
  currentSelectedId: string | null,
  maxDist = 45,
): string | null {
  const candidates: Array<{ id: string; dist: number }> = [];
  for (const m of monsters) {
    if (m.state === 'dead' || m.hp <= 0) continue;
    const dist = Math.hypot(m.x - originX, m.z - originZ);
    if (dist <= maxDist) {
      candidates.push({ id: m.id, dist });
    }
  }
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.dist - b.dist || a.id.localeCompare(b.id));
  if (!currentSelectedId) return candidates[0]!.id;
  const idx = candidates.findIndex((c) => c.id === currentSelectedId);
  if (idx === -1) return candidates[0]!.id;
  return candidates[(idx + 1) % candidates.length]!.id;
}

/**
 * Sticky-targeting rule: clicking empty ground preserves existing selection;
 * clicking an entity updates selection; Escape clears it.
 */
export function resolveStickyTarget(
  current: { kind: 'monster' | 'player' | 'npc'; id: string } | null,
  action: { type: 'ground' | 'clear' | 'select'; target?: { kind: 'monster' | 'player' | 'npc'; id: string } },
): { kind: 'monster' | 'player' | 'npc'; id: string } | null {
  if (action.type === 'clear') return null;
  if (action.type === 'select' && action.target) return action.target;
  return current;
}

export function resolveMonsterAttackSourceId(
  ev: Pick<CombatEvent, 'kind' | 'sourceId' | 'targetId'>,
  isMonsterId: (id: string) => boolean,
): string | null {
  if (ev.kind === 'skill') {
    return isMonsterId(ev.sourceId) ? ev.sourceId : null;
  }
  if (ev.kind === 'damage') {
    if (ev.targetId && isMonsterId(ev.targetId)) return null;
    return isMonsterId(ev.sourceId) ? ev.sourceId : null;
  }
  return null;
}

/**
 * Determines whether clicking a monster should begin pursuing & auto-attacking it.
 */
export function shouldStartMonsterAutoAttack(
  button: number,
  monster: { state: string; hp: number } | undefined | null,
): boolean {
  if (!monster || monster.state === 'dead' || monster.hp <= 0) return false;
  return button === 2;
}

export const AUTO_ATTACK_SWING_INTERVAL_MS = 650;
export const AUTO_ATTACK_CD_BUFFER_MS = 40;

export interface AutoAttackSkillState {
  sect: SectId;
  hotbar: HotbarConfig | null;
  level: number;
  jobTier: number;
  mp: number;
  cooldowns: Partial<Record<AnySkillId, number>>;
  pendingCastUntil?: ReadonlyMap<AnySkillId, number>;
  qigong?: Record<string, number>;
  isRageActive?: boolean;
}

export function getClientEffectiveMpCost(
  sect: SectId,
  skill: { mpCost: number },
  qigong?: Record<string, number>,
  isRageActive?: boolean,
): number {
  let cost = skill.mpCost;
  if (sect === 'medic') {
    const taijiRed = Math.min(0.4, (qigong?.md_taiji ?? 0) * 0.01);
    cost = Math.round(cost * (1 - taijiRed));
    if (isRageActive) {
      cost = Math.round(cost * 0.5);
    }
  }
  return Math.max(0, cost);
}

/**
 * Selects the next ready skill for right-click auto-attack:
 * checks hotbar slots 1-5 in order (matching server pickAutoSkill),
 * then falls back to the sect basic attack if off cooldown.
 */
export function pickAutoAttackSkillId(
  state: AutoAttackSkillState,
  nowMs: number,
): AnySkillId | null {
  const slots = state.hotbar?.skills ?? [];
  for (let i = 0; i < slots.length; i++) {
    const skillId = slots[i];
    if (!skillId) continue;
    const def = ALL_SKILLS[skillId];
    if (!def || def.sect !== state.sect || def.isToggle || def.isBurst) continue;
    const mpCost = getClientEffectiveMpCost(
      state.sect,
      def,
      state.qigong,
      state.isRageActive,
    );
    const cdUntil = (state.cooldowns[skillId] ?? 0) + AUTO_ATTACK_CD_BUFFER_MS;
    const pendingUntil = state.pendingCastUntil?.get(skillId) ?? 0;
    if (
      state.level >= def.unlockLevel &&
      state.jobTier >= def.requiredJobTier &&
      state.mp >= mpCost &&
      nowMs >= cdUntil &&
      nowMs >= pendingUntil
    ) {
      return skillId;
    }
  }

  const basicId = SKILL_ORDER_BY_SECT[state.sect]?.[0];
  if (!basicId) return null;
  const basicCdUntil = (state.cooldowns[basicId] ?? 0) + AUTO_ATTACK_CD_BUFFER_MS;
  const basicPendingUntil = state.pendingCastUntil?.get(basicId) ?? 0;
  if (nowMs >= basicCdUntil && nowMs >= basicPendingUntil) {
    return basicId;
  }
  return null;
}

/**
 * Keeps the client's selected target aligned with the server's active auto-hunt target.
 */
export function resolveAutoHuntSelectedTarget(
  current: { kind: 'monster' | 'player' | 'npc'; id: string } | null,
  isAutoHunt: boolean,
  autoTargetMonsterId: string | null | undefined,
): { kind: 'monster' | 'player' | 'npc'; id: string } | null {
  if (!isAutoHunt || autoTargetMonsterId === undefined) return current;
  if (current?.kind === 'player' || current?.kind === 'npc') return current;
  if (autoTargetMonsterId) {
    return { kind: 'monster', id: autoTargetMonsterId };
  }
  return current?.kind === 'monster' ? null : current;
}

export type IsoWorldCursorKind =
  | 'default'
  | 'pointer'
  | 'attack'
  | 'talk'
  | 'loot'
  | 'shop'
  | 'portal';

/**
 * Resolves the custom 2.5D world cursor state for the currently hovered entity.
 */
export function resolveWorldCursorKind(
  picked: IsoPickTarget | null,
  ctx: {
    isMonsterAlive?: boolean;
    isHostilePvpPlayer?: boolean;
  } = {},
): IsoWorldCursorKind {
  if (!picked) return 'default';
  switch (picked.kind) {
    case 'monster':
      return ctx.isMonsterAlive === false ? 'default' : 'attack';
    case 'npc':
      return 'talk';
    case 'loot':
      return 'loot';
    case 'stall':
      return 'shop';
    case 'waypoint':
      return 'portal';
    case 'player':
      return ctx.isHostilePvpPlayer ? 'attack' : 'pointer';
    default:
      return 'default';
  }
}

export const LOOT_IMMEDIATE_PICKUP_RANGE = 2.4;
export const LOOT_ARRIVE_STOP_DIST = 2.0;

/** Returns true when the player should walk closer before sending pickup_loot. */
export function shouldWalkToLoot(
  playerX: number,
  playerZ: number,
  lootX: number,
  lootZ: number,
  immediateRange = LOOT_IMMEDIATE_PICKUP_RANGE,
): boolean {
  return Math.hypot(lootX - playerX, lootZ - playerZ) > immediateRange;
}

export const CAMERA_STOP_SNAP_PX = 0.75;
export const CAMERA_STOP_MIN_PX_PER_SEC = 56;

export const DEFAULT_ISO_CAMERA_ZOOM = 1.05;
export const TRY_ON_CAMERA_ZOOM = 1.48;

export interface TryOnCameraState {
  tryOnMode: boolean;
  targetZoom: number;
  zoomBeforeTryOn: number | null;
}

export function resolveTryOnCameraTransition(
  state: TryOnCameraState,
  enabled: boolean,
): TryOnCameraState {
  if (state.tryOnMode === enabled) {
    return state;
  }
  if (enabled) {
    return {
      tryOnMode: true,
      targetZoom: TRY_ON_CAMERA_ZOOM,
      zoomBeforeTryOn: state.targetZoom,
    };
  }
  return {
    tryOnMode: false,
    targetZoom: state.zoomBeforeTryOn ?? DEFAULT_ISO_CAMERA_ZOOM,
    zoomBeforeTryOn: null,
  };
}

/**
 * 2.5D 等距相机跟随步进：停步后保持最低像素收口速率并在亚像素阈值内直接锁死，消除尾部 1px 阶梯抖动
 */
export function stepIsoCameraFollow(params: {
  camX: number;
  camZ: number;
  targetX: number;
  targetZ: number;
  zoom: number;
  dt: number;
  isMoving: boolean;
}): { x: number; z: number; settled: boolean } {
  const dx = params.targetX - params.camX;
  const dz = params.targetZ - params.camZ;
  if (Math.hypot(dx, dz) <= 1e-6) {
    return { x: params.targetX, z: params.targetZ, settled: true };
  }
  const curScr = worldToIsoScreen(params.camX, params.camZ);
  const targetScr = worldToIsoScreen(params.targetX, params.targetZ);
  const screenErr = Math.hypot(
    (targetScr.sx - curScr.sx) * params.zoom,
    (targetScr.sy - curScr.sy) * params.zoom,
  );
  if (!params.isMoving && screenErr <= CAMERA_STOP_SNAP_PX) {
    return { x: params.targetX, z: params.targetZ, settled: true };
  }
  const expFrac = 1 - Math.exp(-(params.isMoving ? 15 : 16) * params.dt);
  const minStopFrac = !params.isMoving
    ? Math.min(1, (CAMERA_STOP_MIN_PX_PER_SEC * params.dt) / Math.max(0.001, screenErr))
    : 0;
  const frac = Math.min(1, Math.max(expFrac, minStopFrac));
  if (!params.isMoving && frac >= 0.999) {
    return { x: params.targetX, z: params.targetZ, settled: true };
  }
  return {
    x: params.camX + dx * frac,
    z: params.camZ + dz * frac,
    settled: false,
  };
}

/**
 * 本地预测与服务端坐标平滑对账：容忍常规 20Hz 残差，仅对真实超阈偏移做连续平滑收敛
 */
export function stepLocalPlayerReconciliation(params: {
  localX: number;
  localZ: number;
  serverX: number;
  serverZ: number;
  dt: number;
  isMovingLocal: boolean;
  msSinceStopped: number;
  activeStopReconcile: boolean;
}): { x: number; z: number; activeStopReconcile: boolean } {
  const driftX = params.serverX - params.localX;
  const driftZ = params.serverZ - params.localZ;
  const drift = Math.hypot(driftX, driftZ);

  if (params.isMovingLocal) {
    if (drift > 1.8) {
      const pull = 1 - Math.exp(-3.0 * params.dt);
      return {
        x: params.localX + driftX * pull,
        z: params.localZ + driftZ * pull,
        activeStopReconcile: false,
      };
    }
    return { x: params.localX, z: params.localZ, activeStopReconcile: false };
  }

  const idleThreshold = params.msSinceStopped < 350 ? 2.6 : 1.6;
  const shouldReconcile = params.activeStopReconcile || drift > idleThreshold;
  if (!shouldReconcile) {
    return { x: params.localX, z: params.localZ, activeStopReconcile: false };
  }
  if (drift <= 0.08) {
    return { x: params.serverX, z: params.serverZ, activeStopReconcile: false };
  }
  const pull = 1 - Math.exp(-6.5 * params.dt);
  return {
    x: params.localX + driftX * pull,
    z: params.localZ + driftZ * pull,
    activeStopReconcile: true,
  };
}

export class IsoWorldEngine implements WorldCanvasHandle {
  private app: Application | null = null;
  private registry: IsoSpriteRegistry | null = null;
  private mapRenderer: IsoMapRenderer | null = null;
  private entityLayer: IsoEntityLayer | null = null;
  private vfxLayer: IsoVfxLayer | null = null;
  private navGrid: IsoNavGrid | null = null;

  private mapId: MapId;
  private localSessionId: string;
  private callbacks: WorldCallbacks;

  private localSect: SectId = 'blade';
  private localHotbar: HotbarConfig | null = null;
  private localLevel = 1;
  private localJobTier = 0;
  private localPkMode = false;
  private hasSelfPkMeta = false;
  private localPartyId: string | null = null;
  private hasSelfPartyMeta = false;
  private localMp = 0;
  private localCooldowns: Partial<Record<AnySkillId, number>> = {};
  private localQigong: Record<string, number> = {};
  private localIsRageActive = false;
  private pendingSkillCooldowns = new Map<AnySkillId, { sentAt: number; until: number }>();
  private moveSpeed = BASE_MOVE_SPEED;
  private isAutoHunt = false;
  private isDead = false;
  private isStalling = false;

  private serverTargetX: number;
  private serverTargetZ: number;
  private serverTargetYaw = 0;
  private hasServerPos = false;
  private autoHuntMovingUntil = 0;

  private camWorldX: number;
  private camWorldZ: number;
  private zoom = DEFAULT_ISO_CAMERA_ZOOM;
  private targetZoom = DEFAULT_ISO_CAMERA_ZOOM;
  private tryOnMode = false;
  private zoomBeforeTryOn: number | null = null;

  private selectedTarget: { kind: 'monster' | 'player' | 'npc'; id: string } | null = null;
  private pursueRequest: {
    targetType: 'monster' | 'player';
    targetId: string;
    skillId: AnySkillId;
    range: number;
  } | null = null;
  private autoAttackTarget: { targetType: 'monster'; targetId: string } | null = null;
  private lastAutoBasicAttackAt = 0;
  private waypoints: IsoWorldPoint[] = [];
  private onArriveAction: (() => void) | null = null;
  private onArriveStopDist = 3.2;
  private pendingLootId: string | null = null;

  private isRightGroundHeld = false;
  private lastHoldPickAt = 0;
  private lastHoverPickAt = 0;
  private activeWorldCursor: IsoWorldCursorKind = 'default';
  private inputSeq = 0;
  private lastInputSentAt = 0;
  private lastSentMoving = false;
  private lastSentMoveDx = 0;
  private lastSentMoveDz = 0;
  private wasMovingLocal = false;
  private stoppedMovingAt = 0;
  private activeStopReconcile = false;
  private lastHudSyncAt = 0;
  private lastHudFingerprint = '';
  private lastMinimapDotsAt = 0;
  private cachedMinimapDots: MinimapEntityDot[] = [];
  private cachedMinimapDotsKey = '';
  private cachedMinimapEntitySig = '';
  private fpsCap = 120;
  private fpsWindowStartMs = 0;
  private fpsFrameCount = 0;
  private measuredFps = 0;
  private activeCastBar: CastBarHudState | null = null;
  private serverActiveCast: ActiveCastDTO | null = null;
  private lastQuestView: QuestIndicatorSelfView | null = null;
  private lastSyncedState: ZoneStateLike | null = null;
  private pendingPortalBurst = false;

  private disposed = false;
  private cleanupListeners: (() => void) | null = null;

  constructor(
    private readonly hostEl: HTMLElement,
    opts: {
      mapId: MapId;
      localSessionId: string;
      initialX: number;
      initialZ: number;
      initialSelfMeta: WorldSelfMeta;
      callbacks: WorldCallbacks;
      initialFpsCap?: number;
      onBackendReady?: (backend: 'pixi-iso-2d') => void;
    },
  ) {
    this.mapId = opts.mapId;
    this.localSessionId = opts.localSessionId;
    this.callbacks = opts.callbacks;
    this.fpsCap = opts.initialFpsCap ?? 120;
    this.serverTargetX = opts.initialX;
    this.serverTargetZ = opts.initialZ;
    this.camWorldX = opts.initialX;
    this.camWorldZ = opts.initialZ;
    this.setSelfMeta(opts.initialSelfMeta);
    void this.boot(opts.onBackendReady);
  }

  updateCallbacks(callbacks: WorldCallbacks): void {
    this.callbacks = callbacks;
  }

  setFpsCap(fpsCap: number): void {
    this.fpsCap = Math.max(0, Math.round(fpsCap));
    if (this.app) {
      this.app.ticker.maxFPS = this.fpsCap;
    }
  }

  private async boot(onBackendReady?: (backend: 'pixi-iso-2d') => void): Promise<void> {
    const app = new Application();
    await app.init({
      resizeTo: this.hostEl,
      backgroundColor: 0x84b06b,
      antialias: (window.devicePixelRatio || 1) < 1.5,
      powerPreference: 'high-performance',
      roundPixels: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      autoDensity: true,
    });
    if (this.disposed) {
      app.destroy(true, { children: true });
      return;
    }

    this.app = app;
    app.ticker.maxFPS = this.fpsCap;
    app.renderer.events.cursorStyles.default = 'inherit';
    app.renderer.events.cursorStyles.pointer = 'inherit';
    app.canvas.style.display = 'block';
    app.canvas.style.width = '100%';
    app.canvas.style.height = '100%';
    app.canvas.style.cursor = 'inherit';
    this.hostEl.dataset.worldCursor = 'default';
    this.hostEl.appendChild(app.canvas);

    const registry = new IsoSpriteRegistry();
    this.registry = registry;
    await registry.init(app.renderer);
    if (this.disposed) return;

    const mapRenderer = new IsoMapRenderer(registry, this.mapId);
    const entityLayer = new IsoEntityLayer(mapRenderer.worldSortableLayer, registry);
    const vfxLayer = new IsoVfxLayer(
      mapRenderer.vfxLayer,
      registry,
      mapRenderer.groundVfxLayer,
    );
    entityLayer.onMonsterDespawnPuff = (x, z, scale, isBoss) => {
      vfxLayer.spawnMonsterDespawnPuff(x, z, scale, isBoss);
    };
    entityLayer.onMonsterRespawn = (x, z, scale, isBoss) => {
      vfxLayer.spawnMonsterRespawnEffect(x, z, scale, isBoss);
    };
    entityLayer.onPlayerQinggongActivate = (x, z, faction) => {
      vfxLayer.spawnQinggongBurst(x, z, faction);
    };
    entityLayer.onPlayerQinggongTrail = (params) => {
      vfxLayer.spawnQinggongStepTrail(params);
    };
    entityLayer.onPlayerActionAfterimage = (params) => {
      vfxLayer.spawnActionAfterimage(params);
    };

    this.mapRenderer = mapRenderer;
    this.entityLayer = entityLayer;
    this.vfxLayer = vfxLayer;

    app.stage.addChild(mapRenderer.worldContainer);

    const mapData = await mapRenderer.loadAndRender(this.mapId);
    if (this.disposed) return;
    this.navGrid = new IsoNavGrid(mapData);
    entityLayer.setBridges(
      mapData.decals
        .filter((d) => d.kind === 'bridge')
        .map((d) => ({ x: d.x, z: d.z, w: d.w, d: d.d })),
    );
    entityLayer.setHills(
      mapData.decals
        .filter((d) => d.kind === 'hill_mound')
        .map((d) => ({ x: d.x, z: d.z, w: d.w, d: d.d })),
    );
    entityLayer.buildNpcs(this.mapId);
    entityLayer.updateNpcQuestIndicators(this.lastQuestView);
    entityLayer.setLocalReturnCastActive(this.serverActiveCast?.kind === 'recall');
    this.updateBackgroundForMap(mapData.theme.skyHex);

    this.attachInputListeners(app.canvas);
    if (this.lastSyncedState) {
      this.syncZoneState(this.lastSyncedState);
    }
    app.ticker.add((ticker) => this.tick(ticker.deltaMS / 1000));
    onBackendReady?.('pixi-iso-2d');
  }

  private updateBackgroundForMap(skyHex: string): void {
    if (!this.app) return;
    try {
      this.app.renderer.background.color = skyHex;
    } catch {
      // ignore invalid color strings
    }
  }

  private applyWorldCursor(kind: IsoWorldCursorKind): void {
    if (kind === this.activeWorldCursor) return;
    this.activeWorldCursor = kind;
    this.hostEl.dataset.worldCursor = kind;
  }

  private attachInputListeners(canvas: HTMLCanvasElement): void {
    this.activeWorldCursor = 'default';
    this.hostEl.dataset.worldCursor = 'default';
    const screenToStageAndWorld = (
      clientX: number,
      clientY: number,
    ): { sx: number; sy: number; world: IsoWorldPoint } => {
      const rect = canvas.getBoundingClientRect();
      const viewW = this.app?.screen.width || rect.width || 1;
      const viewH = this.app?.screen.height || rect.height || 1;
      const px = ((clientX - rect.left) / Math.max(1, rect.width)) * viewW;
      const py = ((clientY - rect.top) / Math.max(1, rect.height)) * viewH;
      const stage = this.mapRenderer?.worldContainer;
      if (!stage) {
        return { sx: 0, sy: 0, world: { x: this.camWorldX, z: this.camWorldZ } };
      }
      const sx = (px - stage.position.x) / stage.scale.x;
      const sy = (py - stage.position.y) / stage.scale.y;
      return { sx, sy, world: isoScreenToWorld(sx, sy) };
    };

    const routeToPoint = (wx: number, wz: number, onArrive?: () => void) => {
      if (this.isDead || this.isStalling) return;
      const local = this.entityLayer?.players.get(this.localSessionId);
      const startX = local?.x ?? this.camWorldX;
      const startZ = local?.z ?? this.camWorldZ;
      const clamped = clampToMap(this.mapId, wx, wz, 2);
      this.pursueRequest = null;
      this.autoAttackTarget = null;
      this.pendingLootId = null;
      this.onArriveAction = onArrive ?? null;
      if (this.navGrid) {
        const path = this.navGrid.findPath(startX, startZ, clamped.x, clamped.z);
        this.waypoints = path.length > 0 ? path : [clamped];
      } else {
        this.waypoints = [clamped];
      }
      this.lastHudSyncAt = 0;
      this.mapRenderer?.spawnClickRipple(clamped.x, clamped.z);
    };

    const isConceptOverlayEnabled =
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('overlay') === 'concept';

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0 && e.button !== 2) return;
      if (e.button === 0 && e.altKey && isConceptOverlayEnabled) {
        e.preventDefault();
        const { world } = screenToStageAndWorld(e.clientX, e.clientY);
        const rx = Math.round(world.x * 10) / 10;
        const rz = Math.round(world.z * 10) / 10;
        const text = `${rx}, ${rz}`;
        console.info('[MapCalib]', { x: rx, z: rz });
        void navigator.clipboard?.writeText?.(text).catch(() => {});
        return;
      }
      if (e.button === 2) {
        e.preventDefault();
      }
      const { sx, sy, world } = screenToStageAndWorld(e.clientX, e.clientY);
      const waypoints = this.mapRenderer?.currentMapData.gameObjects.filter(
        (g) => g.kind === 'waypoint' || g.kind === 'portal',
      );
      const picked = this.entityLayer?.pickEntityAt(sx, sy, world.x, world.z, waypoints) ?? null;
      let isMonsterAlive = true;
      if (picked?.kind === 'monster') {
        const m = this.entityLayer?.monsters.get(picked.id);
        isMonsterAlive = Boolean(m && m.state !== 'dead' && m.hp > 0);
      }
      const action = resolveWorldMouseAction(e.button, picked, { isMonsterAlive });
      if (action.type === 'none') return;
      if (action.type === 'walk') {
        this.isRightGroundHeld = true;
        this.lastHoldPickAt = performance.now();
        routeToPoint(world.x, world.z);
        return;
      }
      this.executeWorldMouseAction(action);
    };

    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (this.isRightGroundHeld) {
        this.applyWorldCursor('default');
        if (now - this.lastHoldPickAt < 110) return;
        this.lastHoldPickAt = now;
        const { world } = screenToStageAndWorld(e.clientX, e.clientY);
        routeToPoint(world.x, world.z);
        return;
      }

      if (e.target !== canvas && e.target !== this.hostEl) {
        this.applyWorldCursor('default');
        return;
      }
      if (now - this.lastHoverPickAt < 32) return;
      this.lastHoverPickAt = now;

      const { sx, sy, world } = screenToStageAndWorld(e.clientX, e.clientY);
      const waypoints = this.mapRenderer?.currentMapData.gameObjects.filter(
        (g) => g.kind === 'waypoint' || g.kind === 'portal',
      );
      const picked = this.entityLayer?.pickEntityAt(sx, sy, world.x, world.z, waypoints) ?? null;
      if (!picked) {
        this.applyWorldCursor('default');
        return;
      }

      let isMonsterAlive = true;
      let isHostilePvpPlayer = false;
      if (picked.kind === 'monster') {
        const m = this.entityLayer?.monsters.get(picked.id);
        isMonsterAlive = Boolean(m && m.state !== 'dead' && m.hp > 0);
      } else if (picked.kind === 'player') {
        isHostilePvpPlayer = this.checkCanAttackPlayer(picked.id).allowed;
      }
      this.applyWorldCursor(
        resolveWorldCursorKind(picked, { isMonsterAlive, isHostilePvpPlayer }),
      );
    };

    const onPointerLeave = () => {
      this.applyWorldCursor('default');
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.button === 2) {
        this.isRightGroundHeld = false;
      }
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (this.tryOnMode) return;
      const step = -Math.sign(e.deltaY) * 0.12;
      this.targetZoom = Math.max(0.65, Math.min(1.8, this.targetZoom + step));
    };

    const onContextMenu = (e: MouseEvent) => e.preventDefault();

    const onKeyDown = (e: KeyboardEvent) => {
      const targetEl = e.target as HTMLElement | null;
      const tag = targetEl?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || targetEl?.isContentEditable) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.repeat) return;

      switch (e.code) {
        case 'F9': {
          if (isConceptOverlayEnabled && this.mapRenderer) {
            e.preventDefault();
            const mode = this.mapRenderer.cycleConceptOverlayMode();
            const labels = [
              '已关闭开发校准叠图（恢复正常高清画面）',
              '【开发校准模式 F9】已叠加 48% 设定母图 + 碰撞网格（仅用于坐标核对，再按 F9 切换/关闭）',
              '【开发校准模式 F9】已叠加 82% 设定母图（再按 F9 关闭）',
            ];
            const msg = labels[mode] ?? labels[0]!;
            this.callbacks.onClientNotice?.('info', msg);
            console.info(`[MapCalib] overlay mode ${mode}: ${msg}`);
          }
          break;
        }
        case 'Tab': {
          e.preventDefault();
          const local = this.entityLayer?.players.get(this.localSessionId);
          if (local && this.entityLayer) {
            const nextId = pickNextTabMonsterId(
              this.entityLayer.monsters.values(),
              local.x,
              local.z,
              this.selectedTarget?.kind === 'monster' ? this.selectedTarget.id : null,
            );
            if (nextId) {
              this.selectedTarget = resolveStickyTarget(this.selectedTarget, {
                type: 'select',
                target: { kind: 'monster', id: nextId },
              });
            }
          }
          break;
        }
        case 'Escape':
          this.selectedTarget = resolveStickyTarget(this.selectedTarget, { type: 'clear' });
          this.pursueRequest = null;
          this.autoAttackTarget = null;
          this.pendingLootId = null;
          break;
        case 'Digit1':
          this.triggerHotbarSlot(0);
          break;
        case 'Digit2':
          this.triggerHotbarSlot(1);
          break;
        case 'Digit3':
          this.triggerHotbarSlot(2);
          break;
        case 'Digit4':
          this.triggerHotbarSlot(3);
          break;
        case 'Digit5':
          this.triggerHotbarSlot(4);
          break;
        case 'KeyR': {
          const burstId = getBurstSkillForSect(this.localSect);
          if (burstId) this.triggerSkillHotkey(burstId);
          break;
        }
        case 'KeyQ':
          this.callbacks.onToggleQinggong?.();
          break;
        case 'KeyE':
        case 'Space': {
          if (e.code === 'Space') e.preventDefault();
          const local = this.entityLayer?.players.get(this.localSessionId);
          if (local) {
            const lootId = this.findNearestLootId(local);
            this.callbacks.onPickupLoot?.(lootId ?? '');
          }
          break;
        }
        case 'KeyF':
          if (this.selectedTarget?.kind === 'npc') {
            this.interactWithNpc(this.selectedTarget.id);
          } else {
            const basicId = SKILL_ORDER_BY_SECT[this.localSect]?.[0];
            if (basicId) this.triggerSkillHotkey(basicId);
          }
          break;
        case 'KeyZ':
          this.callbacks.onToggleMeditate?.();
          this.activeCastBar = {
            label: '盘膝调息',
            startedAt: Date.now(),
            endsAt: Date.now() + 900,
          };
          break;
        case 'KeyN':
          this.callbacks.onToggleDance?.();
          break;
        case 'KeyX':
          this.waypoints = [];
          this.lastHudSyncAt = 0;
          this.pursueRequest = null;
          this.autoAttackTarget = null;
          this.pendingLootId = null;
          this.onArriveAction = null;
          this.callbacks.onCastRecall?.();
          break;
        case 'KeyC':
          this.callbacks.onQuickUseItem?.(this.localHotbar?.mpPotionId ?? 'mp_potion_small');
          break;
        case 'KeyV':
          this.callbacks.onQuickUseItem?.(this.localHotbar?.hpPotionId ?? 'hp_potion_small');
          break;
        case 'KeyB':
          this.callbacks.onHotkeyPanel?.('inventory');
          break;
        case 'KeyJ':
          this.callbacks.onHotkeyPanel?.('skills');
          break;
        case 'KeyK':
          this.callbacks.onHotkeyPanel?.('qigong');
          break;
        case 'KeyP':
          this.callbacks.onHotkeyPanel?.('paragon');
          break;
        case 'KeyL':
          this.callbacks.onHotkeyPanel?.('quests');
          break;
        case 'KeyT':
          this.callbacks.onHotkeyPanel?.('party');
          break;
        case 'KeyM':
          this.callbacks.onHotkeyPanel?.('map');
          break;
        default:
          break;
      }
    };

    const onBlur = () => {
      this.isRightGroundHeld = false;
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointerleave', onPointerLeave);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('blur', onBlur);

    this.cleanupListeners = () => {
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('blur', onBlur);
    };
  }

  private triggerHotbarSlot(index: number): void {
    const skillId = this.localHotbar?.skills[index];
    if (skillId) {
      this.triggerSkillHotkey(skillId);
    }
  }

  private interactWithNpc(npcId: string): void {
    const npc = this.entityLayer?.npcs.get(npcId);
    const local = this.entityLayer?.players.get(this.localSessionId);
    if (!npc || !local) return;
    if (Math.hypot(npc.x - local.x, npc.z - local.z) <= 5.2) {
      this.callbacks.onNpcInteract?.(npcId);
      return;
    }
    this.pursueRequest = null;
    this.autoAttackTarget = null;
    this.pendingLootId = null;
    this.onArriveStopDist = 3.2;
    this.onArriveAction = () => this.callbacks.onNpcInteract?.(npcId);
    if (this.navGrid) {
      const path = this.navGrid.findPath(local.x, local.z, npc.x, npc.z);
      this.waypoints = path.length > 0 ? path : [{ x: npc.x, z: npc.z }];
    } else {
      this.waypoints = [{ x: npc.x, z: npc.z }];
    }
    this.lastHudSyncAt = 0;
  }

  private pickupLootWithWalk(lootId: string): void {
    if (this.isDead || this.isStalling) return;
    const loot = this.entityLayer?.loots.get(lootId);
    const local = this.entityLayer?.players.get(this.localSessionId);
    if (!loot || !local) return;
    if (!shouldWalkToLoot(local.x, local.z, loot.x, loot.z)) {
      this.callbacks.onPickupLoot?.(lootId);
      return;
    }
    this.pursueRequest = null;
    this.autoAttackTarget = null;
    this.pendingLootId = lootId;
    this.onArriveStopDist = LOOT_ARRIVE_STOP_DIST;
    this.onArriveAction = () => {
      if (this.entityLayer?.loots.has(lootId)) {
        this.callbacks.onPickupLoot?.(lootId);
      }
    };
    if (this.navGrid) {
      const path = this.navGrid.findPath(local.x, local.z, loot.x, loot.z);
      this.waypoints = path.length > 0 ? path : [{ x: loot.x, z: loot.z }];
    } else {
      this.waypoints = [{ x: loot.x, z: loot.z }];
    }
    this.lastHudSyncAt = 0;
    this.mapRenderer?.spawnClickRipple(loot.x, loot.z);
  }

  private interactWithWaypoint(waypointId: string): void {
    const wp = this.mapRenderer?.currentMapData.gameObjects.find((g) => g.id === waypointId);
    const local = this.entityLayer?.players.get(this.localSessionId);
    if (!wp || !local) return;
    if (Math.hypot(wp.x - local.x, wp.z - local.z) <= 5.2) {
      this.callbacks.onWaypointInteract?.(waypointId);
      return;
    }
    this.pursueRequest = null;
    this.autoAttackTarget = null;
    this.pendingLootId = null;
    this.onArriveStopDist = 3.8;
    this.onArriveAction = () => this.callbacks.onWaypointInteract?.(waypointId);
    if (this.navGrid) {
      const path = this.navGrid.findPath(local.x, local.z, wp.x, wp.z);
      this.waypoints = path.length > 0 ? path : [{ x: wp.x, z: wp.z }];
    } else {
      this.waypoints = [{ x: wp.x, z: wp.z }];
    }
    this.lastHudSyncAt = 0;
    this.mapRenderer?.spawnClickRipple(wp.x, wp.z, 0x38bdf8);
  }

  private executeWorldMouseAction(action: Exclude<WorldMouseAction, { type: 'none' | 'walk' }>): void {
    switch (action.type) {
      case 'select':
        this.selectedTarget = resolveStickyTarget(this.selectedTarget, {
          type: 'select',
          target: action.target,
        });
        this.lastHudSyncAt = 0;
        return;
      case 'interact_loot':
        this.pickupLootWithWalk(action.id);
        return;
      case 'interact_waypoint':
        this.interactWithWaypoint(action.id);
        return;
      case 'interact_stall':
        this.callbacks.onStallInspect?.(action.id);
        return;
      case 'interact_npc':
        this.selectedTarget = resolveStickyTarget(this.selectedTarget, {
          type: 'select',
          target: { kind: 'npc', id: action.id },
        });
        this.interactWithNpc(action.id);
        return;
      case 'attack_monster': {
        const m = this.entityLayer?.monsters.get(action.id);
        if (!m || m.state === 'dead' || m.hp <= 0) return;
        this.selectedTarget = resolveStickyTarget(this.selectedTarget, {
          type: 'select',
          target: { kind: 'monster', id: action.id },
        });
        const switchedTarget = this.autoAttackTarget?.targetId !== action.id;
        this.waypoints = [];
        this.lastHudSyncAt = 0;
        this.pendingLootId = null;
        this.onArriveAction = null;
        this.autoAttackTarget = { targetType: 'monster', targetId: action.id };
        this.pursueRequest = null;
        if (switchedTarget) {
          this.lastAutoBasicAttackAt = 0;
        }
        return;
      }
      case 'attack_player': {
        this.selectedTarget = resolveStickyTarget(this.selectedTarget, {
          type: 'select',
          target: { kind: 'player', id: action.id },
        });
        this.lastHudSyncAt = 0;
        const pkCheck = this.checkCanAttackPlayer(action.id);
        if (!pkCheck.allowed) {
          this.callbacks.onClientNotice?.('error', pkCheck.reason);
          return;
        }
        this.waypoints = [];
        this.pendingLootId = null;
        this.onArriveAction = null;
        this.autoAttackTarget = null;
        const basicId = SKILL_ORDER_BY_SECT[this.localSect]?.[0];
        if (basicId) {
          const sk = ALL_SKILLS[basicId];
          this.pursueRequest = {
            targetType: 'player',
            targetId: action.id,
            skillId: basicId,
            range: sk?.range ?? 3.2,
          };
        }
        return;
      }
    }
  }

  clearSelectedTarget(): void {
    if (!this.selectedTarget) return;
    this.selectedTarget = resolveStickyTarget(this.selectedTarget, { type: 'clear' });
    this.lastHudSyncAt = 0;
  }

  selectPlayerTarget(characterId: string): boolean {
    const p = this.findPlayerByAnyId(characterId);
    if (!p || p.isLocal) return false;
    this.selectedTarget = resolveStickyTarget(this.selectedTarget, {
      type: 'select',
      target: { kind: 'player', id: p.charId || p.sessionId },
    });
    this.lastHudSyncAt = 0;
    return true;
  }

  setSelfMeta(meta: WorldSelfMeta): void {
    if (meta.sect) this.localSect = meta.sect;
    if (meta.hotbar) this.localHotbar = meta.hotbar;
    if (meta.level !== undefined) this.localLevel = meta.level;
    if (meta.jobTier !== undefined) this.localJobTier = meta.jobTier;
    if (meta.pkMode !== undefined) {
      this.localPkMode = meta.pkMode;
      this.hasSelfPkMeta = true;
    }
    if (meta.partyId !== undefined) {
      this.localPartyId = meta.partyId;
      this.hasSelfPartyMeta = true;
    }
    if (meta.mp !== undefined) this.localMp = meta.mp;
    if (meta.qigong !== undefined) this.localQigong = meta.qigong;
    if (meta.isRageActive !== undefined) this.localIsRageActive = meta.isRageActive;
    if (meta.cooldowns !== undefined) {
      this.localCooldowns = meta.cooldowns;
      const nowDate = Date.now();
      for (const [id, pending] of this.pendingSkillCooldowns) {
        if ((meta.cooldowns[id] ?? 0) >= pending.sentAt || nowDate >= pending.until) {
          this.pendingSkillCooldowns.delete(id);
        }
      }
    }
    const wasAuto = this.isAutoHunt;
    this.moveSpeed = meta.moveSpeed;
    this.isAutoHunt = meta.isAutoHunt;
    this.isDead = meta.isDead;
    this.isStalling = Boolean(meta.isStalling);
    if ((!wasAuto && meta.isAutoHunt) || meta.isDead || this.isStalling) {
      this.autoAttackTarget = null;
      this.waypoints = [];
      this.lastHudSyncAt = 0;
      this.pendingLootId = null;
      this.onArriveAction = null;
      this.pursueRequest = null;
      this.autoHuntMovingUntil = 0;
    } else if (!meta.isAutoHunt) {
      this.autoHuntMovingUntil = 0;
    }
    if (meta.isAutoHunt && meta.autoTargetMonsterId !== undefined) {
      this.selectedTarget = resolveAutoHuntSelectedTarget(
        this.selectedTarget,
        true,
        meta.autoTargetMonsterId,
      );
    }

    if (
      meta.quests !== undefined ||
      meta.inventory !== undefined ||
      meta.level !== undefined ||
      meta.jobTier !== undefined ||
      meta.faction !== undefined
    ) {
      this.lastQuestView = {
        level: meta.level ?? this.lastQuestView?.level ?? 1,
        jobTier: meta.jobTier ?? this.lastQuestView?.jobTier ?? 0,
        faction: meta.faction ?? this.lastQuestView?.faction ?? 'none',
        quests: meta.quests ?? this.lastQuestView?.quests ?? [],
        inventory: meta.inventory ?? this.lastQuestView?.inventory ?? [],
      };
      this.entityLayer?.updateNpcQuestIndicators(this.lastQuestView);
    }

    if (meta.activeCast !== undefined) {
      const prevCast = this.serverActiveCast;
      const nextCast = meta.activeCast ?? null;
      this.serverActiveCast = nextCast;
      this.entityLayer?.setLocalReturnCastActive(nextCast?.kind === 'recall');
      if (nextCast?.kind === 'recall' && prevCast?.kind !== 'recall') {
        this.waypoints = [];
        this.lastHudSyncAt = 0;
        this.pursueRequest = null;
        this.autoAttackTarget = null;
        this.pendingLootId = null;
        this.onArriveAction = null;
      }
      if (
        prevCast?.kind === 'recall' &&
        !nextCast &&
        Date.now() >= prevCast.endsAt - 600
      ) {
        this.pendingPortalBurst = true;
        const local = this.entityLayer?.players.get(this.localSessionId);
        if (local) {
          this.vfxLayer?.spawnReturnPortalBurst(local.x, local.z);
        }
      }
    }
  }

  syncZoneState(state: ZoneStateLike): void {
    if (!state?.players) return;
    this.lastSyncedState = state;
    if (!this.entityLayer) return;
    this.entityLayer.syncState(state, this.localSessionId);

    const serverSelf = state.players.get(this.localSessionId);
    const localVis = this.entityLayer.players.get(this.localSessionId);
    if (serverSelf && localVis) {
      if (
        serverSelf.sect === 'blade' ||
        serverSelf.sect === 'sword' ||
        serverSelf.sect === 'spear' ||
        serverSelf.sect === 'medic' ||
        serverSelf.sect === 'bow' ||
        serverSelf.sect === 'twinblade'
      ) {
        this.localSect = serverSelf.sect;
      }
      const serverStep = this.hasServerPos
        ? Math.hypot(serverSelf.x - this.serverTargetX, serverSelf.z - this.serverTargetZ)
        : 0;
      if (this.isAutoHunt && serverStep > 0.04) {
        this.autoHuntMovingUntil = performance.now() + 260;
      }
      this.serverTargetX = serverSelf.x;
      this.serverTargetZ = serverSelf.z;
      this.serverTargetYaw = serverSelf.yaw;

      if (!this.hasServerPos) {
        this.hasServerPos = true;
        localVis.x = serverSelf.x;
        localVis.z = serverSelf.z;
        localVis.yaw = serverSelf.yaw;
        this.camWorldX = serverSelf.x;
        this.camWorldZ = serverSelf.z;
      } else if (Math.hypot(serverSelf.x - localVis.x, serverSelf.z - localVis.z) > 10) {
        localVis.x = serverSelf.x;
        localVis.z = serverSelf.z;
        this.camWorldX = serverSelf.x;
        this.camWorldZ = serverSelf.z;
        this.activeStopReconcile = false;
        if (this.pendingPortalBurst) {
          this.pendingPortalBurst = false;
          this.vfxLayer?.spawnReturnPortalBurst(serverSelf.x, serverSelf.z);
        }
      }
    }
  }

  handleCombatEvents(events: CombatEvent[]): void {
    if (!this.entityLayer || !this.vfxLayer) return;
    for (const ev of events) {
      if (ev.kind === 'skill') {
        const player = this.findPlayerByAnyId(ev.sourceId);
        if (player) {
          const targetMonster = ev.targetId ? this.entityLayer.monsters.get(ev.targetId) : undefined;
          if (
            this.isAutoHunt &&
            player.sessionId === this.localSessionId &&
            targetMonster &&
            targetMonster.state !== 'dead' &&
            targetMonster.hp > 0
          ) {
            this.selectedTarget = { kind: 'monster', id: targetMonster.id };
          }
          const targetPlayer =
            !targetMonster && ev.targetId ? this.findPlayerByAnyId(ev.targetId) : undefined;
          const targetX = targetMonster?.x ?? targetPlayer?.x;
          const targetZ = targetMonster?.z ?? targetPlayer?.z;

          if (ev.skillId === 'blade_duanshan_zhongpi') {
            this.entityLayer.triggerPlayerLeapSlam(
              player.sessionId,
              34,
              580,
              false,
              targetX,
              targetZ,
            );
            if (targetMonster) {
              this.entityLayer.triggerMonsterHeavyHit(targetMonster.id, 260);
            }
          } else if (ev.skillId === 'blade_duanxue_liedizhan') {
            this.entityLayer.triggerPlayerLeapSlam(player.sessionId, 66, 860, true);
            const hitR = (ev.radius ?? 7.5) + 0.5;
            for (const m of this.entityLayer.monsters.values()) {
              if (m.state === 'dead') continue;
              if (Math.hypot(m.x - player.x, m.z - player.z) <= hitR) {
                this.entityLayer.triggerMonsterHeavyHit(m.id, 360);
              }
            }
          } else if (ev.skillId === 'blade_jifeng_sanlianzhan') {
            this.entityLayer.triggerPlayerSlash(player.sessionId, 580);
            if (targetMonster) {
              this.entityLayer.triggerMonsterHeavyHit(targetMonster.id, 260);
            }
          } else if (ev.skillId === 'blade_jingxue_tucizhan') {
            this.entityLayer.triggerPlayerHeavyStrike(player.sessionId, targetX, targetZ, 540);
            if (ev.originX !== undefined && ev.originZ !== undefined) {
              this.entityLayer.triggerPlayerDashAfterimages(
                player.sessionId,
                ev.originX,
                ev.originZ,
              );
            }
            if (targetMonster) {
              this.entityLayer.triggerMonsterHeavyHit(targetMonster.id, 300);
            }
          } else if (ev.skillId === 'blade_zhenyue_zhanhou') {
            this.entityLayer.triggerPlayerRoar(player.sessionId, 580);
            const hitR = (ev.radius ?? 6.0) + 0.5;
            for (const m of this.entityLayer.monsters.values()) {
              if (m.state === 'dead') continue;
              if (Math.hypot(m.x - player.x, m.z - player.z) <= hitR) {
                this.entityLayer.triggerMonsterHeavyHit(m.id, 280);
              }
            }
          } else if (ev.skillId === 'blade_moxue_xuanfengzhan') {
            this.entityLayer.triggerPlayerWhirlwind(player.sessionId, 760);
            const hitR = (ev.radius ?? 5.5) + 0.5;
            for (const m of this.entityLayer.monsters.values()) {
              if (m.state === 'dead') continue;
              if (Math.hypot(m.x - player.x, m.z - player.z) <= hitR) {
                this.entityLayer.triggerMonsterHeavyHit(m.id, 280);
              }
            }
          } else if (ev.skillId === 'blade_moyan_feixue') {
            this.entityLayer.triggerPlayerRoar(player.sessionId, 640);
          } else {
            this.entityLayer.triggerPlayerSlash(player.sessionId, 500);
          }

          this.vfxLayer.handleCombatEvent(ev, {
            x: player.x,
            z: player.z,
            yaw: player.yaw,
            faction: player.faction,
            targetX: ev.skillId === 'blade_duanxue_liedizhan' ? undefined : targetX,
            targetZ: ev.skillId === 'blade_duanxue_liedizhan' ? undefined : targetZ,
          });
        } else {
          const m = this.entityLayer.monsters.get(ev.sourceId);
          if (m) {
            this.entityLayer.triggerMonsterLunge(m.id);
            this.vfxLayer.handleCombatEvent(ev, { x: m.x, z: m.z });
          }
        }
      } else if (ev.kind === 'damage' && ev.targetId) {
        const m = this.entityLayer.monsters.get(ev.targetId);
        if (m) {
          this.entityLayer.triggerMonsterHitFlash(m.id);
          this.vfxLayer.handleCombatEvent(ev, { x: m.x, z: m.z });
        } else {
          const attackMonsterId = resolveMonsterAttackSourceId(ev, (id) =>
            this.entityLayer!.monsters.has(id),
          );
          if (attackMonsterId) {
            this.entityLayer.triggerMonsterLunge(attackMonsterId);
          }
          const p = this.findPlayerByAnyId(ev.targetId);
          if (p) {
            this.vfxLayer.handleCombatEvent(ev, { x: p.x, z: p.z });
          }
        }
      } else if (ev.kind === 'heal' || ev.kind === 'levelup') {
        const targetId = ev.targetId ?? ev.sourceId;
        const p = targetId ? this.findPlayerByAnyId(targetId) : null;
        if (p) {
          this.vfxLayer.handleCombatEvent(ev, { x: p.x, z: p.z });
        }
      }
    }
  }

  private findPlayerByAnyId(id: string): IsoPlayerEntity | null {
    if (!this.entityLayer) return null;
    const bySession = this.entityLayer.players.get(id);
    if (bySession) return bySession;
    for (const p of this.entityLayer.players.values()) {
      if (p.charId === id) return p;
    }
    return null;
  }

  private checkCanAttackPlayer(
    targetId: string,
  ): { allowed: true; target: IsoPlayerEntity } | { allowed: false; reason: string } {
    const local = this.entityLayer?.players.get(this.localSessionId);
    const target = this.findPlayerByAnyId(targetId);
    if (!local || !target || target.isDead) {
      return { allowed: false, reason: '目标侠客不在附近或已重伤' };
    }
    const res = canPlayerAttackPlayer({
      mapId: this.mapId,
      attacker: {
        id: local.charId || local.sessionId,
        x: local.x,
        z: local.z,
        faction: local.faction,
        pkMode: this.hasSelfPkMeta ? this.localPkMode : local.pkMode,
        partyId: this.hasSelfPartyMeta ? this.localPartyId : local.partyId || null,
      },
      target: {
        id: target.charId || target.sessionId,
        x: target.x,
        z: target.z,
        faction: target.faction,
        pkMode: target.pkMode,
        partyId: target.partyId || null,
      },
    });
    if (!res.allowed) {
      return { allowed: false, reason: res.reason ?? '当前无法攻击该侠客' };
    }
    return { allowed: true, target };
  }

  rebuildMap(mapId: MapId, localSessionId: string, x: number, z: number): void {
    this.mapId = mapId;
    if (localSessionId) this.localSessionId = localSessionId;
    this.serverTargetX = x;
    this.serverTargetZ = z;
    this.camWorldX = x;
    this.camWorldZ = z;
    this.hasServerPos = false;
    this.selectedTarget = null;
    this.pursueRequest = null;
    this.autoAttackTarget = null;
    this.pendingSkillCooldowns.clear();
    this.waypoints = [];
    this.lastHudSyncAt = 0;
    this.lastMinimapDotsAt = 0;
    this.cachedMinimapDots = [];
    this.cachedMinimapDotsKey = '';
    this.cachedMinimapEntitySig = '';
    this.pendingLootId = null;
    this.onArriveAction = null;

    void this.mapRenderer?.loadAndRender(mapId).then((data) => {
      if (this.disposed) return;
      this.navGrid = new IsoNavGrid(data);
      this.entityLayer?.setBridges(
        data.decals
          .filter((d) => d.kind === 'bridge')
          .map((d) => ({ x: d.x, z: d.z, w: d.w, d: d.d })),
      );
      this.entityLayer?.setHills(
        data.decals
          .filter((d) => d.kind === 'hill_mound')
          .map((d) => ({ x: d.x, z: d.z, w: d.w, d: d.d })),
      );
      this.entityLayer?.buildNpcs(mapId);
      this.entityLayer?.updateNpcQuestIndicators(this.lastQuestView);
      this.updateBackgroundForMap(data.theme.skyHex);
      if (this.pendingPortalBurst) {
        this.pendingPortalBurst = false;
        this.vfxLayer?.spawnReturnPortalBurst(x, z);
      }
    });
  }

  setLocalSessionId(localSessionId: string): void {
    if (localSessionId) {
      this.localSessionId = localSessionId;
    }
  }

  setTryOnCameraMode(enabled: boolean): void {
    const next = resolveTryOnCameraTransition(
      {
        tryOnMode: this.tryOnMode,
        targetZoom: this.targetZoom,
        zoomBeforeTryOn: this.zoomBeforeTryOn,
      },
      enabled,
    );
    this.tryOnMode = next.tryOnMode;
    this.targetZoom = next.targetZoom;
    this.zoomBeforeTryOn = next.zoomBeforeTryOn;
  }

  triggerSkillHotkey(skillId: AnySkillId): void {
    const skill = ALL_SKILLS[skillId];
    if (!skill) return;
    if (skill.isToggle) {
      this.callbacks.onToggleQinggong?.();
      return;
    }
    if (skill.isBurst) {
      this.callbacks.onActivateRage?.();
      this.activeCastBar = {
        label: skill.name,
        startedAt: Date.now(),
        endsAt: Date.now() + 450,
      };
      return;
    }

    if (isSelfCenteredAoeSkill(skillId)) {
      const aoeR = (skill.aoeRadius || 6) + 1.0;
      const local = this.entityLayer?.players.get(this.localSessionId);
      let targetType: 'monster' | 'player' = 'monster';
      let targetId = '';
      if (this.selectedTarget?.kind === 'player' && local && this.entityLayer) {
        const check = this.checkCanAttackPlayer(this.selectedTarget.id);
        if (check.allowed && Math.hypot(check.target.x - local.x, check.target.z - local.z) <= aoeR) {
          targetType = 'player';
          targetId = check.target.charId;
        }
      } else if (this.selectedTarget?.kind === 'monster' && local && this.entityLayer) {
        const m = this.entityLayer.monsters.get(this.selectedTarget.id);
        if (
          m &&
          m.state !== 'dead' &&
          m.hp > 0 &&
          Math.hypot(m.x - local.x, m.z - local.z) <= aoeR
        ) {
          targetType = 'monster';
          targetId = m.id;
        }
      }
      this.waypoints = [];
      this.lastHudSyncAt = 0;
      this.pursueRequest = null;
      this.pendingLootId = null;
      this.onArriveAction = null;
      const nowDate = Date.now();
      this.recordLocalSkillCast(skillId, nowDate);
      this.callbacks.onAttackRequest?.({
        targetType,
        targetId,
        skillId,
      });
      this.activeCastBar = {
        label: skill.name,
        startedAt: nowDate,
        endsAt: nowDate + 420,
      };
      return;
    }

    let targetType: 'monster' | 'player' = 'monster';
    let targetId = '';
    if (this.selectedTarget?.kind === 'monster' && this.entityLayer) {
      const m = this.entityLayer.monsters.get(this.selectedTarget.id);
      if (m && m.state !== 'dead' && m.hp > 0) {
        targetType = 'monster';
        targetId = m.id;
      }
    } else if (this.selectedTarget?.kind === 'player') {
      const check = this.checkCanAttackPlayer(this.selectedTarget.id);
      if (!check.allowed) {
        this.callbacks.onClientNotice?.('error', check.reason);
        return;
      }
      targetType = 'player';
      targetId = this.selectedTarget.id;
    }

    if (!targetId && this.entityLayer) {
      const local = this.entityLayer.players.get(this.localSessionId);
      if (local) {
        const nearestId = pickNextTabMonsterId(
          this.entityLayer.monsters.values(),
          local.x,
          local.z,
          null,
        );
        if (nearestId) {
          this.selectedTarget = { kind: 'monster', id: nearestId };
          targetType = 'monster';
          targetId = nearestId;
        }
      }
    }

    if (!targetId) return;
    this.waypoints = [];
    this.lastHudSyncAt = 0;
    this.pendingLootId = null;
    this.onArriveAction = null;
    this.pursueRequest = {
      targetType,
      targetId,
      skillId,
      range: skill.range,
    };
  }

  moveToWorld(x: number, z: number): void {
    if (this.isDead || this.isStalling) return;
    const local = this.entityLayer?.players.get(this.localSessionId);
    const startX = local?.x ?? this.camWorldX;
    const startZ = local?.z ?? this.camWorldZ;
    const clamped = clampToMap(this.mapId, x, z, 2);
    this.pursueRequest = null;
    this.autoAttackTarget = null;
    this.pendingLootId = null;
    this.onArriveAction = null;
    if (this.navGrid) {
      const path = this.navGrid.findPath(startX, startZ, clamped.x, clamped.z);
      this.waypoints = path.length > 0 ? path : [clamped];
    } else {
      this.waypoints = [clamped];
    }
    this.lastHudSyncAt = 0;
    this.mapRenderer?.spawnClickRipple(clamped.x, clamped.z);
  }

  private recordLocalSkillCast(skillId: AnySkillId, nowDate: number): void {
    const sk = ALL_SKILLS[skillId];
    const cdWindowMs = Math.max(600, Math.round((sk?.cooldownSec ?? 1.0) * 1000) + 60);
    this.pendingSkillCooldowns.set(skillId, {
      sentAt: nowDate,
      until: nowDate + cdWindowMs,
    });
    if (sk) {
      const mpCost = getClientEffectiveMpCost(
        this.localSect,
        sk,
        this.localQigong,
        this.localIsRageActive,
      );
      this.localMp = Math.max(0, this.localMp - mpCost);
    }
  }

  private selectNextAutoAttackSkill(nowDate: number): AnySkillId | null {
    const pendingCastUntil = new Map<AnySkillId, number>();
    for (const [id, pending] of this.pendingSkillCooldowns) {
      if (nowDate >= pending.until) {
        this.pendingSkillCooldowns.delete(id);
      } else {
        pendingCastUntil.set(id, pending.until);
      }
    }
    return pickAutoAttackSkillId(
      {
        sect: this.localSect,
        hotbar: this.localHotbar,
        level: this.localLevel,
        jobTier: this.localJobTier,
        mp: this.localMp,
        cooldowns: this.localCooldowns,
        pendingCastUntil,
        qigong: this.localQigong,
        isRageActive: this.localIsRageActive,
      },
      nowDate,
    );
  }

  private resolveWalkableStep(x: number, z: number, stepX: number, stepZ: number): IsoWorldPoint {
    const nx = x + stepX;
    const nz = z + stepZ;
    if (getMapStaticColliders(this.mapId).length > 0) {
      return resolveMapMovement(this.mapId, x, z, nx, nz);
    }
    const clamped = clampToMap(this.mapId, nx, nz, 2);
    if (!this.navGrid) return clamped;
    if (this.navGrid.isWalkable(clamped.x, clamped.z)) return clamped;
    const tryX = clampToMap(this.mapId, nx, z, 2);
    if (this.navGrid.isWalkable(tryX.x, tryX.z)) return tryX;
    const tryZ = clampToMap(this.mapId, x, nz, 2);
    if (this.navGrid.isWalkable(tryZ.x, tryZ.z)) return tryZ;
    return { x, z };
  }

  private findNearestLootId(local: IsoPlayerEntity): string | null {
    if (!this.entityLayer) return null;
    let bestId: string | null = null;
    let bestDist = 8.0;
    for (const l of this.entityLayer.loots.values()) {
      const d = Math.hypot(l.x - local.x, l.z - local.z);
      if (d <= bestDist) {
        bestDist = d;
        bestId = l.id;
      }
    }
    return bestId;
  }

  private buildHudSnapshot(
    local: IsoPlayerEntity,
    nowDate: number,
    nowPerf: number,
  ): { snapshot: EngineHudSnapshot; dotsKey: string } {
    const entitySig = this.entityLayer
      ? `${this.entityLayer.npcs.size}:${this.entityLayer.players.size}:${this.entityLayer.monsters.size}`
      : '0:0:0';
    let minimapDots = this.cachedMinimapDots;
    let dotsKey = this.cachedMinimapDotsKey;
    if (
      this.lastMinimapDotsAt === 0 ||
      nowPerf - this.lastMinimapDotsAt >= 350 ||
      entitySig !== this.cachedMinimapEntitySig
    ) {
      minimapDots = [];
      if (this.entityLayer) {
        for (const npc of this.entityLayer.npcs.values()) {
          minimapDots.push({ id: npc.id, kind: 'npc', name: npc.def.name, x: npc.x, z: npc.z });
        }
        for (const p of this.entityLayer.players.values()) {
          if (p.isLocal) continue;
          minimapDots.push({ id: p.charId, kind: 'player', name: p.name, x: p.x, z: p.z });
        }
        for (const m of this.entityLayer.monsters.values()) {
          if (m.state === 'dead' || m.hp <= 0) continue;
          minimapDots.push({
            id: m.id,
            kind: 'monster',
            name: m.name,
            x: m.x,
            z: m.z,
            isBoss: m.isBoss,
            isAggressive: m.isAggressive,
          });
        }
      }
      dotsKey = minimapDots
        .map((d) => `${d.id}:${Math.round(d.x)},${Math.round(d.z)}`)
        .join(';');
      this.cachedMinimapDots = minimapDots;
      this.cachedMinimapDotsKey = dotsKey;
      this.cachedMinimapEntitySig = entitySig;
      this.lastMinimapDotsAt = nowPerf;
    }

    let selectedTarget: SelectedTargetHud | null = null;
    if (this.entityLayer && this.selectedTarget?.kind === 'monster') {
      const m = this.entityLayer.monsters.get(this.selectedTarget.id);
      if (m && m.state !== 'dead' && m.hp > 0) {
        selectedTarget = {
          kind: 'monster',
          id: m.id,
          name: m.name,
          level: m.level,
          hp: m.hp,
          maxHp: m.maxHp,
          isBoss: m.isBoss,
          isAggressive: m.isAggressive,
        };
      }
    } else if (this.entityLayer && this.selectedTarget?.kind === 'player') {
      const p = this.findPlayerByAnyId(this.selectedTarget.id);
      if (p) {
        selectedTarget = {
          kind: 'player',
          id: p.charId || p.sessionId,
          name: p.name,
          level: p.level,
          hp: p.hp,
          maxHp: p.maxHp,
          faction: p.faction,
          sect: p.sect,
          jobTier: p.jobTier,
          partyId: p.partyId || undefined,
          pkMode: p.pkMode,
          stallTitle: p.stallTitle || undefined,
          activeTitle: p.activeTitle || undefined,
        };
      }
    } else if (this.entityLayer && this.selectedTarget?.kind === 'npc') {
      const npc = this.entityLayer.npcs.get(this.selectedTarget.id);
      if (npc) {
        selectedTarget = {
          kind: 'npc',
          id: npc.id,
          name: `${npc.def.name} (${npc.def.title})`,
          level: 1,
          hp: 100,
          maxHp: 100,
        };
      }
    }

    if (this.activeCastBar && nowDate >= this.activeCastBar.endsAt) {
      this.activeCastBar = null;
    }
    const nowEpoch = Date.now();
    const hudCastBar: CastBarHudState | null =
      this.serverActiveCast && nowEpoch < this.serverActiveCast.endsAt
        ? {
            label: this.serverActiveCast.label,
            startedAt: this.serverActiveCast.startedAt,
            endsAt: this.serverActiveCast.endsAt,
          }
        : this.activeCastBar;

    return {
      snapshot: {
        coords: { x: Number(local.x.toFixed(1)), z: Number(local.z.toFixed(1)) },
        yaw: Number(local.yaw.toFixed(3)),
        visiblePlayerCount: Math.max(1, this.entityLayer?.players.size ?? 1),
        selectedTarget,
        minimapDots,
        nearestLootId: this.findNearestLootId(local),
        castBar: hudCastBar,
        navPath:
          !this.isDead && !this.isStalling && this.waypoints.length > 0
            ? this.waypoints.map((w) => ({
                x: Number(w.x.toFixed(1)),
                z: Number(w.z.toFixed(1)),
              }))
            : [],
        fps: this.measuredFps,
      },
      dotsKey,
    };
  }

  private tick(rawDt: number): void {
    if (this.disposed || !this.app || !this.mapRenderer || !this.entityLayer || !this.vfxLayer) {
      return;
    }
    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    const nowPerf = performance.now();
    const nowDate = Date.now();
    const nowSec = nowPerf * 0.001;
    this.fpsFrameCount++;
    if (this.fpsWindowStartMs === 0) {
      this.fpsWindowStartMs = nowPerf;
    } else if (nowPerf - this.fpsWindowStartMs >= 500) {
      const elapsed = nowPerf - this.fpsWindowStartMs;
      this.measuredFps = Math.max(1, Math.round((this.fpsFrameCount * 1000) / elapsed));
      this.fpsFrameCount = 0;
      this.fpsWindowStartMs = nowPerf;
    }
    const local = this.entityLayer.players.get(this.localSessionId);
    let camSettled = true;

    if (local) {
      let moveDx = 0;
      let moveDz = 0;

      if (this.pursueRequest && !this.isDead && !this.isStalling) {
        const req = this.pursueRequest;
        let tx: number | null = null;
        let tz: number | null = null;
        if (req.targetType === 'monster') {
          const m = this.entityLayer.monsters.get(req.targetId);
          if (m && m.state !== 'dead' && m.hp > 0) {
            tx = m.x;
            tz = m.z;
          }
        } else {
          for (const p of this.entityLayer.players.values()) {
            if (p.charId === req.targetId) {
              tx = p.x;
              tz = p.z;
              break;
            }
          }
        }

        if (tx === null || tz === null) {
          this.pursueRequest = null;
        } else if (req.targetType === 'player' && !this.checkCanAttackPlayer(req.targetId).allowed) {
          const pkCheck = this.checkCanAttackPlayer(req.targetId);
          this.pursueRequest = null;
          if (!pkCheck.allowed) {
            this.callbacks.onClientNotice?.('error', pkCheck.reason);
          }
        } else {
          const dx = tx - local.x;
          const dz = tz - local.z;
          const dist = Math.hypot(dx, dz);
          local.yaw = Math.atan2(dx, dz);
          if (dist <= req.range) {
            const sk = ALL_SKILLS[req.skillId];
            this.recordLocalSkillCast(req.skillId, nowDate);
            this.callbacks.onAttackRequest?.({
              targetType: req.targetType,
              targetId: req.targetId,
              skillId: req.skillId,
            });
            this.entityLayer.triggerPlayerSlash(this.localSessionId, 480);
            if (sk) {
              this.activeCastBar = {
                label: sk.name,
                startedAt: nowDate,
                endsAt: nowDate + 380,
              };
            }
            if (req.targetType === 'monster') {
              this.autoAttackTarget = { targetType: 'monster', targetId: req.targetId };
              this.lastAutoBasicAttackAt = nowPerf;
            }
            this.pursueRequest = null;
          } else {
            moveDx = dx / dist;
            moveDz = dz / dist;
            const step = Math.min(dist - Math.max(0.5, req.range * 0.8), this.moveSpeed * dt);
            const next = this.resolveWalkableStep(
              local.x,
              local.z,
              moveDx * Math.max(0, step),
              moveDz * Math.max(0, step),
            );
            local.x = next.x;
            local.z = next.z;
          }
        }
      } else if (this.waypoints.length > 0 && !this.isDead && !this.isStalling) {
        if (this.pendingLootId) {
          const targetLoot = this.entityLayer.loots.get(this.pendingLootId);
          if (!targetLoot) {
            this.pendingLootId = null;
            this.waypoints = [];
            this.lastHudSyncAt = 0;
            this.onArriveAction = null;
          } else if (
            !shouldWalkToLoot(
              local.x,
              local.z,
              targetLoot.x,
              targetLoot.z,
              LOOT_IMMEDIATE_PICKUP_RANGE,
            )
          ) {
            const lootId = this.pendingLootId;
            this.pendingLootId = null;
            this.waypoints = [];
            this.lastHudSyncAt = 0;
            this.onArriveAction = null;
            this.callbacks.onPickupLoot?.(lootId);
          }
        }
        if (this.waypoints.length > 0) {
          const wp = this.waypoints[0]!;
          const dx = wp.x - local.x;
          const dz = wp.z - local.z;
          const dist = Math.hypot(dx, dz);
          const stopDist =
            this.waypoints.length === 1 && this.onArriveAction
              ? this.onArriveStopDist
              : 0.45;
          if (dist <= stopDist) {
            this.waypoints.shift();
            if (this.waypoints.length === 0) {
              this.lastHudSyncAt = 0;
              const fn = this.onArriveAction;
              this.onArriveAction = null;
              this.pendingLootId = null;
              fn?.();
            }
          } else {
            moveDx = dx / dist;
            moveDz = dz / dist;
            local.yaw = Math.atan2(moveDx, moveDz);
            const step = Math.min(dist, this.moveSpeed * dt);
            const next = this.resolveWalkableStep(local.x, local.z, moveDx * step, moveDz * step);
            local.x = next.x;
            local.z = next.z;
          }
        }
      } else if (this.autoAttackTarget && !this.isDead && !this.isStalling) {
        const m = this.entityLayer.monsters.get(this.autoAttackTarget.targetId);
        if (!m || m.state === 'dead' || m.hp <= 0) {
          this.autoAttackTarget = null;
        } else {
          const dx = m.x - local.x;
          const dz = m.z - local.z;
          const dist = Math.hypot(dx, dz);
          local.yaw = Math.atan2(dx, dz);
          const basicId = SKILL_ORDER_BY_SECT[this.localSect]?.[0];
          const basicSkill = basicId ? ALL_SKILLS[basicId] : null;
          const nextSkillId = this.selectNextAutoAttackSkill(nowDate);
          const activeSkill = nextSkillId ? ALL_SKILLS[nextSkillId] : basicSkill;
          const attackRange = activeSkill?.range ?? 3.2;
          const chaseRange = Math.max(1.8, attackRange - 0.25);
          if (dist > chaseRange && dist > 0.001) {
            moveDx = dx / dist;
            moveDz = dz / dist;
            const step = Math.min(
              Math.max(0, dist - Math.max(1.5, attackRange - 0.4)),
              this.moveSpeed * dt,
            );
            const next = this.resolveWalkableStep(local.x, local.z, moveDx * step, moveDz * step);
            local.x = next.x;
            local.z = next.z;
          }
          if (
            dist <= attackRange &&
            nextSkillId &&
            nowPerf - this.lastAutoBasicAttackAt >= AUTO_ATTACK_SWING_INTERVAL_MS
          ) {
            this.lastAutoBasicAttackAt = nowPerf;
            this.recordLocalSkillCast(nextSkillId, nowDate);
            this.callbacks.onAttackRequest?.({
              targetType: 'monster',
              targetId: m.id,
              skillId: nextSkillId,
            });
            this.entityLayer.triggerPlayerSlash(this.localSessionId, 460);
            if (nextSkillId !== basicId && activeSkill) {
              this.activeCastBar = {
                label: activeSkill.name,
                startedAt: nowDate,
                endsAt: nowDate + 380,
              };
            }
          }
        }
      }

      const isMovingLocal = Math.abs(moveDx) > 0.01 || Math.abs(moveDz) > 0.01;
      let isMovingVisual = isMovingLocal;
      if (this.wasMovingLocal && !isMovingLocal) {
        this.stoppedMovingAt = nowPerf;
      }
      this.wasMovingLocal = isMovingLocal;

      // Server reconciliation
      if (this.hasServerPos && !this.isAutoHunt && !this.isDead) {
        const reconciled = stepLocalPlayerReconciliation({
          localX: local.x,
          localZ: local.z,
          serverX: this.serverTargetX,
          serverZ: this.serverTargetZ,
          dt,
          isMovingLocal,
          msSinceStopped: nowPerf - this.stoppedMovingAt,
          activeStopReconcile: this.activeStopReconcile,
        });
        local.x = reconciled.x;
        local.z = reconciled.z;
        this.activeStopReconcile = reconciled.activeStopReconcile;
      } else if (this.hasServerPos && this.isAutoHunt && !this.isDead && !isMovingLocal) {
        this.activeStopReconcile = false;
        const driftX = this.serverTargetX - local.x;
        const driftZ = this.serverTargetZ - local.z;
        const drift = Math.hypot(driftX, driftZ);
        const alpha = 1 - Math.exp(-14 * dt);
        local.x += driftX * alpha;
        local.z += driftZ * alpha;
        local.yaw = this.serverTargetYaw;
        if (drift > 0.08 || nowPerf < this.autoHuntMovingUntil) {
          isMovingVisual = true;
        }
      } else {
        this.activeStopReconcile = false;
      }
      local.localMoving = isMovingVisual;

      // 跑离镇内 NPC 超过 25m 时自动清空残留的 NPC 目标框
      if (this.selectedTarget?.kind === 'npc' && this.entityLayer) {
        const npc = this.entityLayer.npcs.get(this.selectedTarget.id);
        if (!npc || Math.hypot(npc.x - local.x, npc.z - local.z) > 25) {
          this.selectedTarget = resolveStickyTarget(this.selectedTarget, { type: 'clear' });
        }
      }

      // 20Hz move packet sync + immediate start/turn packets (respecting 50/s server rate limit)
      if (isMovingLocal) {
        const dirDot = moveDx * this.lastSentMoveDx + moveDz * this.lastSentMoveDz;
        const dirChanged =
          this.lastSentMoving && dirDot < 0.96 && nowPerf - this.lastInputSentAt >= 20;
        if (!this.lastSentMoving || dirChanged || nowPerf - this.lastInputSentAt >= 50) {
          this.lastInputSentAt = nowPerf;
          this.lastSentMoving = true;
          this.lastSentMoveDx = moveDx;
          this.lastSentMoveDz = moveDz;
          this.callbacks.onMoveInput({
            dx: moveDx,
            dz: moveDz,
            yaw: local.yaw,
            seq: ++this.inputSeq,
          });
        }
      } else if (this.lastSentMoving) {
        this.lastInputSentAt = nowPerf;
        this.lastSentMoving = false;
        this.lastSentMoveDx = 0;
        this.lastSentMoveDz = 0;
        this.callbacks.onMoveInput({
          dx: 0,
          dz: 0,
          yaw: local.yaw,
          seq: ++this.inputSeq,
        });
      }

      // Smooth isometric camera follow with crisp sub-pixel settle on stop
      const tryOnOffsetX = this.tryOnMode ? 2.2 : 0;
      const tryOnOffsetZ = this.tryOnMode ? -2.2 : 0;
      const camNext = stepIsoCameraFollow({
        camX: this.camWorldX,
        camZ: this.camWorldZ,
        targetX: local.x + tryOnOffsetX,
        targetZ: local.z + tryOnOffsetZ,
        zoom: this.zoom,
        dt,
        isMoving: isMovingVisual || this.activeStopReconcile,
      });
      this.camWorldX = camNext.x;
      this.camWorldZ = camNext.z;
      camSettled = camNext.settled;

      // HUD <=6Hz throttled sync (cached minimap dots to avoid rebuilding 167 items every tick)
      const hudIntervalMs =
        isMovingVisual ||
        this.waypoints.length > 0 ||
        this.selectedTarget ||
        this.autoAttackTarget ||
        this.activeCastBar
          ? 180
          : 300;
      if (nowPerf - this.lastHudSyncAt >= hudIntervalMs) {
        this.lastHudSyncAt = nowPerf;
        const { snapshot, dotsKey } = this.buildHudSnapshot(local, nowDate, nowPerf);
        const selKey = snapshot.selectedTarget
          ? `${snapshot.selectedTarget.id}:${snapshot.selectedTarget.hp}:${snapshot.selectedTarget.partyId ?? ''}:${snapshot.selectedTarget.pkMode ? 1 : 0}:${snapshot.selectedTarget.stallTitle ?? ''}`
          : '';
        const castKey = snapshot.castBar
          ? `${snapshot.castBar.label}:${snapshot.castBar.endsAt}`
          : '';
        const yawDeg = Math.round((snapshot.yaw * 180) / Math.PI);
        const navPathKey = (snapshot.navPath ?? [])
          .map((p) => `${Math.round(p.x)},${Math.round(p.z)}`)
          .join(';');
        const fingerprint = `${snapshot.coords.x},${snapshot.coords.z}|${yawDeg}|${snapshot.visiblePlayerCount}|${snapshot.fps ?? 0}|${selKey}|${snapshot.nearestLootId ?? ''}|${castKey}|${navPathKey}|${dotsKey}`;
        if (fingerprint !== this.lastHudFingerprint) {
          this.lastHudFingerprint = fingerprint;
          this.callbacks.onHudTick(
            snapshot.coords,
            snapshot.visiblePlayerCount,
            snapshot,
          );
        }
      }
    }

    // Update target selection ring
    let ringSpec: { x: number; z: number; radius: number; color: number } | null = null;
    if (this.selectedTarget?.kind === 'monster') {
      const m = this.entityLayer.monsters.get(this.selectedTarget.id);
      if (m && m.state !== 'dead' && m.hp > 0) {
        ringSpec = {
          x: m.x,
          z: m.z,
          radius: m.scale * (m.isBoss ? 1.35 : 1.0),
          color: m.isBoss ? 0xfbbf24 : m.isAggressive ? 0xef4444 : 0xfacc15,
        };
      }
    } else if (this.selectedTarget?.kind === 'player') {
      const p = this.findPlayerByAnyId(this.selectedTarget.id);
      if (p) {
        ringSpec = { x: p.x, z: p.z, radius: 1.05, color: p.pkMode ? 0xef4444 : 0x38bdf8 };
      }
    } else if (this.selectedTarget?.kind === 'npc') {
      const npc = this.entityLayer.npcs.get(this.selectedTarget.id);
      if (npc) {
        ringSpec = { x: npc.x, z: npc.z, radius: 1.0, color: 0xfde047 };
      }
    }
    this.mapRenderer.updateTargetRing(ringSpec, nowSec);
    const localPlayer = this.entityLayer.players.get(this.localSessionId);
    this.mapRenderer.updateNavPath(
      localPlayer && !this.isDead && !this.isStalling && this.waypoints.length > 0
        ? { x: localPlayer.x, z: localPlayer.z }
        : null,
      this.waypoints,
      nowSec,
    );

    // Update camera transform & frustum bounds
    if (Math.abs(this.targetZoom - this.zoom) < 0.0005) {
      this.zoom = this.targetZoom;
    } else {
      this.zoom += (this.targetZoom - this.zoom) * (1 - Math.exp(-12 * dt));
    }
    const camScreen = worldToIsoScreen(this.camWorldX, this.camWorldZ);
    const shake = this.vfxLayer.getCameraShakeOffset();
    const viewW = this.app.screen.width;
    const viewH = this.app.screen.height;

    const stage = this.mapRenderer.worldContainer;
    stage.scale.set(this.zoom);
    const rawStageX = viewW * 0.5 - camScreen.sx * this.zoom + shake.x;
    const rawStageY = viewH * 0.5 - camScreen.sy * this.zoom + shake.y;
    const dpr = this.app.renderer.resolution || 1;
    if (camSettled && Math.abs(shake.x) < 0.01 && Math.abs(shake.y) < 0.01) {
      stage.position.set(
        Math.round(rawStageX * dpr) / dpr,
        Math.round(rawStageY * dpr) / dpr,
      );
    } else {
      stage.position.set(rawStageX, rawStageY);
    }

    const halfViewW = (viewW * 0.5) / this.zoom;
    const halfViewH = (viewH * 0.5) / this.zoom;
    const viewMinX = camScreen.sx - halfViewW;
    const viewMaxX = camScreen.sx + halfViewW;
    const viewMinY = camScreen.sy - halfViewH;
    const viewMaxY = camScreen.sy + halfViewH;

    this.entityLayer.update(dt, nowPerf, nowSec, {
      minX: viewMinX,
      maxX: viewMaxX,
      minY: viewMinY,
      maxY: viewMaxY,
    });
    this.vfxLayer.update(dt);
    const localIso = localPlayer ? worldToIsoScreen(localPlayer.x, localPlayer.z) : null;
    this.mapRenderer.update(
      dt,
      nowSec,
      viewMinX,
      viewMaxX,
      viewMinY,
      viewMaxY,
      localIso?.sx,
      localIso?.sy,
    );
  }

  dispose(): void {
    this.disposed = true;
    this.cleanupListeners?.();
    this.cleanupListeners = null;
    this.entityLayer?.dispose();
    this.entityLayer = null;
    this.vfxLayer?.dispose();
    this.vfxLayer = null;
    this.mapRenderer?.dispose();
    this.mapRenderer = null;
    this.registry?.dispose();
    this.registry = null;
    if (this.app) {
      const canvas = this.app.canvas;
      this.app.destroy(true, { children: true });
      if (canvas.parentElement === this.hostEl) {
        this.hostEl.removeChild(canvas);
      }
      this.app = null;
    }
    delete this.hostEl.dataset.worldCursor;
  }
}
