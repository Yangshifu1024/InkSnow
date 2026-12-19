import type { ItemRarity } from '../types.js';

export interface EnhanceStepSpec {
  targetLevel: number;
  tier: '初淬' | '精炼' | '宗师';
  baseChance: number;
  silverCost: number;
  stones: number;
  refinedIron: number;
  coldCrystal: number;
  downgradeOnFail: boolean;
  blessingOnFail: number;
}

export const ENHANCE_STEPS: EnhanceStepSpec[] = [
  { targetLevel: 1, tier: '初淬', baseChance: 1.0, silverCost: 60, stones: 1, refinedIron: 0, coldCrystal: 0, downgradeOnFail: false, blessingOnFail: 0 },
  { targetLevel: 2, tier: '初淬', baseChance: 0.9, silverCost: 120, stones: 1, refinedIron: 0, coldCrystal: 0, downgradeOnFail: false, blessingOnFail: 10 },
  { targetLevel: 3, tier: '初淬', baseChance: 0.8, silverCost: 180, stones: 1, refinedIron: 0, coldCrystal: 0, downgradeOnFail: false, blessingOnFail: 15 },
  { targetLevel: 4, tier: '初淬', baseChance: 0.65, silverCost: 240, stones: 1, refinedIron: 0, coldCrystal: 0, downgradeOnFail: false, blessingOnFail: 20 },
  { targetLevel: 5, tier: '初淬', baseChance: 0.55, silverCost: 300, stones: 1, refinedIron: 0, coldCrystal: 0, downgradeOnFail: false, blessingOnFail: 25 },
  { targetLevel: 6, tier: '精炼', baseChance: 0.45, silverCost: 360, stones: 2, refinedIron: 0, coldCrystal: 0, downgradeOnFail: true, blessingOnFail: 12 },
  { targetLevel: 7, tier: '精炼', baseChance: 0.35, silverCost: 420, stones: 2, refinedIron: 0, coldCrystal: 0, downgradeOnFail: true, blessingOnFail: 15 },
  { targetLevel: 8, tier: '精炼', baseChance: 0.28, silverCost: 480, stones: 1, refinedIron: 1, coldCrystal: 0, downgradeOnFail: true, blessingOnFail: 18 },
  { targetLevel: 9, tier: '精炼', baseChance: 0.22, silverCost: 540, stones: 1, refinedIron: 1, coldCrystal: 0, downgradeOnFail: true, blessingOnFail: 20 },
  { targetLevel: 10, tier: '精炼', baseChance: 0.18, silverCost: 600, stones: 1, refinedIron: 2, coldCrystal: 0, downgradeOnFail: true, blessingOnFail: 25 },
  { targetLevel: 11, tier: '宗师', baseChance: 0.15, silverCost: 1200, stones: 0, refinedIron: 2, coldCrystal: 1, downgradeOnFail: true, blessingOnFail: 25 },
  { targetLevel: 12, tier: '宗师', baseChance: 0.12, silverCost: 1800, stones: 0, refinedIron: 2, coldCrystal: 1, downgradeOnFail: true, blessingOnFail: 25 },
  { targetLevel: 13, tier: '宗师', baseChance: 0.09, silverCost: 2600, stones: 0, refinedIron: 0, coldCrystal: 2, downgradeOnFail: true, blessingOnFail: 25 },
  { targetLevel: 14, tier: '宗师', baseChance: 0.07, silverCost: 3600, stones: 0, refinedIron: 0, coldCrystal: 2, downgradeOnFail: true, blessingOnFail: 25 },
  { targetLevel: 15, tier: '宗师', baseChance: 0.05, silverCost: 5000, stones: 0, refinedIron: 0, coldCrystal: 3, downgradeOnFail: true, blessingOnFail: 25 },
];

export interface SalvageYield {
  fragments: number;
  rerollStones: number;
  refinedIron: number;
  coldCrystal: number;
  silverPerTier: number;
  flatSilver: number;
}

export const SALVAGE_YIELDS: Record<ItemRarity, SalvageYield> = {
  common: { fragments: 1, rerollStones: 0, refinedIron: 0, coldCrystal: 0, silverPerTier: 5, flatSilver: 0 },
  uncommon: { fragments: 3, rerollStones: 1, refinedIron: 0, coldCrystal: 0, silverPerTier: 15, flatSilver: 0 },
  rare: { fragments: 6, rerollStones: 2, refinedIron: 1, coldCrystal: 0, silverPerTier: 35, flatSilver: 0 },
  epic: { fragments: 12, rerollStones: 4, refinedIron: 2, coldCrystal: 0, silverPerTier: 80, flatSilver: 0 },
  legendary: { fragments: 25, rerollStones: 10, refinedIron: 4, coldCrystal: 1, silverPerTier: 0, flatSilver: 300 },
};

export function getRerollCost(levelReq: number): {
  rerollStones: number;
  silver: number;
} {
  if (levelReq <= 20) return { rerollStones: 1, silver: 200 };
  if (levelReq <= 50) return { rerollStones: 2, silver: 800 };
  if (levelReq <= 80) return { rerollStones: 4, silver: 2500 };
  return { rerollStones: 6, silver: 6000 };
}

export const FRAGMENTS_PER_STONE = 10;
export const INHERIT_SILVER_COST = 0;
export const MAX_BLESSING = 100;
