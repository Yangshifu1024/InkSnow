import {
  MONSTER_TEMPLATES,
  WORLD_MAPS,
  clampToMap,
  distance2D,
  getSpawnZonesForMap,
  isInsideSafeZone,
  resolveMapMovement,
  scaleMonsterTemplateForParagonTier,
  type MapId,
  type MonsterTemplate,
  type SpawnZoneDef,
} from '@inksnow/shared';
import { MonsterSchema } from '../schema/ZoneState.js';
import type { SpatialGrid } from './SpatialGrid.js';
import type { ServerMonsterRuntime, ServerPlayerRuntime } from './types.js';

export const MONSTER_PACK_MIN_SIZE = 6;
export const MONSTER_PACK_MAX_SIZE = 8;
export const MONSTER_PACK_RADIUS = 4.6;
export const MONSTER_PACK_MIN_SEPARATION = 1.65;
export const MONSTER_PACK_PATROL_RADIUS = 2.2;
export const MONSTER_PACK_SPACING = 17;
export const MONSTER_BOSS_SPACING = 22;
export const MONSTER_MIN_RESPAWN_MS = 1500;

/**
 * 将刷怪片区总怪数拆分为每波 6~8 只的聚群规模（首领保持单只刷新；可通过 overridePackCount 显式指定波数）
 */
export function partitionPackSizes(
  totalCount: number,
  isBoss: boolean,
  overridePackCount?: number,
): number[] {
  if (totalCount <= 0) return [];
  if (isBoss) {
    return Array.from({ length: totalCount }, () => 1);
  }
  if (overridePackCount !== undefined && overridePackCount > 0) {
    const packCount = Math.max(1, Math.min(totalCount, Math.floor(overridePackCount)));
    const base = Math.floor(totalCount / packCount);
    const rem = totalCount % packCount;
    return Array.from({ length: packCount }, (_, idx) => (idx < rem ? base + 1 : base));
  }
  if (totalCount <= 5) {
    return [totalCount];
  }
  const packCount = Math.max(1, Math.ceil(totalCount / MONSTER_PACK_MAX_SIZE));
  const base = Math.floor(totalCount / packCount);
  const rem = totalCount % packCount;
  return Array.from({ length: packCount }, (_, idx) => (idx < rem ? base + 1 : base));
}

function pickStratifiedZoneAnchors(
  mapId: MapId,
  zone: SpawnZoneDef,
  count: number,
  inset: number,
  targetSpacing: number,
  rng: () => number,
): Array<{ x: number; z: number }> {
  if (count <= 0) return [];
  const width = Math.max(1, zone.xMax - zone.xMin);
  const height = Math.max(1, zone.zMax - zone.zMin);
  const insetX = Math.min(inset, width * 0.32);
  const insetZ = Math.min(inset, height * 0.32);
  const availSpanX = Math.max(1, width - insetX * 2);
  const availSpanZ = Math.max(1, height - insetZ * 2);

  const cols = Math.max(
    1,
    Math.min(count, Math.round(Math.sqrt(count * (width / height)))),
  );
  const rows = Math.max(1, Math.ceil(count / cols));

  const targetSpanX = cols > 1 ? (cols - 1) * targetSpacing : 0;
  const targetSpanZ = rows > 1 ? (rows - 1) * targetSpacing : 0;
  const effectiveSpanX = Math.min(availSpanX, targetSpanX);
  const effectiveSpanZ = Math.min(availSpanZ, targetSpanZ);
  const centerX = (zone.xMin + zone.xMax) * 0.5;
  const centerZ = (zone.zMin + zone.zMax) * 0.5;
  const startX = centerX - effectiveSpanX * 0.5;
  const startZ = centerZ - effectiveSpanZ * 0.5;
  const stepX = cols > 1 ? effectiveSpanX / (cols - 1) : 0;
  const stepZ = rows > 1 ? effectiveSpanZ / (rows - 1) : 0;
  const jitterX = Math.min(2.0, stepX * 0.14);
  const jitterZ = Math.min(2.0, stepZ * 0.14);

  const anchors: Array<{ x: number; z: number }> = [];
  for (let k = 0; k < count; k++) {
    const col = k % cols;
    const row = Math.floor(k / cols);
    const itemsInRow = row === rows - 1 ? count - row * cols : cols;
    const rowOffsetX = (cols - itemsInRow) * stepX * 0.5;
    const x = startX + rowOffsetX + col * stepX + (rng() * 2 - 1) * jitterX;
    const z = startZ + row * stepZ + (rng() * 2 - 1) * jitterZ;
    anchors.push(clampOutsideSafeZone(mapId, x, z));
  }
  return anchors;
}

function pickPackMemberPosition(
  mapId: MapId,
  center: { x: number; z: number },
  memberIdx: number,
  packSize: number,
  placedInPack: Array<{ x: number; z: number }>,
  rng: () => number,
): { x: number; z: number } {
  let bestPos = center;
  let bestMinDist = -1;
  const angleSlice = (Math.PI * 2) / Math.max(1, packSize);
  const packRadius =
    packSize > MONSTER_PACK_MAX_SIZE ? MONSTER_PACK_RADIUS + 0.8 : MONSTER_PACK_RADIUS;

  for (let attempt = 0; attempt < 12; attempt++) {
    const angle = memberIdx * angleSlice + (rng() - 0.5) * angleSlice * 0.9;
    const radius = 1.0 + Math.sqrt(rng()) * (packRadius - 1.0);
    const candidate = clampOutsideSafeZone(
      mapId,
      center.x + Math.cos(angle) * radius,
      center.z + Math.sin(angle) * radius,
    );

    if (placedInPack.length === 0) {
      return candidate;
    }

    let minDist = Infinity;
    for (const prev of placedInPack) {
      const d = distance2D(candidate, prev);
      if (d < minDist) minDist = d;
    }
    if (minDist >= MONSTER_PACK_MIN_SEPARATION) {
      return candidate;
    }
    if (minDist > bestMinDist) {
      bestMinDist = minDist;
      bestPos = candidate;
    }
  }

  return bestPos;
}

export function spawnMonstersForMap(
  mapId: MapId,
  rng: () => number = Math.random,
  paragonTier = 0,
): {
  runtimes: Map<string, ServerMonsterRuntime>;
  schemas: Map<string, MonsterSchema>;
} {
  const runtimes = new Map<string, ServerMonsterRuntime>();
  const schemas = new Map<string, MonsterSchema>();
  const zones = getSpawnZonesForMap(mapId);

  for (const zone of zones) {
    const baseTpl = MONSTER_TEMPLATES[zone.monsterId];
    if (!baseTpl) continue;
    const tpl =
      mapId === 'paragon_realm'
        ? scaleMonsterTemplateForParagonTier(baseTpl, Math.max(1, paragonTier))
        : baseTpl;
    const forcePassive = WORLD_MAPS[mapId].allMonstersPassive;

    const packSizes = partitionPackSizes(zone.count, tpl.isBoss, zone.packCount);
    const packCenters = pickStratifiedZoneAnchors(
      mapId,
      zone,
      packSizes.length,
      tpl.isBoss ? 4 : MONSTER_PACK_RADIUS,
      tpl.isBoss ? MONSTER_BOSS_SPACING : MONSTER_PACK_SPACING,
      rng,
    );

    let monsterIdx = 0;
    for (let pIdx = 0; pIdx < packSizes.length; pIdx++) {
      const packSize = packSizes[pIdx]!;
      const center = packCenters[pIdx]!;
      const isGroupPack = packSize > 1;
      const packId = isGroupPack ? `${zone.id}_p${pIdx}` : undefined;
      const placedInPack: Array<{ x: number; z: number }> = [];

      for (let mIdx = 0; mIdx < packSize; mIdx++) {
        const pos = isGroupPack
          ? pickPackMemberPosition(mapId, center, mIdx, packSize, placedInPack, rng)
          : center;
        if (isGroupPack) {
          placedInPack.push(pos);
        }

        const id = `${zone.id}_${monsterIdx}`;
        monsterIdx++;
        const yaw = (rng() * 2 - 1) * Math.PI;

        const runtime: ServerMonsterRuntime = {
          id,
          templateId: tpl.id,
          zoneId: zone.id,
          mapId,
          ...(isGroupPack
            ? {
                packId,
                packCenterX: center.x,
                packCenterZ: center.z,
              }
            : {}),
          spawnX: pos.x,
          spawnZ: pos.z,
          x: pos.x,
          z: pos.z,
          yaw,
          hp: tpl.maxHp,
          maxHp: tpl.maxHp,
          state: 'idle',
          targetPlayerSessionId: null,
          patrolTargetX: pos.x,
          patrolTargetZ: pos.z,
          nextPatrolAt: Date.now() + 1000 + rng() * 3500,
          lastAttackAt: 0,
          respawnAt: 0,
          debuffDefUntil: 0,
          damageByPlayerId: new Map(),
        };

        const schema = new MonsterSchema();
        schema.id = id;
        schema.templateId = tpl.id;
        schema.name = tpl.name;
        schema.level = tpl.level;
        schema.x = pos.x;
        schema.z = pos.z;
        schema.yaw = yaw;
        schema.hp = tpl.maxHp;
        schema.maxHp = tpl.maxHp;
        schema.isBoss = tpl.isBoss;
        schema.isAggressive = !forcePassive && tpl.aggroRange > 0;
        schema.state = 'idle';
        schema.targetId = '';

        runtimes.set(id, runtime);
        schemas.set(id, schema);
      }
    }
  }

  return { runtimes, schemas };
}

function clampOutsideSafeZone(
  mapId: MapId,
  rawX: number,
  rawZ: number,
): { x: number; z: number } {
  const clamped = clampToMap(mapId, rawX, rawZ);
  const safe = WORLD_MAPS[mapId].safeZone;
  const dist = distance2D(clamped, safe);
  if (dist >= safe.radius + 3) {
    return resolveMapMovement(mapId, clamped.x, clamped.z, clamped.x, clamped.z, 1.5);
  }
  const dx = clamped.x - safe.x;
  const dz = clamped.z - safe.z;
  const len = Math.hypot(dx, dz) || 1;
  const pushedX = safe.x + (dx / len) * (safe.radius + 4);
  const pushedZ = safe.z + (dz / len) * (safe.radius + 4);
  const c2 = clampToMap(mapId, pushedX, pushedZ);
  return resolveMapMovement(mapId, c2.x, c2.z, c2.x, c2.z, 1.5);
}

export function markMonsterDamaged(
  monster: ServerMonsterRuntime,
  attacker: ServerPlayerRuntime,
  damage: number,
): void {
  if (monster.state === 'dead') return;
  const prev = monster.damageByPlayerId.get(attacker.characterId) ?? 0;
  monster.damageByPlayerId.set(attacker.characterId, prev + Math.max(0, damage));

  if (!monster.targetPlayerSessionId || monster.state === 'return') {
    monster.targetPlayerSessionId = attacker.sessionId;
    monster.state = 'chase';
  }
}

export function killMonster(
  monster: ServerMonsterRuntime,
  schema: MonsterSchema,
  now: number,
  alivePlayerCountInMap: number,
  allMonsters?: Map<string, ServerMonsterRuntime>,
): void {
  const tpl = MONSTER_TEMPLATES[monster.templateId];
  const baseRespawnSec = tpl?.respawnSec ?? 4;
  const crowdFactor =
    alivePlayerCountInMap >= 8 ? 0.65 : alivePlayerCountInMap >= 3 ? 0.8 : 1.0;
  const respawnDelayMs = Math.max(
    MONSTER_MIN_RESPAWN_MS,
    Math.round(baseRespawnSec * 1000 * crowdFactor),
  );

  monster.hp = 0;
  monster.state = 'dead';
  monster.targetPlayerSessionId = null;
  monster.respawnAt = now + respawnDelayMs;

  schema.hp = 0;
  schema.state = 'dead';
  schema.targetId = '';

  // 整群全灭时，将同群其余倒计时一并提前至成波同步补刷窗口，防止散落单刷
  if (!tpl?.isBoss && monster.packId && allMonsters) {
    const packMembers: ServerMonsterRuntime[] = [];
    for (const m of allMonsters.values()) {
      if (m.packId === monster.packId) {
        packMembers.push(m);
      }
    }
    if (packMembers.length >= 4 && packMembers.every((m) => m.state === 'dead')) {
      const waveBaseAt =
        now + Math.max(MONSTER_MIN_RESPAWN_MS, Math.round(respawnDelayMs * 0.85));
      for (let idx = 0; idx < packMembers.length; idx++) {
        const member = packMembers[idx]!;
        member.respawnAt = Math.min(member.respawnAt, waveBaseAt + idx * 70);
      }
    }
  }
}

export function tickMonsters(params: {
  mapId: MapId;
  paragonTier?: number;
  dt: number;
  now: number;
  rng?: () => number;
  players: Map<string, ServerPlayerRuntime>;
  monsters: Map<string, ServerMonsterRuntime>;
  monsterSchemas: Map<string, MonsterSchema>;
  grid: SpatialGrid;
  onMonsterAttackPlayer: (
    monster: ServerMonsterRuntime,
    tpl: MonsterTemplate,
    target: ServerPlayerRuntime,
  ) => void;
}): void {
  const { mapId, dt, now, players, monsters, monsterSchemas, grid, onMonsterAttackPlayer } =
    params;
  const paragonTier = params.paragonTier ?? 0;
  const rng = params.rng ?? Math.random;
  const forcePassive = WORLD_MAPS[mapId].allMonstersPassive;
  const playerByCharId = new Map<string, ServerPlayerRuntime>();
  for (const p of players.values()) {
    playerByCharId.set(p.characterId, p);
  }

  for (const m of monsters.values()) {
    const baseTpl = MONSTER_TEMPLATES[m.templateId];
    const tpl =
      baseTpl && mapId === 'paragon_realm'
        ? scaleMonsterTemplateForParagonTier(baseTpl, Math.max(1, paragonTier))
        : baseTpl;
    const schema = monsterSchemas.get(m.id);
    if (!tpl || !schema) continue;

    if (m.state === 'dead') {
      if (now >= m.respawnAt) {
        if (!tpl.isBoss && m.packCenterX !== undefined && m.packCenterZ !== undefined) {
          const respawnPos = clampOutsideSafeZone(
            mapId,
            m.spawnX + (rng() - 0.5) * 4.4,
            m.spawnZ + (rng() - 0.5) * 4.4,
          );
          m.x = respawnPos.x;
          m.z = respawnPos.z;
        } else {
          m.x = m.spawnX;
          m.z = m.spawnZ;
        }
        m.hp = m.maxHp;
        m.state = 'idle';
        m.targetPlayerSessionId = null;
        m.debuffDefUntil = 0;
        m.damageByPlayerId.clear();
        m.nextPatrolAt = now + 1500 + rng() * 2500;

        schema.x = m.x;
        schema.z = m.z;
        schema.hp = m.hp;
        schema.state = 'idle';
        schema.targetId = '';
        grid.upsert({ id: m.id, kind: 'monster', x: m.x, z: m.z });
      }
      continue;
    }

    let moved = false;

    if (m.state === 'idle' || m.state === 'walk') {
      const effectiveAggro = forcePassive ? 0 : tpl.aggroRange;
      if (effectiveAggro > 0 && players.size > 0) {
        let bestTarget: ServerPlayerRuntime | null = null;
        let bestDist = effectiveAggro;
        const nearby = grid.queryRadius(m.x, m.z, effectiveAggro, 'player');
        for (const entry of nearby) {
          const candidate = playerByCharId.get(entry.id);
          if (!candidate || candidate.isDead) continue;
          if (isInsideSafeZone(mapId, candidate.x, candidate.z)) continue;
          const d = distance2D(m, candidate);
          if (d <= bestDist) {
            bestDist = d;
            bestTarget = candidate;
          }
        }
        if (bestTarget) {
          m.targetPlayerSessionId = bestTarget.sessionId;
          m.state = 'chase';
        }
      }

      if (m.state === 'idle' && now >= m.nextPatrolAt) {
        const angle = rng() * Math.PI * 2;
        let destX: number;
        let destZ: number;
        if (!tpl.isBoss && m.packCenterX !== undefined && m.packCenterZ !== undefined) {
          const dist = 0.8 + rng() * (MONSTER_PACK_PATROL_RADIUS - 0.8);
          destX = m.spawnX + Math.cos(angle) * dist;
          destZ = m.spawnZ + Math.sin(angle) * dist;
          const packDx = destX - m.packCenterX;
          const packDz = destZ - m.packCenterZ;
          const packDist = Math.hypot(packDx, packDz);
          if (packDist > MONSTER_PACK_RADIUS + 1.2) {
            const clampedR = MONSTER_PACK_RADIUS + 1.0;
            destX = m.packCenterX + (packDx / packDist) * clampedR;
            destZ = m.packCenterZ + (packDz / packDist) * clampedR;
          }
        } else {
          const dist = 2 + rng() * 6;
          destX = m.spawnX + Math.cos(angle) * dist;
          destZ = m.spawnZ + Math.sin(angle) * dist;
        }
        const dest = clampOutsideSafeZone(mapId, destX, destZ);
        m.patrolTargetX = dest.x;
        m.patrolTargetZ = dest.z;
        m.state = 'walk';
      } else if (m.state === 'walk') {
        const dist = distance2D(m, { x: m.patrolTargetX, z: m.patrolTargetZ });
        if (dist <= 0.5) {
          m.state = 'idle';
          m.nextPatrolAt = now + 2200 + rng() * 3500;
        } else {
          const step = Math.min(dist, tpl.moveSpeed * 0.45 * dt);
          const dx = m.patrolTargetX - m.x;
          const dz = m.patrolTargetZ - m.z;
          m.yaw = Math.atan2(dx, dz);
          m.x += (dx / dist) * step;
          m.z += (dz / dist) * step;
          moved = true;
        }
      }
    }

    if (m.state === 'chase' || m.state === 'attack') {
      const target = m.targetPlayerSessionId
        ? players.get(m.targetPlayerSessionId)
        : undefined;
      const spawnDist = distance2D(m, { x: m.spawnX, z: m.spawnZ });

      if (
        !target ||
        target.isDead ||
        target.mapId !== mapId ||
        isInsideSafeZone(mapId, target.x, target.z) ||
        spawnDist > tpl.leashRange
      ) {
        m.state = 'return';
        m.targetPlayerSessionId = null;
        m.damageByPlayerId.clear();
      } else {
        const dx = target.x - m.x;
        const dz = target.z - m.z;
        const dist = Math.hypot(dx, dz);
        m.yaw = Math.atan2(dx, dz);

        if (dist > tpl.attackRange) {
          m.state = 'chase';
          const step = Math.min(dist - tpl.attackRange * 0.7, tpl.moveSpeed * dt);
          if (step > 0 && dist > 0.001) {
            const next = clampOutsideSafeZone(
              mapId,
              m.x + (dx / dist) * step,
              m.z + (dz / dist) * step,
            );
            m.x = next.x;
            m.z = next.z;
            moved = true;
          }
        } else {
          m.state = 'attack';
          if (now - m.lastAttackAt >= tpl.attackCooldownSec * 1000) {
            m.lastAttackAt = now;
            onMonsterAttackPlayer(m, tpl, target);
          }
        }
      }
    }

    if (m.state === 'return') {
      const dx = m.spawnX - m.x;
      const dz = m.spawnZ - m.z;
      const dist = Math.hypot(dx, dz);
      m.hp = Math.min(m.maxHp, m.hp + Math.max(1, Math.round(m.maxHp * 0.25 * dt)));
      if (dist <= 0.8) {
        m.x = m.spawnX;
        m.z = m.spawnZ;
        m.hp = m.maxHp;
        m.state = 'idle';
        m.nextPatrolAt = now + 1500;
        moved = true;
      } else {
        const step = Math.min(dist, tpl.moveSpeed * 1.45 * dt);
        m.yaw = Math.atan2(dx, dz);
        m.x += (dx / dist) * step;
        m.z += (dz / dist) * step;
        moved = true;
      }
    }

    schema.x = m.x;
    schema.z = m.z;
    schema.yaw = m.yaw;
    schema.hp = m.hp;
    schema.state = m.state;
    schema.targetId = m.targetPlayerSessionId ?? '';

    if (moved) {
      grid.upsert({ id: m.id, kind: 'monster', x: m.x, z: m.z });
    }
  }
}
