import type { ItemRarity } from '@inksnow/shared';

/**
 * 方案 B 暖宣纸底色专用高对比五阶国风品质色：
 * 避免原始暗底亮色（如 #e0e0e0 / #ffd54f / #69f0ae）在浅宣纸上发虚不可读。
 */
export const PAPER_RARITY_COLORS: Record<ItemRarity, string> = {
  common: '#463b2f',
  uncommon: '#1b6e44',
  rare: '#15628c',
  epic: '#6e32a8',
  legendary: '#a65e06',
};

export function getPaperRarityColor(rarity: ItemRarity): string {
  return PAPER_RARITY_COLORS[rarity] ?? PAPER_RARITY_COLORS.common;
}
