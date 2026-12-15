import type { ArmorClass, ItemRarity, ItemTemplate, SectId } from '../types.js';

function tierRarity(levelReq: number): ItemRarity {
  if (levelReq >= 100) return 'legendary';
  if (levelReq >= 60) return 'epic';
  if (levelReq >= 20) return 'rare';
  return 'uncommon';
}

const TIER_WEAPON_PRICE: Record<number, [number, number]> = {
  10: [3500, 1400],
  20: [9000, 3600],
  30: [22000, 8800],
  40: [48000, 19000],
  50: [95000, 38000],
  60: [180000, 72000],
  70: [320000, 128000],
  80: [580000, 232000],
  90: [980000, 392000],
  100: [1800000, 720000],
};

const TIER_ARMOR_PRICE: Record<number, [number, number]> = {
  10: [2800, 1100],
  20: [7200, 2900],
  30: [17000, 6800],
  40: [38000, 15000],
  50: [75000, 30000],
  60: [140000, 56000],
  70: [250000, 100000],
  80: [460000, 184000],
  90: [780000, 312000],
  100: [1400000, 560000],
};

function accessoryTierPrice(weaponBuy: number): [number, number] {
  const buy = Math.round(weaponBuy * 0.55);
  return [buy, Math.round(buy * 0.4)];
}

type StarterWeaponSpec = [
  sect: SectId,
  levelReq: number,
  id: string,
  name: string,
  rarity: ItemRarity,
  buy: number,
  sell: number,
  atkMin: number,
  atkMax: number,
  hit: number,
  crit: number,
  mpBonus?: number,
];

const STARTER_WEAPONS: StarterWeaponSpec[] = [
  // sword
  ['sword', 1, 'sword_wp_lv1', '新手竹剑', 'common', 50, 15, 8, 13, 5, 0],
  ['sword', 3, 'sword_wp_lv3', '精钢青剑', 'uncommon', 260, 100, 16, 25, 9, 2],
  ['sword', 5, 'sword_wp_lv5', '百炼云剑', 'rare', 680, 260, 27, 39, 14, 4],
  ['sword', 7, 'sword_wp_lv7', '流霜轻剑', 'rare', 1350, 520, 39, 55, 19, 6],
  ['sword', 9, 'sword_wp_lv9', '墨玉秋水剑', 'epic', 2600, 1000, 52, 74, 25, 8],
  // spear
  ['spear', 1, 'spear_wp_lv1', '白蜡木枪', 'common', 50, 15, 10, 16, 3, 0],
  ['spear', 3, 'spear_wp_lv3', '红缨铁枪', 'uncommon', 260, 100, 20, 30, 6, 2],
  ['spear', 5, 'spear_wp_lv5', '百炼钢枪', 'rare', 680, 260, 32, 47, 10, 3],
  ['spear', 7, 'spear_wp_lv7', '破阵长枪', 'rare', 1350, 520, 47, 66, 14, 5],
  ['spear', 9, 'spear_wp_lv9', '寒铁龙胆枪', 'epic', 2600, 1000, 64, 90, 20, 8],
  // medic
  ['medic', 1, 'medic_wp_lv1', '竹骨折扇', 'common', 50, 15, 8, 14, 4, 0, 20],
  ['medic', 3, 'medic_wp_lv3', '青花灵扇', 'uncommon', 260, 100, 17, 26, 7, 0, 35],
  ['medic', 5, 'medic_wp_lv5', '百炼铁骨扇', 'rare', 680, 260, 28, 41, 10, 3, 50],
  ['medic', 7, 'medic_wp_lv7', '聚灵玉扇', 'rare', 1350, 520, 41, 58, 13, 5, 75],
  ['medic', 9, 'medic_wp_lv9', '晴雪雕花扇', 'epic', 2600, 1000, 55, 78, 16, 7, 100],
  // bow
  ['bow', 1, 'bow_wp_lv1', '桑木猎弓', 'common', 50, 15, 9, 14, 6, 2],
  ['bow', 3, 'bow_wp_lv3', '角弓', 'uncommon', 260, 100, 17, 27, 11, 4],
  ['bow', 5, 'bow_wp_lv5', '玄木硬弓', 'rare', 680, 260, 29, 42, 16, 5],
  ['bow', 7, 'bow_wp_lv7', '穿云长弓', 'rare', 1350, 520, 42, 59, 22, 7],
  ['bow', 9, 'bow_wp_lv9', '寒铁雕弓', 'epic', 2600, 1000, 58, 82, 28, 10],
  // twinblade
  ['twinblade', 1, 'twinblade_wp_lv1', '练习木双匕', 'common', 50, 15, 8, 14, 4, 2],
  ['twinblade', 3, 'twinblade_wp_lv3', '精铁双刺', 'uncommon', 260, 100, 17, 26, 8, 4],
  ['twinblade', 5, 'twinblade_wp_lv5', '百炼双刃', 'rare', 680, 260, 28, 40, 12, 6],
  ['twinblade', 7, 'twinblade_wp_lv7', '月牙短刃', 'rare', 1350, 520, 40, 57, 16, 8],
  ['twinblade', 9, 'twinblade_wp_lv9', '寒锋子母刃', 'epic', 2600, 1000, 54, 78, 22, 11],
];

type StarterArmorSpec = [
  sect: SectId,
  levelReq: number,
  id: string,
  name: string,
  rarity: ItemRarity,
  buy: number,
  sell: number,
  def: number,
  hp: number,
  dodge?: number,
  mp?: number,
];

const STARTER_ARMORS: StarterArmorSpec[] = [
  ['sword', 1, 'sword_ar_lv1', '素布剑衫', 'common', 60, 20, 4, 16, 1],
  ['sword', 4, 'sword_ar_lv4', '青云短衫', 'uncommon', 320, 120, 10, 45, 2],
  ['sword', 7, 'sword_ar_lv7', '精丝剑袍', 'rare', 980, 380, 19, 100, 4],
  ['spear', 1, 'spear_ar_lv1', '劲装战衣', 'common', 60, 20, 5, 18],
  ['spear', 4, 'spear_ar_lv4', '虎皮战甲', 'uncommon', 320, 120, 12, 50],
  ['spear', 7, 'spear_ar_lv7', '铁鳞重甲', 'rare', 980, 380, 23, 110],
  ['medic', 1, 'medic_ar_lv1', '粗布道衣', 'common', 60, 20, 3, 15, 0, 20],
  ['medic', 4, 'medic_ar_lv4', '青莲道袍', 'uncommon', 320, 120, 9, 42, 0, 45],
  ['medic', 7, 'medic_ar_lv7', '云纹法袍', 'rare', 980, 380, 17, 95, 0, 80],
  ['bow', 1, 'bow_ar_lv1', '猎户皮衣', 'common', 60, 20, 4, 16, 1],
  ['bow', 4, 'bow_ar_lv4', '劲风轻甲', 'uncommon', 320, 120, 10, 45, 2],
  ['bow', 7, 'bow_ar_lv7', '山林猎装', 'rare', 980, 380, 19, 100, 4],
  ['twinblade', 1, 'twinblade_ar_lv1', '粗布夜行衣', 'common', 60, 20, 4, 16, 1],
  ['twinblade', 4, 'twinblade_ar_lv4', '青影紧身衣', 'uncommon', 320, 120, 10, 45, 3],
  ['twinblade', 7, 'twinblade_ar_lv7', '精丝影甲', 'rare', 980, 380, 19, 100, 5],
];

// [levelReq, weaponName, atkMin, atkMax, hitOrMp, crit, armorName, def, hp, dodgeOrMp]
type TierSectRow = [number, string, number, number, number, number, string, number, number, number];

const TIER_SECT_DATA: Record<Exclude<SectId, 'blade'>, TierSectRow[]> = {
  sword: [
    [10, '青墨流云剑', 66, 92, 28, 7, '流云轻剑衣', 25, 150, 6],
    [20, '松影听风剑', 115, 160, 42, 8, '飞燕轻罗袍', 45, 280, 10],
    [30, '苍崖雪锋剑', 175, 245, 56, 9, '翠影剑服', 73, 460, 14],
    [40, '红枫冷月剑', 260, 360, 72, 10, '映枫剑侠装', 112, 740, 18],
    [50, '银练寒星剑', 355, 485, 90, 11, '踏浪云裳袍', 156, 1100, 23],
    [60, '竹韵清风剑', 475, 645, 110, 12, '烟雨逍遥袍', 215, 1580, 28],
    [70, '灵泽青冥剑', 615, 830, 132, 13, '碧落灵剑服', 280, 2150, 34],
    [80, '宗师太阿剑', 785, 1060, 156, 14, '无双清霄袍', 360, 2950, 40],
    [90, '镇岳星河剑', 980, 1320, 182, 15, '星河踏雪袍', 455, 3900, 48],
    [100, '绝世 · 青墨流云圣剑', 1210, 1620, 210, 16, '绝世 · 墨雪剑仙霓裳', 560, 5050, 58],
  ],
  spear: [
    [10, '惊鸿裂空枪', 80, 112, 24, 7, '银缨护心甲', 30, 170, 0],
    [20, '白龙点钢枪', 138, 190, 36, 8, '铁骑战甲', 54, 320, 0],
    [30, '苍松破云枪', 212, 290, 48, 9, '青松虎贲铠', 88, 530, 0],
    [40, '红枫霸王枪', 310, 425, 62, 10, '红枫将星甲', 136, 850, 0],
    [50, '银练蛟龙枪', 420, 575, 78, 11, '飞瀑龙鳞铠', 188, 1280, 0],
    [60, '竹海追魂枪', 565, 765, 96, 12, '翠竹神威铠', 258, 1840, 0],
    [70, '灵泽青龙枪', 730, 980, 115, 13, '百草镇军甲', 340, 2500, 0],
    [80, '宗师沥泉枪', 930, 1250, 136, 14, '赤金破阵铠', 440, 3450, 0],
    [90, '镇岳盘龙枪', 1160, 1560, 158, 15, '镇岳天王甲', 550, 4550, 0],
    [100, '绝世 · 惊鸿神龙枪', 1420, 1910, 185, 16, '绝世 · 墨雪战神铠', 680, 5850, 0],
  ],
  medic: [
    [10, '悬壶玉扇', 70, 98, 60, 6, '回春青莲袍', 22, 145, 120],
    [20, '翠竹灵风扇', 122, 170, 110, 7, '清风道袍', 40, 265, 220],
    [30, '碧波云水扇', 188, 260, 180, 8, '云水仙衣', 65, 430, 340],
    [40, '红枫化春扇', 278, 382, 280, 9, '丹枫灵袍', 100, 690, 500],
    [50, '银练玄光扇', 378, 518, 420, 10, '银霜道衣', 140, 1020, 700],
    [60, '烟雨霓裳扇', 505, 690, 600, 11, '翠微玄袍', 192, 1480, 950],
    [70, '百草仁心扇', 655, 890, 820, 12, '神农百草袍', 250, 2020, 1280],
    [80, '宗师太极扇', 835, 1130, 1100, 13, '天尊无量袍', 322, 2760, 1680],
    [90, '镇岳雪莲扇', 1040, 1405, 1450, 13, '雪莲太虚袍', 405, 3650, 2150],
    [100, '绝世 · 墨雪济世圣扇', 1280, 1720, 1900, 14, '绝世 · 墨雪仁心天衣', 500, 4750, 2800],
  ],
  bow: [
    [10, '追星落月弓', 72, 102, 32, 9, '追风轻猎装', 25, 150, 6],
    [20, '松风穿杨弓', 126, 176, 48, 10, '林海游侠服', 45, 280, 10],
    [30, '青羽神臂弓', 194, 270, 64, 11, '苍鹰皮甲', 73, 460, 14],
    [40, '红枫流星弓', 286, 395, 84, 12, '流光猎铠', 112, 740, 18],
    [50, '银练破空弓', 388, 535, 105, 13, '踏雪狩猎衣', 156, 1100, 23],
    [60, '翠竹神机弓', 520, 710, 128, 14, '竹影轻羽铠', 215, 1580, 28],
    [70, '灵泽射日弓', 670, 910, 154, 15, '灵风猎皇服', 280, 2150, 34],
    [80, '宗师震天弓', 855, 1160, 182, 16, '赤金神射甲', 360, 2950, 40],
    [90, '镇岳逐日弓', 1070, 1445, 212, 17, '镇岳飞羽衣', 455, 3900, 48],
    [100, '绝世 · 墨雪落月神弓', 1310, 1760, 245, 18, '绝世 · 墨雪逐星轻甲', 560, 5050, 58],
  ],
  twinblade: [
    [10, '千机双刃', 69, 97, 26, 10, '夜影轻装', 25, 150, 7],
    [20, '松影追月刃', 120, 168, 40, 11, '踏影劲衣', 45, 280, 11],
    [30, '清风错金刃', 185, 258, 54, 12, '暗澜皮衣', 73, 460, 15],
    [40, '红枫修罗刃', 272, 378, 70, 13, '幻影战衣', 112, 740, 19],
    [50, '银练幻星刃', 370, 510, 88, 14, '银影软甲', 156, 1100, 25],
    [60, '竹影无声刃', 495, 680, 108, 15, '迷踪夜行铠', 215, 1580, 31],
    [70, '灵泽千机刃', 640, 875, 130, 16, '流光影刺衣', 280, 2150, 37],
    [80, '宗师鬼影刃', 815, 1110, 154, 17, '赤金暗影铠', 360, 2950, 44],
    [90, '镇岳碎星刃', 1020, 1380, 180, 18, '镇岳飞影衣', 455, 3900, 52],
    [100, '绝世 · 墨雪千机圣刃', 1250, 1685, 208, 20, '绝世 · 墨雪幻影天衣', 560, 5050, 62],
  ],
};

// [levelReq, name, def, atkMin, atkMax, bonusPctOrMp]
type GloveRow = [number, string, number, number, number, number];
// [levelReq, name, def, dodge, hp]
type BootRow = [number, string, number, number, number];

const LIGHT_GLOVES: GloveRow[] = [
  [10, '流云皮护腕', 11, 7, 11, 3],
  [20, '松风灵腕', 18, 13, 20, 4],
  [30, '青羽护手', 29, 21, 31, 4],
  [40, '红枫幻影腕', 43, 32, 46, 5],
  [50, '踏雪皮腕', 58, 44, 64, 5],
  [60, '烟雨御风腕', 78, 60, 86, 5],
  [70, '碧落云腕', 102, 76, 108, 5],
  [80, '赤金飞羽腕', 130, 94, 134, 6],
  [90, '镇岳轻羽腕', 160, 112, 160, 6],
  [100, '绝世 · 墨雪流风轻腕', 190, 130, 185, 7],
];

const HEAVY_GLOVES_EXTRA: GloveRow[] = [
  [30, '苍松玄铁手', 38, 24, 35, 3],
  [50, '银练锁铁手', 78, 50, 72, 4],
  [70, '灵泽镇铁手', 138, 86, 122, 5],
  [90, '镇岳神铁腕', 218, 128, 180, 5],
];

const HEAVY_BOOTS_EXTRA: BootRow[] = [
  [30, '踏岳铁靴', 33, 18, 220],
  [50, '破浪钢靴', 66, 26, 430],
  [70, '镇泽战靴', 118, 34, 670],
  [90, '霸王重履', 185, 42, 900],
];

const ROBE_GLOVES: GloveRow[] = [
  [10, '回春素护腕', 9, 6, 10, 45],
  [20, '翠竹绣腕', 16, 12, 18, 75],
  [30, '云水护腕', 25, 19, 28, 110],
  [40, '丹枫灵丝腕', 37, 29, 42, 150],
  [50, '银霜仙腕', 50, 40, 58, 195],
  [60, '翠微玉护腕', 68, 54, 78, 245],
  [70, '神农百草腕', 88, 70, 100, 295],
  [80, '天尊玄丝腕', 112, 86, 122, 340],
  [90, '雪莲玉手', 138, 102, 146, 380],
  [100, '绝世 · 墨雪济世灵腕', 165, 120, 170, 420],
];

const LIGHT_BOOTS: BootRow[] = [
  [10, '飞燕轻靴', 10, 18, 60],
  [20, '追风疾靴', 16, 24, 110],
  [30, '青影飞靴', 25, 30, 170],
  [40, '踏雪飞靴', 37, 36, 250],
  [50, '银练轻靴', 50, 43, 330],
  [60, '凌波轻靴', 68, 50, 420],
  [70, '流光影靴', 90, 57, 510],
  [80, '逐日影靴', 115, 64, 600],
  [90, '星河飞靴', 142, 70, 690],
  [100, '绝世 · 墨雪踏影靴', 170, 75, 780],
];

const ROBE_BOOTS: BootRow[] = [
  [10, '云步布履', 8, 14, 100],
  [20, '踏月仙履', 14, 18, 180],
  [30, '碧水仙鞋', 22, 22, 260],
  [40, '鹤羽道履', 32, 26, 360],
  [50, '银霜云履', 44, 31, 460],
  [60, '御风仙履', 60, 36, 560],
  [70, '百草灵鞋', 78, 41, 650],
  [80, '无量云履', 100, 46, 730],
  [90, '雪莲法靴', 124, 50, 790],
  [100, '绝世 · 墨雪仙步履', 150, 55, 850],
];

function buildSectExtraItems(): Record<string, ItemTemplate> {
  const out: Record<string, ItemTemplate> = {};

  for (const [sect, lv, id, name, rarity, buy, sell, atkMin, atkMax, hit, crit, mp] of STARTER_WEAPONS) {
    out[id] = {
      id,
      name,
      category: 'weapon',
      rarity,
      levelReq: lv,
      buyPrice: buy,
      sellPrice: sell,
      stackable: false,
      maxStack: 1,
      enhanceable: true,
      sectReq: sect,
      description: `Lv.${lv} 门派专属兵器。`,
      atkMin,
      atkMax,
      hitBonus: hit,
      ...(crit > 0 ? { critRateBonus: crit } : {}),
      ...(mp ? { mpBonus: mp } : {}),
    };
  }

  for (const [sect, lv, id, name, rarity, buy, sell, def, hp, dodge, mp] of STARTER_ARMORS) {
    out[id] = {
      id,
      name,
      category: 'armor',
      rarity,
      levelReq: lv,
      buyPrice: buy,
      sellPrice: sell,
      stackable: false,
      maxStack: 1,
      enhanceable: true,
      sectReq: sect,
      description: `Lv.${lv} 门派专属衣甲。`,
      def,
      hpBonus: hp,
      ...(dodge ? { dodgeBonus: dodge } : {}),
      ...(mp ? { mpBonus: mp } : {}),
    };
  }

  for (const sect of ['sword', 'spear', 'medic', 'bow', 'twinblade'] as const) {
    for (const [lv, wpName, atkMin, atkMax, hitOrMp, crit, arName, def, hp, dodgeOrMp] of TIER_SECT_DATA[sect]) {
      const rarity = tierRarity(lv);
      const [wpBuy, wpSell] = TIER_WEAPON_PRICE[lv];
      const [arBuy, arSell] = TIER_ARMOR_PRICE[lv];
      const wpId = `${sect}_wp_lv${lv}`;
      const arId = `${sect}_ar_lv${lv}`;

      out[wpId] = {
        id: wpId,
        name: wpName,
        category: 'weapon',
        rarity,
        levelReq: lv,
        buyPrice: wpBuy,
        sellPrice: wpSell,
        stackable: false,
        maxStack: 1,
        enhanceable: true,
        sectReq: sect,
        description: `Lv.${lv} 门派高阶兵器，支持 +1~+15 淬锋与免费无损继承。`,
        atkMin,
        atkMax,
        critRateBonus: crit,
        ...(sect === 'medic' ? { mpBonus: hitOrMp, hitBonus: Math.round(lv * 1.4 + 12) } : { hitBonus: hitOrMp }),
      };

      out[arId] = {
        id: arId,
        name: arName,
        category: 'armor',
        rarity,
        levelReq: lv,
        buyPrice: arBuy,
        sellPrice: arSell,
        stackable: false,
        maxStack: 1,
        enhanceable: true,
        sectReq: sect,
        description: `Lv.${lv} 门派专属战袍，可无损继承强化等级。`,
        def,
        hpBonus: hp,
        ...(sect === 'medic'
          ? { mpBonus: dodgeOrMp }
          : dodgeOrMp > 0
            ? { dodgeBonus: dodgeOrMp }
            : {}),
      };
    }
  }

  const pushGloves = (armorClass: ArmorClass, rows: GloveRow[]) => {
    for (const [lv, name, def, atkMin, atkMax, extra] of rows) {
      const id = `${armorClass}_gl_lv${lv}`;
      const [wpBuy] = TIER_WEAPON_PRICE[lv];
      const [buy, sell] = accessoryTierPrice(wpBuy);
      out[id] = {
        id,
        name,
        category: 'gloves',
        rarity: tierRarity(lv),
        levelReq: lv,
        buyPrice: buy,
        sellPrice: sell,
        stackable: false,
        maxStack: 1,
        enhanceable: true,
        armorClassReq: armorClass,
        description: `Lv.${lv} ${armorClass === 'heavy' ? '重甲系' : armorClass === 'light' ? '轻甲系' : '道袍系'}通用护腕。`,
        def,
        atkMin,
        atkMax,
        ...(armorClass === 'robe' ? { mpBonus: extra } : { critRateBonus: extra }),
      };
    }
  };

  const pushBoots = (armorClass: ArmorClass, rows: BootRow[]) => {
    for (const [lv, name, def, dodge, hp] of rows) {
      const id = `${armorClass}_bt_lv${lv}`;
      const [wpBuy] = TIER_WEAPON_PRICE[lv];
      const [buy, sell] = accessoryTierPrice(wpBuy);
      out[id] = {
        id,
        name,
        category: 'boots',
        rarity: tierRarity(lv),
        levelReq: lv,
        buyPrice: buy,
        sellPrice: sell,
        stackable: false,
        maxStack: 1,
        enhanceable: true,
        armorClassReq: armorClass,
        description: `Lv.${lv} ${armorClass === 'heavy' ? '重甲系' : armorClass === 'light' ? '轻甲系' : '道袍系'}通用战靴。`,
        def,
        dodgeBonus: dodge,
        hpBonus: hp,
      };
    }
  };

  pushGloves('heavy', HEAVY_GLOVES_EXTRA);
  pushGloves('light', LIGHT_GLOVES);
  pushGloves('robe', ROBE_GLOVES);
  pushBoots('heavy', HEAVY_BOOTS_EXTRA);
  pushBoots('light', LIGHT_BOOTS);
  pushBoots('robe', ROBE_BOOTS);

  return out;
}

export const SECT_EXTRA_ITEMS: Record<string, ItemTemplate> = buildSectExtraItems();
