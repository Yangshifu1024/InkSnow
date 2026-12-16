import { Application } from 'pixi.js';
import {
  ALL_SKILLS,
  BASE_MOVE_SPEED,
  IsoNavGrid,
  SKILL_ORDER_BY_SECT,
  clampToMap,
  getBurstSkillForSect,
  isoScreenDirToWorld,
  isoScreenToWorld,
  worldToIsoScreen,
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

export interface TabCandidateMonster {
  id: string;
  x: number;
  z: number;
  hp: number;
  state: string;
}

/**
 * Converts held WASD/Arrow keys into an isometric-aligned unit world movement vector.
 */
export function computeWasdWorldDirection(
  keysDown: ReadonlySet<string>,
): { dx: number; dz: number } {
  let sx = 0;
  let sy = 0;
  if (keysDown.has('KeyW') || keysDown.has('ArrowUp')) sy -= 1;
  if (keysDown.has('KeyS') || keysDown.has('ArrowDown')) sy += 1;
  if (keysDown.has('KeyA') || keysDown.has('ArrowLeft')) sx -= 1;
  if (keysDown.has('KeyD') || keysDown.has('ArrowRight')) sx += 1;
  if (sx === 0 && sy === 0) return { dx: 0, dz: 0 };
  const w = isoScreenDirToWorld(sx, sy);
  return { dx: w.x, dz: w.z };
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
  private zoom = 1.05;
  private targetZoom = 1.05;
  private tryOnMode = false;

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

  private keysDown = new Set<string>();
  private isLeftGroundHeld = false;
  private lastHoldPickAt = 0;
  private inputSeq = 0;
  private lastInputSentAt = 0;
  private lastSentMoving = false;
  private wasMovingLocal = false;
  private stoppedMovingAt = 0;
  private lastHudSyncAt = 0;
  private lastHudFingerprint = '';
  private activeCastBar: CastBarHudState | null = null;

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
      onBackendReady?: (backend: 'pixi-iso-2d') => void;
    },
  ) {
    this.mapId = opts.mapId;
    this.localSessionId = opts.localSessionId;
    this.callbacks = opts.callbacks;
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

  private async boot(onBackendReady?: (backend: 'pixi-iso-2d') => void): Promise<void> {
    const app = new Application();
    await app.init({
      resizeTo: this.hostEl,
      backgroundColor: 0x84b06b,
      antialias: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      autoDensity: true,
    });
    if (this.disposed) {
      app.destroy(true, { children: true });
      return;
    }

    this.app = app;
    app.canvas.style.display = 'block';
    app.canvas.style.width = '100%';
    app.canvas.style.height = '100%';
    this.hostEl.appendChild(app.canvas);

    const registry = new IsoSpriteRegistry();
    this.registry = registry;
    await registry.init(app.renderer);
    if (this.disposed) return;

    const mapRenderer = new IsoMapRenderer(registry, this.mapId);
    const entityLayer = new IsoEntityLayer(
      mapRenderer.worldSortableLayer,
      registry,
      (target, button) => this.handleEntityPick(target, button),
    );
    const vfxLayer = new IsoVfxLayer(mapRenderer.vfxLayer);

    this.mapRenderer = mapRenderer;
    this.entityLayer = entityLayer;
    this.vfxLayer = vfxLayer;

    app.stage.addChild(mapRenderer.worldContainer);

    const mapData = await mapRenderer.loadAndRender(this.mapId);
    if (this.disposed) return;
    this.navGrid = new IsoNavGrid(mapData);
    entityLayer.buildNpcs(this.mapId);
    this.updateBackgroundForMap(mapData.theme.skyHex);

    this.attachInputListeners(app.canvas);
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

  private attachInputListeners(canvas: HTMLCanvasElement): void {
    const screenToWorldPoint = (clientX: number, clientY: number): IsoWorldPoint => {
      const rect = canvas.getBoundingClientRect();
      const px = clientX - rect.left;
      const py = clientY - rect.top;
      const stage = this.mapRenderer?.worldContainer;
      if (!stage) return { x: this.camWorldX, z: this.camWorldZ };
      const sx = (px - stage.position.x) / stage.scale.x;
      const sy = (py - stage.position.y) / stage.scale.y;
      return isoScreenToWorld(sx, sy);
    };

    const routeToPoint = (wx: number, wz: number, onArrive?: () => void) => {
      if (this.isDead || this.isStalling) return;
      const local = this.entityLayer?.players.get(this.localSessionId);
      const startX = local?.x ?? this.camWorldX;
      const startZ = local?.z ?? this.camWorldZ;
      const clamped = clampToMap(this.mapId, wx, wz, 2);
      this.pursueRequest = null;
      this.autoAttackTarget = null;
      this.onArriveAction = onArrive ?? null;
      if (this.navGrid) {
        const path = this.navGrid.findPath(startX, startZ, clamped.x, clamped.z);
        this.waypoints = path.length > 0 ? path : [clamped];
      } else {
        this.waypoints = [clamped];
      }
      this.mapRenderer?.spawnClickRipple(clamped.x, clamped.z);
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button === 0) {
        this.isLeftGroundHeld = true;
        this.lastHoldPickAt = performance.now();
        // Sticky targeting: left click on ground keeps existing target!
        this.selectedTarget = resolveStickyTarget(this.selectedTarget, { type: 'ground' });
        const pt = screenToWorldPoint(e.clientX, e.clientY);
        routeToPoint(pt.x, pt.z);
      } else if (e.button === 2) {
        e.preventDefault();
        // Right click ground moves there cleanly (Dreadmyst / ARPG convenience)
        const pt = screenToWorldPoint(e.clientX, e.clientY);
        routeToPoint(pt.x, pt.z);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!this.isLeftGroundHeld) return;
      const now = performance.now();
      if (now - this.lastHoldPickAt < 110) return;
      this.lastHoldPickAt = now;
      const pt = screenToWorldPoint(e.clientX, e.clientY);
      routeToPoint(pt.x, pt.z);
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.button === 0) {
        this.isLeftGroundHeld = false;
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

      if (
        e.code === 'KeyW' ||
        e.code === 'KeyA' ||
        e.code === 'KeyS' ||
        e.code === 'KeyD' ||
        e.code === 'ArrowUp' ||
        e.code === 'ArrowDown' ||
        e.code === 'ArrowLeft' ||
        e.code === 'ArrowRight'
      ) {
        this.keysDown.add(e.code);
        this.waypoints = [];
        this.onArriveAction = null;
        this.pursueRequest = null;
        this.autoAttackTarget = null;
        return;
      }

      if (e.repeat) return;

      switch (e.code) {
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
          this.callbacks.onQuickUseItem?.('return_scroll');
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

    const onKeyUp = (e: KeyboardEvent) => {
      this.keysDown.delete(e.code);
    };

    const onBlur = () => {
      this.keysDown.clear();
      this.isLeftGroundHeld = false;
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);

    this.cleanupListeners = () => {
      canvas.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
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
    this.onArriveAction = () => this.callbacks.onNpcInteract?.(npcId);
    if (this.navGrid) {
      const path = this.navGrid.findPath(local.x, local.z, npc.x, npc.z);
      this.waypoints = path.length > 0 ? path : [{ x: npc.x, z: npc.z }];
    } else {
      this.waypoints = [{ x: npc.x, z: npc.z }];
    }
  }

  private handleEntityPick(target: IsoPickTarget, button: number): void {
    if (target.kind === 'loot') {
      this.callbacks.onPickupLoot?.(target.id);
      return;
    }
    if (target.kind === 'stall') {
      this.callbacks.onStallInspect?.(target.id);
      return;
    }
    if (target.kind === 'npc') {
      this.selectedTarget = resolveStickyTarget(this.selectedTarget, {
        type: 'select',
        target: { kind: 'npc', id: target.id },
      });
      this.interactWithNpc(target.id);
      return;
    }
    if (target.kind === 'monster') {
      this.selectedTarget = resolveStickyTarget(this.selectedTarget, {
        type: 'select',
        target: { kind: 'monster', id: target.id },
      });
      if (button === 2) {
        this.pursueRequest = null;
        this.waypoints = [];
        this.autoAttackTarget = { targetType: 'monster', targetId: target.id };
      }
      return;
    }
    if (target.kind === 'player') {
      this.selectedTarget = resolveStickyTarget(this.selectedTarget, {
        type: 'select',
        target: { kind: 'player', id: target.id },
      });
      if (button === 2) {
        const basicId = SKILL_ORDER_BY_SECT[this.localSect]?.[0];
        if (basicId) {
          const sk = ALL_SKILLS[basicId];
          this.pursueRequest = {
            targetType: 'player',
            targetId: target.id,
            skillId: basicId,
            range: sk?.range ?? 3.2,
          };
        }
      }
    }
  }

  setSelfMeta(meta: WorldSelfMeta): void {
    if (meta.sect) this.localSect = meta.sect;
    if (meta.hotbar) this.localHotbar = meta.hotbar;
    const wasAuto = this.isAutoHunt;
    this.moveSpeed = meta.moveSpeed;
    this.isAutoHunt = meta.isAutoHunt;
    this.isDead = meta.isDead;
    this.isStalling = Boolean(meta.isStalling);
    if ((!wasAuto && meta.isAutoHunt) || meta.isDead || this.isStalling) {
      this.autoAttackTarget = null;
      this.waypoints = [];
      this.onArriveAction = null;
      this.pursueRequest = null;
      this.autoHuntMovingUntil = 0;
    } else if (!meta.isAutoHunt) {
      this.autoHuntMovingUntil = 0;
    }
  }

  syncZoneState(state: ZoneStateLike): void {
    if (!state?.players || !this.entityLayer) return;
    this.entityLayer.syncState(state, this.localSessionId);

    const serverSelf = state.players.get(this.localSessionId);
    const localVis = this.entityLayer.players.get(this.localSessionId);
    if (serverSelf && localVis) {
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
      }
    }
  }

  handleCombatEvents(events: CombatEvent[]): void {
    if (!this.entityLayer || !this.vfxLayer) return;
    for (const ev of events) {
      if (ev.kind === 'skill') {
        const player = this.findPlayerByAnyId(ev.sourceId);
        if (player) {
          this.entityLayer.triggerPlayerSlash(player.sessionId, 500);
          this.vfxLayer.handleCombatEvent(ev, {
            x: player.x,
            z: player.z,
            yaw: player.yaw,
            faction: player.faction,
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
    this.waypoints = [];
    this.onArriveAction = null;

    void this.mapRenderer?.loadAndRender(mapId).then((data) => {
      if (this.disposed) return;
      this.navGrid = new IsoNavGrid(data);
      this.entityLayer?.buildNpcs(mapId);
      this.updateBackgroundForMap(data.theme.skyHex);
    });
  }

  setLocalSessionId(localSessionId: string): void {
    if (localSessionId) {
      this.localSessionId = localSessionId;
    }
  }

  setTryOnCameraMode(enabled: boolean): void {
    this.tryOnMode = enabled;
    this.targetZoom = enabled ? 1.48 : 1.05;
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

    let targetType: 'monster' | 'player' = 'monster';
    let targetId = '';
    if (this.selectedTarget?.kind === 'monster' && this.entityLayer) {
      const m = this.entityLayer.monsters.get(this.selectedTarget.id);
      if (m && m.state !== 'dead' && m.hp > 0) {
        targetType = 'monster';
        targetId = m.id;
      }
    } else if (this.selectedTarget?.kind === 'player') {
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
    this.onArriveAction = null;
    if (this.navGrid) {
      const path = this.navGrid.findPath(startX, startZ, clamped.x, clamped.z);
      this.waypoints = path.length > 0 ? path : [clamped];
    } else {
      this.waypoints = [clamped];
    }
    this.mapRenderer?.spawnClickRipple(clamped.x, clamped.z);
  }

  private resolveWalkableStep(x: number, z: number, stepX: number, stepZ: number): IsoWorldPoint {
    const nx = x + stepX;
    const nz = z + stepZ;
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

  private buildHudSnapshot(local: IsoPlayerEntity, nowMs: number): EngineHudSnapshot {
    const minimapDots: MinimapEntityDot[] = [];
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
      for (const p of this.entityLayer.players.values()) {
        if (p.charId === this.selectedTarget.id) {
          selectedTarget = {
            kind: 'player',
            id: p.charId,
            name: p.name,
            level: p.level,
            hp: p.hp,
            maxHp: p.maxHp,
            faction: p.faction,
          };
          break;
        }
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

    if (this.activeCastBar && nowMs >= this.activeCastBar.endsAt) {
      this.activeCastBar = null;
    }

    return {
      coords: { x: Number(local.x.toFixed(1)), z: Number(local.z.toFixed(1)) },
      yaw: Number(local.yaw.toFixed(3)),
      visiblePlayerCount: Math.max(1, this.entityLayer?.players.size ?? 1),
      selectedTarget,
      minimapDots,
      nearestLootId: this.findNearestLootId(local),
      castBar: this.activeCastBar,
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
    const local = this.entityLayer.players.get(this.localSessionId);

    if (local) {
      let moveDx = 0;
      let moveDz = 0;

      // 1. Direct WASD movement takes top priority
      const wasd = !this.isDead && !this.isStalling
        ? computeWasdWorldDirection(this.keysDown)
        : { dx: 0, dz: 0 };

      if (wasd.dx !== 0 || wasd.dz !== 0) {
        moveDx = wasd.dx;
        moveDz = wasd.dz;
        local.yaw = Math.atan2(moveDx, moveDz);
        const next = this.resolveWalkableStep(
          local.x,
          local.z,
          moveDx * this.moveSpeed * dt,
          moveDz * this.moveSpeed * dt,
        );
        local.x = next.x;
        local.z = next.z;
      } else if (this.pursueRequest && !this.isDead && !this.isStalling) {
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
        } else {
          const dx = tx - local.x;
          const dz = tz - local.z;
          const dist = Math.hypot(dx, dz);
          local.yaw = Math.atan2(dx, dz);
          if (dist <= req.range) {
            const sk = ALL_SKILLS[req.skillId];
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
        const wp = this.waypoints[0]!;
        const dx = wp.x - local.x;
        const dz = wp.z - local.z;
        const dist = Math.hypot(dx, dz);
        const stopDist = this.waypoints.length === 1 && this.onArriveAction ? 3.2 : 0.45;
        if (dist <= stopDist) {
          this.waypoints.shift();
          if (this.waypoints.length === 0) {
            const fn = this.onArriveAction;
            this.onArriveAction = null;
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
          const attackRange = basicSkill?.range ?? 3.2;
          const stopRange = Math.max(1.8, attackRange - 0.6);
          if (dist > stopRange && dist > 0.001) {
            moveDx = dx / dist;
            moveDz = dz / dist;
            const step = Math.min(
              Math.max(0, dist - Math.max(1.5, attackRange - 0.8)),
              this.moveSpeed * dt,
            );
            const next = this.resolveWalkableStep(local.x, local.z, moveDx * step, moveDz * step);
            local.x = next.x;
            local.z = next.z;
          } else if (basicId) {
            const cooldownMs = Math.max(
              450,
              Math.round((basicSkill?.cooldownSec ?? 0.8) * 1000),
            );
            if (nowPerf - this.lastAutoBasicAttackAt >= cooldownMs) {
              this.lastAutoBasicAttackAt = nowPerf;
              this.callbacks.onAttackRequest?.({
                targetType: 'monster',
                targetId: m.id,
                skillId: basicId,
              });
              this.entityLayer.triggerPlayerSlash(this.localSessionId, 460);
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
        const driftX = this.serverTargetX - local.x;
        const driftZ = this.serverTargetZ - local.z;
        const drift = Math.hypot(driftX, driftZ);
        const inStopSettle = !isMovingLocal && nowPerf - this.stoppedMovingAt < 300;
        const softThreshold = isMovingLocal ? 1.5 : inStopSettle ? 2.2 : 0.65;
        if (drift > softThreshold) {
          const pull = Math.min(1, dt * (isMovingLocal ? 3.0 : 3.5));
          local.x += driftX * pull;
          local.z += driftZ * pull;
        }
      } else if (this.hasServerPos && this.isAutoHunt && !this.isDead && !isMovingLocal) {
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
      }
      local.localMoving = isMovingVisual;

      // 20Hz move packet sync (compatible with ZoneRoom pendingMove)
      if (isMovingLocal) {
        if (nowPerf - this.lastInputSentAt >= 50) {
          this.lastInputSentAt = nowPerf;
          this.lastSentMoving = true;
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
        this.callbacks.onMoveInput({
          dx: 0,
          dz: 0,
          yaw: local.yaw,
          seq: ++this.inputSeq,
        });
      }

      // Smooth isometric camera follow
      const camAlpha = 1 - Math.exp(-10 * dt);
      const tryOnOffsetX = this.tryOnMode ? 2.2 : 0;
      const tryOnOffsetZ = this.tryOnMode ? -2.2 : 0;
      this.camWorldX += (local.x + tryOnOffsetX - this.camWorldX) * camAlpha;
      this.camWorldZ += (local.z + tryOnOffsetZ - this.camWorldZ) * camAlpha;

      // HUD <=10Hz throttled sync
      const hudIntervalMs =
        isMovingVisual || this.selectedTarget || this.autoAttackTarget || this.activeCastBar
          ? 140
          : 250;
      if (nowPerf - this.lastHudSyncAt >= hudIntervalMs) {
        this.lastHudSyncAt = nowPerf;
        const snapshot = this.buildHudSnapshot(local, nowDate);
        const selKey = snapshot.selectedTarget
          ? `${snapshot.selectedTarget.id}:${snapshot.selectedTarget.hp}`
          : '';
        const castKey = snapshot.castBar
          ? `${snapshot.castBar.label}:${snapshot.castBar.endsAt}`
          : '';
        const yawDeg = Math.round((snapshot.yaw * 180) / Math.PI);
        const dotsKey = snapshot.minimapDots
          .map((d) => `${d.id}:${Math.round(d.x)},${Math.round(d.z)}`)
          .join(';');
        const fingerprint = `${snapshot.coords.x},${snapshot.coords.z}|${yawDeg}|${snapshot.visiblePlayerCount}|${selKey}|${snapshot.nearestLootId ?? ''}|${castKey}|${dotsKey}`;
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
      for (const p of this.entityLayer.players.values()) {
        if (p.charId === this.selectedTarget.id) {
          ringSpec = { x: p.x, z: p.z, radius: 1.05, color: p.pkMode ? 0xef4444 : 0x38bdf8 };
          break;
        }
      }
    } else if (this.selectedTarget?.kind === 'npc') {
      const npc = this.entityLayer.npcs.get(this.selectedTarget.id);
      if (npc) {
        ringSpec = { x: npc.x, z: npc.z, radius: 1.0, color: 0xfde047 };
      }
    }
    this.mapRenderer.updateTargetRing(ringSpec, nowSec);

    // Update camera transform & frustum bounds
    this.zoom += (this.targetZoom - this.zoom) * (1 - Math.exp(-10 * dt));
    const camScreen = worldToIsoScreen(this.camWorldX, this.camWorldZ);
    const shake = this.vfxLayer.getCameraShakeOffset();
    const viewW = this.app.screen.width;
    const viewH = this.app.screen.height;

    const stage = this.mapRenderer.worldContainer;
    stage.scale.set(this.zoom);
    stage.position.set(
      viewW * 0.5 - camScreen.sx * this.zoom + shake.x,
      viewH * 0.5 - camScreen.sy * this.zoom + shake.y,
    );

    const halfViewW = (viewW * 0.5) / this.zoom;
    const halfViewH = (viewH * 0.5) / this.zoom;

    this.entityLayer.update(dt, nowPerf, nowSec);
    this.vfxLayer.update(dt);
    this.mapRenderer.update(
      dt,
      nowSec,
      camScreen.sx - halfViewW,
      camScreen.sx + halfViewW,
      camScreen.sy - halfViewH,
      camScreen.sy + halfViewH,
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
  }
}
