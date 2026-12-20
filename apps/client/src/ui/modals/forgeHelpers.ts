import {
  ITEM_TEMPLATES,
  MAP_ORDER,
  MAX_ENHANCE_LEVEL,
  MONSTER_TEMPLATES,
  NPC_SHOPS,
  QUEST_DEFS,
  QUEST_ORDER,
  SALVAGE_YIELDS,
  WORLD_MAPS,
  getNpcsForMap,
  getSpawnZonesForMap,
  type ItemTemplate,
  type MapId,
} from '@inksnow/shared';

export interface EnhancedStatSnapshot {
  level: number;
  atkMin: number;
  atkMax: number;
  def: number;
  hp: number;
  mp: number;
  hit: number;
  milestones: string[];
}

export interface ForgeStatPreviewRow {
  label: string;
  currentText: string;
  nextText: string | null;
  deltaText: string | null;
}

export interface ForgeStatPreview {
  currentLevel: number;
  nextLevel: number | null;
  rows: ForgeStatPreviewRow[];
  currentMilestones: string[];
  newlyUnlockedMilestones: string[];
}

/**
 * 与 packages/shared/src/formulas.ts 第 259-299 行保持严格同口径：
 * 计算指定强化等级下装备的基础成长属性与突破节点词条。
 */
export function computeEnhancedStatsAtLevel(
  tpl: ItemTemplate,
  level: number,
): EnhancedStatSnapshot {
  const enh = Math.max(
    0,
    Math.min(MAX_ENHANCE_LEVEL, tpl.enhanceable ? Math.floor(level) : 0),
  );
  const scaleAtkDef = 1 + 0.12 * enh;
  const scaleHpMp = 1 + 0.08 * enh;

  const baseMin = tpl.atkMin ?? 0;
  const baseMax = tpl.atkMax ?? 0;
  const baseDef = tpl.def ?? 0;
  const baseHp = tpl.hpBonus ?? 0;
  const baseMp = tpl.mpBonus ?? 0;
  const baseHit = tpl.hitBonus ?? 0;

  let atkMin = 0;
  let atkMax = 0;
  let def = 0;
  let hp = 0;
  let mp = 0;
  let hit = baseHit;
  const milestones: string[] = [];

  if (tpl.category === 'weapon') {
    atkMin = Math.round(baseMin * scaleAtkDef) + 2 * enh;
    atkMax = Math.round(baseMax * scaleAtkDef) + 3 * enh;
    hit = baseHit + enh;
    if (enh >= 7) milestones.push('暴击率 +2%');
    if (enh >= 10) milestones.push('武器攻击 +5%');
    if (enh >= 12) milestones.push('暴击伤害 +12%');
    if (enh >= 15) milestones.push('最终攻击 ×1.12');
  } else {
    atkMin = Math.round(baseMin * scaleAtkDef);
    atkMax = Math.round(baseMax * scaleAtkDef);
    def = Math.round(baseDef * scaleAtkDef) + Math.round(1.5 * enh);
    hp = Math.round(baseHp * scaleHpMp);
    mp = Math.round(baseMp * scaleHpMp);
    hit = baseHit + (tpl.enhanceable ? enh : 0);
    if (tpl.enhanceable) {
      if (enh >= 7) milestones.push('防具气血 +4%');
      if (enh >= 10) {
        milestones.push('伤害减免 +3%');
        milestones.push('防具防御 +5%');
      }
      if (enh >= 15) milestones.push('最终气血/防御 ×1.10');
    }
  }

  return {
    level: enh,
    atkMin,
    atkMax,
    def,
    hp,
    mp,
    hit,
    milestones,
  };
}

/**
 * 构建百炼坊淬锋面板的「当前属性 → 下一级属性」对比视图数据。
 */
export function buildForgeStatPreview(
  tpl: ItemTemplate,
  currentLevel: number,
): ForgeStatPreview {
  const cur = computeEnhancedStatsAtLevel(tpl, currentLevel);
  const nextLevel =
    tpl.enhanceable && cur.level < MAX_ENHANCE_LEVEL ? cur.level + 1 : null;
  const nxt = nextLevel !== null ? computeEnhancedStatsAtLevel(tpl, nextLevel) : null;

  const rows: ForgeStatPreviewRow[] = [];

  const isWeapon = tpl.category === 'weapon';
  if (isWeapon || (tpl.atkMin ?? 0) > 0 || (tpl.atkMax ?? 0) > 0) {
    const dMin = nxt ? nxt.atkMin - cur.atkMin : 0;
    const dMax = nxt ? nxt.atkMax - cur.atkMax : 0;
    rows.push({
      label: '攻击力',
      currentText: `${cur.atkMin}–${cur.atkMax}`,
      nextText: nxt ? `${nxt.atkMin}–${nxt.atkMax}` : null,
      deltaText: nxt && (dMin > 0 || dMax > 0) ? `+${dMin}/+${dMax}` : null,
    });
  }

  if (!isWeapon || (tpl.def ?? 0) > 0) {
    const dDef = nxt ? nxt.def - cur.def : 0;
    rows.push({
      label: '防御力',
      currentText: `${cur.def}`,
      nextText: nxt ? `${nxt.def}` : null,
      deltaText: nxt && dDef > 0 ? `+${dDef}` : null,
    });
  }

  if ((tpl.hpBonus ?? 0) > 0) {
    const dHp = nxt ? nxt.hp - cur.hp : 0;
    rows.push({
      label: '气血上限',
      currentText: `${cur.hp}`,
      nextText: nxt ? `${nxt.hp}` : null,
      deltaText: nxt && dHp > 0 ? `+${dHp}` : null,
    });
  }

  if ((tpl.mpBonus ?? 0) > 0) {
    const dMp = nxt ? nxt.mp - cur.mp : 0;
    rows.push({
      label: '内力上限',
      currentText: `${cur.mp}`,
      nextText: nxt ? `${nxt.mp}` : null,
      deltaText: nxt && dMp > 0 ? `+${dMp}` : null,
    });
  }

  if (isWeapon || tpl.enhanceable || (tpl.hitBonus ?? 0) > 0) {
    const dHit = nxt ? nxt.hit - cur.hit : 0;
    rows.push({
      label: '命中',
      currentText: `${cur.hit}`,
      nextText: nxt ? `${nxt.hit}` : null,
      deltaText: nxt && dHit > 0 ? `+${dHit}` : null,
    });
  }

  const curSet = new Set(cur.milestones);
  const newlyUnlockedMilestones = nxt
    ? nxt.milestones.filter((m) => !curSet.has(m))
    : [];

  return {
    currentLevel: cur.level,
    nextLevel,
    rows,
    currentMilestones: cur.milestones,
    newlyUnlockedMilestones,
  };
}

export type ForgeGuideMaterialId = 'refined_iron' | 'cold_crystal';

export interface ForgeMaterialMerchantSource {
  npcId: string;
  npcName: string;
  npcTitle: string;
  mapId: MapId;
  mapName: string;
  x: number;
  z: number;
  isCurrentMap: boolean;
}

export interface ForgeMaterialDropMapSource {
  mapId: MapId;
  mapName: string;
  monsters: Array<{ id: string; name: string; level: number; isBoss: boolean }>;
  isCurrentMap: boolean;
}

export interface ForgeMaterialSourceGuide {
  itemId: ForgeGuideMaterialId;
  shortLabel: '精铁' | '玄冰晶';
  officialName: string;
  usageSummary: string;
  buyPrice: number;
  merchants: ForgeMaterialMerchantSource[];
  dropMaps: ForgeMaterialDropMapSource[];
  salvageRule: string;
  extraSources: string[];
}

function getShortMapName(mapId: MapId): string {
  return WORLD_MAPS[mapId]?.name.split('·')[0]?.trim() ?? mapId;
}

/**
 * 动态从 @inksnow/shared 配表汇总「精铁 / 玄冰晶」的真实出处（行商直购、怪物掉落、拆解产出、任务奖励），
 * 并优先将玩家当前所在地图的商人/掉落点置顶。
 */
export function buildForgeMaterialSourceGuide(
  itemId: ForgeGuideMaterialId,
  currentMapId?: MapId,
): ForgeMaterialSourceGuide {
  const tpl = ITEM_TEMPLATES[itemId];
  const shortLabel = itemId === 'refined_iron' ? '精铁' : '玄冰晶';

  const merchants: ForgeMaterialMerchantSource[] = [];
  for (const mapId of MAP_ORDER) {
    for (const npc of getNpcsForMap(mapId)) {
      const shop = NPC_SHOPS[npc.id];
      if (!shop || !shop.includes(itemId)) continue;
      merchants.push({
        npcId: npc.id,
        npcName: npc.name,
        npcTitle: npc.title,
        mapId,
        mapName: getShortMapName(mapId),
        x: npc.x,
        z: npc.z,
        isCurrentMap: mapId === currentMapId,
      });
    }
  }
  merchants.sort((a, b) => Number(b.isCurrentMap) - Number(a.isCurrentMap));

  const dropMaps: ForgeMaterialDropMapSource[] = [];
  for (const mapId of MAP_ORDER) {
    const seenMonsterIds = new Set<string>();
    const monsters: ForgeMaterialDropMapSource['monsters'] = [];
    for (const zone of getSpawnZonesForMap(mapId)) {
      if (seenMonsterIds.has(zone.monsterId)) continue;
      seenMonsterIds.add(zone.monsterId);
      const monTpl = MONSTER_TEMPLATES[zone.monsterId];
      if (!monTpl) continue;
      if (monTpl.drops.some((d) => d.itemId === itemId)) {
        monsters.push({
          id: monTpl.id,
          name: monTpl.name,
          level: monTpl.level,
          isBoss: monTpl.isBoss,
        });
      }
    }
    if (monsters.length > 0) {
      monsters.sort((a, b) => a.level - b.level);
      dropMaps.push({
        mapId,
        mapName: getShortMapName(mapId),
        monsters,
        isCurrentMap: mapId === currentMapId,
      });
    }
  }
  dropMaps.sort((a, b) => Number(b.isCurrentMap) - Number(a.isCurrentMap));

  const salvageRule =
    itemId === 'refined_iron'
      ? `百炼坊拆解 Lv.40 及以上精良（蓝 +${SALVAGE_YIELDS.rare.refinedIron}）/ 史诗（紫 +${SALVAGE_YIELDS.epic.refinedIron}）装备，或任意绝世（橙 +${SALVAGE_YIELDS.legendary.refinedIron}）装备产出`
      : `百炼坊拆解任意绝世（橙 +${SALVAGE_YIELDS.legendary.coldCrystal}）装备产出`;

  const mainQuestLabels: string[] = [];
  const transferQuestLabels: string[] = [];
  const bountyQuestLabels: string[] = [];
  for (const qId of QUEST_ORDER) {
    const def = QUEST_DEFS[qId];
    if (!def?.rewardItems?.some((r) => r.itemId === itemId)) continue;
    const label = def.title;
    if (def.category === 'main') mainQuestLabels.push(label);
    else if (def.category === 'transfer') transferQuestLabels.push(label);
    else if (def.category === 'bounty') bountyQuestLabels.push(label);
  }
  const extraSources: string[] = [];
  if (mainQuestLabels.length > 0) {
    extraSources.push(`主线任务奖励（共 ${mainQuestLabels.length} 项，如「${mainQuestLabels[0]}」）`);
  }
  if (transferQuestLabels.length > 0) {
    extraSources.push(`转职试炼奖励（共 ${transferQuestLabels.length} 项，如「${transferQuestLabels[0]}」）`);
  }
  if (bountyQuestLabels.length > 0) {
    extraSources.push(`区域悬赏奖励（共 ${bountyQuestLabels.length} 项，如「${bountyQuestLabels[0]}」）`);
  }

  return {
    itemId,
    shortLabel,
    officialName: tpl?.name ?? shortLabel,
    usageSummary: tpl?.description ?? '',
    buyPrice: tpl?.buyPrice ?? 0,
    merchants,
    dropMaps,
    salvageRule,
    extraSources,
  };
}
