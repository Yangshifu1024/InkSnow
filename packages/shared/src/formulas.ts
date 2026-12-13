import {
  BASE_MOVE_SPEED,
  MAX_ENHANCE_LEVEL,
  MAX_LEVEL,
  PVP_DAMAGE_MULT,
  PVP_SHIELD_HEAL_MULT,
} from './constants.js';
import {
  FRAGMENTS_PER_STONE,
  SALVAGE_YIELDS,
  getRerollCost,
} from './constants/forging.js';
import {
  AFFIX_POOL,
  ITEM_TEMPLATES,
  RARITY_AFFIX_COUNT,
} from './constants/items.js';
import { WORLD_MAPS } from './constants/maps.js';
import { BLADE_QIGONG_ORDER } from './constants/skills.js';
import { isInsideSafeZone } from './collision.js';
import type {
  Affix,
  BladeQigongId,
  DerivedStats,
  EquipmentSlot,
  Faction,
  ItemInstance,
  ItemRarity,
  MapId,
  ParagonAllocation,
  SkillDef,
} from './types.js';

export function createDefaultQigong(): Record<BladeQigongId, number> {
  return {
    bl_liba_qianjun: 0,
    bl_xueren_ningshen: 0,
    bl_dielang_liandao: 0,
    bl_ranxue_kuangchao: 0,
    bl_houtu_tiequ: 0,
    bl_jieli_dali: 0,
    bl_jixing_daoyi: 0,
    bl_pojia_guanhong: 0,
    bl_zhenwu_jueji: 0,
    bl_shixue_daomang: 0,
    bl_anying_juesha: 0,
    bl_sihai_zhenyue: 0,
  };
}

export function createDefaultParagon(): ParagonAllocation {
  return { vitality: 0, might: 0, fortune: 0 };
}

/**
 * 六段 Lv.1–100 升级经验曲线：
 * - Lv.1–9 总和 ~18,000（新手半小时）
 * - Lv.10–19 总和 ~160,000
 * - Lv.20–39 总和 ~1,800,000
 * - Lv.40–59 总和 ~8,500,000
 * - Lv.60–79 总和 ~28,000,000
 * - Lv.80–99 总和 ~65,000,000
 */
export function expToNextLevel(level: number): number {
  if (level >= MAX_LEVEL) return 0;
  if (level <= 9) {
    return Math.round(460 * Math.pow(level, 0.92));
  }
  if (level <= 19) {
    const t = level - 10;
    return Math.round(8200 + t * 1500 + t * t * 35);
  }
  if (level <= 39) {
    const t = level - 20;
    return Math.round(52000 + t * 4000 + t * t * 45);
  }
  if (level <= 59) {
    const t = level - 40;
    return Math.round(245000 + t * 18500 + t * t * 120);
  }
  if (level <= 79) {
    const t = level - 60;
    return Math.round(860000 + t * 56000 + t * t * 320);
  }
  const t = level - 80;
  return Math.round(2180000 + t * 112000 + t * t * 650);
}

export function expRequiredForParagon(paragonLevel: number): number {
  const p = Math.max(0, Math.floor(paragonLevel));
  return Math.floor(120_000 * Math.pow(1 + 0.12 * p, 1.35));
}

export function requiredJobTierForLevel(level: number): number {
  if (level >= 80) return 5;
  if (level >= 60) return 4;
  if (level >= 40) return 3;
  if (level >= 20) return 2;
  if (level >= 10) return 1;
  return 0;
}

export function isLevelLockedByTier(level: number, jobTier: number): boolean {
  if (level >= MAX_LEVEL) return true;
  if (level === 10 && jobTier < 1) return true;
  if (level === 20 && jobTier < 2) return true;
  if (level === 40 && jobTier < 3) return true;
  if (level === 60 && jobTier < 4) return true;
  if (level === 80 && jobTier < 5) return true;
  return false;
}

export function qigongPointsPerLevel(jobTier: number): number {
  if (jobTier >= 5) return 6;
  if (jobTier >= 4) return 5;
  if (jobTier >= 3) return 4;
  if (jobTier >= 2) return 3;
  if (jobTier >= 1) return 2;
  return 1;
}

export function totalQigongPointsForLevel(
  level: number,
  jobTier: number,
): number {
  const l = Math.max(1, Math.min(MAX_LEVEL, Math.floor(level)));
  let pts = 1; // 创角 Lv.1 自带 1 点
  for (let lv = 2; lv <= l; lv++) {
    let tierAtLv = 0;
    if (lv >= 81) tierAtLv = 5;
    else if (lv >= 61) tierAtLv = 4;
    else if (lv >= 41) tierAtLv = 3;
    else if (lv >= 21) tierAtLv = 2;
    else if (lv >= 11) tierAtLv = 1;
    pts += qigongPointsPerLevel(Math.min(jobTier, tierAtLv));
  }
  return pts;
}

export function levelDeltaExpMultiplier(
  playerLevel: number,
  monsterLevel: number,
): number {
  const delta = playerLevel - monsterLevel;
  if (delta > 10) return 0;
  if (delta >= 0) return 1;
  if (delta >= -5) return 1 + 0.03 * Math.abs(delta);
  return 1;
}

export function isZeroRewardDelta(
  playerLevel: number,
  monsterLevel: number,
): boolean {
  return playerLevel - monsterLevel > 10;
}

export function partyPoolMultiplier(nearbyMemberCount: number): number {
  const n = Math.max(1, Math.min(6, Math.floor(nearbyMemberCount)));
  return Math.min(1.5, 1 + 0.1 * (n - 1));
}

export function computeDeathExpPenalty(
  level: number,
  exp: number,
  paragonLevel: number,
  paragonExp: number,
): { newExp: number; newParagonExp: number; lost: number } {
  if (level >= MAX_LEVEL) {
    const req = expRequiredForParagon(paragonLevel);
    const loss = Math.max(0, Math.floor(req * 0.01));
    const newParagonExp = Math.max(0, paragonExp - loss);
    return { newExp: 0, newParagonExp, lost: paragonExp - newParagonExp };
  }
  const req = expToNextLevel(level);
  const loss = Math.max(0, Math.floor(req * 0.01));
  const newExp = Math.max(0, exp - loss);
  return { newExp, newParagonExp: paragonExp, lost: exp - newExp };
}

export function computeDerivedStats(params: {
  level: number;
  jobTier: number;
  qigong: Partial<Record<BladeQigongId, number>>;
  paragon: ParagonAllocation;
  equipped: Partial<Record<EquipmentSlot, ItemInstance>>;
  isRageActive?: boolean;
  isQinggongActive?: boolean;
  hasBattleShoutBuff?: boolean;
}): DerivedStats {
  const l = Math.max(1, Math.min(MAX_LEVEL, Math.floor(params.level)));
  const enhItems = Object.values(params.equipped).filter(
    (x): x is ItemInstance => Boolean(x),
  );

  // 检查是否穿戴「刀魂入圣」绝世词缀
  let extraQigongLevels = 0;
  let aoeRadiusBonus = 0;
  for (const inst of enhItems) {
    if (inst.legendaryAffixId === 'daohun_rusheng') {
      extraQigongLevels = Math.max(extraQigongLevels, 2);
    }
    if (inst.legendaryAffixId === 'kuanglan_juanxue') {
      aoeRadiusBonus = Math.max(aoeRadiusBonus, 1.5);
    }
  }

  const qg = (id: BladeQigongId): number => {
    const base = Math.max(0, Math.min(40, Math.floor(params.qigong[id] ?? 0)));
    return base > 0 ? base + extraQigongLevels : 0;
  };

  // 重刀裸装基准成长
  let maxHp = 130 + (l - 1) * 32;
  let maxMp = 80 + (l - 1) * 18;
  let atkMin = 7 + (l - 1) * 3;
  let atkMax = 11 + (l - 1) * 4;
  let def = 5 + (l - 1) * 3;
  let hit = 85 + (l - 1) * 3;
  let dodge = 5 + (l - 1) * 1.5;
  let critRate = 6.0;
  let critDamage = 1.65;
  let moveSpeedBonusPct = 0;
  let damageReduction = 0;
  let weaponAtkPctBonus = 0;
  let armorDefPctBonus = 0;
  let armorHpPctBonus = 0;
  let weaponAtkMultEnd = 1;
  let armorScaleMultEnd = 1;
  let dropBonusPct = 0;
  let goldBonusPct = 0;

  // 装备基础 + 强化成长 + 节点突破 + 随机词条
  for (const inst of enhItems) {
    const tpl = ITEM_TEMPLATES[inst.itemId];
    if (!tpl) continue;
    const enh = Math.max(
      0,
      Math.min(MAX_ENHANCE_LEVEL, tpl.enhanceable ? inst.enhanceLevel : 0),
    );
    const scaleAtkDef = 1 + 0.12 * enh;
    const scaleHpMp = 1 + 0.08 * enh;

    const baseMin = tpl.atkMin ?? 0;
    const baseMax = tpl.atkMax ?? 0;
    const baseDef = tpl.def ?? 0;
    const baseHp = tpl.hpBonus ?? 0;
    const baseMp = tpl.mpBonus ?? 0;

    if (tpl.category === 'weapon') {
      atkMin += Math.round(baseMin * scaleAtkDef) + 2 * enh;
      atkMax += Math.round(baseMax * scaleAtkDef) + 3 * enh;
      hit += (tpl.hitBonus ?? 0) + enh;
      if (enh >= 7) critRate += 2;
      if (enh >= 10) weaponAtkPctBonus += 5;
      if (enh >= 12) critDamage += 0.12;
      if (enh >= 15) weaponAtkMultEnd = 1.12;
    } else {
      atkMin += Math.round(baseMin * scaleAtkDef);
      atkMax += Math.round(baseMax * scaleAtkDef);
      def += Math.round(baseDef * scaleAtkDef) + Math.round(1.5 * enh);
      maxHp += Math.round(baseHp * scaleHpMp);
      maxMp += Math.round(baseMp * scaleHpMp);
      hit += (tpl.hitBonus ?? 0) + (tpl.enhanceable ? enh : 0);
      if (tpl.enhanceable) {
        if (enh >= 7) armorHpPctBonus += 4;
        if (enh >= 10) {
          damageReduction += 0.03;
          armorDefPctBonus += 5;
        }
        if (enh >= 15) armorScaleMultEnd = 1.1;
      }
    }

    dodge += tpl.dodgeBonus ?? 0;
    critRate += tpl.critRateBonus ?? 0;
    moveSpeedBonusPct += tpl.moveSpeedPct ?? 0;
    damageReduction += (tpl.damageReductionPct ?? 0) / 100;

    for (const affix of inst.affixes) {
      switch (affix.type) {
        case 'atk':
          atkMin += Math.round(affix.value * 0.8);
          atkMax += Math.round(affix.value);
          break;
        case 'crit_rate':
          critRate += affix.value;
          break;
        case 'crit_dmg':
          critDamage += affix.value / 100;
          break;
        case 'hit':
          hit += affix.value;
          break;
        case 'hp':
          maxHp += affix.value;
          break;
        case 'def':
          def += affix.value;
          break;
        case 'dodge':
          dodge += affix.value;
          break;
        case 'move_speed':
          moveSpeedBonusPct += affix.value;
          break;
        case 'drop_bonus':
          dropBonusPct += affix.value;
          goldBonusPct += affix.value;
          break;
      }
    }
  }

  atkMin = Math.round(atkMin * (1 + weaponAtkPctBonus / 100) * weaponAtkMultEnd);
  atkMax = Math.round(atkMax * (1 + weaponAtkPctBonus / 100) * weaponAtkMultEnd);
  def = Math.round(def * (1 + armorDefPctBonus / 100) * armorScaleMultEnd);
  maxHp = Math.round(maxHp * (1 + armorHpPctBonus / 100) * armorScaleMultEnd);

  // 12 项重刀气功加成
  atkMin += qg('bl_liba_qianjun') * 2;
  atkMax += qg('bl_liba_qianjun') * 3;
  critRate += qg('bl_xueren_ningshen') * 0.8;
  hit += qg('bl_xueren_ningshen') * 2;
  const comboChance = Math.min(0.8, qg('bl_dielang_liandao') * 0.012);
  const rageGainMult = 1 + qg('bl_ranxue_kuangchao') * 0.03;
  const rageDurationBonusSec = qg('bl_ranxue_kuangchao') * 1;
  maxHp += qg('bl_houtu_tiequ') * 25;
  def += qg('bl_houtu_tiequ') * 2;
  let reflectChance = Math.min(0.8, qg('bl_jieli_dali') * 0.008);
  moveSpeedBonusPct += qg('bl_jixing_daoyi') * 0.5;
  const armorPenChance = Math.min(0.8, qg('bl_pojia_guanhong') * 0.009);
  const skillDamageBonus = qg('bl_zhenwu_jueji') * 0.012;
  const lifestealPct = qg('bl_shixue_daomang') * 0.0015;
  critDamage += qg('bl_anying_juesha') * 0.025;
  damageReduction += qg('bl_sihai_zhenyue') * 0.004;

  // 巅峰三大线性星盘
  const vit = Math.max(0, Math.floor(params.paragon.vitality ?? 0));
  const might = Math.max(0, Math.floor(params.paragon.might ?? 0));
  const fort = Math.max(0, Math.floor(params.paragon.fortune ?? 0));

  maxHp += vit * 80;
  def += vit * 12;
  atkMin += might * 10;
  atkMax += might * 14;
  critRate += might * 0.4;

  // 巅峰暴击率超 100% 按 1:2 转为暴伤
  if (critRate > 100) {
    const overflow = critRate - 100;
    critRate = 100;
    critDamage += (overflow * 2) / 100;
  }

  // 巅峰机缘移速加成封顶 +60%
  const paragonMovePct = Math.min(60, fort * 0.6);
  moveSpeedBonusPct += paragonMovePct;
  goldBonusPct += fort * 2.0;
  dropBonusPct += fort * 1.5;

  // 轻功（二转 +45% / 四转 +65%）
  if (params.isQinggongActive && params.jobTier >= 2) {
    moveSpeedBonusPct += params.jobTier >= 4 ? 65 : 45;
  }

  // 怒气爆发「墨焰沸血」+25% 攻防 + 四海镇岳怒气加攻 + 血战八方反伤
  if (params.isRageActive) {
    const rageAtkBonus = 0.25 + qg('bl_sihai_zhenyue') * 0.006;
    atkMin = Math.round(atkMin * (1 + rageAtkBonus));
    atkMax = Math.round(atkMax * (1 + rageAtkBonus));
    def = Math.round(def * 1.25);
    const hasXuezhan = enhItems.some(
      (x) => x.legendaryAffixId === 'xuezhan_bafang',
    );
    if (hasXuezhan) {
      reflectChance = Math.min(0.95, reflectChance + 0.15);
    }
  }

  if (params.hasBattleShoutBuff) {
    damageReduction += 0.2;
  }

  damageReduction = Math.min(0.75, damageReduction);

  return {
    maxHp,
    maxMp,
    atkMin,
    atkMax: Math.max(atkMin, atkMax),
    def,
    hit: Math.round(hit),
    dodge: Math.round(dodge),
    critRate: Number(critRate.toFixed(2)),
    critDamage: Number(critDamage.toFixed(3)),
    moveSpeed: Number(
      (BASE_MOVE_SPEED * (1 + moveSpeedBonusPct / 100)).toFixed(2),
    ),
    comboChance,
    rageGainMult,
    rageDurationBonusSec,
    reflectChance,
    armorPenChance,
    skillDamageBonus,
    lifestealPct,
    damageReduction,
    cooldownReduction: 0,
    goldBonusPct,
    dropBonusPct,
    aoeRadiusBonus,
    extraQigongLevels,
  };
}

export function calculateDamage(params: {
  attacker: DerivedStats;
  targetDef: number;
  targetDodge?: number;
  targetDamageReduction?: number;
  skill?: SkillDef;
  isPvp?: boolean;
  forceArmorPen?: boolean;
  extraCritPct?: number;
  rng?: () => number;
}): {
  damage: number;
  isCrit: boolean;
  isMiss: boolean;
  armorPenTriggered: boolean;
} {
  const rng = params.rng ?? Math.random;

  // 命中与闪避判定
  const targetDodge = params.targetDodge ?? 0;
  const hitChance = Math.max(
    0.72,
    Math.min(0.99, 0.92 + (params.attacker.hit - targetDodge) * 0.002),
  );
  if (rng() > hitChance) {
    return { damage: 0, isCrit: false, isMiss: true, armorPenTriggered: false };
  }

  const rawRoll =
    params.attacker.atkMin +
    rng() * Math.max(0, params.attacker.atkMax - params.attacker.atkMin);
  const armorPenTriggered =
    Boolean(params.forceArmorPen) || rng() < params.attacker.armorPenChance;
  const effectiveDef = armorPenTriggered ? 0 : params.targetDef * 0.55;

  const mult = params.skill
    ? params.skill.multiplier *
      (params.skill.id === 'blade_putong_zhanji'
        ? 1
        : 1 + params.attacker.skillDamageBonus)
    : 1;

  let baseDmg = Math.max(2, (rawRoll - effectiveDef) * mult);

  const totalCritChance = Math.min(
    1,
    (params.attacker.critRate + (params.extraCritPct ?? 0)) / 100,
  );
  const isCrit = rng() < totalCritChance;
  if (isCrit) {
    baseDmg *= params.attacker.critDamage;
  }

  if (params.targetDamageReduction && params.targetDamageReduction > 0) {
    baseDmg *= 1 - Math.min(0.75, params.targetDamageReduction);
  }

  if (params.isPvp) {
    baseDmg *= PVP_DAMAGE_MULT;
  }

  return {
    damage: Math.max(1, Math.round(baseDmg)),
    isCrit,
    isMiss: false,
    armorPenTriggered,
  };
}

export function scalePvpHealOrShield(amount: number, isPvp: boolean): number {
  return Math.max(1, Math.round(isPvp ? amount * PVP_SHIELD_HEAL_MULT : amount));
}

export interface PkTargetCheckResult {
  allowed: boolean;
  reason?: string;
}

export function canPlayerAttackPlayer(params: {
  mapId: MapId;
  attacker: {
    id: string;
    x: number;
    z: number;
    faction: Faction;
    pkMode: boolean;
    partyId: string | null;
  };
  target: {
    id: string;
    x: number;
    z: number;
    faction: Faction;
    pkMode: boolean;
    partyId: string | null;
  };
}): PkTargetCheckResult {
  const map = WORLD_MAPS[params.mapId];
  if (!map.pkAllowed) {
    return { allowed: false, reason: '当前地图严禁切磋与争斗' };
  }
  if (
    isInsideSafeZone(params.mapId, params.attacker.x, params.attacker.z) ||
    isInsideSafeZone(params.mapId, params.target.x, params.target.z)
  ) {
    return { allowed: false, reason: '对方或您处于安全区内，受盟约庇护' };
  }
  if (params.attacker.faction === 'none' || params.target.faction === 'none') {
    return {
      allowed: false,
      reason: '未分正邪的初入门弟子受《墨雪盟约》保护',
    };
  }
  if (!params.attacker.pkMode || !params.target.pkMode) {
    return { allowed: false, reason: '须双方同时开启 PK 模式方可交锋' };
  }
  if (
    params.attacker.partyId &&
    params.target.partyId &&
    params.attacker.partyId === params.target.partyId
  ) {
    return { allowed: false, reason: '同队同伴不可互相攻击' };
  }
  if (params.attacker.faction === params.target.faction) {
    return { allowed: false, reason: '同盟侠客切莫自相残杀' };
  }
  return { allowed: true };
}

export function rollSingleAffix(params: {
  slot: EquipmentSlot;
  levelReq: number;
  excludeTypes?: Set<string>;
  notEqualTo?: Affix;
  rng?: () => number;
}): Affix {
  const rng = params.rng ?? Math.random;
  const candidates = AFFIX_POOL.filter((entry) =>
    entry.slots.includes(params.slot),
  );
  const pool = candidates.length > 0 ? candidates : [AFFIX_POOL[0]];
  const scale = Math.max(0.08, Math.min(1, params.levelReq / 100));

  for (let attempt = 0; attempt < 16; attempt++) {
    const filtered =
      params.excludeTypes && attempt < 8
        ? pool.filter((p) => !params.excludeTypes!.has(p.type))
        : pool;
    const chosen =
      (filtered.length > 0 ? filtered : pool)[
        Math.floor(rng() * (filtered.length > 0 ? filtered.length : pool.length))
      ];

    const minV = chosen.lv100Min * scale;
    const maxV = chosen.lv100Max * scale;
    const raw = minV + rng() * (maxV - minV);
    const isFloat = chosen.type === 'crit_rate';
    const value = isFloat
      ? Number(Math.max(0.2, raw).toFixed(1))
      : Math.max(1, Math.round(raw));

    if (
      params.notEqualTo &&
      params.notEqualTo.type === chosen.type &&
      params.notEqualTo.value === value
    ) {
      continue;
    }
    return { type: chosen.type, value };
  }

  const alt =
    pool.find((p) => !params.notEqualTo || p.type !== params.notEqualTo.type) ??
    pool[0];
  const altMax =
    alt.type === 'crit_rate'
      ? Number(Math.max(0.2, alt.lv100Max * scale).toFixed(1))
      : Math.max(1, Math.round(alt.lv100Max * scale));
  if (
    params.notEqualTo &&
    params.notEqualTo.type === alt.type &&
    params.notEqualTo.value === altMax
  ) {
    return {
      type: alt.type,
      value: alt.type === 'crit_rate' ? Number((altMax + 0.1).toFixed(1)) : altMax + 1,
    };
  }
  return { type: alt.type, value: altMax };
}

export function rollItemAffixes(params: {
  slot: EquipmentSlot;
  rarity: ItemRarity;
  levelReq: number;
  rng?: () => number;
}): Affix[] {
  const count = RARITY_AFFIX_COUNT[params.rarity] ?? 0;
  const used = new Set<string>();
  const result: Affix[] = [];
  for (let i = 0; i < count; i++) {
    const affix = rollSingleAffix({
      slot: params.slot,
      levelReq: params.levelReq,
      excludeTypes: used,
      rng: params.rng,
    });
    used.add(affix.type);
    result.push(affix);
  }
  return result;
}

export function computeSalvageYield(item: ItemInstance): {
  fragments: number;
  rerollStones: number;
  refinedIron: number;
  coldCrystal: number;
  silver: number;
} {
  const tpl = ITEM_TEMPLATES[item.itemId];
  const levelReq = tpl?.levelReq ?? 1;
  const tier = Math.max(1, Math.ceil(levelReq / 10));
  const spec = SALVAGE_YIELDS[item.rarity] ?? SALVAGE_YIELDS.common;

  const extraFragments = item.enhanceLevel > 0 ? item.enhanceLevel * 2 : 0;
  return {
    fragments: spec.fragments + extraFragments,
    rerollStones: spec.rerollStones,
    refinedIron: levelReq >= 40 || item.rarity === 'legendary' ? spec.refinedIron : 0,
    coldCrystal: spec.coldCrystal,
    silver: spec.flatSilver > 0 ? spec.flatSilver : spec.silverPerTier * tier,
  };
}

export {
  BLADE_QIGONG_ORDER,
  FRAGMENTS_PER_STONE,
  getRerollCost,
};
