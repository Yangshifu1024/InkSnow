import {
  Component,
  Suspense,
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import gsap from 'gsap';
import * as THREE from 'three';
import {
  ALL_SKILLS,
  BASE_MOVE_SPEED,
  SKILL_ORDER_BY_SECT,
  clampToMap,
  getTerrainHeight,
  type AnySkillId,
  type CombatEvent,
  type HotbarConfig,
  type MapId,
  type SectId,
} from '@inksnow/shared';
import type { ZoneStateLike } from '../net/colyseusClient.js';
import {
  EntityVisualAdapter,
  type PlayerAnimKey,
  type PlayerVisualEntity,
} from './EntityVisualAdapter.js';
import {
  resolveLocomotionAnim,
  resolveLocomotionTimeScale,
} from './BladeAnimLoader.js';
import { FramePacer } from './FramePacer.js';
import { ScenePostProcessing } from './ScenePostProcessing.js';
import { VfxPipeline } from './VfxPipeline.js';
import { ZonePhysicsWorld, type ZonePhysicsApi } from './ZonePhysicsWorld.js';
import { buildZoneWorld, type ZoneWorldBuildResult } from './ZoneSceneBuilder.js';
import { applyCameraOrbitDelta, setSphericalCameraPosition } from './cameraOrbit.js';
import { createAdaptiveRenderer } from './rendererFactory.js';
import { useHudStore } from '../state/hudStore.js';
import type {
  ActiveRendererBackend,
  EngineHudSnapshot,
  MinimapEntityDot,
  SelectedTargetHud,
  WorldCallbacks,
  WorldCanvasHandle,
  WorldSelfMeta,
} from './types.js';

interface WorldCanvasProps {
  mapId: MapId;
  localSessionId: string;
  initialX: number;
  initialZ: number;
  initialSelfMeta: WorldSelfMeta;
  callbacks: WorldCallbacks;
  onBackendChange?: (backend: ActiveRendererBackend) => void;
  onReady?: (handle: WorldCanvasHandle) => void;
}

class CanvasErrorBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    return this.state.hasError ? this.props.fallback : this.props.children;
  }
}

interface WorldSceneControllerProps {
  mapId: MapId;
  localSessionId: string;
  initialX: number;
  initialZ: number;
  initialSelfMeta: WorldSelfMeta;
  callbacks: WorldCallbacks;
  physicsRef: React.MutableRefObject<ZonePhysicsApi | null>;
  onMapIdChange: (mapId: MapId, spawnX: number, spawnZ: number) => void;
  bindHandle: (handle: WorldCanvasHandle) => void;
  onReady?: (handle: WorldCanvasHandle) => void;
}

function WorldSceneController({
  mapId: propMapId,
  localSessionId: propSessionId,
  initialX,
  initialZ,
  initialSelfMeta,
  callbacks,
  physicsRef,
  onMapIdChange,
  bindHandle,
  onReady,
}: WorldSceneControllerProps) {
  const { gl, scene, camera } = useThree();

  const callbacksRef = useRef(callbacks);
  callbacksRef.current = callbacks;

  const mapIdRef = useRef<MapId>(propMapId);
  const localSessionIdRef = useRef<string>(propSessionId);

  const worldRef = useRef<ZoneWorldBuildResult | null>(null);
  const visualsRef = useRef<EntityVisualAdapter | null>(null);
  const vfxRef = useRef<VfxPipeline | null>(null);
  const latestStateRef = useRef<ZoneStateLike | null>(null);

  const selectedTargetRef = useRef<{ kind: 'monster' | 'player' | 'npc'; id: string } | null>(null);
  const pursueRequestRef = useRef<{
    targetType: 'monster' | 'player';
    targetId: string;
    skillId: AnySkillId;
    range: number;
  } | null>(null);
  const moveTargetRef = useRef<{
    x: number;
    z: number;
    stopDist: number;
    onArrive?: () => void;
  } | null>(null);
  const isLeftGroundHeldRef = useRef(false);
  const lastHoldPickAtRef = useRef(0);
  const autoAttackTargetRef = useRef<{ targetType: 'monster'; targetId: string } | null>(null);
  const lastAutoBasicAttackAtRef = useRef(0);

  const localSectRef = useRef<SectId>(initialSelfMeta.sect ?? 'blade');
  const localHotbarRef = useRef<HotbarConfig | null>(initialSelfMeta.hotbar ?? null);
  const moveSpeedRef = useRef(initialSelfMeta.moveSpeed || BASE_MOVE_SPEED);
  const isAutoHuntActiveRef = useRef(initialSelfMeta.isAutoHunt);
  const localDeadRef = useRef(initialSelfMeta.isDead);
  const isStallingRef = useRef(Boolean(initialSelfMeta.isStalling));

  const serverTargetXRef = useRef(initialX);
  const serverTargetZRef = useRef(initialZ);
  const serverTargetYawRef = useRef(0);
  const hasServerPosRef = useRef(false);
  const autoHuntMovingUntilRef = useRef(0);

  const inputSeqRef = useRef(0);
  const lastInputSentAtRef = useRef(0);
  const wasMovingLocalRef = useRef(false);
  const stoppedMovingAtRef = useRef(0);
  const lastSentMovingRef = useRef(false);
  const lastHudSyncAtRef = useRef(0);
  const lastHudFingerprintRef = useRef('');
  const pendingTimedVfxRef = useRef<Array<{ fireAt: number; run: () => void }>>([]);

  // 球面相机控制状态（零惯性右键拖拽 + 滚轮缩放 + PointerLock 自由视角 + GSAP 试穿平滑过渡）
  const camStateRef = useRef({
    alpha: Math.PI / 2,
    beta: Math.PI / 3.1,
    radius: 21,
    tryOnBlend: 0,
    tryOnMode: false,
    savedNormalRadius: 21,
    savedNormalBeta: Math.PI / 3.1,
    targetX: initialX,
    targetY: getTerrainHeight(propMapId, initialX, initialZ) + 1.9,
    targetZ: initialZ,
  });

  const dragStateRef = useRef({
    isRightDragging: false,
    lastX: 0,
    lastY: 0,
    pinchDist: 0,
    touchDragging: false,
    touchLastX: 0,
    touchLastY: 0,
  });

  const raycasterRef = useRef(new THREE.Raycaster());
  const ndcScratchRef = useRef(new THREE.Vector2());
  const localPosScratchRef = useRef(new THREE.Vector3());

  const findNearestAliveMonster = useCallback(() => {
    const visuals = visualsRef.current;
    if (!visuals) return null;
    const local = visuals.players.get(localSessionIdRef.current);
    if (!local) return null;
    let best: (typeof visuals.monsters extends Map<string, infer V> ? V : never) | null = null;
    let bestDist = 45;
    for (const m of visuals.monsters.values()) {
      if (m.state === 'dead' || m.hp <= 0) continue;
      const d = Math.hypot(m.x - local.x, m.z - local.z);
      if (d < bestDist) {
        bestDist = d;
        best = m;
      }
    }
    return best;
  }, []);

  const buildHudSnapshot = useCallback((local: PlayerVisualEntity): EngineHudSnapshot => {
    const visuals = visualsRef.current;
    const minimapDots: MinimapEntityDot[] = [];
    if (visuals) {
      for (const npc of visuals.npcs.values()) {
        minimapDots.push({ id: npc.id, kind: 'npc', name: npc.name, x: npc.x, z: npc.z });
      }
      for (const p of visuals.players.values()) {
        if (p.isLocal) continue;
        minimapDots.push({ id: p.charId, kind: 'player', name: p.name, x: p.x, z: p.z });
      }
      for (const m of visuals.monsters.values()) {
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

    let nearestLootId: string | null = null;
    let nearestLootDist = 8.0;
    if (visuals) {
      for (const l of visuals.loots.values()) {
        const d = Math.hypot(l.x - local.x, l.z - local.z);
        if (d <= nearestLootDist) {
          nearestLootDist = d;
          nearestLootId = l.id;
        }
      }
    }

    let selectedTarget: SelectedTargetHud | null = null;
    if (visuals && selectedTargetRef.current?.kind === 'monster') {
      const m = visuals.monsters.get(selectedTargetRef.current.id);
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
    } else if (visuals && selectedTargetRef.current?.kind === 'player') {
      for (const p of visuals.players.values()) {
        if (p.charId === selectedTargetRef.current.id) {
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
      yaw: Number(local.yaw.toFixed(3)),
      visiblePlayerCount: Math.max(1, visuals?.players.size ?? 1),
      selectedTarget,
      minimapDots,
      nearestLootId,
    };
  }, []);

  const triggerSkillHotkey = useCallback(
    (skillId: AnySkillId) => {
      const skill = ALL_SKILLS[skillId];
      if (!skill) return;
      if (skill.isToggle) {
        callbacksRef.current.onToggleQinggong?.();
        return;
      }
      if (skill.isBurst) {
        callbacksRef.current.onActivateRage?.();
        return;
      }

      const visuals = visualsRef.current;
      let targetType: 'monster' | 'player' = 'monster';
      let targetId = '';

      if (selectedTargetRef.current?.kind === 'monster' && visuals) {
        const m = visuals.monsters.get(selectedTargetRef.current.id);
        if (m && m.state !== 'dead' && m.hp > 0) {
          targetType = 'monster';
          targetId = m.id;
        }
      } else if (selectedTargetRef.current?.kind === 'player') {
        targetType = 'player';
        targetId = selectedTargetRef.current.id;
      }

      if (!targetId) {
        const nearest = findNearestAliveMonster();
        if (!nearest) return;
        selectedTargetRef.current = { kind: 'monster', id: nearest.id };
        targetType = 'monster';
        targetId = nearest.id;
      }

      moveTargetRef.current = null;
      pursueRequestRef.current = {
        targetType,
        targetId,
        skillId,
        range: skill.range,
      };
    },
    [findNearestAliveMonster],
  );

  // 初始化世界、实体视觉、VFX 与输入事件
  useEffect(() => {
    const canvas = gl.domElement;
    const hostParent = canvas.parentElement ?? document.body;

    const vfx = new VfxPipeline(
      scene,
      () => camera,
      () => gl.domElement,
      () => mapIdRef.current,
      hostParent,
    );
    const visuals = new EntityVisualAdapter(scene);
    const world = buildZoneWorld(scene, gl, mapIdRef.current);
    visuals.buildNpcs(mapIdRef.current);
    raycasterRef.current.layers.enable(1);

    vfxRef.current = vfx;
    visualsRef.current = visuals;
    worldRef.current = world;

    const handle: WorldCanvasHandle = {
      setSelfMeta: (meta) => {
        if (meta.sect) localSectRef.current = meta.sect;
        if (meta.hotbar) localHotbarRef.current = meta.hotbar;
        const wasAutoHunt = isAutoHuntActiveRef.current;
        moveSpeedRef.current = meta.moveSpeed;
        isAutoHuntActiveRef.current = meta.isAutoHunt;
        localDeadRef.current = meta.isDead;
        isStallingRef.current = Boolean(meta.isStalling);
        if ((!wasAutoHunt && meta.isAutoHunt) || meta.isDead || isStallingRef.current) {
          autoAttackTargetRef.current = null;
          moveTargetRef.current = null;
          pursueRequestRef.current = null;
          autoHuntMovingUntilRef.current = 0;
        } else if (!meta.isAutoHunt) {
          autoHuntMovingUntilRef.current = 0;
        }
      },
      syncZoneState: (state) => {
        if (!state?.players || !visualsRef.current) return;
        latestStateRef.current = state;
        visualsRef.current.syncState(state, mapIdRef.current, localSessionIdRef.current);

        const serverSelf = state.players.get(localSessionIdRef.current);
        const localVis = visualsRef.current.players.get(localSessionIdRef.current);
        if (serverSelf && localVis) {
          const serverStep = hasServerPosRef.current
            ? Math.hypot(
                serverSelf.x - serverTargetXRef.current,
                serverSelf.z - serverTargetZRef.current,
              )
            : 0;
          serverTargetXRef.current = serverSelf.x;
          serverTargetZRef.current = serverSelf.z;
          serverTargetYawRef.current = serverSelf.yaw;
          hasServerPosRef.current = true;
          const drift = Math.hypot(serverSelf.x - localVis.x, serverSelf.z - localVis.z);
          if (isAutoHuntActiveRef.current) {
            if (serverStep > 0.02) {
              autoHuntMovingUntilRef.current = performance.now() + 140;
            } else if (drift <= 0.06) {
              autoHuntMovingUntilRef.current = 0;
            }
          }
          if (localDeadRef.current || drift > 8.0) {
            localVis.x = serverSelf.x;
            localVis.z = serverSelf.z;
            localVis.yaw = serverSelf.yaw;
            moveTargetRef.current = null;
            const snapY = getTerrainHeight(mapIdRef.current, localVis.x, localVis.z);
            physicsRef.current?.syncKinematicPosition(localVis.x, snapY, localVis.z);
          }
        }
      },
      handleCombatEvents: (events: CombatEvent[]) => {
        const now = performance.now();
        const curVisuals = visualsRef.current;
        const curVfx = vfxRef.current;
        if (!curVisuals || !curVfx) return;

        for (const ev of events) {
          if (ev.kind === 'skill') {
            let matchedPlayer: PlayerVisualEntity | undefined;
            for (const p of curVisuals.players.values()) {
              if (p.charId === ev.sourceId) {
                matchedPlayer = p;
                break;
              }
            }
            if (matchedPlayer) {
              curVisuals.triggerPlayerSlashAnim(matchedPlayer.sessionId, {
                reuseWithinMs: matchedPlayer.isLocal ? 320 : 0,
              });
              const fireAt = matchedPlayer.slashVfxAt;
              const clipKey = matchedPlayer.slashClipKey;
              const sessionId = matchedPlayer.sessionId;
              const fireSkillFx = () => {
                curVfx.playCombatEvent(ev);
                const cur = curVisuals.players.get(sessionId);
                if (!cur || cur.isDead) return;
                const terrainY = getTerrainHeight(mapIdRef.current, cur.x, cur.z);
                curVfx.spawnWeaponSlashArc(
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
                pendingTimedVfxRef.current.push({ fireAt, run: fireSkillFx });
              }
            } else {
              curVfx.playCombatEvent(ev);
            }
          } else if (ev.kind === 'damage') {
            let windupAt = 0;
            for (const p of curVisuals.players.values()) {
              if (p.charId === ev.sourceId && p.activeAnim === 'slash' && now < p.slashVfxAt) {
                windupAt = p.slashVfxAt;
                break;
              }
            }
            if (windupAt > now + 16) {
              pendingTimedVfxRef.current.push({
                fireAt: windupAt,
                run: () => curVfx.playCombatEvent(ev),
              });
            } else {
              curVfx.playCombatEvent(ev);
            }
          } else {
            curVfx.playCombatEvent(ev);
          }
        }
      },
      rebuildMap: (nextMapId, nextSessionId, x, z) => {
        mapIdRef.current = nextMapId;
        if (nextSessionId) {
          localSessionIdRef.current = nextSessionId;
        }
        selectedTargetRef.current = null;
        pursueRequestRef.current = null;
        moveTargetRef.current = null;
        isLeftGroundHeldRef.current = false;
        autoAttackTargetRef.current = null;
        hasServerPosRef.current = false;
        serverTargetYawRef.current = 0;
        autoHuntMovingUntilRef.current = 0;
        lastInputSentAtRef.current = 0;
        wasMovingLocalRef.current = false;
        stoppedMovingAtRef.current = 0;
        lastSentMovingRef.current = false;
        pendingTimedVfxRef.current = [];

        worldRef.current?.dispose();
        visualsRef.current?.clearDynamicEntities();
        worldRef.current = buildZoneWorld(scene, gl, nextMapId);
        visualsRef.current?.buildNpcs(nextMapId);

        const y = getTerrainHeight(nextMapId, x, z);
        camStateRef.current.targetX = x;
        camStateRef.current.targetY = y + 1.9;
        camStateRef.current.targetZ = z;
        onMapIdChange(nextMapId, x, z);
        physicsRef.current?.syncKinematicPosition(x, y, z);
      },
      setLocalSessionId: (nextSessionId) => {
        localSessionIdRef.current = nextSessionId;
      },
      setTryOnCameraMode: (enabled) => {
        const cam = camStateRef.current;
        if (cam.tryOnMode === enabled) return;
        if (enabled) {
          cam.savedNormalRadius = cam.radius;
          cam.savedNormalBeta = cam.beta;
        }
        cam.tryOnMode = enabled;
        gsap.to(cam, {
          tryOnBlend: enabled ? 1 : 0,
          radius: enabled ? 8.2 : cam.savedNormalRadius,
          beta: enabled ? 1.28 : cam.savedNormalBeta,
          duration: 0.45,
          ease: 'power2.out',
          overwrite: 'auto',
        });
      },
      triggerSkillHotkey,
      moveToWorld: (x, z) => {
        if (localDeadRef.current || isStallingRef.current) return;
        const dest = clampToMap(mapIdRef.current, x, z);
        pursueRequestRef.current = null;
        autoAttackTargetRef.current = null;
        moveTargetRef.current = { x: dest.x, z: dest.z, stopDist: 0.6 };
        lastInputSentAtRef.current = 0;
        vfxRef.current?.spawnMoveIndicator(dest.x, dest.z);
      },
    };

    bindHandle(handle);
    onReady?.(handle);

    const updateNdcFromClient = (clientX: number, clientY: number) => {
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(1, rect.width);
      const h = Math.max(1, rect.height);
      ndcScratchRef.current.set(
        ((clientX - rect.left) / w) * 2 - 1,
        -((clientY - rect.top) / h) * 2 + 1,
      );
    };

    const pickTerrainPoint = (clientX: number, clientY: number): THREE.Vector3 | null => {
      const terrain = worldRef.current?.terrainMesh;
      if (!terrain) return null;
      updateNdcFromClient(clientX, clientY);
      raycasterRef.current.setFromCamera(ndcScratchRef.current, camera);
      const hits = raycasterRef.current.intersectObject(terrain, false);
      return hits[0]?.point ?? null;
    };

    const pickEntity = (
      clientX: number,
      clientY: number,
    ): { kind: 'npc' | 'monster' | 'player' | 'loot' | 'stall'; id: string } | null => {
      const curVisuals = visualsRef.current;
      if (!curVisuals) return null;
      updateNdcFromClient(clientX, clientY);
      raycasterRef.current.setFromCamera(ndcScratchRef.current, camera);
      const targets: THREE.Object3D[] = [];
      for (const npc of curVisuals.npcs.values()) targets.push(npc.root);
      for (const m of curVisuals.monsters.values()) {
        if (m.root.visible) targets.push(m.root);
      }
      for (const p of curVisuals.players.values()) {
        if (!p.isLocal || p.stallNode) targets.push(p.root);
      }
      for (const l of curVisuals.loots.values()) targets.push(l.root);

      const hits = raycasterRef.current.intersectObjects(targets, true);
      for (const hit of hits) {
        const meta = hit.object.userData?.pickMeta as
          | { kind?: 'npc' | 'monster' | 'player' | 'loot' | 'stall'; id?: string }
          | undefined;
        if (meta?.kind && meta.id) {
          return { kind: meta.kind, id: meta.id };
        }
      }
      return null;
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button === 1) {
        e.preventDefault();
        if (document.pointerLockElement === canvas) {
          document.exitPointerLock?.();
        } else {
          void canvas.requestPointerLock?.();
        }
        return;
      }

      if (e.button === 2) {
        dragStateRef.current.isRightDragging = true;
        dragStateRef.current.lastX = e.clientX;
        dragStateRef.current.lastY = e.clientY;
        return;
      }

      if (e.button !== 0 || localDeadRef.current) return;

      const curVisuals = visualsRef.current;
      if (!curVisuals) return;

      const meta = pickEntity(e.clientX, e.clientY);
      if (meta) {
        isLeftGroundHeldRef.current = false;
        const local = curVisuals.players.get(localSessionIdRef.current);

        if (meta.kind === 'npc') {
          const npcId = meta.id;
          autoAttackTargetRef.current = null;
          selectedTargetRef.current = { kind: 'npc', id: npcId };
          const npc = curVisuals.npcs.get(npcId);
          if (local && npc && Math.hypot(npc.x - local.x, npc.z - local.z) > 6.0) {
            pursueRequestRef.current = null;
            moveTargetRef.current = {
              x: npc.x,
              z: npc.z,
              stopDist: 4.5,
              onArrive: () => callbacksRef.current.onNpcInteract?.(npcId),
            };
            lastInputSentAtRef.current = 0;
          } else {
            moveTargetRef.current = null;
            callbacksRef.current.onNpcInteract?.(npcId);
          }
          return;
        }
        if (meta.kind === 'loot') {
          const lootId = meta.id;
          autoAttackTargetRef.current = null;
          const loot = curVisuals.loots.get(lootId);
          if (local && loot && Math.hypot(loot.x - local.x, loot.z - local.z) > 7.5) {
            pursueRequestRef.current = null;
            moveTargetRef.current = {
              x: loot.x,
              z: loot.z,
              stopDist: 5.5,
              onArrive: () => callbacksRef.current.onPickupLoot?.(lootId),
            };
            lastInputSentAtRef.current = 0;
          } else {
            moveTargetRef.current = null;
            callbacksRef.current.onPickupLoot?.(lootId);
          }
          return;
        }
        if (meta.kind === 'monster') {
          moveTargetRef.current = null;
          pursueRequestRef.current = null;
          selectedTargetRef.current = { kind: 'monster', id: meta.id };
          autoAttackTargetRef.current = { targetType: 'monster', targetId: meta.id };
          lastAutoBasicAttackAtRef.current = 0;
          lastInputSentAtRef.current = 0;
          return;
        }
        if (meta.kind === 'stall') {
          const ownerCharId = meta.id;
          autoAttackTargetRef.current = null;
          pursueRequestRef.current = null;
          let targetPlayer: PlayerVisualEntity | undefined;
          for (const p of curVisuals.players.values()) {
            if (p.charId === ownerCharId) {
              targetPlayer = p;
              break;
            }
          }
          if (
            !isStallingRef.current &&
            local &&
            targetPlayer &&
            Math.hypot(targetPlayer.x - local.x, targetPlayer.z - local.z) > 12.0
          ) {
            moveTargetRef.current = {
              x: targetPlayer.x,
              z: targetPlayer.z,
              stopDist: 6.0,
              onArrive: () => callbacksRef.current.onStallInspect?.(ownerCharId),
            };
            lastInputSentAtRef.current = 0;
          } else {
            moveTargetRef.current = null;
            callbacksRef.current.onStallInspect?.(ownerCharId);
          }
          return;
        }
        if (meta.kind === 'player') {
          selectedTargetRef.current = { kind: 'player', id: meta.id };
          for (const p of curVisuals.players.values()) {
            if (p.charId === meta.id && p.stallTitle) {
              callbacksRef.current.onStallInspect?.(meta.id);
              break;
            }
          }
          return;
        }
      }

      if (isStallingRef.current) return;

      const groundPoint = pickTerrainPoint(e.clientX, e.clientY);
      if (groundPoint) {
        let nearMonsterId: string | null = null;
        let nearDist = 1.25;
        for (const m of curVisuals.monsters.values()) {
          if (m.state === 'dead' || m.hp <= 0) continue;
          const d = Math.hypot(m.x - groundPoint.x, m.z - groundPoint.z);
          if (d < nearDist) {
            nearDist = d;
            nearMonsterId = m.id;
          }
        }
        if (nearMonsterId) {
          isLeftGroundHeldRef.current = false;
          moveTargetRef.current = null;
          pursueRequestRef.current = null;
          selectedTargetRef.current = { kind: 'monster', id: nearMonsterId };
          autoAttackTargetRef.current = { targetType: 'monster', targetId: nearMonsterId };
          lastAutoBasicAttackAtRef.current = 0;
          lastInputSentAtRef.current = 0;
          return;
        }

        const dest = clampToMap(mapIdRef.current, groundPoint.x, groundPoint.z);
        pursueRequestRef.current = null;
        autoAttackTargetRef.current = null;
        moveTargetRef.current = { x: dest.x, z: dest.z, stopDist: 0.45 };
        isLeftGroundHeldRef.current = true;
        lastHoldPickAtRef.current = performance.now();
        lastInputSentAtRef.current = 0;
        vfxRef.current?.spawnMoveIndicator(dest.x, dest.z);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (document.pointerLockElement === canvas) {
        applyCameraOrbitDelta(camStateRef.current, e.movementX, e.movementY, 165, 185);
        return;
      }

      if (dragStateRef.current.isRightDragging) {
        const dx = e.clientX - dragStateRef.current.lastX;
        const dy = e.clientY - dragStateRef.current.lastY;
        dragStateRef.current.lastX = e.clientX;
        dragStateRef.current.lastY = e.clientY;
        applyCameraOrbitDelta(camStateRef.current, dx, dy, 165, 185);
        return;
      }

      if (!isLeftGroundHeldRef.current || localDeadRef.current || isStallingRef.current) return;
      const now = performance.now();
      if (now - lastHoldPickAtRef.current < 80) return;
      lastHoldPickAtRef.current = now;

      const groundPoint = pickTerrainPoint(e.clientX, e.clientY);
      if (groundPoint) {
        const dest = clampToMap(mapIdRef.current, groundPoint.x, groundPoint.z);
        pursueRequestRef.current = null;
        autoAttackTargetRef.current = null;
        moveTargetRef.current = { x: dest.x, z: dest.z, stopDist: 0.45 };
        lastInputSentAtRef.current = 0;
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.button === 0) {
        isLeftGroundHeldRef.current = false;
      } else if (e.button === 2) {
        dragStateRef.current.isRightDragging = false;
      }
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const cam = camStateRef.current;
      const minR = cam.tryOnMode ? 3.2 : 5;
      const step = Math.sign(e.deltaY) * 0.1 * cam.radius;
      cam.radius = Math.max(minR, Math.min(70, cam.radius + step));
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        dragStateRef.current.pinchDist = Math.hypot(dx, dy);
        dragStateRef.current.touchDragging = false;
      } else if (e.touches.length === 1) {
        dragStateRef.current.touchDragging = true;
        dragStateRef.current.touchLastX = e.touches[0].clientX;
        dragStateRef.current.touchLastY = e.touches[0].clientY;
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        const dist = Math.hypot(dx, dy);
        const delta = dist - dragStateRef.current.pinchDist;
        dragStateRef.current.pinchDist = dist;
        const cam = camStateRef.current;
        const minR = cam.tryOnMode ? 3.2 : 5;
        cam.radius = Math.max(minR, Math.min(70, cam.radius - delta * 0.05));
      } else if (e.touches.length === 1 && dragStateRef.current.touchDragging) {
        const dx = e.touches[0].clientX - dragStateRef.current.touchLastX;
        const dy = e.touches[0].clientY - dragStateRef.current.touchLastY;
        dragStateRef.current.touchLastX = e.touches[0].clientX;
        dragStateRef.current.touchLastY = e.touches[0].clientY;
        if (Math.hypot(dx, dy) > 2) {
          applyCameraOrbitDelta(camStateRef.current, dx, dy, 200, 220);
        }
      }
    };

    const onTouchEnd = () => {
      dragStateRef.current.touchDragging = false;
      dragStateRef.current.pinchDist = 0;
    };

    const onContextMenu = (e: MouseEvent) => e.preventDefault();

    const onWindowBlur = () => {
      isLeftGroundHeldRef.current = false;
      dragStateRef.current.isRightDragging = false;
      if (document.pointerLockElement === canvas) {
        document.exitPointerLock?.();
      }
    };

    const triggerHotbarSkillSlot = (index: number) => {
      const skillId = localHotbarRef.current?.skills[index];
      if (skillId) triggerSkillHotkey(skillId);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const targetEl = e.target as HTMLElement | null;
      const tag = targetEl?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || targetEl?.isContentEditable) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.repeat) return;

      switch (e.code) {
        case 'KeyA':
          triggerHotbarSkillSlot(0);
          break;
        case 'KeyS':
          triggerHotbarSkillSlot(1);
          break;
        case 'KeyD':
          triggerHotbarSkillSlot(2);
          break;
        case 'KeyF':
          triggerHotbarSkillSlot(3);
          break;
        case 'KeyG':
          triggerHotbarSkillSlot(4);
          break;
        case 'KeyZ':
          callbacksRef.current.onToggleMeditate?.();
          break;
        case 'KeyN':
          callbacksRef.current.onToggleDance?.();
          break;
        case 'KeyX':
          callbacksRef.current.onQuickUseItem?.('return_scroll');
          break;
        case 'KeyC':
          callbacksRef.current.onQuickUseItem?.(
            localHotbarRef.current?.mpPotionId ?? 'mp_potion_small',
          );
          break;
        case 'KeyV':
          callbacksRef.current.onQuickUseItem?.(
            localHotbarRef.current?.hpPotionId ?? 'hp_potion_small',
          );
          break;
        case 'KeyQ':
          callbacksRef.current.onToggleQinggong?.();
          break;
        case 'KeyE': {
          const local = visualsRef.current?.players.get(localSessionIdRef.current);
          if (local) {
            const snap = buildHudSnapshot(local);
            callbacksRef.current.onPickupLoot?.(snap.nearestLootId ?? '');
          }
          break;
        }
        case 'KeyO':
          if (document.pointerLockElement === canvas) {
            document.exitPointerLock?.();
          } else {
            void canvas.requestPointerLock?.();
          }
          break;
        case 'KeyB':
          callbacksRef.current.onHotkeyPanel?.('inventory');
          break;
        case 'KeyJ':
          callbacksRef.current.onHotkeyPanel?.('skills');
          break;
        case 'KeyK':
          callbacksRef.current.onHotkeyPanel?.('qigong');
          break;
        case 'KeyP':
          callbacksRef.current.onHotkeyPanel?.('paragon');
          break;
        case 'KeyL':
          callbacksRef.current.onHotkeyPanel?.('quests');
          break;
        case 'KeyT':
          callbacksRef.current.onHotkeyPanel?.('party');
          break;
        case 'KeyM':
          callbacksRef.current.onHotkeyPanel?.('map');
          break;
        default:
          break;
      }
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('touchstart', onTouchStart, { passive: true });
    canvas.addEventListener('touchmove', onTouchMove, { passive: true });
    canvas.addEventListener('touchend', onTouchEnd);
    canvas.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('blur', onWindowBlur);

    return () => {
      gsap.killTweensOf(camStateRef.current);
      canvas.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('touchstart', onTouchStart);
      canvas.removeEventListener('touchmove', onTouchMove);
      canvas.removeEventListener('touchend', onTouchEnd);
      canvas.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('blur', onWindowBlur);

      pendingTimedVfxRef.current = [];
      worldRef.current?.dispose();
      worldRef.current = null;
      visualsRef.current?.dispose();
      visualsRef.current = null;
      vfxRef.current?.dispose();
      vfxRef.current = null;
    };
  }, [bindHandle, buildHudSnapshot, camera, gl, onMapIdChange, onReady, physicsRef, scene, triggerSkillHotkey]);

  const playPlayerLocomotion = (
    vis: PlayerVisualEntity,
    isMoving: boolean,
    now: number,
    expectedSpeedMps?: number,
  ) => {
    if (!vis.modelAttached) return;

    let desired: PlayerAnimKey;
    let initialTimeScale = 1.0;
    if (vis.isDead) {
      desired = 'fall';
    } else if (
      vis.activeAnim === 'slash' &&
      now < vis.slashUntil &&
      (!isMoving || now < vis.slashCancelAfter)
    ) {
      return;
    } else if (isMoving) {
      const candidateSpeed = Math.max(expectedSpeedMps ?? 0, vis.moveSpeedVisual);
      const speedMps = candidateSpeed > 0.2 ? candidateSpeed : BASE_MOVE_SPEED;
      desired = resolveLocomotionAnim(speedMps, vis.isQinggong);
      initialTimeScale = resolveLocomotionTimeScale(desired, speedMps, vis.isQinggong);
    } else if (vis.isMeditating) {
      desired = 'sit';
    } else if (vis.isDancing) {
      desired = 'dance';
    } else {
      desired = 'idle';
    }

    if (vis.activeAnim === desired) return;
    vis.activeAnim = desired;
    visualsRef.current?.transitionPlayerAnimAction(vis, desired, initialTimeScale);
  };

  useFrame((_, rawDelta) => {
    const visuals = visualsRef.current;
    const vfx = vfxRef.current;
    if (!visuals || !vfx || document.hidden) return;

    const dt = Math.min(0.05, rawDelta);
    const now = performance.now();
    const mapId = mapIdRef.current;
    const local = visuals.players.get(localSessionIdRef.current);

    if (local) {
      let moveDx = 0;
      let moveDz = 0;

      if (pursueRequestRef.current && !localDeadRef.current) {
        const req = pursueRequestRef.current;
        let tx: number | null = null;
        let tz: number | null = null;
        if (req.targetType === 'monster') {
          const m = visuals.monsters.get(req.targetId);
          if (m && m.state !== 'dead' && m.hp > 0) {
            tx = m.x;
            tz = m.z;
          }
        } else {
          for (const p of visuals.players.values()) {
            if (p.charId === req.targetId) {
              tx = p.x;
              tz = p.z;
              break;
            }
          }
        }

        if (tx === null || tz === null) {
          pursueRequestRef.current = null;
        } else {
          const dx = tx - local.x;
          const dz = tz - local.z;
          const dist = Math.hypot(dx, dz);
          local.yaw = Math.atan2(dx, dz);
          if (dist <= req.range) {
            callbacksRef.current.onAttackRequest?.({
              targetType: req.targetType,
              targetId: req.targetId,
              skillId: req.skillId,
            });
            visuals.triggerPlayerSlashAnim(localSessionIdRef.current);
            pursueRequestRef.current = null;
          } else {
            moveDx = dx / dist;
            moveDz = dz / dist;
            const stepX = moveDx * moveSpeedRef.current * dt;
            const stepZ = moveDz * moveSpeedRef.current * dt;
            const next = physicsRef.current
              ? physicsRef.current.resolveStep(local.x, local.z, stepX, stepZ)
              : clampToMap(mapId, local.x + stepX, local.z + stepZ);
            local.x = next.x;
            local.z = next.z;
          }
        }
      } else if (moveTargetRef.current && !localDeadRef.current) {
        const dx = moveTargetRef.current.x - local.x;
        const dz = moveTargetRef.current.z - local.z;
        const dist = Math.hypot(dx, dz);
        if (dist <= moveTargetRef.current.stopDist) {
          const onArrive = moveTargetRef.current.onArrive;
          moveTargetRef.current = null;
          onArrive?.();
        } else {
          moveDx = dx / dist;
          moveDz = dz / dist;
          local.yaw = Math.atan2(moveDx, moveDz);
          const step = Math.min(dist, moveSpeedRef.current * dt);
          const stepX = moveDx * step;
          const stepZ = moveDz * step;
          const next = physicsRef.current
            ? physicsRef.current.resolveStep(local.x, local.z, stepX, stepZ)
            : clampToMap(mapId, local.x + stepX, local.z + stepZ);
          local.x = next.x;
          local.z = next.z;
        }
      } else if (autoAttackTargetRef.current && !localDeadRef.current) {
        const m = visuals.monsters.get(autoAttackTargetRef.current.targetId);
        if (!m || m.state === 'dead' || m.hp <= 0) {
          autoAttackTargetRef.current = null;
        } else {
          const dx = m.x - local.x;
          const dz = m.z - local.z;
          const dist = Math.hypot(dx, dz);
          local.yaw = Math.atan2(dx, dz);
          const basicId = SKILL_ORDER_BY_SECT[localSectRef.current][0];
          const basicSkill = ALL_SKILLS[basicId];
          const attackRange = basicSkill?.range ?? 3.2;
          const stopRange = Math.max(1.8, attackRange - 0.6);
          if (dist > stopRange && dist > 0.001) {
            moveDx = dx / dist;
            moveDz = dz / dist;
            const step = Math.min(
              Math.max(0, dist - Math.max(1.5, attackRange - 0.8)),
              moveSpeedRef.current * dt,
            );
            const stepX = moveDx * step;
            const stepZ = moveDz * step;
            const next = physicsRef.current
              ? physicsRef.current.resolveStep(local.x, local.z, stepX, stepZ)
              : clampToMap(mapId, local.x + stepX, local.z + stepZ);
            local.x = next.x;
            local.z = next.z;
          } else {
            const cooldownMs = Math.max(
              450,
              Math.round((basicSkill?.cooldownSec ?? 0.8) * 1000),
            );
            if (now - lastAutoBasicAttackAtRef.current >= cooldownMs) {
              lastAutoBasicAttackAtRef.current = now;
              callbacksRef.current.onAttackRequest?.({
                targetType: 'monster',
                targetId: m.id,
                skillId: basicId,
              });
              visuals.triggerPlayerSlashAnim(localSessionIdRef.current);
            }
          }
        }
      }

      const isMovingLocal = Math.abs(moveDx) > 0.01 || Math.abs(moveDz) > 0.01;
      let isMovingVisual = isMovingLocal;
      if (wasMovingLocalRef.current && !isMovingLocal) {
        stoppedMovingAtRef.current = now;
      }
      wasMovingLocalRef.current = isMovingLocal;

      if (hasServerPosRef.current && !isAutoHuntActiveRef.current && !localDeadRef.current) {
        const driftX = serverTargetXRef.current - local.x;
        const driftZ = serverTargetZRef.current - local.z;
        const drift = Math.hypot(driftX, driftZ);
        const inStopSettle = !isMovingLocal && now - stoppedMovingAtRef.current < 300;
        const softThreshold = isMovingLocal ? 1.4 : inStopSettle ? 2.2 : 0.65;
        if (drift > softThreshold) {
          const pull = Math.min(1, dt * (isMovingLocal ? 3.0 : 3.5));
          local.x += driftX * pull;
          local.z += driftZ * pull;
        }
      } else if (
        hasServerPosRef.current &&
        isAutoHuntActiveRef.current &&
        !localDeadRef.current &&
        !isMovingLocal
      ) {
        const driftX = serverTargetXRef.current - local.x;
        const driftZ = serverTargetZRef.current - local.z;
        const drift = Math.hypot(driftX, driftZ);
        const posAlpha = 1 - Math.exp(-14 * dt);
        local.x += driftX * posAlpha;
        local.z += driftZ * posAlpha;
        let yawDelta = serverTargetYawRef.current - local.yaw;
        while (yawDelta > Math.PI) yawDelta -= Math.PI * 2;
        while (yawDelta < -Math.PI) yawDelta += Math.PI * 2;
        local.yaw += yawDelta * (1 - Math.exp(-16 * dt));
        if (drift > 0.08 || now < autoHuntMovingUntilRef.current) {
          isMovingVisual = true;
        }
      }

      if (isMovingLocal) {
        if (now - lastInputSentAtRef.current >= 50) {
          lastInputSentAtRef.current = now;
          lastSentMovingRef.current = true;
          callbacksRef.current.onMoveInput({
            dx: moveDx,
            dz: moveDz,
            yaw: local.yaw,
            seq: ++inputSeqRef.current,
          });
        }
      } else if (lastSentMovingRef.current) {
        lastInputSentAtRef.current = now;
        lastSentMovingRef.current = false;
        callbacksRef.current.onMoveInput({
          dx: 0,
          dz: 0,
          yaw: local.yaw,
          seq: ++inputSeqRef.current,
        });
      }

      const y = getTerrainHeight(mapId, local.x, local.z);
      local.root.position.set(local.x, y, local.z);
      local.root.rotation.y = local.yaw;
      if (isAutoHuntActiveRef.current) {
        physicsRef.current?.syncKinematicPosition(local.x, y, local.z);
      }

      // 更新相机球面坐标位置与试穿偏移
      const cam = camStateRef.current;
      const rightOffset = 1.45 * cam.tryOnBlend;
      const offsetX = Math.sin(cam.alpha) * rightOffset;
      const offsetZ = -Math.cos(cam.alpha) * rightOffset;
      cam.targetX = local.x + offsetX;
      cam.targetY = y + 1.9 - 0.32 * cam.tryOnBlend;
      cam.targetZ = local.z + offsetZ;

      setSphericalCameraPosition(
        camera.position,
        cam.targetX,
        cam.targetY,
        cam.targetZ,
        cam.alpha,
        cam.beta,
        cam.radius,
      );
      camera.lookAt(cam.targetX, cam.targetY, cam.targetZ);

      playPlayerLocomotion(local, isMovingVisual, now, moveSpeedRef.current);

      const hudIntervalMs =
        isMovingVisual || selectedTargetRef.current || autoAttackTargetRef.current ? 150 : 250;
      if (now - lastHudSyncAtRef.current >= hudIntervalMs) {
        lastHudSyncAtRef.current = now;
        const snapshot = buildHudSnapshot(local);
        const selKey = snapshot.selectedTarget
          ? `${snapshot.selectedTarget.id}:${snapshot.selectedTarget.hp}`
          : '';
        const yawDeg = Math.round((snapshot.yaw * 180) / Math.PI);
        const dotsKey = snapshot.minimapDots
          .map((d) => `${d.id}:${Math.round(d.x)},${Math.round(d.z)}`)
          .join(';');
        const fingerprint = `${snapshot.coords.x},${snapshot.coords.z}|${yawDeg}|${snapshot.visiblePlayerCount}|${selKey}|${snapshot.nearestLootId ?? ''}|${dotsKey}`;
        if (fingerprint !== lastHudFingerprintRef.current) {
          lastHudFingerprintRef.current = fingerprint;
          callbacksRef.current.onHudTick(
            snapshot.coords,
            snapshot.visiblePlayerCount,
            snapshot,
          );
        }
      }
    } else {
      // 尚未收到本地玩家 Schema 前仍正确对齐出生点相机
      const cam = camStateRef.current;
      setSphericalCameraPosition(
        camera.position,
        cam.targetX,
        cam.targetY,
        cam.targetZ,
        cam.alpha,
        cam.beta,
        cam.radius,
      );
      camera.lookAt(cam.targetX, cam.targetY, cam.targetZ);
    }

    const alpha = Math.min(1, dt * 10);
    for (const [sid, p] of visuals.players.entries()) {
      if (sid === localSessionIdRef.current) continue;
      const dist = Math.hypot(p.targetX - p.x, p.targetZ - p.z);
      if (dist > 0.002 || Math.abs(p.root.rotation.y - p.targetYaw) > 0.002) {
        p.x += (p.targetX - p.x) * alpha;
        p.z += (p.targetZ - p.z) * alpha;
        const y = getTerrainHeight(mapId, p.x, p.z);
        p.root.position.set(p.x, y, p.z);
        p.root.rotation.y = p.targetYaw;
      }
      playPlayerLocomotion(
        p,
        dist > 0.08,
        now,
        p.moveSpeedVisual > 0.5 ? p.moveSpeedVisual : BASE_MOVE_SPEED,
      );
    }

    for (const m of visuals.monsters.values()) {
      if (!m.isAlive) continue;
      if (!m.root.visible) {
        m.x = m.targetX;
        m.z = m.targetZ;
        continue;
      }
      if (
        Math.abs(m.targetX - m.x) > 0.002 ||
        Math.abs(m.targetZ - m.z) > 0.002 ||
        Math.abs(m.root.rotation.y - m.targetYaw) > 0.002
      ) {
        m.x += (m.targetX - m.x) * alpha;
        m.z += (m.targetZ - m.z) * alpha;
        const y = getTerrainHeight(mapId, m.x, m.z);
        m.root.position.set(m.x, y, m.z);
        m.root.rotation.y = m.targetYaw;
      }
    }

    for (const l of visuals.loots.values()) {
      l.root.rotation.y += dt * 1.8;
    }

    if (local) {
      localPosScratchRef.current.copy(local.root.position);
    }
    visuals.updateFrameVisuals(dt, local ? localPosScratchRef.current : null, camera);

    if (pendingTimedVfxRef.current.length > 0) {
      const fxNow = performance.now();
      for (let i = pendingTimedVfxRef.current.length - 1; i >= 0; i--) {
        const item = pendingTimedVfxRef.current[i];
        if (fxNow >= item.fireAt) {
          pendingTimedVfxRef.current.splice(i, 1);
          item.run();
        }
      }
    }
    vfx.updateFrame(dt);
  });

  return null;
}

export const WorldCanvas = memo(
  forwardRef<WorldCanvasHandle, WorldCanvasProps>(function WorldCanvas(
    {
      mapId,
      localSessionId,
      initialX,
      initialZ,
      initialSelfMeta,
      callbacks,
      onBackendChange,
      onReady,
    },
    ref,
  ) {
    const fpsCap = useHudStore((s) => s.fpsCap);
    const [backend, setBackend] = useState<ActiveRendererBackend | null>(null);
    const [physicsMap, setPhysicsMap] = useState<{
      mapId: MapId;
      x: number;
      z: number;
    }>({ mapId, x: initialX, z: initialZ });

    const initialCamera = useMemo(
      () => ({
        fov: 46,
        near: 0.2,
        far: 1400,
        position: [initialX, 12, initialZ + 18] as [number, number, number],
      }),
      [initialX, initialZ],
    );

    const physicsRef = useRef<ZonePhysicsApi | null>(null);
    const controllerHandleRef = useRef<WorldCanvasHandle | null>(null);

    const bindHandle = useCallback((handle: WorldCanvasHandle) => {
      controllerHandleRef.current = handle;
    }, []);

    const bindPhysics = useCallback((api: ZonePhysicsApi | null) => {
      physicsRef.current = api;
    }, []);

    const handleMapIdChange = useCallback((nextMapId: MapId, spawnX: number, spawnZ: number) => {
      setPhysicsMap({ mapId: nextMapId, x: spawnX, z: spawnZ });
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        setSelfMeta: (meta) => controllerHandleRef.current?.setSelfMeta(meta),
        syncZoneState: (state) => controllerHandleRef.current?.syncZoneState(state),
        handleCombatEvents: (events) => controllerHandleRef.current?.handleCombatEvents(events),
        rebuildMap: (nextMapId, nextSessionId, x, z) =>
          controllerHandleRef.current?.rebuildMap(nextMapId, nextSessionId, x, z),
        setLocalSessionId: (sid) => controllerHandleRef.current?.setLocalSessionId(sid),
        setTryOnCameraMode: (enabled) => controllerHandleRef.current?.setTryOnCameraMode(enabled),
        triggerSkillHotkey: (skillId) => controllerHandleRef.current?.triggerSkillHotkey(skillId),
        moveToWorld: (x, z) => controllerHandleRef.current?.moveToWorld(x, z),
      }),
      [],
    );

    return (
      <CanvasErrorBoundary
        fallback={
          <div className="flex h-full w-full items-center justify-center bg-[#141a1d] text-sm text-[#d9a74a]">
            当前浏览器环境暂不支持 WebGPU / WebGL 3D 渲染，请开启硬件加速后重试
          </div>
        }
      >
        <Canvas
          className="block h-full w-full outline-none"
          frameloop={fpsCap === 0 ? 'always' : 'demand'}
          dpr={[1, 1.5]}
          camera={initialCamera}
          gl={(defaults) =>
            createAdaptiveRenderer(defaults.canvas, {
              alpha: false,
              stencil: false,
              shadows: true,
              onBackendResolved: (resolved) => {
                setBackend(resolved);
                onBackendChange?.(resolved);
              },
            })
          }
        >
          <FramePacer maxFps={fpsCap} />
          <WorldSceneController
            mapId={mapId}
            localSessionId={localSessionId}
            initialX={initialX}
            initialZ={initialZ}
            initialSelfMeta={initialSelfMeta}
            callbacks={callbacks}
            physicsRef={physicsRef}
            onMapIdChange={handleMapIdChange}
            bindHandle={bindHandle}
            onReady={onReady}
          />
          <Suspense fallback={null}>
            <ZonePhysicsWorld
              key={physicsMap.mapId}
              mapId={physicsMap.mapId}
              initialX={physicsMap.x}
              initialZ={physicsMap.z}
              onBindPhysics={bindPhysics}
            />
          </Suspense>
          {backend ? (
            <ScenePostProcessing backend={backend} bloomIntensity={0.42} bloomThreshold={1.08} />
          ) : null}
        </Canvas>
      </CanvasErrorBoundary>
    );
  }),
);
