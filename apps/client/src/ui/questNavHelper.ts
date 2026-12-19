import {
  getNpcsForMap,
  getSpawnZonesForMap,
  type MapId,
  type QuestDef,
} from '@inksnow/shared';

export interface QuestNavTarget {
  x: number;
  z: number;
  label: string;
}

type QuestObjective = QuestDef['objectives'][number];

function getMatchingSpawnZones(objective: QuestObjective, mapId: MapId) {
  if (objective.type !== 'kill') return [];
  const zones = getSpawnZonesForMap(mapId);
  return objective.targetId === 'starter_any'
    ? zones
    : zones.filter((z) => z.monsterId === objective.targetId);
}

/**
 * 判断任务目标在当前地图上是否具备可自动寻路的坐标（不依赖高频玩家坐标）。
 */
export function hasQuestObjectiveNavOnMap(
  objective: QuestObjective,
  mapId: MapId,
): boolean {
  if (objective.type === 'kill') {
    return getMatchingSpawnZones(objective, mapId).length > 0;
  }
  if (objective.type === 'talk') {
    return getNpcsForMap(mapId).some((n) => n.id === objective.targetId);
  }
  return false;
}

/**
 * 解析任务目标在当前地图上的自动寻路目标坐标。
 * - 击杀目标（kill）：从同图匹配的刷怪区中挑选中心点距离 origin 最近的一处；
 * - 对话目标（talk）：返回同图对应 NPC 坐标。
 */
export function resolveQuestObjectiveNavTarget(
  objective: QuestObjective,
  mapId: MapId,
  origin: { x: number; z: number },
): QuestNavTarget | null {
  if (objective.type === 'kill') {
    const matches = getMatchingSpawnZones(objective, mapId);
    if (matches.length === 0) return null;
    let best: QuestNavTarget | null = null;
    let bestDistSq = Infinity;
    for (const z of matches) {
      const cx = (z.xMin + z.xMax) * 0.5;
      const cz = (z.zMin + z.zMax) * 0.5;
      const dx = cx - origin.x;
      const dz = cz - origin.z;
      const distSq = dx * dx + dz * dz;
      if (distSq < bestDistSq) {
        bestDistSq = distSq;
        best = {
          x: Number(cx.toFixed(1)),
          z: Number(cz.toFixed(1)),
          label: z.name,
        };
      }
    }
    return best;
  }

  if (objective.type === 'talk') {
    const npc = getNpcsForMap(mapId).find((n) => n.id === objective.targetId);
    if (!npc) return null;
    return { x: npc.x, z: npc.z, label: npc.name };
  }

  return null;
}

/**
 * 解析任务在当前地图上的交付 NPC 自动寻路坐标。
 */
export function resolveQuestTurnInNavTarget(
  def: QuestDef,
  mapId: MapId,
): QuestNavTarget | null {
  const npc = getNpcsForMap(mapId).find((n) => n.id === def.turnInNpcId);
  if (!npc) return null;
  return { x: npc.x, z: npc.z, label: npc.name };
}
