import {
  ALL_SKILLS,
  ITEM_TEMPLATES,
  MONSTER_TEMPLATES,
  SECT_CONFIGS,
  SKILL_ORDER_BY_SECT,
  WORLD_MAPS,
  ZERO_REWARD_LEVEL_DELTA,
  calculateDamage,
  canPlayerAttackPlayer,
  clampToMap,
  computeUnderlevelSuppression,
  distance2D,
  isInsideSafeZone,
  isSelfCenteredAoeSkill,
  resolveMapMovement,
  scaleMonsterTemplateForParagonTier,
  scalePvpHealOrShield,
  type AnySkillId,
  type GenericSkillDef,
  type MonsterTemplate,
} from '@inksnow/shared';
import type { GameRepository } from '../db/repository.js';
import type { MonsterSchema } from '../schema/ZoneState.js';
import {
  AUTO_BUY_COOLDOWN_MS,
  tryAutoBuyPotions,
} from './AutoHuntSystem.js';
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

function hasEquippedLegendary(player: ServerPlayerRuntime, affixId: string): boolean {
  for (const eq of Object.values(player.equipped)) {
    if (eq?.legendaryAffixId === affixId) return true;
  }
  return false;
}

function getEffectiveSkillRange(player: ServerPlayerRuntime, skill: GenericSkillDef): number {
  let range = skill.range;
  if (player.sect === 'bow') {
    range += (player.qigong.bw_baibu ?? 0) * 0.05;
    if (player.isRageActive) range += 2.0;
    if (
      hasEquippedLegendary(player, 'chuanyang_guanri') &&
      (skill.id === 'bow_chuanxin' || skill.id === 'bow_lianzhu')
    ) {
      range += 1.5;
    }
  } else if (player.sect === 'spear') {
    range += (player.qigong.sp_benlei ?? 0) * 0.02;
  }
  return range;
}

function getEffectiveMpCost(player: ServerPlayerRuntime, skill: GenericSkillDef): number {
  let cost = skill.mpCost;
  if (player.sect === 'medic') {
    const taijiRed = Math.min(0.4, (player.qigong.md_taiji ?? 0) * 0.01);
    cost = Math.round(cost * (1 - taijiRed));
    if (player.isRageActive) {
      cost = Math.round(cost * 0.5);
    }
  }
  return Math.max(0, cost);
}

function absorbDamageWithShield(
  target: ServerPlayerRuntime,
  rawDamage: number,
  now: number,
): number {
  if (target.shieldEndsAt <= now || target.shieldHp <= 0) {
    target.shieldHp = 0;
    return rawDamage;
  }
  const absorbed = Math.min(target.shieldHp, rawDamage);
  target.shieldHp -= absorbed;
  if (target.shieldHp <= 0) {
    target.shieldHp = 0;
    target.shieldEndsAt = 0;
  }
  target.dirty = true;
  return Math.max(0, rawDamage - absorbed);
}

function findNearbySamePartyAllies(
  ctx: RoomActionContext,
  caster: ServerPlayerRuntime,
  maxRadius = 12,
): ServerPlayerRuntime[] {
  const allies: ServerPlayerRuntime[] = [caster];
  if (!caster.partyId) return allies;
  for (const p of ctx.players.values()) {
    if (p.characterId === caster.characterId || p.isDead) continue;
    if (p.partyId === caster.partyId && distance2D(caster, p) <= maxRadius) {
      allies.push(p);
    }
  }
  return allies;
}

function applyMedicSupportEffects(params: {
  ctx: RoomActionContext;
  caster: ServerPlayerRuntime;
  skill: GenericSkillDef;
  isPvpContext: boolean;
  now: number;
}): void {
  const { ctx, caster, skill, isPvpContext, now } = params;
  const xisuiMult = 1 + (caster.qigong.md_xisui ?? 0) * 0.012;
  const lingdunMult = 1 + (caster.qigong.md_lingdun ?? 0) * 0.015;
  const rageBonus = caster.isRageActive ? 0.35 : 0;
  const legChunfeng =
    hasEquippedLegendary(caster, 'chunfeng_shili') &&
    (skill.id === 'medic_chunfeng' || skill.id === 'medic_tianhua')
      ? 0.25
      : 0;

  if (skill.healSelfPct || skill.healAllyPct) {
    const allies = findNearbySamePartyAllies(ctx, caster, 12);
    if (skill.healAllyPct && allies.length > 1) {
      // 妙手回春掌/群体治疗：除自己外，优先照顾低血量队友
      const pct = (skill.healAllyPct / 100) * (xisuiMult + rageBonus + legChunfeng);
      const targets =
        skill.id === 'medic_huichun'
          ? [
              caster,
              allies
                .filter((a) => a.characterId !== caster.characterId)
                .sort((a, b) => a.hp / a.stats.maxHp - b.hp / b.stats.maxHp)[0],
            ]
          : allies;
      for (const ally of targets) {
        if (!ally || ally.isDead) continue;
        const rawHeal = Math.max(1, Math.round(caster.stats.maxHp * pct));
        const finalHeal = scalePvpHealOrShield(rawHeal, isPvpContext);
        if (ally.hp < ally.stats.maxHp) {
          ally.hp = Math.min(ally.stats.maxHp, ally.hp + finalHeal);
          ally.dirty = true;
          ctx.emitCombatEvent({
            id: crypto.randomUUID(),
            mapId: ctx.mapId,
            kind: 'heal',
            sourceId: caster.characterId,
            targetId: ally.characterId,
            sect: caster.sect,
            x: ally.x,
            z: ally.z,
            amount: finalHeal,
          });
          if (ally.characterId !== caster.characterId) {
            ctx.syncPlayerState(ally);
          }
        }
      }
    } else if (skill.healSelfPct) {
      const pct = (skill.healSelfPct / 100) * (xisuiMult + rageBonus + legChunfeng);
      const rawHeal = Math.max(1, Math.round(caster.stats.maxHp * pct));
      const finalHeal = scalePvpHealOrShield(rawHeal, isPvpContext);
      if (caster.hp < caster.stats.maxHp) {
        caster.hp = Math.min(caster.stats.maxHp, caster.hp + finalHeal);
        caster.dirty = true;
        ctx.emitCombatEvent({
          id: crypto.randomUUID(),
          mapId: ctx.mapId,
          kind: 'heal',
          sourceId: caster.characterId,
          targetId: caster.characterId,
          sect: caster.sect,
          x: caster.x,
          z: caster.z,
          amount: finalHeal,
        });
      }
    }
  }

  if (skill.shieldMaxHpPct) {
    const allies = findNearbySamePartyAllies(ctx, caster, 12);
    const pct = (skill.shieldMaxHpPct / 100) * (lingdunMult + rageBonus);
    const rawShield = Math.max(1, Math.round(caster.stats.maxHp * pct));
    const finalShield = scalePvpHealOrShield(rawShield, isPvpContext);
    for (const ally of allies) {
      if (ally.isDead) continue;
      ally.shieldHp = Math.max(ally.shieldHp, finalShield);
      ally.shieldEndsAt = now + 6000;
      ally.dirty = true;
      ctx.emitCombatEvent({
        id: crypto.randomUUID(),
        mapId: ctx.mapId,
        kind: 'heal',
        sourceId: caster.characterId,
        targetId: ally.characterId,
        sect: caster.sect,
        x: ally.x,
        z: ally.z,
        amount: finalShield,
        label: '灵盾',
      });
      if (ally.characterId !== caster.characterId) {
        ctx.syncPlayerState(ally);
      }
    }
  }
}

export function executePlayerAttack(params: {
  ctx: RoomActionContext;
  monsterSchemas: Map<string, MonsterSchema>;
  attacker: ServerPlayerRuntime;
  targetType: 'monster' | 'player';
  targetId: string;
  skillId: AnySkillId;
  hooks: CombatHooks;
}): { ok: boolean; message?: string } {
  const { ctx, monsterSchemas, attacker, targetType, targetId, skillId, hooks } = params;
  const now = ctx.now();
  const rng = ctx.rng ?? Math.random;

  if (attacker.isDead) {
    return { ok: false, message: '重伤状态下无法出招' };
  }

  const skill = ALL_SKILLS[skillId];
  if (!skill) {
    return { ok: false, message: '未知招式' };
  }
  if (skill.sect !== attacker.sect) {
    return { ok: false, message: `「${skill.name}」不属于当前门派武学` };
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

  const mpCost = getEffectiveMpCost(attacker, skill);
  if (attacker.mp < mpCost) {
    return { ok: false, message: '内力不足' };
  }

  // 验证并定位主目标（自身中心群攻允许无目标原地空放）
  const selfCenteredAoe = isSelfCenteredAoeSkill(skill.id);
  let primaryX = attacker.x;
  let primaryZ = attacker.z;
  let primaryMonster: ServerMonsterRuntime | undefined;
  let primaryPlayer: ServerPlayerRuntime | undefined;
  let distToPrimary = 0;

  if (selfCenteredAoe) {
    if (targetType === 'monster') {
      const candidate = targetId ? ctx.monsters.get(targetId) : undefined;
      if (candidate && candidate.state !== 'dead') {
        primaryMonster = candidate;
      }
    } else if (targetId) {
      const candidate = findPlayerByIdOrSession(ctx.players, targetId);
      if (candidate && !candidate.isDead) {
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
            id: candidate.characterId,
            x: candidate.x,
            z: candidate.z,
            faction: candidate.faction,
            pkMode: candidate.pkMode,
            partyId: candidate.partyId,
          },
        });
        if (pkCheck.allowed) {
          primaryPlayer = candidate;
        }
      }
    }
    primaryX = attacker.x;
    primaryZ = attacker.z;
    distToPrimary = 0;
  } else {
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

    distToPrimary = distance2D(attacker, { x: primaryX, z: primaryZ });
    const maxRange = getEffectiveSkillRange(attacker, skill);
    if (distToPrimary > maxRange + 0.8) {
      return { ok: false, message: '目标超出出招距离' };
    }
  }
  attacker.lastCombatAt = now;
  attacker.isMeditating = false;

  // 突进位移类武功：惊雪突刺斩 / 龙胆冲锋 / 踏影闪现
  const dashOriginX = attacker.x;
  const dashOriginZ = attacker.z;
  let didDash = false;
  if (
    (skill.id === 'blade_jingxue_tucizhan' ||
      skill.id === 'spear_chongfeng' ||
      skill.id === 'twinblade_shanying') &&
    distToPrimary > 2.2
  ) {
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
    didDash = true;
  }

  // 追星楼 · 猎影后跳：向远离目标方向后跃 6m
  if (skill.backstepMeters && skill.backstepMeters > 0) {
    const dx = attacker.x - primaryX;
    const dz = attacker.z - primaryZ;
    const len = Math.hypot(dx, dz) || 1;
    const ux = len > 0.01 ? dx / len : -Math.sin(attacker.yaw);
    const uz = len > 0.01 ? dz / len : -Math.cos(attacker.yaw);
    const nextPos = clampToMap(
      ctx.mapId,
      attacker.x + ux * skill.backstepMeters,
      attacker.z + uz * skill.backstepMeters,
    );
    attacker.x = nextPos.x;
    attacker.z = nextPos.z;
  }

  if (selfCenteredAoe) {
    const faceTarget =
      primaryMonster && distance2D(attacker, primaryMonster) <= (skill.aoeRadius || 6) + 2.0
        ? primaryMonster
        : primaryPlayer && distance2D(attacker, primaryPlayer) <= (skill.aoeRadius || 6) + 2.0
          ? primaryPlayer
          : undefined;
    if (faceTarget) {
      const fdx = faceTarget.x - attacker.x;
      const fdz = faceTarget.z - attacker.z;
      if (Math.hypot(fdx, fdz) > 0.05) {
        attacker.yaw = Math.atan2(fdx, fdz);
      }
    }
  } else {
    const ydx = primaryX - attacker.x;
    const ydz = primaryZ - attacker.z;
    if (Math.hypot(ydx, ydz) > 0.05) {
      attacker.yaw = Math.atan2(ydx, ydz);
    }
  }
  attacker.isMeditating = false;
  attacker.isDancing = false;
  attacker.mp -= mpCost;

  let skillCd = skill.cooldownSec;
  if (
    skill.id === 'bow_houtiao' &&
    hasEquippedLegendary(attacker, 'lingying_tuotu')
  ) {
    skillCd = Math.min(skillCd, 7.0) * 0.7;
  } else if (
    hasEquippedLegendary(attacker, 'taiji_shengsheng') &&
    (skill.id === 'medic_huichun' || skill.id === 'medic_bagua')
  ) {
    skillCd *= 0.75;
  }
  const effectiveCdSec = skillCd * (1 - attacker.stats.cooldownReduction);
  attacker.cooldowns[skillId] = now + Math.round(effectiveCdSec * 1000);

  // 门派特殊 Buff 激活
  if (skill.id === 'blade_zhenyue_zhanhou') {
    attacker.battleShoutBuffEndsAt = now + 5000;
    recalculatePlayerStats(attacker, now);
  }
  if (skill.dodgeCounterSec) {
    const bonusSec = hasEquippedLegendary(attacker, 'liuyun_huanying') ? 2 : 0;
    attacker.dodgeCounterEndsAt = now + (skill.dodgeCounterSec + bonusSec) * 1000;
  }
  if (skill.guaranteedCritSec) {
    const durSec = hasEquippedLegendary(attacker, 'shunxi_suoming')
      ? 3.5
      : skill.guaranteedCritSec;
    attacker.guaranteedCritEndsAt = now + durSec * 1000;
  }
  if (skill.id === 'spear_chongfeng' && skill.shieldMaxHpPct) {
    const pct = hasEquippedLegendary(attacker, 'qianjun_piyi') ? 0.25 : skill.shieldMaxHpPct / 100;
    const shieldVal = scalePvpHealOrShield(
      Math.round(attacker.stats.maxHp * pct),
      targetType === 'player',
    );
    attacker.shieldHp = Math.max(attacker.shieldHp, shieldVal);
    attacker.shieldEndsAt = now + 5000;
  }

  const baseAoe = skill.aoeRadius;
  const aoeRadius =
    baseAoe > 0 ? baseAoe + attacker.stats.aoeRadiusBonus : 0;

  let eventTargetId: string | undefined =
    targetType === 'monster' ? primaryMonster?.id : primaryPlayer?.characterId;
  if (selfCenteredAoe) {
    const eventTargetPos = targetType === 'monster' ? primaryMonster : primaryPlayer;
    if (
      !eventTargetPos ||
      distance2D(attacker, eventTargetPos) > aoeRadius + 0.5
    ) {
      eventTargetId = undefined;
    }
  }

  ctx.emitCombatEvent({
    id: crypto.randomUUID(),
    mapId: ctx.mapId,
    kind: 'skill',
    sourceId: attacker.characterId,
    targetId: eventTargetId,
    skillId: skill.id,
    sect: attacker.sect,
    faction: attacker.faction,
    x: attacker.x,
    z: attacker.z,
    radius: aoeRadius > 0 ? aoeRadius : undefined,
    originX: didDash ? dashOriginX : undefined,
    originZ: didDash ? dashOriginZ : undefined,
    label: skill.name,
  });

  if (attacker.sect === 'medic' && (skill.healSelfPct || skill.healAllyPct || skill.shieldMaxHpPct)) {
    applyMedicSupportEffects({
      ctx,
      caster: attacker,
      skill,
      isPvpContext: targetType === 'player',
      now,
    });
  }

  // 构建受击目标集合（单体 or AOE）
  if (targetType === 'monster') {
    const hitMonsters: ServerMonsterRuntime[] = [];
    if (aoeRadius > 0) {
      const isSelfCentered = selfCenteredAoe;
      const originX = isSelfCentered ? attacker.x : primaryX;
      const originZ = isSelfCentered ? attacker.z : primaryZ;
      for (const m of ctx.monsters.values()) {
        if (m.state === 'dead') continue;
        if (distance2D({ x: originX, z: originZ }, m) <= aoeRadius + 0.5) {
          hitMonsters.push(m);
        }
      }
      // 龙胆冲锋聚怪：将非首领小怪向枪将身前牵引
      if (skill.id === 'spear_chongfeng') {
        for (const m of hitMonsters) {
          const mtpl = MONSTER_TEMPLATES[m.templateId];
          if (mtpl?.isBoss) continue;
          const mdx = attacker.x - m.x;
          const mdz = attacker.z - m.z;
          const md = Math.hypot(mdx, mdz) || 1;
          if (md > 2.0) {
            const pulled = clampToMap(ctx.mapId, m.x + (mdx / md) * Math.min(2.0, md - 1.5), m.z + (mdz / md) * Math.min(2.0, md - 1.5));
            m.x = pulled.x;
            m.z = pulled.z;
          }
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
        skill,
        distToPrimary: selfCenteredAoe ? distance2D(attacker, m) : distToPrimary,
        hooks,
        now,
        rng,
      });
    }
  } else if (aoeRadius > 0 && selfCenteredAoe) {
    for (const target of ctx.players.values()) {
      if (target.characterId === attacker.characterId || target.isDead) continue;
      const d = distance2D(attacker, target);
      if (d > aoeRadius + 0.5) continue;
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
          id: target.characterId,
          x: target.x,
          z: target.z,
          faction: target.faction,
          pkMode: target.pkMode,
          partyId: target.partyId,
        },
      });
      if (!pkCheck.allowed) continue;
      applySkillHitsToPlayer({
        ctx,
        attacker,
        target,
        skill,
        distToPrimary: d,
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
      skill,
      distToPrimary,
      hooks,
      now,
      rng,
    });
  }

  // 普攻连击气功（断雪门/流云阁/追星楼/听风堂通用）
  if (skill.hotkey === 'A' && rng() < attacker.stats.comboChance) {
    const comboMult = skill.id === 'blade_putong_zhanji' ? 0.75 : skill.multiplier * 0.85;
    if (targetType === 'monster' && primaryMonster && primaryMonster.state !== 'dead') {
      applySingleHitToMonster({
        ctx,
        monsterSchemas,
        attacker,
        monster: primaryMonster,
        skillOverride: { ...skill, multiplier: comboMult },
        distToTarget: distToPrimary,
        label: '连击追斩',
        hooks,
        now,
        rng,
      });
    } else if (targetType === 'player' && primaryPlayer && !primaryPlayer.isDead) {
      applySingleHitToPlayer({
        ctx,
        attacker,
        target: primaryPlayer,
        skillOverride: { ...skill, multiplier: comboMult },
        distToTarget: distToPrimary,
        label: '连击追斩',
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

function getEffectiveHits(attacker: ServerPlayerRuntime, skill: GenericSkillDef): number {
  let hits = Math.max(1, skill.hits);
  if (skill.id === 'spear_longyin' && hasEquippedLegendary(attacker, 'qiangchu_rulong')) {
    hits += 1;
  } else if (
    (skill.id === 'sword_wanjian' || skill.id === 'sword_feixian') &&
    hasEquippedLegendary(attacker, 'wanjian_qingcheng')
  ) {
    hits += 1;
  } else if (
    skill.id === 'twinblade_xiuluo' &&
    hasEquippedLegendary(attacker, 'qianji_yingsha')
  ) {
    hits += 2;
  }
  return hits;
}

function applySkillHitsToMonster(params: {
  ctx: RoomActionContext;
  monsterSchemas: Map<string, MonsterSchema>;
  attacker: ServerPlayerRuntime;
  monster: ServerMonsterRuntime;
  skill: GenericSkillDef;
  distToPrimary: number;
  hooks: CombatHooks;
  now: number;
  rng: () => number;
}): void {
  const { ctx, monsterSchemas, attacker, monster, skill, distToPrimary, hooks, now, rng } = params;

  if (skill.id === 'blade_zhenyue_zhanhou') {
    monster.debuffDefUntil = now + 6000;
  }

  const hitCount = getEffectiveHits(attacker, skill);
  for (let h = 0; h < hitCount; h++) {
    if (monster.state === 'dead') break;
    const forcePen =
      (skill.id === 'blade_duanxue_liedizhan' && h === hitCount - 1) ||
      (skill.id === 'spear_pozhen' && hasEquippedLegendary(attacker, 'longhun_pozhen'));
    applySingleHitToMonster({
      ctx,
      monsterSchemas,
      attacker,
      monster,
      skillOverride: skill,
      distToTarget: distToPrimary,
      forceArmorPen: forcePen,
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
  skillOverride: GenericSkillDef;
  distToTarget: number;
  forceArmorPen?: boolean;
  label?: string;
  hooks: CombatHooks;
  now: number;
  rng: () => number;
}): void {
  const {
    ctx,
    monsterSchemas,
    attacker,
    monster,
    skillOverride,
    distToTarget,
    hooks,
    now,
    rng,
  } = params;
  const baseTpl = MONSTER_TEMPLATES[monster.templateId];
  if (!baseTpl || monster.state === 'dead') return;
  const tpl =
    ctx.mapId === 'paragon_realm'
      ? scaleMonsterTemplateForParagonTier(baseTpl, Math.max(1, ctx.paragonTier))
      : baseTpl;

  const effectiveDef =
    monster.debuffDefUntil > now ? Math.round(tpl.def * 0.85) : tpl.def;

  let extraDamageMult = 1;
  if (attacker.sect === 'bow' && distToTarget >= 7) {
    extraDamageMult += (attacker.qigong.bw_liuguang ?? 0) * 0.007;
  }
  if (
    (skillOverride.id === 'blade_moxue_xuanfengzhan' ||
      skillOverride.id === 'blade_duanxue_liedizhan') &&
    hasEquippedLegendary(attacker, 'kuanglan_juanxue')
  ) {
    extraDamageMult += 0.18;
  }

  const suppression = computeUnderlevelSuppression(attacker.level, tpl.level);
  if (suppression.threat === 'dangerous' && now - (attacker.lastUnderlevelWarnAt ?? 0) >= 8000) {
    attacker.lastUnderlevelWarnAt = now;
    ctx.sendNotice(
      attacker,
      `目标「${tpl.name}」(Lv.${tpl.level})境界远高于你（高出 ${suppression.overLevel} 级），攻势受制且击杀无经验与掉落`,
    );
  }

  const res = calculateDamage({
    attacker: attacker.stats,
    targetDef: effectiveDef,
    targetDodge: tpl.level * 1.2,
    skill: skillOverride,
    isPvp: false,
    forceArmorPen: params.forceArmorPen,
    forceCrit: attacker.guaranteedCritEndsAt > now,
    isBossTarget: tpl.isBoss,
    extraCritPct: skillOverride.extraCritPct,
    extraDamageMult,
    hitChanceBonus: suppression.playerHitPenalty,
    minHitChance: suppression.playerMinHitChance,
    finalDamageMult: suppression.playerDamageMult,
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
      sect: attacker.sect,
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

  if (!attacker.isRageActive) {
    const baseRage =
      skillOverride.id === 'blade_jifeng_sanlianzhan' || skillOverride.id === 'spear_longyin'
        ? 14
        : 9;
    const rageGain = baseRage * attacker.stats.rageGainMult;
    attacker.rage = Math.min(100, Math.round(attacker.rage + rageGain));
    if (attacker.rage >= 100 && !attacker.isDead && attacker.hp > 0) {
      const rageRes = activatePlayerRage(ctx, attacker);
      if (rageRes.ok && rageRes.message) {
        ctx.sendNotice(attacker, rageRes.message);
      }
    }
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
      sect: attacker.sect,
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
    sect: attacker.sect,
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
  skill: GenericSkillDef;
  distToPrimary: number;
  hooks: CombatHooks;
  now: number;
  rng: () => number;
}): void {
  const { ctx, attacker, target, skill, distToPrimary, hooks, now, rng } = params;
  const hitCount = getEffectiveHits(attacker, skill);
  for (let h = 0; h < hitCount; h++) {
    if (target.isDead) break;
    const forcePen =
      (skill.id === 'blade_duanxue_liedizhan' && h === hitCount - 1) ||
      (skill.id === 'spear_pozhen' && hasEquippedLegendary(attacker, 'longhun_pozhen'));
    applySingleHitToPlayer({
      ctx,
      attacker,
      target,
      skillOverride: skill,
      distToTarget: distToPrimary,
      forceArmorPen: forcePen,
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
  skillOverride: GenericSkillDef;
  distToTarget: number;
  forceArmorPen?: boolean;
  label?: string;
  hooks: CombatHooks;
  now: number;
  rng: () => number;
}): void {
  const { ctx, attacker, target, skillOverride, distToTarget, hooks, now, rng } = params;
  attacker.lastCombatAt = now;
  target.lastCombatAt = now;
  target.isMeditating = false;
  if (target.activeCast) {
    target.activeCast = null;
    ctx.sendError(target, '受到攻击，回城吟唱被打断');
    ctx.syncPlayerState(target);
  }

  let extraDamageMult = 1;
  if (attacker.sect === 'bow' && distToTarget >= 7) {
    extraDamageMult += (attacker.qigong.bw_liuguang ?? 0) * 0.007;
  }

  const bonusDodge = target.dodgeCounterEndsAt > now ? 35 : 0;

  const res = calculateDamage({
    attacker: attacker.stats,
    targetDef: target.stats.def,
    targetDodge: target.stats.dodge + bonusDodge,
    targetDamageReduction: target.stats.damageReduction,
    skill: skillOverride,
    isPvp: true,
    forceArmorPen: params.forceArmorPen,
    forceCrit: attacker.guaranteedCritEndsAt > now,
    extraCritPct: skillOverride.extraCritPct,
    extraDamageMult,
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

    // 灵波护身剑闪避反刺（PVP）
    if (target.dodgeCounterEndsAt > now && !attacker.isDead) {
      const mult = hasEquippedLegendary(target, 'liuyun_huanying') ? 1.8 : 1.2;
      const counterRes = calculateDamage({
        attacker: target.stats,
        targetDef: attacker.stats.def,
        targetDodge: attacker.stats.dodge,
        isPvp: true,
        skill: { id: 'sword_lingbo', hotkey: '3', multiplier: mult },
        rng,
      });
      if (!counterRes.isMiss) {
        const netCounter = absorbDamageWithShield(attacker, counterRes.damage, now);
        attacker.hp = Math.max(0, attacker.hp - netCounter);
        attacker.dirty = true;
        ctx.emitCombatEvent({
          id: crypto.randomUUID(),
          mapId: ctx.mapId,
          kind: 'damage',
          sourceId: target.characterId,
          targetId: attacker.characterId,
          x: attacker.x,
          z: attacker.z,
          amount: counterRes.damage,
          isCrit: counterRes.isCrit,
          label: '灵波反刺',
        });
      }
    }
    return;
  }

  const netDamage = absorbDamageWithShield(target, res.damage, now);
  target.hp = Math.max(0, target.hp - netDamage);
  target.isMeditating = false;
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
      sect: attacker.sect,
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
    sect: attacker.sect,
    faction: attacker.faction,
    x: target.x,
    z: target.z,
    amount: res.damage,
    isCrit: res.isCrit,
    label: netDamage < res.damage ? '护盾吸收' : params.label,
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
  const now = ctx.now();
  const rng = ctx.rng ?? Math.random;
  if (target.isDead || isInsideSafeZone(ctx.mapId, target.x, target.z)) return;
  target.lastCombatAt = now;
  target.isMeditating = false;
  if (target.activeCast) {
    target.activeCast = null;
    ctx.sendError(target, '受到攻击，回城吟唱被打断');
    ctx.syncPlayerState(target);
  }

  const bonusDodge = target.dodgeCounterEndsAt > now ? 35 : 0;
  const suppression = computeUnderlevelSuppression(target.level, tpl.level);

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
    targetDodge: target.stats.dodge + bonusDodge,
    targetDamageReduction: target.stats.damageReduction,
    isPvp: false,
    hitChanceBonus: suppression.monsterHitBonus,
    finalDamageMult: suppression.monsterDamageMult,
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

    if (target.dodgeCounterEndsAt > now && monster.state !== 'dead') {
      const mult = hasEquippedLegendary(target, 'liuyun_huanying') ? 1.8 : 1.2;
      const counterDmg = Math.max(
        1,
        Math.round(
          ((target.stats.atkMin + target.stats.atkMax) / 2) *
            mult *
            suppression.playerDamageMult,
        ),
      );
      monster.hp = Math.max(1, monster.hp - counterDmg);
      ctx.emitCombatEvent({
        id: crypto.randomUUID(),
        mapId: ctx.mapId,
        kind: 'damage',
        sourceId: target.characterId,
        targetId: monster.id,
        sect: target.sect,
        x: monster.x,
        z: monster.z,
        amount: counterDmg,
        label: '灵波反刺',
      });
    }
    return;
  }

  const netDamage = absorbDamageWithShield(target, res.damage, now);
  target.hp = Math.max(0, target.hp - netDamage);
  target.isMeditating = false;
  target.dirty = true;

  // 借力打力：受击概率反弹 35% 伤害（同样受越级压制系数约束）
  if (target.stats.reflectChance > 0 && rng() < target.stats.reflectChance) {
    const reflectDmg = Math.max(
      1,
      Math.round(res.damage * 0.35 * suppression.playerDamageMult),
    );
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
    amount: netDamage,
    isCrit: res.isCrit,
    label: netDamage === 0 ? '护盾抵消' : undefined,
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

function getSectToggleSkill(player: ServerPlayerRuntime): GenericSkillDef {
  const order = SKILL_ORDER_BY_SECT[player.sect];
  for (const id of order) {
    const def = ALL_SKILLS[id];
    if (def?.isToggle) return def;
  }
  return ALL_SKILLS.blade_taxue_qinggong;
}

function getSectBurstSkill(player: ServerPlayerRuntime): GenericSkillDef {
  const order = SKILL_ORDER_BY_SECT[player.sect];
  for (const id of order) {
    const def = ALL_SKILLS[id];
    if (def?.isBurst) return def;
  }
  return ALL_SKILLS.blade_moyan_feixue;
}

export function toggleQinggong(
  player: ServerPlayerRuntime,
  now = Date.now(),
): { ok: boolean; message?: string } {
  const skill = getSectToggleSkill(player);
  const cfg = SECT_CONFIGS[player.sect];
  if (player.level < skill.unlockLevel || player.jobTier < skill.requiredJobTier) {
    return {
      ok: false,
      message: `需要 Lv.${skill.unlockLevel} 并完成二转才可施展「${skill.name}」`,
    };
  }
  const cost = player.jobTier >= 4 ? (skill.mpCostTier4 ?? skill.mpCost) : skill.mpCost;
  if (!player.isQinggongActive && player.mp < cost) {
    return { ok: false, message: '内力不足，无法施展门派轻功' };
  }
  player.isQinggongActive = !player.isQinggongActive;
  player.lastQinggongDrainAt = now;
  recalculatePlayerStats(player, now);
  player.dirty = true;
  const pct = player.jobTier >= 4 ? cfg.qinggongTier4Pct : cfg.qinggongTier2Pct;
  return {
    ok: true,
    message: player.isQinggongActive
      ? `已开启「${skill.name}」（移速 +${pct}%）`
      : '已收起轻功身法',
  };
}

export function activatePlayerRage(
  ctx: RoomActionContext,
  player: ServerPlayerRuntime,
): { ok: boolean; message?: string } {
  const burstSkill = getSectBurstSkill(player);
  if (player.isDead) return { ok: false, message: '重伤状态下无法催动怒气' };
  if (player.isRageActive) return { ok: false, message: `${burstSkill.name}已在激荡中` };
  if (player.rage < 100) return { ok: false, message: '怒气未满 100%，尚不能引燃爆发' };

  const now = ctx.now();
  const baseDur = player.sect === 'spear' || player.sect === 'medic' ? 22 : 20;
  const durMs = (baseDur + player.stats.rageDurationBonusSec) * 1000;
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
    skillId: burstSkill.id,
    sect: player.sect,
    faction: player.faction,
    x: player.x,
    z: player.z,
    label: `${burstSkill.name}！`,
  });
  ctx.syncPlayerState(player, true);
  return { ok: true, message: `怒气沸腾！「${burstSkill.name}」开启！` };
}

export const AUTO_HUNT_MAX_LEASH_RADIUS = 35;
export const AUTO_HUNT_ORIGIN_ARRIVE_RADIUS = 1.5;

export function clearPlayerAutoHunt(player: ServerPlayerRuntime): void {
  player.autoSettings.autoHunt = false;
  player.autoTargetMonsterId = null;
  player.autoHuntOrigin = null;
  player.autoHuntReturning = false;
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
  onOutOfSupplyRecall?: () => void;
}): void {
  const { ctx, repo, monsterSchemas, player, dt, now, hooks, autoLoot, onOutOfSupplyRecall } = params;

  let statsDirty = false;
  if (player.isRageActive && now >= player.rageEndsAt) {
    player.isRageActive = false;
    statsDirty = true;
  }
  if (player.battleShoutBuffEndsAt > 0 && now >= player.battleShoutBuffEndsAt) {
    player.battleShoutBuffEndsAt = 0;
    statsDirty = true;
  }
  if (player.shieldEndsAt > 0 && now >= player.shieldEndsAt) {
    player.shieldHp = 0;
    player.shieldEndsAt = 0;
    player.dirty = true;
  }
  if (player.isQinggongActive && now - player.lastQinggongDrainAt >= 1000) {
    player.lastQinggongDrainAt = now;
    const toggleSkill = getSectToggleSkill(player);
    const cost =
      player.jobTier >= 4 ? (toggleSkill.mpCostTier4 ?? toggleSkill.mpCost) : toggleSkill.mpCost;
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

  // 内置自动喝药（优先快捷栏绑定的药水，缺货时按随身远程买药设置原价自动补买）
  if (now - player.lastAutoPotionAt >= 1000) {
    let drankAutoPotion = false;
    let outOfSupplyTriggered = false;
    const hpRatio = (player.hp / Math.max(1, player.stats.maxHp)) * 100;
    if (player.autoSettings.autoPotionHpPct > 0 && hpRatio < player.autoSettings.autoPotionHpPct) {
      if (player.autoSettings.autoBuyHpPotion) {
        const buyRes = tryAutoBuyPotions({
          repo,
          player,
          kind: 'hp',
          now,
          onNotice: (m) => ctx.sendNotice(player, m),
          onError: (m) => ctx.sendError(player, m),
        });
        if (buyRes.outOfGold) outOfSupplyTriggered = true;
      }
      const hpCandidates = Array.from(
        new Set(
          [
            player.hotbar?.hpPotionId,
            'hp_potion_supreme',
            'hp_potion_xlarge',
            'hp_potion_large',
            'hp_potion_mid',
            'hp_potion_small',
            'hp_pool_1m',
            'hp_pool_10m',
          ].filter((x): x is string => Boolean(x)),
        ),
      );
      let usedHp = false;
      for (const potId of hpCandidates) {
        const hpBefore = player.hp;
        const res = useConsumableItem({ repo, player, itemId: potId });
        if (res.ok) {
          usedHp = true;
          player.lastAutoPotionAt = now;
          drankAutoPotion = true;
          const healed = Math.max(0, player.hp - hpBefore);
          const potName = ITEM_TEMPLATES[potId]?.name ?? potId;
          ctx.emitCombatEvent({
            id: crypto.randomUUID(),
            mapId: ctx.mapId,
            kind: 'heal',
            sourceId: player.characterId,
            targetId: player.characterId,
            amount: healed,
            x: player.x,
            z: player.z,
            label: `自动·${potName}`,
          });
          break;
        }
      }
      if (!usedHp && player.autoSettings.autoHunt && !player.autoSettings.autoBuyHpPotion) {
        outOfSupplyTriggered = true;
      }
    }
    const mpRatio = (player.mp / Math.max(1, player.stats.maxMp)) * 100;
    if (player.autoSettings.autoPotionMpPct > 0 && mpRatio < player.autoSettings.autoPotionMpPct) {
      if (player.autoSettings.autoBuyMpPotion) {
        const buyRes = tryAutoBuyPotions({
          repo,
          player,
          kind: 'mp',
          now,
          onNotice: (m) => ctx.sendNotice(player, m),
          onError: (m) => ctx.sendError(player, m),
        });
        if (buyRes.outOfGold) outOfSupplyTriggered = true;
      }
      const mpCandidates = Array.from(
        new Set(
          [
            player.hotbar?.mpPotionId,
            'mp_potion_supreme',
            'mp_potion_xlarge',
            'mp_potion_large',
            'mp_potion_mid',
            'mp_potion_small',
            'mp_pool_1m',
            'mp_pool_10m',
          ].filter((x): x is string => Boolean(x)),
        ),
      );
      let usedMp = false;
      for (const potId of mpCandidates) {
        const mpBefore = player.mp;
        const res = useConsumableItem({ repo, player, itemId: potId });
        if (res.ok) {
          usedMp = true;
          player.lastAutoPotionAt = now;
          drankAutoPotion = true;
          const restored = Math.max(0, player.mp - mpBefore);
          const potName = ITEM_TEMPLATES[potId]?.name ?? potId;
          ctx.emitCombatEvent({
            id: crypto.randomUUID(),
            mapId: ctx.mapId,
            kind: 'heal',
            sourceId: player.characterId,
            targetId: player.characterId,
            amount: restored,
            x: player.x,
            z: player.z,
            label: `自动内力·${potName}`,
          });
          break;
        }
      }
      if (!usedMp && player.autoSettings.autoHunt && !player.autoSettings.autoBuyMpPotion) {
        outOfSupplyTriggered = true;
      }
    }
    if (
      !drankAutoPotion &&
      player.autoSettings.autoHunt &&
      now - (player.lastAutoBuyAt ?? 0) >= AUTO_BUY_COOLDOWN_MS
    ) {
      if (player.autoSettings.autoBuyHpPotion) {
        tryAutoBuyPotions({
          repo,
          player,
          kind: 'hp',
          now,
          onNotice: (m) => ctx.sendNotice(player, m),
          onError: (m) => ctx.sendError(player, m),
        });
      }
      if (player.autoSettings.autoBuyMpPotion) {
        tryAutoBuyPotions({
          repo,
          player,
          kind: 'mp',
          now,
          onNotice: (m) => ctx.sendNotice(player, m),
          onError: (m) => ctx.sendError(player, m),
        });
      }
    }
    if (drankAutoPotion) {
      ctx.syncPlayerState(player);
    }
    if (outOfSupplyTriggered && player.autoSettings.autoHunt) {
      const action = player.autoSettings.autoOutOfSupplyAction;
      if (action === 'stop') {
        clearPlayerAutoHunt(player);
        ctx.syncPlayerState(player);
        ctx.sendError(player, '补给耗尽，已自动停止挂机');
        return;
      }
      if (action === 'recall') {
        clearPlayerAutoHunt(player);
        onOutOfSupplyRecall?.();
        ctx.syncPlayerState(player);
        return;
      }
    }
  }

  // 轻量一键挂机（安全区或手动移动时自动停止）
  if (player.autoSettings.autoHunt) {
    if (isInsideSafeZone(ctx.mapId, player.x, player.z)) {
      return;
    }
    const prevAutoTargetId = player.autoTargetMonsterId;
    const syncAutoTargetIfChanged = () => {
      if (player.autoTargetMonsterId !== prevAutoTargetId) {
        ctx.syncPlayerState(player);
      }
    };
    if (!player.autoHuntOrigin) {
      player.autoHuntOrigin = { x: player.x, z: player.z };
    }
    const huntRadius = player.autoSettings.autoHuntRadius || AUTO_HUNT_MAX_LEASH_RADIUS;
    const distFromOrigin = distance2D(player, player.autoHuntOrigin);
    if (distFromOrigin > huntRadius) {
      player.autoHuntReturning = true;
      player.autoTargetMonsterId = null;
    }
    if (player.autoHuntReturning) {
      player.autoTargetMonsterId = null;
      if (distFromOrigin <= AUTO_HUNT_ORIGIN_ARRIVE_RADIUS) {
        player.autoHuntReturning = false;
      } else {
        const dx = player.autoHuntOrigin.x - player.x;
        const dz = player.autoHuntOrigin.z - player.z;
        const step = Math.min(distFromOrigin, player.stats.moveSpeed * dt);
        if (step > 0 && distFromOrigin > 0.001) {
          const next = resolveMapMovement(
            ctx.mapId,
            player.x,
            player.z,
            player.x + (dx / distFromOrigin) * step,
            player.z + (dz / distFromOrigin) * step,
          );
          player.x = next.x;
          player.z = next.z;
          player.yaw = Math.atan2(dx, dz);
          player.dirty = true;
          autoLoot?.onPlayerMoved();
        }
        syncAutoTargetIfChanged();
        return;
      }
    }
    if (player.rage >= 100 && !player.isRageActive) {
      activatePlayerRage(ctx, player);
    }

    autoLoot?.sweepInRange();

    let target = player.autoTargetMonsterId
      ? ctx.monsters.get(player.autoTargetMonsterId)
      : undefined;
    const currentTargetLevel = target
      ? (MONSTER_TEMPLATES[target.templateId]?.level ?? 0)
      : 0;
    if (
      !target ||
      target.state === 'dead' ||
      (currentTargetLevel > 0 && currentTargetLevel - player.level > ZERO_REWARD_LEVEL_DELTA)
    ) {
      player.autoTargetMonsterId = null;
      const lootTarget = autoLoot?.findNearbyLoot(18);
      if (lootTarget) {
        const lDist = distance2D(player, lootTarget);
        if (lDist > 8.0) {
          const dx = lootTarget.x - player.x;
          const dz = lootTarget.z - player.z;
          const step = Math.min(Math.max(0, lDist - 4.0), player.stats.moveSpeed * dt);
          if (step > 0 && lDist > 0.001) {
            const next = resolveMapMovement(
              ctx.mapId,
              player.x,
              player.z,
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
        syncAutoTargetIfChanged();
        return;
      }

      target = findNearestAliveMonster(ctx.monsters, player.x, player.z, huntRadius, player.level);
      player.autoTargetMonsterId = target?.id ?? null;
    }
    syncAutoTargetIfChanged();

    if (target) {
      const dist = distance2D(player, target);
      const stopRange = Math.max(2.6, SECT_CONFIGS[player.sect].basicRange - 1.0);
      if (dist > stopRange) {
        const dx = target.x - player.x;
        const dz = target.z - player.z;
        const step = Math.min(Math.max(0, dist - Math.max(2.0, stopRange - 0.6)), player.stats.moveSpeed * dt);
        if (step > 0 && dist > 0.001) {
          const next = resolveMapMovement(
            ctx.mapId,
            player.x,
            player.z,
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
        const skillToCast = pickAutoSkill(player, now);
        const atkRes = executePlayerAttack({
          ctx,
          monsterSchemas,
          attacker: player,
          targetType: 'monster',
          targetId: target.id,
          skillId: skillToCast,
          hooks,
        });
        if (atkRes.ok) {
          player.lastAutoAttackAt = now;
        }
      }
    }
  }
}

function findNearestAliveMonster(
  monsters: Map<string, ServerMonsterRuntime>,
  x: number,
  z: number,
  maxRadius: number,
  playerLevel?: number,
): ServerMonsterRuntime | undefined {
  let bestPreferred: ServerMonsterRuntime | undefined;
  let bestPreferredDist = maxRadius;
  let bestTrivial: ServerMonsterRuntime | undefined;
  let bestTrivialDist = maxRadius;
  for (const m of monsters.values()) {
    if (m.state === 'dead') continue;
    const monsterLevel = MONSTER_TEMPLATES[m.templateId]?.level;
    // 防越级保护：挂机绝不主动攻击高出自身超过 5 级的危险怪物
    if (
      playerLevel !== undefined &&
      monsterLevel !== undefined &&
      monsterLevel - playerLevel > ZERO_REWARD_LEVEL_DELTA
    ) {
      continue;
    }
    const d = distance2D({ x, z }, m);
    const isTrivial =
      playerLevel !== undefined &&
      monsterLevel !== undefined &&
      playerLevel - monsterLevel > ZERO_REWARD_LEVEL_DELTA;
    if (isTrivial) {
      if (d < bestTrivialDist) {
        bestTrivialDist = d;
        bestTrivial = m;
      }
    } else if (d < bestPreferredDist) {
      bestPreferredDist = d;
      bestPreferred = m;
    }
  }
  return bestPreferred ?? bestTrivial;
}

export function pickAutoSkill(player: ServerPlayerRuntime, now: number): AnySkillId {
  const order = SKILL_ORDER_BY_SECT[player.sect];
  if (player.autoSettings?.autoUseSkills === false) {
    return order[0];
  }
  const minMpPct = player.autoSettings?.autoSkillMinMpPct ?? 0;
  const maxMp = Math.max(1, player.stats?.maxMp ?? 1);
  if (minMpPct > 0 && (player.mp / maxMp) * 100 < minMpPct) {
    return order[0];
  }
  const slots = player.hotbar?.skills ?? [];
  // 仅读取放到快捷栏（1–5 槽位）的技能，按槽位顺序释放首个可用技能
  for (let i = 0; i < slots.length; i++) {
    const skillId = slots[i];
    if (!skillId) continue;
    const def = ALL_SKILLS[skillId];
    if (!def || def.sect !== player.sect || def.isToggle || def.isBurst) continue;
    const mpCost = getEffectiveMpCost(player, def);
    if (
      player.level >= def.unlockLevel &&
      player.jobTier >= def.requiredJobTier &&
      player.mp >= mpCost &&
      now >= (player.cooldowns[skillId] ?? 0)
    ) {
      return skillId;
    }
  }
  return order[0];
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
