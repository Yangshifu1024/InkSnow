import { ITEM_TEMPLATES } from './constants/items.js';
import { ALL_SKILLS, SKILL_ORDER_BY_SECT } from './constants/sect_skills.js';
import type { AnySkillId, SectId } from './types.js';

export const HOTBAR_SKILL_KEYS = ['1', '2', '3', '4', '5'] as const;
export type HotbarSkillKey = (typeof HOTBAR_SKILL_KEYS)[number];
export const HOTBAR_SKILL_SLOT_COUNT = 5;

export const HP_POTION_ITEM_IDS = [
  'hp_potion_small',
  'hp_potion_mid',
  'hp_potion_large',
  'hp_potion_xlarge',
  'hp_potion_supreme',
  'hp_pool_1m',
  'hp_pool_10m',
] as const;
export type HpPotionItemId = (typeof HP_POTION_ITEM_IDS)[number];

export const MP_POTION_ITEM_IDS = [
  'mp_potion_small',
  'mp_potion_mid',
  'mp_potion_large',
  'mp_potion_xlarge',
  'mp_potion_supreme',
  'mp_pool_1m',
  'mp_pool_10m',
] as const;
export type MpPotionItemId = (typeof MP_POTION_ITEM_IDS)[number];

export function isPotionUsableAtLevel(itemId: string, level: number): boolean {
  const tpl = ITEM_TEMPLATES[itemId];
  return Boolean(tpl && level >= tpl.levelReq);
}

export function getUsableHpPotionIds(level: number): HpPotionItemId[] {
  return HP_POTION_ITEM_IDS.filter((id) => isPotionUsableAtLevel(id, level));
}

export function getUsableMpPotionIds(level: number): MpPotionItemId[] {
  return MP_POTION_ITEM_IDS.filter((id) => isPotionUsableAtLevel(id, level));
}

export type HotbarSkillSlots = [
  AnySkillId | null,
  AnySkillId | null,
  AnySkillId | null,
  AnySkillId | null,
  AnySkillId | null,
];

export interface HotbarConfig {
  skills: HotbarSkillSlots;
  mpPotionId: MpPotionItemId;
  hpPotionId: HpPotionItemId;
}

export function isActiveMartialSkill(skillId: AnySkillId): boolean {
  const sk = ALL_SKILLS[skillId];
  return Boolean(sk && !sk.isToggle && !sk.isBurst && sk.hotkey !== 'A');
}

export function getActiveMartialSkillsForSect(sect: SectId): AnySkillId[] {
  return (SKILL_ORDER_BY_SECT[sect] ?? []).filter((id) =>
    isActiveMartialSkill(id),
  );
}

export function getQinggongSkillForSect(sect: SectId): AnySkillId | undefined {
  return (SKILL_ORDER_BY_SECT[sect] ?? []).find(
    (id) => ALL_SKILLS[id]?.isToggle === true,
  );
}

export function getBurstSkillForSect(sect: SectId): AnySkillId | undefined {
  return (SKILL_ORDER_BY_SECT[sect] ?? []).find(
    (id) => ALL_SKILLS[id]?.isBurst === true,
  );
}

export function isSkillUnlocked(
  skillId: AnySkillId,
  level: number,
  jobTier: number,
): boolean {
  const sk = ALL_SKILLS[skillId];
  return Boolean(sk && level >= sk.unlockLevel && jobTier >= sk.requiredJobTier);
}

export function createDefaultHotbar(
  sect: SectId,
  level: number,
  jobTier: number,
): HotbarConfig {
  const unlocked = getActiveMartialSkillsForSect(sect).filter((id) =>
    isSkillUnlocked(id, level, jobTier),
  );
  const skills: HotbarSkillSlots = [
    unlocked[0] ?? null,
    unlocked[1] ?? null,
    unlocked[2] ?? null,
    unlocked[3] ?? null,
    unlocked[4] ?? null,
  ];
  return {
    skills,
    mpPotionId: 'mp_potion_small',
    hpPotionId: 'hp_potion_small',
  };
}

/**
 * 将新解锁且尚未放在快捷栏上的主动武学自动填入首个空槽位，不覆盖玩家已配置技能。
 */
export function autoFillUnlockedHotbarSkills(
  hotbar: HotbarConfig,
  sect: SectId,
  level: number,
  jobTier: number,
): boolean {
  const unlocked = getActiveMartialSkillsForSect(sect).filter((id) =>
    isSkillUnlocked(id, level, jobTier),
  );
  let changed = false;
  for (const skillId of unlocked) {
    if (hotbar.skills.includes(skillId)) continue;
    const emptyIdx = hotbar.skills.findIndex((s) => s === null);
    if (emptyIdx === -1) break;
    hotbar.skills[emptyIdx] = skillId;
    changed = true;
  }
  return changed;
}

export function sanitizeHotbarConfig(
  raw: unknown,
  sect: SectId,
  level: number,
  jobTier: number,
): HotbarConfig {
  if (!raw || typeof raw !== 'object') {
    return createDefaultHotbar(sect, level, jobTier);
  }
  const obj = raw as {
    skills?: unknown;
    mpPotionId?: unknown;
    hpPotionId?: unknown;
  };
  if (!Array.isArray(obj.skills)) {
    return createDefaultHotbar(sect, level, jobTier);
  }

  const allowed = new Set(getActiveMartialSkillsForSect(sect));
  const seen = new Set<AnySkillId>();
  const skills: HotbarSkillSlots = [null, null, null, null, null];

  for (let i = 0; i < HOTBAR_SKILL_SLOT_COUNT; i++) {
    const candidate = obj.skills[i];
    if (
      typeof candidate === 'string' &&
      allowed.has(candidate as AnySkillId) &&
      isSkillUnlocked(candidate as AnySkillId, level, jobTier) &&
      !seen.has(candidate as AnySkillId)
    ) {
      const skillId = candidate as AnySkillId;
      skills[i] = skillId;
      seen.add(skillId);
    }
  }

  const rawMp = String(obj.mpPotionId);
  const mpPotionId: MpPotionItemId =
    (MP_POTION_ITEM_IDS as readonly string[]).includes(rawMp) &&
    isPotionUsableAtLevel(rawMp, level)
      ? (rawMp as MpPotionItemId)
      : 'mp_potion_small';

  const rawHp = String(obj.hpPotionId);
  const hpPotionId: HpPotionItemId =
    (HP_POTION_ITEM_IDS as readonly string[]).includes(rawHp) &&
    isPotionUsableAtLevel(rawHp, level)
      ? (rawHp as HpPotionItemId)
      : 'hp_potion_small';

  return {
    skills,
    mpPotionId,
    hpPotionId,
  };
}

export function assignSkillToHotbarSlot(
  current: HotbarSkillSlots,
  slotIndex: number,
  skillId: AnySkillId | null,
): HotbarSkillSlots {
  const next: HotbarSkillSlots = [...current] as HotbarSkillSlots;
  if (slotIndex < 0 || slotIndex >= HOTBAR_SKILL_SLOT_COUNT) {
    return next;
  }
  if (skillId !== null) {
    for (let i = 0; i < HOTBAR_SKILL_SLOT_COUNT; i++) {
      if (next[i] === skillId) {
        next[i] = null;
      }
    }
  }
  next[slotIndex] = skillId;
  return next;
}

export function swapHotbarSlots(
  current: HotbarSkillSlots,
  fromIndex: number,
  toIndex: number,
): HotbarSkillSlots {
  const next: HotbarSkillSlots = [...current] as HotbarSkillSlots;
  if (
    fromIndex < 0 ||
    fromIndex >= HOTBAR_SKILL_SLOT_COUNT ||
    toIndex < 0 ||
    toIndex >= HOTBAR_SKILL_SLOT_COUNT ||
    fromIndex === toIndex
  ) {
    return next;
  }
  const tmp = next[fromIndex];
  next[fromIndex] = next[toIndex];
  next[toIndex] = tmp;
  return next;
}
