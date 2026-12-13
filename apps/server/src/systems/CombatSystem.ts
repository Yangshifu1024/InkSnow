import {
  BLADE_SKILLS,
  MONSTER_TEMPLATES,
  WORLD_MAPS,
  calculateDamage,
  canPlayerAttackPlayer,
  clampToMap,
  distance2D,
  isInsideSafeZone,
  scalePvpHealOrShield,
  type BladeSkillId,
  type MonsterTemplate,
} from '@inksnow/shared';
import type { GameRepository } from '../db/repository.js';
import type { MonsterSchema } from '../schema/ZoneState.js';
import { markMonsterDamaged } from './MonsterAISystem.js';
import { handlePlayerDeath, recalculatePlayerStats } from './ProgressionSystem.js';
import { useConsumableItem } from './ShopAndDyeSystem.js';
import type {
  RoomActionContext,
  ServerMonsterRuntime,
  ServerPlayerRuntime,
} from './types.js';

export interface CombatHooks {
  onMonsterKilled: (monster: ServerMonsterRuntime, killer: ServerPlayerRuntime) => void;
  onPvpPlayerKilled?: (victim: ServerPlayerRuntime, killer: ServerPlayerRuntime) => void;
}

export function executePlayerAttack(params: {
  ctx: RoomActionContext;
  monsterSchemas: Map<string, MonsterSchema>;
  attacker: ServerPlayerRuntime;
  targetType: 'monster' | 'player';
  targetId: string;
  skillId: BladeSkillId;
  hooks: CombatHooks;
}): { ok: boolean; message?: string } {
  const { ctx, monsterSchemas, attacker, targetType, targetId, skillId, hooks } = params;
  const now = ctx.now();
  const rng = ctx.rng ?? Math.random;

  if (attacker.isDead) {
    return { ok: false, message: '重伤状态下无法出招' };
  }

  const skill = BLADE_SKILLS[skillId];
  if (!skill) {
    return { ok: false, message: '未知招式' };
  }
  if (skill.isToggle) {
    return toggleQinggong(attacker, now);
  }
  if (skill.isBurst) {
    return activatePlayerRage(ctx, attacker);
  }

  if (attacker.level < skill.unlockLevel || attacker.jobTier < skill.requiredJobTier) {
    return {
      ok: false,
      message: `需要 Lv.${skill.unlockLevel} 且 ${skill.requiredJobTier} 转才可使用「${skill.name}」`,
    };
  }

  const cdUntil = attacker.cooldowns[skillId] ?? 0;
  if (now < cdUntil) {
    return { ok: false, message: '招式尚未冷却就绪' };
  }

  if (attacker.mp < skill.mpCost) {
    return { ok: false, message: '内力不足' };
  }

  // 验证并定位主目标
  let primaryX = attacker.x;
  let primaryZ = attacker.z;
  let primaryMonster: ServerMonsterRuntime | undefined;
  let primaryPlayer: ServerPlayerRuntime | undefined;

  if (targetType === 'monster') {
    primaryMonster = ctx.monsters.get(targetId);
    if (!primaryMonster || primaryMonster.state === 'dead') {
      return { ok: false, message: '目标已倒下或不存在' };
    }
    primaryX = primaryMonster.x;
    primaryZ = primaryMonster.z;
  } else {
    primaryPlayer = findPlayerByIdOrSession(ctx.players, targetId);
    if (!primaryPlayer || primaryPlayer.isDead) {
      return { ok: false, message: '目标侠客不在附近或已重伤' };
    }
    const pkCheck = canPlayerAttackPlayer({
      mapId: ctx.mapId,
      attacker: {
        id: attacker.characterId,
        x: attacker.x,
        z: attacker.z,
        faction: attacker.faction,
        pkMode: attacker.pkMode,
        partyId: attacker.partyId,
      },
      target: {
        id: primaryPlayer.characterId,
        x: primaryPlayer.x,
        z: primaryPlayer.z,
        faction: primaryPlayer.faction,
        pkMode: primaryPlayer.pkMode,
        partyId: primaryPlayer.partyId,
      },
    });
    if (!pkCheck.allowed) {
      return { ok: false, message: pkCheck.reason ?? '当前不可对该玩家发起切磋' };
    }
    primaryX = primaryPlayer.x;
    primaryZ = primaryPlayer.z;
  }

  const distToPrimary = distance2D(attacker, { x: primaryX, z: primaryZ });
  if (distToPrimary > skill.range + 0.8) {
    return { ok: false, message: '目标超出出招距离' };
  }

  // 惊雪突刺斩：位移到目标近身 1.8m 处
  if (skill.id === 'blade_jingxue_tucizhan' && distToPrimary > 2.2) {
    const dx = primaryX - attacker.x;
    const dz = primaryZ - attacker.z;
    const len = Math.hypot(dx, dz) || 1;
    const dashDist = Math.max(0, distToPrimary - 1.8);
    const nextPos = clampToMap(
      ctx.mapId,
      attacker.x + (dx / len) * dashDist,
      attacker.z + (dz / len) * dashDist,
    );
    attacker.x = nextPos.x;
    attacker.z = nextPos.z;
  }

  attacker.yaw = Math.atan2(primaryX - attacker.x, primaryZ - attacker.z);
  attacker.isMeditating = false;
  attacker.mp -= skill.mpCost;

  const effectiveCdSec = skill.cooldownSec * (1 - attacker.stats.cooldownReduction);
  attacker.cooldowns[skillId] = now + Math.round(effectiveCdSec * 1000);

  // 镇岳战吼赋予自身 5s 20% 减伤（由 battleShoutBuffEndsAt 统一计算）
  if (skill.id === 'blade_zhenyue_zhanhou') {
    attacker.battleShoutBuffEndsAt = now + 5000;
    recalculatePlayerStats(attacker, now);
  }

  ctx.emitCombatEvent({
    id: crypto.randomUUID(),
    mapId: ctx.mapId,
    kind: 'skill',
    sourceId: attacker.characterId,
    targetId: targetType === 'monster' ? primaryMonster?.id : primaryPlayer?.characterId,
    skillId: skill.id,
    faction: attacker.faction,
    x: attacker.x,
    z: attacker.z,
    label: skill.name,
  });

  // 构建受击目标集合（单体 or AOE）
  const aoeRadius =
    skill.aoeRadius > 0 ? skill.aoeRadius + attacker.stats.aoeRadiusBonus : 0;

  if (targetType === 'monster') {
    const hitMonsters: ServerMonsterRuntime[] = [];
    if (aoeRadius > 0) {
      const originX = skill.id === 'blade_moxue_xuanfengzhan' || skill.id === 'blade_zhenyue_zhanhou'
        ? attacker.x
        : primaryX;
      const originZ = skill.id === 'blade_moxue_xuanfengzhan' || skill.id === 'blade_zhenyue_zhanhou'
        ? attacker.z
        : primaryZ;
      for (const m of ctx.monsters.values()) {
        if (m.state === 'dead') continue;
        if (distance2D({ x: originX, z: originZ }, m) <= aoeRadius + 0.5) {
          hitMonsters.push(m);
        }
      }
    } else if (primaryMonster) {
      hitMonsters.push(primaryMonster);
    }

    for (const m of hitMonsters) {
      applySkillHitsToMonster({
        ctx,
        monsterSchemas,
        attacker,
        monster: m,
        skillId: skill.id,
        hooks,
        now,
        rng,
      });
    }
  } else if (primaryPlayer) {
    applySkillHitsToPlayer({
      ctx,
      attacker,
      target: primaryPlayer,
      skillId: skill.id,
      hooks,
      now,
      rng,
    });
  }

  // 触发普攻「叠浪连刀」75% 追击第二刀
  if (
    skill.id === 'blade_putong_zhanji' &&
    rng() < attacker.stats.comboChance
  ) {
    if (targetType === 'monster' && primaryMonster && primaryMonster.state !== 'dead') {
      applySingleHitToMonster({
        ctx,
        monsterSchemas,
        attacker,
        monster: primaryMonster,
        skillOverride: { ...skill, multiplier: 0.75 },
        label: '叠浪追击',
        hooks,
        now,
        rng,
      });
    } else if (targetType === 'player' && primaryPlayer && !primaryPlayer.isDead) {
      applySingleHitToPlayer({
        ctx,
        attacker,
        target: primaryPlayer,
        skillOverride: { ...skill, multiplier: 0.75 },
        label: '叠浪追击',
        hooks,
        now,
        rng,
      });
    }
  }

  attacker.dirty = true;
  ctx.syncPlayerState(attacker);
  return { ok: true };
}

function applySkillHitsToMonster(params: {
  ctx: RoomActionContext;
  monsterSchemas: Map<string, MonsterSchema>;
  attacker: ServerPlayerRuntime;
  monster: ServerMonsterRuntime;
  skillId: BladeSkillId;
  hooks: CombatHooks;
  now: number;
  rng: () => number;
}): void {
  const { ctx, monsterSchemas, attacker, monster, skillId, hooks, now, rng } = params;
  const skill = BLADE_SKILLS[skillId];

  if (skillId === 'blade_zhenyue_zhanhou') {
    monster.debuffDefUntil = now + 6000;
  }

  const hitCount = Math.max(1, skill.hits);
  for (let h = 0; h < hitCount; h++) {
    if (monster.state === 'dead') break;
    applySingleHitToMonster({
      ctx,
      monsterSchemas,
      attacker,
      monster,
      skillOverride: skill,
      forceArmorPen: skillId === 'blade_duanxue_liedizhan' && h === hitCount - 1,
      hooks,
      now,
      rng,
    });
  }
}

function applySingleHitToMonster(params: {
  ctx: RoomActionContext;
  monsterSchemas: Map<string, MonsterSchema>;
  attacker: ServerPlayerRuntime;
  monster: ServerMonsterRuntime;
  skillOverride: typeof BLADE_SKILLS[BladeSkillId];
  forceArmorPen?: boolean;
  label?: string;
  hooks: CombatHooks;
  now: number;
  rng: () => number;
}): void {
  const { ctx, monsterSchemas, attacker, monster, skillOverride, hooks, now, rng } = params;
  const tpl = MONSTER_TEMPLATES[monster.templateId];
  if (!tpl || monster.state === 'dead') return;

  const effectiveDef =
    monster.debuffDefUntil > now ? Math.round(tpl.def * 0.85) : tpl.def;

  const res = calculateDamage({
    attacker: attacker.stats,
    targetDef: effectiveDef,
    targetDodge: tpl.level * 1.2,
    skill: skillOverride,
    isPvp: false,
    forceArmorPen: params.forceArmorPen,
    extraCritPct: skillOverride.extraCritPct,
    rng,
  });

  if (res.isMiss) {
    ctx.emitCombatEvent({
      id: crypto.randomUUID(),
      mapId: ctx.mapId,
      kind: 'damage',
      sourceId: attacker.characterId,
      targetId: monster.id,
      skillId: skillOverride.id,
      faction: attacker.faction,
      x: monster.x,
      z: monster.z,
      amount: 0,
      isMiss: true,
      label: '闪避',
    });
    return;
  }

  const dealt = Math.min(monster.hp, res.damage);
  monster.hp -= dealt;
  markMonsterDamaged(monster, attacker, dealt);

  // 攒怒与吸血
  if (!attacker.isRageActive) {
    const rageGain = (skillOverride.id === 'blade_jifeng_sanlianzhan' ? 14 : 9) * attacker.stats.rageGainMult;
    attacker.rage = Math.min(100, Math.round(attacker.rage + rageGain));
  }

  let healed = 0;
  if (attacker.stats.lifestealPct > 0) {
    healed += Math.max(1, Math.round(dealt * attacker.stats.lifestealPct));
  }
  if (skillOverride.id === 'blade_moxue_xuanfengzhan' && attacker.isRageActive) {
    healed += Math.max(1, Math.round(attacker.stats.maxHp * 0.02));
  }
  if (healed > 0 && attacker.hp < attacker.stats.maxHp) {
    attacker.hp = Math.min(attacker.stats.maxHp, attacker.hp + healed);
    ctx.emitCombatEvent({
      id: crypto.randomUUID(),
      mapId: ctx.mapId,
      kind: 'heal',
      sourceId: attacker.characterId,
      targetId: attacker.characterId,
      x: attacker.x,
      z: attacker.z,
      amount: healed,
    });
  }

  ctx.emitCombatEvent({
    id: crypto.randomUUID(),
    mapId: ctx.mapId,
    kind: 'damage',
    sourceId: attacker.characterId,
    targetId: monster.id,
    skillId: skillOverride.id,
    faction: attacker.faction,
    x: monster.x,
    z: monster.z,
    amount: res.damage,
    isCrit: res.isCrit,
    label: params.label,
  });

  const schema = monsterSchemas.get(monster.id);
  if (schema) {
    schema.hp = monster.hp;
    schema.state = monster.state;
    schema.targetId = monster.targetPlayerSessionId ?? '';
  }

  if (monster.hp <= 0) {
    hooks.onMonsterKilled(monster, attacker);
  }
}

function applySkillHitsToPlayer(params: {
  ctx: RoomActionContext;
  attacker: ServerPlayerRuntime;
  target: ServerPlayerRuntime;
  skillId: BladeSkillId;
  hooks: CombatHooks;
  now: number;
  rng: () => number;
}): void {
  const { ctx, attacker, target, skillId, hooks, now, rng } = params;
  const skill = BLADE_SKILLS[skillId];
  const hitCount = Math.max(1, skill.hits);
  for (let h = 0; h < hitCount; h++) {
    if (target.isDead) break;
    applySingleHitToPlayer({
      ctx,
      attacker,
      target,
      skillOverride: skill,
      forceArmorPen: skillId === 'blade_duanxue_liedizhan' && h === hitCount - 1,
      hooks,
      now,
      rng,
    });
  }
}

function applySingleHitToPlayer(params: {
  ctx: RoomActionContext;
  attacker: ServerPlayerRuntime;
  target: ServerPlayerRuntime;
  skillOverride: typeof BLADE_SKILLS[BladeSkillId];
  forceArmorPen?: boolean;
  label?: string;
  hooks: CombatHooks;
  now: number;
  rng: () => number;
}): void {
  const { ctx, attacker, target, skillOverride, hooks, rng } = params;
  const res = calculateDamage({
    attacker: attacker.stats,
    targetDef: target.stats.def,
    targetDodge: target.stats.dodge,
    targetDamageReduction: target.stats.damageReduction,
    skill: skillOverride,
    isPvp: true,
    forceArmorPen: params.forceArmorPen,
    extraCritPct: skillOverride.extraCritPct,
    rng,
  });

  if (res.isMiss) {
    ctx.emitCombatEvent({
      id: crypto.randomUUID(),
      mapId: ctx.mapId,
      kind: 'damage',
      sourceId: attacker.characterId,
      targetId: target.characterId,
      skillId: skillOverride.id,
      x: target.x,
      z: target.z,
      amount: 0,
      isMiss: true,
      label: '闪避',
    });
    return;
  }

  target.hp = Math.max(0, target.hp - res.damage);
  target.dirty = true;

  let pvpRawHeal = 0;
  if (attacker.stats.lifestealPct > 0) {
    pvpRawHeal += Math.max(1, Math.round(res.damage * attacker.stats.lifestealPct));
  }
  if (skillOverride.id === 'blade_moxue_xuanfengzhan' && attacker.isRageActive) {
    pvpRawHeal += Math.max(1, Math.round(attacker.stats.maxHp * 0.02));
  }
  if (pvpRawHeal > 0 && attacker.hp < attacker.stats.maxHp) {
    const healed = scalePvpHealOrShield(pvpRawHeal, true);
    attacker.hp = Math.min(attacker.stats.maxHp, attacker.hp + healed);
    ctx.emitCombatEvent({
      id: crypto.randomUUID(),
      mapId: ctx.mapId,
      kind: 'heal',
      sourceId: attacker.characterId,
      targetId: attacker.characterId,
      x: attacker.x,
      z: attacker.z,
      amount: healed,
    });
  }

  ctx.emitCombatEvent({
    id: crypto.randomUUID(),
    mapId: ctx.mapId,
    kind: 'damage',
    sourceId: attacker.characterId,
    targetId: target.characterId,
    skillId: skillOverride.id,
    faction: attacker.faction,
    x: target.x,
    z: target.z,
    amount: res.damage,
    isCrit: res.isCrit,
    label: params.label,
  });

  if (target.hp <= 0) {
    handlePlayerDeath(target);
    ctx.emitCombatEvent({
      id: crypto.randomUUID(),
      mapId: ctx.mapId,
      kind: 'death',
      sourceId: attacker.characterId,
      targetId: target.characterId,
      x: target.x,
      z: target.z,
      label: '切磋失利',
    });
    hooks.onPvpPlayerKilled?.(target, attacker);
  }
  ctx.syncPlayerState(target, true);
}

export function handleMonsterHitPlayer(params: {
  ctx: RoomActionContext;
  monster: ServerMonsterRuntime;
  tpl: MonsterTemplate;
  target: ServerPlayerRuntime;
}): void {
  const { ctx, monster, tpl, target } = params;
  const rng = ctx.rng ?? Math.random;
  if (target.isDead || isInsideSafeZone(ctx.mapId, target.x, target.z)) return;

  const res = calculateDamage({
    attacker: {
      maxHp: tpl.maxHp,
      maxMp: 0,
      atkMin: Math.round(tpl.atk * 0.9),
      atkMax: Math.round(tpl.atk * 1.1),
      def: tpl.def,
      hit: 85 + tpl.level * 2,
      dodge: 5,
      critRate: 4,
      critDamage: 1.5,
      moveSpeed: tpl.moveSpeed,
      comboChance: 0,
      rageGainMult: 1,
      rageDurationBonusSec: 0,
      reflectChance: 0,
      armorPenChance: 0,
      skillDamageBonus: 0,
      lifestealPct: 0,
      damageReduction: 0,
      cooldownReduction: 0,
      goldBonusPct: 0,
      dropBonusPct: 0,
      aoeRadiusBonus: 0,
      extraQigongLevels: 0,
    },
    targetDef: target.stats.def,
    targetDodge: target.stats.dodge,
    targetDamageReduction: target.stats.damageReduction,
    isPvp: false,
    rng,
  });

  if (res.isMiss) {
    ctx.emitCombatEvent({
      id: crypto.randomUUID(),
      mapId: ctx.mapId,
      kind: 'damage',
      sourceId: monster.id,
      targetId: target.characterId,
      x: target.x,
      z: target.z,
      amount: 0,
      isMiss: true,
      label: '闪避',
    });
    return;
  }

  target.hp = Math.max(0, target.hp - res.damage);
  target.dirty = true;

  // 借力打力：受击概率反弹 35% 伤害
  if (target.stats.reflectChance > 0 && rng() < target.stats.reflectChance) {
    const reflectDmg = Math.max(1, Math.round(res.damage * 0.35));
    monster.hp = Math.max(1, monster.hp - reflectDmg);
    ctx.emitCombatEvent({
      id: crypto.randomUUID(),
      mapId: ctx.mapId,
      kind: 'damage',
      sourceId: target.characterId,
      targetId: monster.id,
      x: monster.x,
      z: monster.z,
      amount: reflectDmg,
      label: '借力反震',
    });
  }

  ctx.emitCombatEvent({
    id: crypto.randomUUID(),
    mapId: ctx.mapId,
    kind: 'damage',
    sourceId: monster.id,
    targetId: target.characterId,
    x: target.x,
    z: target.z,
    amount: res.damage,
    isCrit: res.isCrit,
  });

  if (target.hp <= 0) {
    const { lostExp } = handlePlayerDeath(target);
    ctx.emitCombatEvent({
      id: crypto.randomUUID(),
      mapId: ctx.mapId,
      kind: 'death',
      sourceId: monster.id,
      targetId: target.characterId,
      x: target.x,
      z: target.z,
      label: lostExp > 0 ? `经验 -${lostExp}` : '重伤倒地',
    });
    ctx.sendNotice(
      target,
      `你不敌「${tpl.name}」重伤倒地${lostExp > 0 ? `（扣除当前经验槽 1%：-${lostExp}）` : ''}，可点击回城复活继续历练。`,
    );
  }
  ctx.syncPlayerState(target, true);
}

export function toggleQinggong(
  player: ServerPlayerRuntime,
  now = Date.now(),
): { ok: boolean; message?: string } {
  const skill = BLADE_SKILLS.blade_taxue_qinggong;
  if (player.level < skill.unlockLevel || player.jobTier < skill.requiredJobTier) {
    return { ok: false, message: '需要 Lv.20 并完成二转才可施展「踏雪轻功」' };
  }
  if (!player.isQinggongActive && player.mp < (player.jobTier >= 4 ? 2 : 4)) {
    return { ok: false, message: '内力不足，无法踏雪御风' };
  }
  player.isQinggongActive = !player.isQinggongActive;
  player.lastQinggongDrainAt = now;
  recalculatePlayerStats(player, now);
  player.dirty = true;
  return {
    ok: true,
    message: player.isQinggongActive
      ? player.jobTier >= 4
        ? '已开启「御风踏雪」（移速 +65%）'
        : '已开启「踏雪轻功」（移速 +45%）'
      : '已收起轻功身法',
  };
}

export function activatePlayerRage(
  ctx: RoomActionContext,
  player: ServerPlayerRuntime,
): { ok: boolean; message?: string } {
  if (player.isDead) return { ok: false, message: '重伤状态下无法催动怒气' };
  if (player.isRageActive) return { ok: false, message: '墨焰沸血已在激荡中' };
  if (player.rage < 100) return { ok: false, message: '怒气未满 100%，尚不能引燃沸血' };

  const now = ctx.now();
  const durMs = (20 + player.stats.rageDurationBonusSec) * 1000;
  player.rage = 0;
  player.isRageActive = true;
  player.rageEndsAt = now + durMs;
  recalculatePlayerStats(player, now);
  player.dirty = true;
  ctx.emitCombatEvent({
    id: crypto.randomUUID(),
    mapId: ctx.mapId,
    kind: 'skill',
    sourceId: player.characterId,
    skillId: 'blade_moyan_feixue',
    faction: player.faction,
    x: player.x,
    z: player.z,
    label: '墨焰沸血！',
  });
  ctx.syncPlayerState(player, true);
  return { ok: true, message: '怒气沸腾！「墨焰沸血」开启！' };
}

export function tickPlayerBuffsAndAuto(params: {
  ctx: RoomActionContext;
  repo: GameRepository;
  monsterSchemas: Map<string, MonsterSchema>;
  player: ServerPlayerRuntime;
  dt: number;
  now: number;
  hooks: CombatHooks;
  onSyncSelf?: () => void;
  autoLoot?: {
    sweepInRange: () => void;
    findNearbyLoot: (maxRadius: number) => { id: string; x: number; z: number } | undefined;
    onPlayerMoved: () => void;
  };
}): void {
  const { ctx, repo, monsterSchemas, player, dt, now, hooks, autoLoot } = params;

  let statsDirty = false;
  if (player.isRageActive && now >= player.rageEndsAt) {
    player.isRageActive = false;
    statsDirty = true;
  }
  if (player.battleShoutBuffEndsAt > 0 && now >= player.battleShoutBuffEndsAt) {
    player.battleShoutBuffEndsAt = 0;
    statsDirty = true;
  }
  if (player.isQinggongActive && now - player.lastQinggongDrainAt >= 1000) {
    player.lastQinggongDrainAt = now;
    const cost = player.jobTier >= 4 ? 2 : 4;
    if (player.mp >= cost) {
      player.mp -= cost;
    } else {
      player.mp = 0;
      player.isQinggongActive = false;
      statsDirty = true;
    }
  }
  if (statsDirty) {
    recalculatePlayerStats(player, now);
    player.dirty = true;
  }

  if (player.isDead) return;

  // 内置自动喝药（默认 <50% HP/MP）
  if (now - player.lastAutoPotionAt >= 1000) {
    const hpRatio = (player.hp / Math.max(1, player.stats.maxHp)) * 100;
    if (player.autoSettings.autoPotionHpPct > 0 && hpRatio < player.autoSettings.autoPotionHpPct) {
      const hpPots = ['hp_potion_large', 'hp_potion_mid', 'hp_potion_small'];
      for (const potId of hpPots) {
        const res = useConsumableItem({ repo, player, itemId: potId });
        if (res.ok) {
          player.lastAutoPotionAt = now;
          break;
        }
      }
    }
    const mpRatio = (player.mp / Math.max(1, player.stats.maxMp)) * 100;
    if (player.autoSettings.autoPotionMpPct > 0 && mpRatio < player.autoSettings.autoPotionMpPct) {
      const mpPots = ['mp_potion_mid', 'mp_potion_small'];
      for (const potId of mpPots) {
        const res = useConsumableItem({ repo, player, itemId: potId });
        if (res.ok) {
          player.lastAutoPotionAt = now;
          break;
        }
      }
    }
  }

  // 轻量一键挂机（安全区或手动移动时自动停止）
  if (player.autoSettings.autoHunt) {
    if (isInsideSafeZone(ctx.mapId, player.x, player.z)) {
      return;
    }
    if (player.rage >= 100 && !player.isRageActive) {
      activatePlayerRage(ctx, player);
    }

    // 挂机期间随时一键扫拾周围 8m 战利品
    autoLoot?.sweepInRange();

    let target = player.autoTargetMonsterId
      ? ctx.monsters.get(player.autoTargetMonsterId)
      : undefined;
    if (!target || target.state === 'dead') {
      const lootTarget = autoLoot?.findNearbyLoot(18);
      if (lootTarget) {
        const lDist = distance2D(player, lootTarget);
        if (lDist > 8.0) {
          const dx = lootTarget.x - player.x;
          const dz = lootTarget.z - player.z;
          const step = Math.min(Math.max(0, lDist - 4.0), player.stats.moveSpeed * dt);
          if (step > 0 && lDist > 0.001) {
            const next = clampToMap(
              ctx.mapId,
              player.x + (dx / lDist) * step,
              player.z + (dz / lDist) * step,
            );
            player.x = next.x;
            player.z = next.z;
            player.yaw = Math.atan2(dx, dz);
            player.dirty = true;
            autoLoot?.onPlayerMoved();
          }
        }
        if (distance2D(player, lootTarget) <= 8.0) {
          autoLoot?.sweepInRange();
        }
        return;
      }

      target = findNearestAliveMonster(ctx.monsters, player.x, player.z, 35);
      player.autoTargetMonsterId = target?.id ?? null;
    }

    if (target) {
      const dist = distance2D(player, target);
      if (dist > 2.8) {
        const dx = target.x - player.x;
        const dz = target.z - player.z;
        const step = Math.min(dist - 2.2, player.stats.moveSpeed * dt);
        if (step > 0 && dist > 0.001) {
          const next = clampToMap(
            ctx.mapId,
            player.x + (dx / dist) * step,
            player.z + (dz / dist) * step,
          );
          player.x = next.x;
          player.z = next.z;
          player.yaw = Math.atan2(dx, dz);
          player.dirty = true;
          autoLoot?.onPlayerMoved();
        }
      } else if (now - player.lastAutoAttackAt >= 650) {
        player.lastAutoAttackAt = now;
        const skillToCast = pickAutoSkill(player, now);
        executePlayerAttack({
          ctx,
          monsterSchemas,
          attacker: player,
          targetType: 'monster',
          targetId: target.id,
          skillId: skillToCast,
          hooks,
        });
      }
    }
  }
}

function findNearestAliveMonster(
  monsters: Map<string, ServerMonsterRuntime>,
  x: number,
  z: number,
  maxRadius: number,
): ServerMonsterRuntime | undefined {
  let best: ServerMonsterRuntime | undefined;
  let bestDist = maxRadius;
  for (const m of monsters.values()) {
    if (m.state === 'dead') continue;
    const d = distance2D({ x, z }, m);
    if (d < bestDist) {
      bestDist = d;
      best = m;
    }
  }
  return best;
}

function pickAutoSkill(player: ServerPlayerRuntime, now: number): BladeSkillId {
  const priority: BladeSkillId[] = [
    'blade_duanxue_liedizhan',
    'blade_moxue_xuanfengzhan',
    'blade_jifeng_sanlianzhan',
    'blade_duanshan_zhongpi',
  ];
  for (const skillId of priority) {
    const def = BLADE_SKILLS[skillId];
    if (
      player.level >= def.unlockLevel &&
      player.jobTier >= def.requiredJobTier &&
      player.mp >= def.mpCost &&
      now >= (player.cooldowns[skillId] ?? 0)
    ) {
      return skillId;
    }
  }
  return 'blade_putong_zhanji';
}

function findPlayerByIdOrSession(
  players: Map<string, ServerPlayerRuntime>,
  idOrSession: string,
): ServerPlayerRuntime | undefined {
  const direct = players.get(idOrSession);
  if (direct) return direct;
  for (const p of players.values()) {
    if (p.characterId === idOrSession) return p;
  }
  return undefined;
}
