import { useEffect, useMemo, useRef } from 'react';
import {
  CapsuleCollider,
  CuboidCollider,
  CylinderCollider,
  Physics,
  RigidBody,
  useRapier,
  type RapierCollider,
  type RapierRigidBody,
} from '@react-three/rapier';
import { WORLD_MAPS, clampToMap, getTerrainHeight, type MapId } from '@inksnow/shared';
import { STARTER_VILLAGE_BUILDINGS, STARTER_VILLAGE_GATES } from './ZoneSceneBuilder.js';

export interface ZonePhysicsApi {
  resolveStep: (curX: number, curZ: number, dx: number, dz: number) => { x: number; z: number };
  syncKinematicPosition: (x: number, y: number, z: number) => void;
}

interface ZonePhysicsWorldProps {
  mapId: MapId;
  initialX: number;
  initialZ: number;
  onBindPhysics: (api: ZonePhysicsApi | null) => void;
}

interface PhysicsSceneContentProps extends ZonePhysicsWorldProps {}

type RapierCharacterController = ReturnType<
  ReturnType<typeof useRapier>['world']['createCharacterController']
>;

function PhysicsSceneContent({
  mapId,
  initialX,
  initialZ,
  onBindPhysics,
}: PhysicsSceneContentProps) {
  const { world, rapier } = useRapier();
  const playerBodyRef = useRef<RapierRigidBody | null>(null);
  const playerColliderRef = useRef<RapierCollider | null>(null);
  const controllerRef = useRef<RapierCharacterController | null>(null);

  const mapCfg = WORLD_MAPS[mapId];
  const halfExtent = mapCfg.halfExtent;
  const boundLimit = Math.max(10, halfExtent - 2);
  const spawnY = getTerrainHeight(mapId, initialX, initialZ) + 0.9;

  const enclosedBuildings = useMemo(() => {
    if (mapId !== 'starter_village') return [];
    return STARTER_VILLAGE_BUILDINGS.filter((b) => !b.isOpenPavilion).map((b) => ({
      key: b.assetKey,
      x: b.x,
      z: b.z,
      halfW: Math.max(1.5, (b.w - 1.5) * 0.5),
      halfH: b.h * 0.5 + 1.0,
      halfD: Math.max(1.5, (b.d - 1.5) * 0.5),
      rotY: Math.atan2(b.faceX - b.x, b.faceZ - b.z),
    }));
  }, [mapId]);

  const gatePillars = useMemo(() => {
    if (mapId !== 'starter_village') return [];
    const list: Array<{ key: string; x: number; z: number }> = [];
    STARTER_VILLAGE_GATES.forEach((gp, gi) => {
      const cosR = Math.cos(gp.rotY);
      const sinR = Math.sin(gp.rotY);
      [-7.6, 7.6].forEach((offsetX, pi) => {
        list.push({
          key: `gate_${gi}_${pi}`,
          x: gp.x + offsetX * cosR,
          z: gp.z - offsetX * sinR,
        });
      });
    });
    return list;
  }, [mapId]);

  useEffect(() => {
    let cancelled = false;
    let broadphaseReady = false;
    const controller = world.createCharacterController(0.05);
    controller.setSlideEnabled(true);
    controllerRef.current = controller;

    const rafId =
      typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame(() => {
            if (!cancelled && !broadphaseReady) {
              world.step();
              broadphaseReady = true;
            }
          })
        : null;

    const api: ZonePhysicsApi = {
      resolveStep: (curX, curZ, dx, dz) => {
        const body = playerBodyRef.current;
        const collider = playerColliderRef.current;
        const ctrl = controllerRef.current;
        if (!body || !collider || !ctrl) {
          return clampToMap(mapId, curX + dx, curZ + dz);
        }

        if (!broadphaseReady) {
          world.step();
          broadphaseReady = true;
        }
        const groundY = getTerrainHeight(mapId, curX, curZ) + 0.9;
        body.setTranslation({ x: curX, y: groundY, z: curZ }, true);
        world.propagateModifiedBodyPositionsToColliders();
        ctrl.computeColliderMovement(
          collider,
          { x: dx, y: 0, z: dz },
          rapier.QueryFilterFlags.EXCLUDE_SENSORS,
        );
        const moved = ctrl.computedMovement();
        const clamped = clampToMap(mapId, curX + moved.x, curZ + moved.z);
        const nextY = getTerrainHeight(mapId, clamped.x, clamped.z) + 0.9;
        body.setNextKinematicTranslation({ x: clamped.x, y: nextY, z: clamped.z });
        return clamped;
      },
      syncKinematicPosition: (x, y, z) => {
        const body = playerBodyRef.current;
        if (!body) return;
        body.setNextKinematicTranslation({ x, y: y + 0.9, z });
        body.setTranslation({ x, y: y + 0.9, z }, true);
        world.propagateModifiedBodyPositionsToColliders();
      },
    };

    onBindPhysics(api);
    return () => {
      cancelled = true;
      if (rafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
      }
      onBindPhysics(null);
      if (controllerRef.current) {
        world.removeCharacterController(controllerRef.current);
        controllerRef.current = null;
      }
    };
  }, [mapId, onBindPhysics, rapier, world]);

  return (
    <>
      {/* 地形基准支撑面（置于最低河床之下防水平步进绊脚）与全高程地图边界墙 */}
      <RigidBody type="fixed" colliders={false} position={[0, -10.5, 0]}>
        <CuboidCollider args={[halfExtent, 0.5, halfExtent]} />
      </RigidBody>
      <RigidBody type="fixed" colliders={false}>
        <CuboidCollider args={[boundLimit + 2, 20, 1]} position={[0, 10, -boundLimit - 1]} />
        <CuboidCollider args={[boundLimit + 2, 20, 1]} position={[0, 10, boundLimit + 1]} />
        <CuboidCollider args={[1, 20, boundLimit + 2]} position={[-boundLimit - 1, 10, 0]} />
        <CuboidCollider args={[1, 20, boundLimit + 2]} position={[boundLimit + 1, 10, 0]} />
      </RigidBody>

      {/* 安全区感应区域 */}
      <RigidBody
        type="fixed"
        colliders={false}
        position={[mapCfg.safeZone.x, 1, mapCfg.safeZone.z]}
      >
        <CylinderCollider args={[4, mapCfg.safeZone.radius]} sensor />
      </RigidBody>

      {/* 青墨镇城内封闭建筑 & 城门立柱碰撞体 */}
      {enclosedBuildings.map((b) => (
        <RigidBody
          key={b.key}
          type="fixed"
          colliders={false}
          position={[b.x, b.halfH, b.z]}
          rotation={[0, b.rotY, 0]}
        >
          <CuboidCollider args={[b.halfW, b.halfH, b.halfD]} />
        </RigidBody>
      ))}
      {gatePillars.map((p) => (
        <RigidBody key={p.key} type="fixed" colliders={false} position={[p.x, 4, p.z]}>
          <CuboidCollider args={[1.0, 4.0, 1.0]} />
        </RigidBody>
      ))}

      {/* 本地角色运动学胶囊体 */}
      <RigidBody
        ref={playerBodyRef}
        type="kinematicPosition"
        colliders={false}
        position={[initialX, spawnY, initialZ]}
        enabledRotations={[false, false, false]}
      >
        <CapsuleCollider ref={playerColliderRef} args={[0.55, 0.35]} />
      </RigidBody>
    </>
  );
}

export function ZonePhysicsWorld(props: ZonePhysicsWorldProps) {
  return (
    <Physics gravity={[0, -20, 0]} paused>
      <PhysicsSceneContent {...props} />
    </Physics>
  );
}
