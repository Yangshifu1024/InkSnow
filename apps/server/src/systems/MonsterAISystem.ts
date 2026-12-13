import {
  MONSTER_TEMPLATES,
  WORLD_MAPS,
  clampToMap,
  distance2D,
  getSpawnZonesForMap,
  isInsideSafeZone,
  scaleMonsterTemplateForParagonTier,
  type MapId,
  type MonsterTemplate,
} from '@inksnow/shared';
import { MonsterSchema } from '../schema/ZoneState.js';
import type { SpatialGrid } from './SpatialGrid.js';
import type { ServerMonsterRuntime, ServerPlayerRuntime } from './types.js';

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

    for (let i = 0; i < zone.count; i++) {
      const rawX = zone.xMin + rng() * Math.max(1, zone.xMax - zone.xMin);
      const rawZ = zone.zMin + rng() * Math.max(1, zone.zMax - zone.zMin);
      const pos = clampOutsideSafeZone(mapId, rawX, rawZ);
      const id = `${zone.id}_${i}`;
      const yaw = (rng() * 2 - 1) * Math.PI;

      const runtime: ServerMonsterRuntime = {
        id,
        templateId: tpl.id,
        zoneId: zone.id,
        mapId,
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
    return clamped;
  }
  const dx = clamped.x - safe.x;
  const dz = clamped.z - safe.z;
  const len = Math.hypot(dx, dz) || 1;
  const pushedX = safe.x + (dx / len) * (safe.radius + 4);
  const pushedZ = safe.z + (dz / len) * (safe.radius + 4);
  return clampToMap(mapId, pushedX, pushedZ);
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
): void {
  const tpl = MONSTER_TEMPLATES[monster.templateId];
  const baseRespawnSec = tpl?.respawnSec ?? 10;
  const crowdFactor =
    alivePlayerCountInMap >= 8 ? 0.6 : alivePlayerCountInMap >= 3 ? 0.8 : 1.0;

  monster.hp = 0;
  monster.state = 'dead';
  monster.targetPlayerSessionId = null;
  monster.respawnAt = now + Math.round(baseRespawnSec * 1000 * crowdFactor);

  schema.hp = 0;
  schema.state = 'dead';
  schema.targetId = '';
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
        m.x = m.spawnX;
        m.z = m.spawnZ;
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
      if (effectiveAggro > 0) {
        let bestTarget: ServerPlayerRuntime | null = null;
        let bestDist = effectiveAggro;
        const nearby = grid.queryRadius(m.x, m.z, effectiveAggro);
        for (const entry of nearby) {
          if (entry.kind !== 'player') continue;
          const candidate = findPlayerByCharacterId(players, entry.id);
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
        const dist = 2 + rng() * 6;
        const dest = clampOutsideSafeZone(
          mapId,
          m.spawnX + Math.cos(angle) * dist,
          m.spawnZ + Math.sin(angle) * dist,
        );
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

function findPlayerByCharacterId(
  players: Map<string, ServerPlayerRuntime>,
  characterId: string,
): ServerPlayerRuntime | undefined {
  for (const p of players.values()) {
    if (p.characterId === characterId) return p;
  }
  return undefined;
}
