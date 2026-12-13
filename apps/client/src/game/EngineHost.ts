import {
  ArcRotateCamera,
  Engine,
  PointerEventTypes,
  Scene,
  Vector3,
  type PointerInfo,
} from '@babylonjs/core';
import {
  BASE_MOVE_SPEED,
  BLADE_SKILLS,
  clampToMap,
  getTerrainHeight,
  type AttackRequestMessage,
  type BladeSkillId,
  type CombatEvent,
  type MapId,
  type MoveInputMessage,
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
  onPickupLoot?: (lootId: string) => void;
  onNpcInteract?: (npcId: string) => void;
  onQuickUseItem?: (itemId: string) => void;
  onHotkeyPanel?: (panel: 'inventory' | 'qigong' | 'quests' | 'party' | 'map' | 'paragon') => void;
}

export class EngineHost {
  private readonly canvas: HTMLCanvasElement;
  private readonly engine: Engine;
  private readonly scene: Scene;
  private readonly camera: ArcRotateCamera;
  private mapId: MapId;
  private localSessionId: string;
  private readonly callbacks: EngineHostParams;

  private readonly keys = new Set<string>();
  private readonly visuals: EntityVisualAdapter;
  private readonly vfx: VfxPipeline;
  private disposeWorld: (() => void) | null = null;

  private selectedTarget: { kind: 'monster' | 'player' | 'npc'; id: string } | null = null;
  private pursueRequest: {
    targetType: 'monster' | 'player';
    targetId: string;
    skillId: BladeSkillId;
    range: number;
  } | null = null;

  private moveSpeed = BASE_MOVE_SPEED;
  private isAutoHuntActive = false;
  private localDead = false;
  private latestState: ZoneStateLike | null = null;

  private inputSeq = 0;
  private lastInputSentAt = 0;
  private lastHudSyncAt = 0;
  private disposed = false;

  constructor(params: EngineHostParams) {
    this.canvas = params.canvas;
    this.mapId = params.mapId;
    this.localSessionId = params.localSessionId;
    this.callbacks = params;

    this.engine = new Engine(this.canvas, true, {
      preserveDrawingBuffer: false,
      stencil: true,
    });

    this.scene = new Scene(this.engine);
    this.scene.useRightHandedSystem = true;

    const spawnY = getTerrainHeight(this.mapId, params.initialX, params.initialZ);
    this.camera = new ArcRotateCamera(
      'mainCamera',
      Math.PI / 2,
      Math.PI / 3.1,
      21,
      new Vector3(params.initialX, spawnY + 1.4, params.initialZ),
      this.scene,
    );
    this.camera.lowerRadiusLimit = 8;
    this.camera.upperRadiusLimit = 46;
    this.camera.lowerBetaLimit = 0.35;
    this.camera.upperBetaLimit = Math.PI / 2.15;
    this.camera.attachControl(this.canvas, true);

    this.vfx = new VfxPipeline(
      this.scene,
      () => this.mapId,
      this.canvas.parentElement ?? document.body,
    );
    this.visuals = new EntityVisualAdapter(this.scene);

    this.disposeWorld = buildZoneWorld(this.scene, this.mapId);
    this.visuals.buildNpcs(this.mapId);

    this.scene.onPointerObservable.add(this.handlePointer);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('resize', this.handleResize);

    this.engine.runRenderLoop(() => {
      if (this.disposed) return;
      const dt = Math.min(0.05, this.engine.getDeltaTime() / 1000);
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

    this.disposeWorld?.();
    this.visuals.clearDynamicEntities();
    this.disposeWorld = buildZoneWorld(this.scene, mapId);
    this.visuals.buildNpcs(mapId);

    const y = getTerrainHeight(mapId, x, z);
    this.camera.target.set(x, y + 1.4, z);
  }

  setLocalSessionId(localSessionId: string): void {
    this.localSessionId = localSessionId;
  }

  syncZoneState(state: ZoneStateLike): void {
    if (this.disposed || !state?.players) return;
    this.latestState = state;
    this.visuals.syncState(state, this.mapId, this.localSessionId);

    // 服务器权威位置校正（例如挂机移动或惊雪突刺位移）
    const serverSelf = state.players?.get(this.localSessionId);
    const localVis = this.visuals.players.get(this.localSessionId);
    if (serverSelf && localVis) {
      const drift = Math.hypot(serverSelf.x - localVis.x, serverSelf.z - localVis.z);
      if (this.isAutoHuntActive || this.localDead || drift > 2.4) {
        localVis.x = serverSelf.x;
        localVis.z = serverSelf.z;
        localVis.yaw = serverSelf.yaw;
      }
    }
  }

  setSelfMeta(meta: { moveSpeed: number; isAutoHunt: boolean; isDead: boolean }): void {
    this.moveSpeed = meta.moveSpeed;
    this.isAutoHuntActive = meta.isAutoHunt;
    this.localDead = meta.isDead;
  }

  handleCombatEvents(events: CombatEvent[]): void {
    if (this.disposed) return;
    for (const ev of events) {
      this.vfx.playCombatEvent(ev);
      if (ev.kind === 'skill') {
        for (const p of this.visuals.players.values()) {
          if (p.charId === ev.sourceId) {
            this.visuals.triggerPlayerSlashAnim(p.sessionId);
            break;
          }
        }
      }
    }
  }

  triggerSkillHotkey(skillId: BladeSkillId): void {
    if (skillId === 'blade_taxue_qinggong') {
      this.callbacks.onToggleQinggong?.();
      return;
    }
    if (skillId === 'blade_moyan_feixue') {
      this.callbacks.onActivateRage?.();
      return;
    }

    const skill = BLADE_SKILLS[skillId];
    if (!skill) return;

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
    if (pointerInfo.type !== PointerEventTypes.POINTERTAP) return;
    const ev = pointerInfo.event as PointerEvent;
    if (ev.button !== 0) return;

    const pick = pointerInfo.pickInfo;
    const meta = pick?.pickedMesh?.metadata as
      | { kind?: 'npc' | 'monster' | 'player' | 'loot'; id?: string }
      | undefined;
    if (!meta?.kind || !meta.id) return;

    if (meta.kind === 'npc') {
      this.selectedTarget = { kind: 'npc', id: meta.id };
      this.callbacks.onNpcInteract?.(meta.id);
      return;
    }
    if (meta.kind === 'loot') {
      this.callbacks.onPickupLoot?.(meta.id);
      return;
    }
    if (meta.kind === 'monster') {
      this.selectedTarget = { kind: 'monster', id: meta.id };
      this.triggerSkillHotkey('blade_putong_zhanji');
      return;
    }
    if (meta.kind === 'player') {
      this.selectedTarget = { kind: 'player', id: meta.id };
    }
  };

  private updateFrame(dt: number): void {
    const local = this.visuals.players.get(this.localSessionId);
    const now = performance.now();

    if (local) {
      let forward = 0;
      let strafe = 0;
      if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) forward += 1;
      if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) forward -= 1;
      if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) strafe -= 1;
      if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) strafe += 1;

      const hasInput = !this.localDead && (forward !== 0 || strafe !== 0);
      let moveDx = 0;
      let moveDz = 0;

      if (hasInput) {
        this.pursueRequest = null;
        const camForward = this.camera.target.subtract(this.camera.position);
        camForward.y = 0;
        if (camForward.lengthSquared() < 0.0001) {
          camForward.set(0, 0, -1);
        } else {
          camForward.normalize();
        }
        const camRight = new Vector3(-camForward.z, 0, camForward.x);
        const dir = camForward.scale(forward).add(camRight.scale(strafe));
        if (dir.lengthSquared() > 0.0001) {
          dir.normalize();
          moveDx = dir.x;
          moveDz = dir.z;
          local.yaw = Math.atan2(moveDx, moveDz);
          const next = clampToMap(
            this.mapId,
            local.x + moveDx * this.moveSpeed * dt,
            local.z + moveDz * this.moveSpeed * dt,
          );
          local.x = next.x;
          local.z = next.z;
        }
      } else if (this.pursueRequest && !this.localDead) {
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
      }

      if (now - this.lastInputSentAt >= 50) {
        this.lastInputSentAt = now;
        this.callbacks.onMoveInput({
          dx: moveDx,
          dz: moveDz,
          yaw: local.yaw,
          seq: ++this.inputSeq,
        });
      }

      const y = getTerrainHeight(this.mapId, local.x, local.z);
      local.root.position.set(local.x, y, local.z);
      local.root.rotation.y = local.yaw;
      this.camera.target.set(local.x, y + 1.4, local.z);
      this.playPlayerLocomotion(local, Math.abs(moveDx) > 0.01 || Math.abs(moveDz) > 0.01, now);

      if (now - this.lastHudSyncAt >= 100) {
        this.lastHudSyncAt = now;
        const snapshot = this.buildHudSnapshot(local);
        this.callbacks.onHudTick(
          snapshot.coords,
          snapshot.visiblePlayerCount,
          snapshot,
        );
      }
    }

    // 远端玩家平滑插值
    const alpha = Math.min(1, dt * 10);
    for (const [sid, p] of this.visuals.players.entries()) {
      if (sid === this.localSessionId) continue;
      const dist = Math.hypot(p.targetX - p.x, p.targetZ - p.z);
      p.x += (p.targetX - p.x) * alpha;
      p.z += (p.targetZ - p.z) * alpha;
      const y = getTerrainHeight(this.mapId, p.x, p.z);
      p.root.position.set(p.x, y, p.z);
      p.root.rotation.y = p.targetYaw;
      this.playPlayerLocomotion(p, dist > 0.08, now);
    }

    // 怪物平滑插值
    for (const m of this.visuals.monsters.values()) {
      if (m.state === 'dead') continue;
      m.x += (m.targetX - m.x) * alpha;
      m.z += (m.targetZ - m.z) * alpha;
      const y = getTerrainHeight(this.mapId, m.x, m.z);
      m.root.position.set(m.x, y, m.z);
      m.root.rotation.y = m.targetYaw;
    }

    // 掉落物轻微旋转悬浮
    for (const l of this.visuals.loots.values()) {
      l.root.rotation.y += dt * 1.8;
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
    let nearestLootDist = 6.5;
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
    if (vis.activeAnim === 'slash' && now < vis.slashUntil) {
      return;
    }
    const desired: 'idle' | 'run' = isMoving ? 'run' : 'idle';
    if (vis.activeAnim === desired) return;
    vis.activeAnim = desired;
    for (const ag of vis.animGroups) {
      const lower = ag.name.toLowerCase();
      if (desired === 'run' && (lower.includes('run') || lower.includes('walk'))) {
        ag.start(true);
      } else if (desired === 'idle' && lower.includes('idle')) {
        ag.start(true);
      } else {
        ag.stop();
      }
    }
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    this.keys.add(e.code);

    if (e.repeat) return;
    switch (e.code) {
      case 'Space':
        e.preventDefault();
        this.triggerSkillHotkey('blade_putong_zhanji');
        break;
      case 'Digit1':
        this.triggerSkillHotkey('blade_duanshan_zhongpi');
        break;
      case 'Digit2':
        this.triggerSkillHotkey('blade_jifeng_sanlianzhan');
        break;
      case 'KeyR':
        this.triggerSkillHotkey('blade_jingxue_tucizhan');
        break;
      case 'Digit3':
        this.triggerSkillHotkey('blade_zhenyue_zhanhou');
        break;
      case 'Digit4':
        this.triggerSkillHotkey('blade_moxue_xuanfengzhan');
        break;
      case 'Digit5':
        this.triggerSkillHotkey('blade_duanxue_liedizhan');
        break;
      case 'Digit6':
        this.triggerSkillHotkey('blade_taxue_qinggong');
        break;
      case 'KeyF':
        this.triggerSkillHotkey('blade_moyan_feixue');
        break;
      case 'KeyZ':
        this.callbacks.onToggleMeditate?.();
        break;
      case 'KeyG': {
        const local = this.visuals.players.get(this.localSessionId);
        if (local) {
          const snap = this.buildHudSnapshot(local);
          if (snap.nearestLootId) this.callbacks.onPickupLoot?.(snap.nearestLootId);
        }
        break;
      }
      case 'Digit7':
        this.callbacks.onQuickUseItem?.('hp_potion_small');
        break;
      case 'Digit8':
        this.callbacks.onQuickUseItem?.('mp_potion_small');
        break;
      case 'Digit9':
        this.callbacks.onQuickUseItem?.('return_scroll');
        break;
      case 'KeyB':
        this.callbacks.onHotkeyPanel?.('inventory');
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

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handleResize = (): void => {
    this.engine.resize();
  };

  get latestZoneState(): ZoneStateLike | null {
    return this.latestState;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.scene.onPointerObservable.removeCallback(this.handlePointer);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('resize', this.handleResize);
    this.disposeWorld?.();
    this.visuals.dispose();
    this.vfx.dispose();
    this.scene.dispose();
    this.engine.dispose();
  }
}
