import {
  ArcRotateCamera,
  Engine,
  PointerEventTypes,
  Scene,
  Vector3,
  type ArcRotateCameraPointersInput,
  type PointerInfo,
} from '@babylonjs/core';
import {
  ALL_SKILLS,
  BASE_MOVE_SPEED,
  SKILL_ORDER_BY_SECT,
  clampToMap,
  getTerrainHeight,
  type AnySkillId,
  type AttackRequestMessage,
  type CombatEvent,
  type HotbarConfig,
  type MapId,
  type MoveInputMessage,
  type SectId,
} from '@inksnow/shared';
import type { ZoneStateLike } from '../net/colyseusClient.js';
import {
  EntityVisualAdapter,
  type PlayerVisualEntity,
} from './EntityVisualAdapter.js';
import { VfxPipeline } from './VfxPipeline.js';
import { buildZoneWorld } from './ZoneSceneBuilder.js';

export interface MinimapEntityDot {
  id: string;
  kind: 'player' | 'monster' | 'npc';
  name: string;
  x: number;
  z: number;
  isBoss?: boolean;
  isAggressive?: boolean;
}

export interface SelectedTargetHud {
  kind: 'monster' | 'player' | 'npc';
  id: string;
  name: string;
  level: number;
  hp: number;
  maxHp: number;
  isBoss?: boolean;
  isAggressive?: boolean;
  faction?: string;
}

export interface EngineHudSnapshot {
  coords: { x: number; z: number };
  visiblePlayerCount: number;
  selectedTarget: SelectedTargetHud | null;
  minimapDots: MinimapEntityDot[];
  nearestLootId: string | null;
}

export interface EngineHostParams {
  canvas: HTMLCanvasElement;
  mapId: MapId;
  localSessionId: string;
  initialX: number;
  initialZ: number;
  onMoveInput: (input: MoveInputMessage) => void;
  onHudTick: (coords: { x: number; z: number }, visibleCount: number, detail?: EngineHudSnapshot) => void;
  onAttackRequest?: (req: AttackRequestMessage) => void;
  onToggleQinggong?: () => void;
  onActivateRage?: () => void;
  onToggleMeditate?: () => void;
  onToggleDance?: () => void;
  onPickupLoot?: (lootId: string) => void;
  onNpcInteract?: (npcId: string) => void;
  onStallInspect?: (ownerCharacterId: string) => void;
  onQuickUseItem?: (itemId: string) => void;
  onHotkeyPanel?: (
    panel: 'inventory' | 'skills' | 'qigong' | 'quests' | 'party' | 'map' | 'paragon',
  ) => void;
}

export class EngineHost {
  private readonly canvas: HTMLCanvasElement;
  private readonly engine: Engine;
  private readonly scene: Scene;
  private readonly camera: ArcRotateCamera;
  private mapId: MapId;
  private localSessionId: string;
  private readonly callbacks: EngineHostParams;

  private readonly visuals: EntityVisualAdapter;
  private readonly vfx: VfxPipeline;
  private disposeWorld: (() => void) | null = null;

  private selectedTarget: { kind: 'monster' | 'player' | 'npc'; id: string } | null = null;
  private pursueRequest: {
    targetType: 'monster' | 'player';
    targetId: string;
    skillId: AnySkillId;
    range: number;
  } | null = null;
  private moveTarget: {
    x: number;
    z: number;
    stopDist: number;
    onArrive?: () => void;
  } | null = null;
  private isLeftGroundHeld = false;
  private lastHoldPickAt = 0;
  private autoAttackTarget: { targetType: 'monster'; targetId: string } | null = null;
  private lastAutoBasicAttackAt = 0;
  private wasAutoMoving = false;

  private localSect: SectId = 'blade';
  private localHotbar: HotbarConfig | null = null;
  private moveSpeed = BASE_MOVE_SPEED;
  private isAutoHuntActive = false;
  private isStalling = false;
  private localDead = false;
  private latestState: ZoneStateLike | null = null;
  private serverTargetX = 0;
  private serverTargetZ = 0;
  private serverTargetYaw = 0;
  private hasServerPos = false;
  private autoHuntMovingUntil = 0;

  private inputSeq = 0;
  private lastInputSentAt = 0;
  private wasMovingLocal = false;
  private stoppedMovingAt = 0;
  private lastSentMoving = false;
  private lastHudSyncAt = 0;
  private tryOnMode = false;
  private tryOnBlend = 0;
  private tryOnCameraSnapUntil = 0;
  private savedNormalRadius = 21;
  private savedNormalBeta = Math.PI / 3.1;
  private pendingTimedVfx: Array<{ fireAt: number; run: () => void }> = [];
  private lastRenderAt = 0;
  private lastHudFingerprint = '';
  private disposed = false;

  constructor(params: EngineHostParams) {
    this.canvas = params.canvas;
    this.mapId = params.mapId;
    this.localSessionId = params.localSessionId;
    this.callbacks = params;

    this.engine = new Engine(this.canvas, true, {
      preserveDrawingBuffer: false,
      stencil: false,
      powerPreference: 'high-performance',
    });

    this.scene = new Scene(this.engine);
    this.scene.useRightHandedSystem = true;
    this.scene.skipPointerMovePicking = true;
    this.scene.constantlyUpdateMeshUnderPointer = false;

    const spawnY = getTerrainHeight(this.mapId, params.initialX, params.initialZ);
    this.camera = new ArcRotateCamera(
      'mainCamera',
      Math.PI / 2,
      Math.PI / 3.1,
      21,
      new Vector3(params.initialX, spawnY + 1.9, params.initialZ),
      this.scene,
    );
    this.camera.lowerRadiusLimit = 5;
    this.camera.upperRadiusLimit = 70;
    this.camera.lowerBetaLimit = 0.08;
    this.camera.upperBetaLimit = Math.PI / 2 - 0.03;
    // 消除 Babylon 默认 0.9 惯性滑行，保留大范围高响应右键拖拽旋转体验
    this.camera.inertia = 0;
    this.camera.panningInertia = 0;
    this.camera.panningSensibility = 0;
    this.camera.angularSensibilityX = 165;
    this.camera.angularSensibilityY = 185;
    this.camera.wheelDeltaPercentage = 0.1;
    this.camera.attachControl(this.canvas, true);
    this.camera.inputs.removeByType('ArcRotateCameraKeyboardMoveInput');
    const pointers = this.camera.inputs.attached.pointers as
      | ArcRotateCameraPointersInput
      | undefined;
    if (pointers) {
      // 左键留给点击地面移动与开始自动攻击，右键专用于拖拽旋转视角
      pointers.buttons = [2];
    }

    this.vfx = new VfxPipeline(
      this.scene,
      () => this.mapId,
      this.canvas.parentElement ?? document.body,
    );
    this.visuals = new EntityVisualAdapter(this.scene);

    this.disposeWorld = buildZoneWorld(this.scene, this.mapId);
    this.visuals.buildNpcs(this.mapId);

    this.canvas.addEventListener('contextmenu', this.handleContextMenu);
    this.scene.onPointerObservable.add(this.handlePointer);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('blur', this.handleWindowBlur);
    window.addEventListener('resize', this.handleResize);

    this.engine.runRenderLoop(() => {
      if (this.disposed || document.hidden) return;
      const now = performance.now();
      if (this.lastRenderAt > 0 && now - this.lastRenderAt < 15.0) return;
      const dt =
        this.lastRenderAt > 0
          ? Math.min(0.05, (now - this.lastRenderAt) / 1000)
          : Math.min(0.05, this.engine.getDeltaTime() / 1000);
      this.lastRenderAt = now;
      this.updateFrame(dt);
      this.scene.render();
    });
  }

  rebuildMap(mapId: MapId, localSessionId: string, x: number, z: number): void {
    this.mapId = mapId;
    if (localSessionId) {
      this.localSessionId = localSessionId;
    }
    this.selectedTarget = null;
    this.pursueRequest = null;
    this.moveTarget = null;
    this.isLeftGroundHeld = false;
    this.autoAttackTarget = null;
    this.wasAutoMoving = false;
    this.hasServerPos = false;
    this.serverTargetYaw = 0;
    this.autoHuntMovingUntil = 0;
    this.lastInputSentAt = 0;
    this.wasMovingLocal = false;
    this.stoppedMovingAt = 0;
    this.lastSentMoving = false;
    this.pendingTimedVfx = [];

    this.disposeWorld?.();
    this.visuals.clearDynamicEntities();
    this.disposeWorld = buildZoneWorld(this.scene, mapId);
    this.visuals.buildNpcs(mapId);

    const y = getTerrainHeight(mapId, x, z);
    this.camera.target.set(x, y + 1.9, z);
  }

  setLocalSessionId(localSessionId: string): void {
    this.localSessionId = localSessionId;
  }

  syncZoneState(state: ZoneStateLike): void {
    if (this.disposed || !state?.players) return;
    this.latestState = state;
    this.visuals.syncState(state, this.mapId, this.localSessionId);

    // 服务器权威位置协调：小偏差平滑吸收，挂机走位由 updateFrame 60fps 插值推进，仅在死亡或严重脱节(>8m)时强制纠偏
    const serverSelf = state.players?.get(this.localSessionId);
    const localVis = this.visuals.players.get(this.localSessionId);
    if (serverSelf && localVis) {
      const serverStep = this.hasServerPos
        ? Math.hypot(serverSelf.x - this.serverTargetX, serverSelf.z - this.serverTargetZ)
        : 0;
      this.serverTargetX = serverSelf.x;
      this.serverTargetZ = serverSelf.z;
      this.serverTargetYaw = serverSelf.yaw;
      this.hasServerPos = true;
      const drift = Math.hypot(serverSelf.x - localVis.x, serverSelf.z - localVis.z);
      if (this.isAutoHuntActive) {
        if (serverStep > 0.02) {
          this.autoHuntMovingUntil = performance.now() + 140;
        } else if (drift <= 0.06) {
          this.autoHuntMovingUntil = 0;
        }
      }
      if (this.localDead || drift > 8.0) {
        localVis.x = serverSelf.x;
        localVis.z = serverSelf.z;
        localVis.yaw = serverSelf.yaw;
        this.moveTarget = null;
      }
    }
  }

  setSelfMeta(meta: {
    sect?: SectId;
    hotbar?: HotbarConfig;
    moveSpeed: number;
    isAutoHunt: boolean;
    isDead: boolean;
    isStalling?: boolean;
  }): void {
    if (meta.sect) {
      this.localSect = meta.sect;
    }
    if (meta.hotbar) {
      this.localHotbar = meta.hotbar;
    }
    const wasAutoHunt = this.isAutoHuntActive;
    this.moveSpeed = meta.moveSpeed;
    this.isAutoHuntActive = meta.isAutoHunt;
    this.localDead = meta.isDead;
    this.isStalling = Boolean(meta.isStalling);
    if ((!wasAutoHunt && meta.isAutoHunt) || meta.isDead || this.isStalling) {
      this.autoAttackTarget = null;
      this.moveTarget = null;
      this.pursueRequest = null;
      this.autoHuntMovingUntil = 0;
    } else if (!meta.isAutoHunt) {
      this.autoHuntMovingUntil = 0;
    }
  }

  setTryOnCameraMode(enabled: boolean): void {
    if (this.tryOnMode === enabled) return;
    if (enabled) {
      this.savedNormalRadius = this.camera.radius;
      this.savedNormalBeta = this.camera.beta;
      this.camera.lowerRadiusLimit = 3.2;
    } else {
      this.camera.lowerRadiusLimit = 5;
    }
    this.tryOnMode = enabled;
    this.tryOnCameraSnapUntil = performance.now() + 450;
  }

  moveToWorld(x: number, z: number): void {
    if (this.disposed || this.localDead || this.isStalling) return;
    const dest = clampToMap(this.mapId, x, z);
    this.pursueRequest = null;
    this.autoAttackTarget = null;
    this.moveTarget = { x: dest.x, z: dest.z, stopDist: 0.6 };
    this.lastInputSentAt = 0;
    this.vfx.spawnMoveIndicator(dest.x, dest.z);
  }

  handleCombatEvents(events: CombatEvent[]): void {
    if (this.disposed) return;
    const now = performance.now();
    for (const ev of events) {
      if (ev.kind === 'skill') {
        let matchedPlayer: PlayerVisualEntity | undefined;
        for (const p of this.visuals.players.values()) {
          if (p.charId === ev.sourceId) {
            matchedPlayer = p;
            break;
          }
        }
        if (matchedPlayer) {
          this.visuals.triggerPlayerSlashAnim(matchedPlayer.sessionId, {
            reuseWithinMs: matchedPlayer.isLocal ? 320 : 0,
          });
          const fireAt = matchedPlayer.slashVfxAt;
          const clipKey = matchedPlayer.slashClipKey;
          const sessionId = matchedPlayer.sessionId;
          const fireSkillFx = () => {
            this.vfx.playCombatEvent(ev);
            const cur = this.visuals.players.get(sessionId);
            if (!cur || cur.isDead) return;
            const terrainY = getTerrainHeight(this.mapId, cur.x, cur.z);
            this.vfx.spawnWeaponSlashArc(
              cur.x,
              terrainY,
              cur.z,
              cur.yaw,
              cur.weaponEnhance,
              cur.faction,
              cur.sect,
              clipKey,
            );
          };
          if (fireAt <= now + 16) {
            fireSkillFx();
          } else {
            this.pendingTimedVfx.push({ fireAt, run: fireSkillFx });
          }
        } else {
          this.vfx.playCombatEvent(ev);
        }
      } else if (ev.kind === 'damage') {
        let windupAt = 0;
        for (const p of this.visuals.players.values()) {
          if (p.charId === ev.sourceId && p.activeAnim === 'slash' && now < p.slashVfxAt) {
            windupAt = p.slashVfxAt;
            break;
          }
        }
        if (windupAt > now + 16) {
          this.pendingTimedVfx.push({
            fireAt: windupAt,
            run: () => this.vfx.playCombatEvent(ev),
          });
        } else {
          this.vfx.playCombatEvent(ev);
        }
      } else {
        this.vfx.playCombatEvent(ev);
      }
    }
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
      return;
    }

    let targetType: 'monster' | 'player' = 'monster';
    let targetId = '';

    if (this.selectedTarget?.kind === 'monster') {
      const m = this.visuals.monsters.get(this.selectedTarget.id);
      if (m && m.state !== 'dead' && m.hp > 0) {
        targetType = 'monster';
        targetId = m.id;
      }
    } else if (this.selectedTarget?.kind === 'player') {
      targetType = 'player';
      targetId = this.selectedTarget.id;
    }

    if (!targetId) {
      const nearest = this.findNearestAliveMonster();
      if (!nearest) return;
      this.selectedTarget = { kind: 'monster', id: nearest.id };
      targetType = 'monster';
      targetId = nearest.id;
    }

    this.moveTarget = null;
    this.pursueRequest = {
      targetType,
      targetId,
      skillId,
      range: skill.range,
    };
  }

  private findNearestAliveMonster() {
    const local = this.visuals.players.get(this.localSessionId);
    if (!local) return null;
    let best: (typeof this.visuals.monsters extends Map<string, infer V> ? V : never) | null =
      null;
    let bestDist = 45;
    for (const m of this.visuals.monsters.values()) {
      if (m.state === 'dead' || m.hp <= 0) continue;
      const d = Math.hypot(m.x - local.x, m.z - local.z);
      if (d < bestDist) {
        bestDist = d;
        best = m;
      }
    }
    return best;
  }

  private handlePointer = (pointerInfo: PointerInfo): void => {
    const ev = pointerInfo.event as PointerEvent;

    if (pointerInfo.type === PointerEventTypes.POINTERUP) {
      if (ev.button === 0) {
        this.isLeftGroundHeld = false;
      } else if (ev.button === 2) {
        this.camera.inertialAlphaOffset = 0;
        this.camera.inertialBetaOffset = 0;
      }
      return;
    }

    if (pointerInfo.type === PointerEventTypes.POINTERMOVE) {
      if (!this.isLeftGroundHeld || this.localDead || this.isStalling) return;
      const now = performance.now();
      if (now - this.lastHoldPickAt < 80) return;
      this.lastHoldPickAt = now;
      const pick = this.scene.pick(
        this.scene.pointerX,
        this.scene.pointerY,
        (mesh) => mesh.isPickable && mesh.name === 'worldTerrain',
      );
      if (pick?.hit && pick.pickedPoint) {
        const dest = clampToMap(this.mapId, pick.pickedPoint.x, pick.pickedPoint.z);
        this.pursueRequest = null;
        this.autoAttackTarget = null;
        this.moveTarget = { x: dest.x, z: dest.z, stopDist: 0.45 };
        this.lastInputSentAt = 0;
      }
      return;
    }

    if (pointerInfo.type !== PointerEventTypes.POINTERDOWN || ev.button !== 0) return;
    if (this.localDead) return;

    const entityPick = this.scene.pick(
      this.scene.pointerX,
      this.scene.pointerY,
      (mesh) => Boolean(mesh.isPickable && mesh.isEnabled() && mesh.metadata?.kind),
    );
    const meta = (entityPick?.hit ? entityPick.pickedMesh?.metadata : undefined) as
      | { kind?: 'npc' | 'monster' | 'player' | 'loot' | 'stall'; id?: string }
      | undefined;

    if (meta?.kind && meta.id) {
      this.isLeftGroundHeld = false;
      const local = this.visuals.players.get(this.localSessionId);

      if (meta.kind === 'npc') {
        const npcId = meta.id;
        this.autoAttackTarget = null;
        this.selectedTarget = { kind: 'npc', id: npcId };
        const npc = this.visuals.npcs.get(npcId);
        if (local && npc && Math.hypot(npc.x - local.x, npc.z - local.z) > 6.0) {
          this.pursueRequest = null;
          this.moveTarget = {
            x: npc.x,
            z: npc.z,
            stopDist: 4.5,
            onArrive: () => this.callbacks.onNpcInteract?.(npcId),
          };
          this.lastInputSentAt = 0;
        } else {
          this.moveTarget = null;
          this.callbacks.onNpcInteract?.(npcId);
        }
        return;
      }
      if (meta.kind === 'loot') {
        const lootId = meta.id;
        this.autoAttackTarget = null;
        const loot = this.visuals.loots.get(lootId);
        if (local && loot && Math.hypot(loot.x - local.x, loot.z - local.z) > 7.5) {
          this.pursueRequest = null;
          this.moveTarget = {
            x: loot.x,
            z: loot.z,
            stopDist: 5.5,
            onArrive: () => this.callbacks.onPickupLoot?.(lootId),
          };
          this.lastInputSentAt = 0;
        } else {
          this.moveTarget = null;
          this.callbacks.onPickupLoot?.(lootId);
        }
        return;
      }
      if (meta.kind === 'monster') {
        this.moveTarget = null;
        this.pursueRequest = null;
        this.selectedTarget = { kind: 'monster', id: meta.id };
        this.autoAttackTarget = { targetType: 'monster', targetId: meta.id };
        this.lastAutoBasicAttackAt = 0;
        this.wasAutoMoving = false;
        this.lastInputSentAt = 0;
        return;
      }
      if (meta.kind === 'stall') {
        const ownerCharId = meta.id;
        this.autoAttackTarget = null;
        this.pursueRequest = null;
        let targetPlayer: PlayerVisualEntity | undefined;
        for (const p of this.visuals.players.values()) {
          if (p.charId === ownerCharId) {
            targetPlayer = p;
            break;
          }
        }
        if (
          !this.isStalling &&
          local &&
          targetPlayer &&
          Math.hypot(targetPlayer.x - local.x, targetPlayer.z - local.z) > 12.0
        ) {
          this.moveTarget = {
            x: targetPlayer.x,
            z: targetPlayer.z,
            stopDist: 6.0,
            onArrive: () => this.callbacks.onStallInspect?.(ownerCharId),
          };
          this.lastInputSentAt = 0;
        } else {
          this.moveTarget = null;
          this.callbacks.onStallInspect?.(ownerCharId);
        }
        return;
      }
      if (meta.kind === 'player') {
        this.selectedTarget = { kind: 'player', id: meta.id };
        for (const p of this.visuals.players.values()) {
          if (p.charId === meta.id && p.stallTitle) {
            this.callbacks.onStallInspect?.(meta.id);
            break;
          }
        }
        return;
      }
    }

    if (this.isStalling) return;

    const groundPick = this.scene.pick(
      this.scene.pointerX,
      this.scene.pointerY,
      (mesh) => mesh.isPickable && mesh.name === 'worldTerrain',
    );
    if (groundPick?.hit && groundPick.pickedPoint) {
      let nearMonsterId: string | null = null;
      let nearDist = 1.25;
      for (const m of this.visuals.monsters.values()) {
        if (m.state === 'dead' || m.hp <= 0) continue;
        const d = Math.hypot(m.x - groundPick.pickedPoint.x, m.z - groundPick.pickedPoint.z);
        if (d < nearDist) {
          nearDist = d;
          nearMonsterId = m.id;
        }
      }
      if (nearMonsterId) {
        this.isLeftGroundHeld = false;
        this.moveTarget = null;
        this.pursueRequest = null;
        this.selectedTarget = { kind: 'monster', id: nearMonsterId };
        this.autoAttackTarget = { targetType: 'monster', targetId: nearMonsterId };
        this.lastAutoBasicAttackAt = 0;
        this.wasAutoMoving = false;
        this.lastInputSentAt = 0;
        return;
      }

      const dest = clampToMap(this.mapId, groundPick.pickedPoint.x, groundPick.pickedPoint.z);
      this.pursueRequest = null;
      this.autoAttackTarget = null;
      this.moveTarget = { x: dest.x, z: dest.z, stopDist: 0.45 };
      this.isLeftGroundHeld = true;
      this.lastHoldPickAt = performance.now();
      this.lastInputSentAt = 0;
      this.vfx.spawnMoveIndicator(dest.x, dest.z);
    }
  };

  private updateFrame(dt: number): void {
    const local = this.visuals.players.get(this.localSessionId);
    const now = performance.now();

    if (local) {
      let moveDx = 0;
      let moveDz = 0;

      if (this.pursueRequest && !this.localDead) {
        const req = this.pursueRequest;
        let tx: number | null = null;
        let tz: number | null = null;
        if (req.targetType === 'monster') {
          const m = this.visuals.monsters.get(req.targetId);
          if (m && m.state !== 'dead' && m.hp > 0) {
            tx = m.x;
            tz = m.z;
          }
        } else {
          for (const p of this.visuals.players.values()) {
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
            this.callbacks.onAttackRequest?.({
              targetType: req.targetType,
              targetId: req.targetId,
              skillId: req.skillId,
            });
            this.visuals.triggerPlayerSlashAnim(this.localSessionId);
            this.pursueRequest = null;
          } else {
            moveDx = dx / dist;
            moveDz = dz / dist;
            const next = clampToMap(
              this.mapId,
              local.x + moveDx * this.moveSpeed * dt,
              local.z + moveDz * this.moveSpeed * dt,
            );
            local.x = next.x;
            local.z = next.z;
          }
        }
      } else if (this.moveTarget && !this.localDead) {
        const dx = this.moveTarget.x - local.x;
        const dz = this.moveTarget.z - local.z;
        const dist = Math.hypot(dx, dz);
        if (dist <= this.moveTarget.stopDist) {
          const onArrive = this.moveTarget.onArrive;
          this.moveTarget = null;
          onArrive?.();
        } else {
          moveDx = dx / dist;
          moveDz = dz / dist;
          local.yaw = Math.atan2(moveDx, moveDz);
          const step = Math.min(dist, this.moveSpeed * dt);
          const next = clampToMap(
            this.mapId,
            local.x + moveDx * step,
            local.z + moveDz * step,
          );
          local.x = next.x;
          local.z = next.z;
        }
      } else if (this.autoAttackTarget && !this.localDead) {
        const m = this.visuals.monsters.get(this.autoAttackTarget.targetId);
        if (!m || m.state === 'dead' || m.hp <= 0) {
          this.autoAttackTarget = null;
          this.wasAutoMoving = false;
        } else {
          const dx = m.x - local.x;
          const dz = m.z - local.z;
          const dist = Math.hypot(dx, dz);
          local.yaw = Math.atan2(dx, dz);
          const basicId = SKILL_ORDER_BY_SECT[this.localSect][0];
          const basicSkill = ALL_SKILLS[basicId];
          const attackRange = basicSkill?.range ?? 3.2;
          const stopRange = Math.max(1.8, attackRange - 0.6);
          if (dist > stopRange && dist > 0.001) {
            moveDx = dx / dist;
            moveDz = dz / dist;
            const step = Math.min(
              Math.max(0, dist - Math.max(1.5, attackRange - 0.8)),
              this.moveSpeed * dt,
            );
            const next = clampToMap(
              this.mapId,
              local.x + moveDx * step,
              local.z + moveDz * step,
            );
            local.x = next.x;
            local.z = next.z;
            this.wasAutoMoving = true;
          } else {
            this.wasAutoMoving = false;
            const cooldownMs = Math.max(450, Math.round((basicSkill?.cooldownSec ?? 0.8) * 1000));
            if (now - this.lastAutoBasicAttackAt >= cooldownMs) {
              this.lastAutoBasicAttackAt = now;
              this.callbacks.onAttackRequest?.({
                targetType: 'monster',
                targetId: m.id,
                skillId: basicId,
              });
              this.visuals.triggerPlayerSlashAnim(this.localSessionId);
            }
          }
        }
      }

      const isMovingLocal = Math.abs(moveDx) > 0.01 || Math.abs(moveDz) > 0.01;
      let isMovingVisual = isMovingLocal;
      if (this.wasMovingLocal && !isMovingLocal) {
        this.stoppedMovingAt = now;
      }
      this.wasMovingLocal = isMovingLocal;

      if (this.hasServerPos && !this.isAutoHuntActive && !this.localDead) {
        const driftX = this.serverTargetX - local.x;
        const driftZ = this.serverTargetZ - local.z;
        const drift = Math.hypot(driftX, driftZ);
        const inStopSettle = !isMovingLocal && now - this.stoppedMovingAt < 300;
        const softThreshold = isMovingLocal ? 1.4 : inStopSettle ? 2.2 : 0.65;
        if (drift > softThreshold) {
          const pull = Math.min(1, dt * (isMovingLocal ? 3.0 : 3.5));
          local.x += driftX * pull;
          local.z += driftZ * pull;
        }
      } else if (this.hasServerPos && this.isAutoHuntActive && !this.localDead && !isMovingLocal) {
        const driftX = this.serverTargetX - local.x;
        const driftZ = this.serverTargetZ - local.z;
        const drift = Math.hypot(driftX, driftZ);
        const posAlpha = 1 - Math.exp(-14 * dt);
        local.x += driftX * posAlpha;
        local.z += driftZ * posAlpha;
        let yawDelta = this.serverTargetYaw - local.yaw;
        while (yawDelta > Math.PI) yawDelta -= Math.PI * 2;
        while (yawDelta < -Math.PI) yawDelta += Math.PI * 2;
        local.yaw += yawDelta * (1 - Math.exp(-16 * dt));
        if (drift > 0.08 || now < this.autoHuntMovingUntil) {
          isMovingVisual = true;
        }
      }

      if (isMovingLocal) {
        if (now - this.lastInputSentAt >= 50) {
          this.lastInputSentAt = now;
          this.lastSentMoving = true;
          this.callbacks.onMoveInput({
            dx: moveDx,
            dz: moveDz,
            yaw: local.yaw,
            seq: ++this.inputSeq,
          });
        }
      } else if (this.lastSentMoving) {
        this.lastInputSentAt = now;
        this.lastSentMoving = false;
        this.callbacks.onMoveInput({
          dx: 0,
          dz: 0,
          yaw: local.yaw,
          seq: ++this.inputSeq,
        });
      }

      const y = getTerrainHeight(this.mapId, local.x, local.z);
      local.root.position.set(local.x, y, local.z);
      local.root.rotation.y = local.yaw;

      const targetBlend = this.tryOnMode ? 1 : 0;
      this.tryOnBlend += (targetBlend - this.tryOnBlend) * Math.min(1, dt * 10);
      if (now < this.tryOnCameraSnapUntil) {
        const goalRadius = this.tryOnMode ? 8.2 : this.savedNormalRadius;
        const goalBeta = this.tryOnMode ? 1.28 : this.savedNormalBeta;
        const camLerp = Math.min(1, dt * 9);
        this.camera.radius += (goalRadius - this.camera.radius) * camLerp;
        this.camera.beta += (goalBeta - this.camera.beta) * camLerp;
      }
      const rightOffset = 1.45 * this.tryOnBlend;
      const offsetX = Math.sin(this.camera.alpha) * rightOffset;
      const offsetZ = -Math.cos(this.camera.alpha) * rightOffset;
      this.camera.target.set(
        local.x + offsetX,
        y + 1.9 - 0.32 * this.tryOnBlend,
        local.z + offsetZ,
      );

      this.playPlayerLocomotion(local, isMovingVisual, now);

      const hudIntervalMs = isMovingVisual || this.selectedTarget || this.autoAttackTarget ? 200 : 500;
      if (now - this.lastHudSyncAt >= hudIntervalMs) {
        this.lastHudSyncAt = now;
        const snapshot = this.buildHudSnapshot(local);
        const selKey = snapshot.selectedTarget
          ? `${snapshot.selectedTarget.id}:${snapshot.selectedTarget.hp}`
          : '';
        const dotsKey = snapshot.minimapDots
          .map((d) => `${d.id}:${Math.round(d.x)},${Math.round(d.z)}`)
          .join(';');
        const fingerprint = `${snapshot.coords.x},${snapshot.coords.z}|${snapshot.visiblePlayerCount}|${selKey}|${snapshot.nearestLootId ?? ''}|${dotsKey}`;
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

    // 远端玩家平滑插值
    const alpha = Math.min(1, dt * 10);
    for (const [sid, p] of this.visuals.players.entries()) {
      if (sid === this.localSessionId) continue;
      const dist = Math.hypot(p.targetX - p.x, p.targetZ - p.z);
      if (dist > 0.002 || Math.abs(p.root.rotation.y - p.targetYaw) > 0.002) {
        p.x += (p.targetX - p.x) * alpha;
        p.z += (p.targetZ - p.z) * alpha;
        const y = getTerrainHeight(this.mapId, p.x, p.z);
        p.root.position.set(p.x, y, p.z);
        p.root.rotation.y = p.targetYaw;
      }
      this.playPlayerLocomotion(p, dist > 0.08, now);
    }

    // 怪物平滑插值
    for (const m of this.visuals.monsters.values()) {
      if (m.state === 'dead') continue;
      if (
        Math.abs(m.targetX - m.x) > 0.002 ||
        Math.abs(m.targetZ - m.z) > 0.002 ||
        Math.abs(m.root.rotation.y - m.targetYaw) > 0.002
      ) {
        m.x += (m.targetX - m.x) * alpha;
        m.z += (m.targetZ - m.z) * alpha;
        const y = getTerrainHeight(this.mapId, m.x, m.z);
        m.root.position.set(m.x, y, m.z);
        m.root.rotation.y = m.targetYaw;
      }
    }

    // 掉落物轻微旋转悬浮
    for (const l of this.visuals.loots.values()) {
      l.root.rotation.y += dt * 1.8;
    }

    this.visuals.updateFrameVisuals(dt, local ? local.root.position : null);
    if (this.pendingTimedVfx.length > 0) {
      const fxNow = performance.now();
      for (let i = this.pendingTimedVfx.length - 1; i >= 0; i--) {
        const item = this.pendingTimedVfx[i];
        if (fxNow >= item.fireAt) {
          this.pendingTimedVfx.splice(i, 1);
          item.run();
        }
      }
    }
    this.vfx.updateFrame();
  }

  private buildHudSnapshot(local: PlayerVisualEntity): EngineHudSnapshot {
    const minimapDots: MinimapEntityDot[] = [];
    for (const npc of this.visuals.npcs.values()) {
      minimapDots.push({ id: npc.id, kind: 'npc', name: npc.name, x: npc.x, z: npc.z });
    }
    for (const p of this.visuals.players.values()) {
      minimapDots.push({ id: p.charId, kind: 'player', name: p.name, x: p.x, z: p.z });
    }
    for (const m of this.visuals.monsters.values()) {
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

    let nearestLootId: string | null = null;
    let nearestLootDist = 8.0;
    for (const l of this.visuals.loots.values()) {
      const d = Math.hypot(l.x - local.x, l.z - local.z);
      if (d <= nearestLootDist) {
        nearestLootDist = d;
        nearestLootId = l.id;
      }
    }

    let selectedTarget: SelectedTargetHud | null = null;
    if (this.selectedTarget?.kind === 'monster') {
      const m = this.visuals.monsters.get(this.selectedTarget.id);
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
    } else if (this.selectedTarget?.kind === 'player') {
      for (const p of this.visuals.players.values()) {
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
    }

    return {
      coords: { x: Number(local.x.toFixed(1)), z: Number(local.z.toFixed(1)) },
      visiblePlayerCount: Math.max(1, this.visuals.players.size),
      selectedTarget,
      minimapDots,
      nearestLootId,
    };
  }

  private playPlayerLocomotion(
    vis: PlayerVisualEntity,
    isMoving: boolean,
    now: number,
  ): void {
    if (!vis.modelAttached) return;

    let desired: 'idle' | 'walk' | 'run' | 'sit' | 'fall' | 'dance';
    if (vis.isDead) {
      desired = 'fall';
    } else if (
      vis.activeAnim === 'slash' &&
      now < vis.slashUntil &&
      (!isMoving || now < vis.slashCancelAfter)
    ) {
      return;
    } else if (isMoving) {
      desired = vis.isQinggong ? 'run' : 'walk';
    } else if (vis.isMeditating) {
      desired = 'sit';
    } else if (vis.isDancing) {
      desired = 'dance';
    } else {
      desired = 'idle';
    }

    if (vis.activeAnim === desired) return;
    vis.activeAnim = desired;

    const targetAg =
      desired === 'fall'
        ? vis.namedAnims.fall ?? vis.namedAnims.idle
        : desired === 'run'
          ? vis.namedAnims.run ?? vis.namedAnims.walk ?? vis.namedAnims.idle
          : desired === 'walk'
            ? vis.namedAnims.walk ?? vis.namedAnims.run ?? vis.namedAnims.idle
            : desired === 'sit'
              ? vis.namedAnims.sit ?? vis.namedAnims.idle
              : desired === 'dance'
                ? vis.namedAnims.dance ?? vis.namedAnims.idle
                : vis.namedAnims.idle;

    for (const ag of vis.animGroups) {
      if (ag !== targetAg) ag.stop();
    }
    for (const sg of Object.values(vis.slashGroups)) {
      if (sg && sg !== targetAg) sg.stop();
    }
    targetAg?.start(true);
  }

  private triggerHotbarSkillSlot(index: number): void {
    const skillId = this.localHotbar?.skills[index];
    if (skillId) {
      this.triggerSkillHotkey(skillId);
    }
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    if (e.repeat) return;
    switch (e.code) {
      case 'KeyA':
        this.triggerHotbarSkillSlot(0);
        break;
      case 'KeyS':
        this.triggerHotbarSkillSlot(1);
        break;
      case 'KeyD':
        this.triggerHotbarSkillSlot(2);
        break;
      case 'KeyF':
        this.triggerHotbarSkillSlot(3);
        break;
      case 'KeyG':
        this.triggerHotbarSkillSlot(4);
        break;
      case 'KeyZ':
        this.callbacks.onToggleMeditate?.();
        break;
      case 'KeyN':
        this.callbacks.onToggleDance?.();
        break;
      case 'KeyX':
        this.callbacks.onQuickUseItem?.('return_scroll');
        break;
      case 'KeyC':
        this.callbacks.onQuickUseItem?.(
          this.localHotbar?.mpPotionId ?? 'mp_potion_small',
        );
        break;
      case 'KeyV':
        this.callbacks.onQuickUseItem?.(
          this.localHotbar?.hpPotionId ?? 'hp_potion_small',
        );
        break;
      case 'KeyQ':
        this.callbacks.onToggleQinggong?.();
        break;
      case 'KeyE': {
        const local = this.visuals.players.get(this.localSessionId);
        if (local) {
          const snap = this.buildHudSnapshot(local);
          this.callbacks.onPickupLoot?.(snap.nearestLootId ?? '');
        }
        break;
      }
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

  private handleResize = (): void => {
    this.engine.resize();
  };

  get latestZoneState(): ZoneStateLike | null {
    return this.latestState;
  }

  private handleContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private handleWindowBlur = (): void => {
    this.isLeftGroundHeld = false;
    this.camera.inertialAlphaOffset = 0;
    this.camera.inertialBetaOffset = 0;
  };

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.pendingTimedVfx = [];
    this.canvas.removeEventListener('contextmenu', this.handleContextMenu);
    this.scene.onPointerObservable.removeCallback(this.handlePointer);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('blur', this.handleWindowBlur);
    window.removeEventListener('resize', this.handleResize);
    this.disposeWorld?.();
    this.visuals.dispose();
    this.vfx.dispose();
    this.scene.dispose();
    this.engine.dispose();
  }
}
