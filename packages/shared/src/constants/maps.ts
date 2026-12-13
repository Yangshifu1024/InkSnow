import type { MapConfig, MapId, NpcDef } from '../types.js';
import { EXTENDED_WORLD_MAPS, EXTENDED_WORLD_NPCS } from './maps_extended.js';

export const MAP_ORDER: MapId[] = [
  'starter_village',
  'taoxi_road',
  'cuisong_forest',
  'redmaple_valley',
  'waterfall_plank',
  'bamboo_mist',
  'herb_marsh',
  'crimson_forge',
  'snowlisten_pass',
  'snow_summit',
  'paragon_realm',
];

export const WORLD_MAPS: Record<MapId, MapConfig> = {
  starter_village: {
    id: 'starter_village',
    name: '青墨镇 · 映雪原',
    subtitle: '新手主城与四向青野',
    recommendedLevelMin: 1,
    recommendedLevelMax: 10,
    minLevelReq: 1,
    requiresTransfer1: false,
    halfExtent: 320,
    safeZone: { x: 0, z: 0, radius: 110 },
    spawnPoint: { x: 0, z: 12 },
    allMonstersPassive: true,
    pkAllowed: false,
    terrainParadigm: 'city',
    theme: {
      skyHex: '#cceaff',
      groundHex: '#84b06b',
      accentHex: '#b9935a',
      foliageHex: '#4f8f4b',
      waterHex: '#5cb3c9',
    },
  },
  taoxi_road: {
    id: 'taoxi_road',
    name: '桃溪古道 · 青峰寨',
    subtitle: '十里桃林官道与青峰山寨',
    recommendedLevelMin: 11,
    recommendedLevelMax: 20,
    minLevelReq: 10,
    requiresTransfer1: true,
    halfExtent: 240,
    safeZone: { x: 0, z: 0, radius: 32 },
    spawnPoint: { x: 0, z: 4 },
    allMonstersPassive: false,
    pkAllowed: true,
    terrainParadigm: 'A',
    theme: {
      skyHex: '#fde6ec',
      groundHex: '#8eb36e',
      accentHex: '#d97b96',
      foliageHex: '#f49cb8',
      waterHex: '#63b8c9',
    },
  },
  ...EXTENDED_WORLD_MAPS,
};

export const WORLD_NPCS: Record<string, NpcDef> = {
  shen_qingya: {
    id: 'shen_qingya',
    name: '沈青崖',
    title: '墨雪堂主',
    mapId: 'starter_village',
    x: 0,
    z: -36,
    services: ['quests', 'transfer'],
    greeting:
      '年轻人，既有胆气执起这把大刀，便要担起守护青墨镇的重任！城外野兽皆受阵法约束不会先手伤人，切记按 K 键勤修气功！',
  },
  gu_qingchuan: {
    id: 'gu_qingchuan',
    name: '顾清川',
    title: '青云正盟特使',
    mapId: 'starter_village',
    x: -14,
    z: -36,
    services: ['transfer', 'quests'],
    factionScope: 'righteous',
    greeting:
      '一身正气护青野！少侠既已满十级，可愿随我入青云正盟，以晴雪刀光照亮十方？',
  },
  lie_qianshan: {
    id: 'lie_qianshan',
    name: '烈千山',
    title: '赤霄豪盟特使',
    mapId: 'starter_village',
    x: 14,
    z: -36,
    services: ['transfer', 'quests'],
    factionScope: 'evil',
    greeting:
      '天大地大爽快最大！来我赤霄豪盟，大碗喝酒、挥赤焰重刀，才叫真江湖！',
  },
  qian_manguan: {
    id: 'qian_manguan',
    name: '钱满贯',
    title: '聚宝斋掌柜',
    mapId: 'starter_village',
    x: 38,
    z: -2,
    services: ['shop'],
    greeting:
      '客官来得正好！金创药、山参、青墨回城符、强化石应有尽有，打到的战利品统统高价收！',
  },
  tie_qianchui: {
    id: 'tie_qianchui',
    name: '铁千锤',
    title: '百炼坊神匠',
    mapId: 'starter_village',
    x: -38,
    z: -2,
    services: ['forge', 'quests'],
    greeting:
      '哈哈哈！好刀配英雄！永不碎装、百点祝福必成、同部位免费无损继承，尽管来砸！',
  },
  liu_ruyan: {
    id: 'liu_ruyan',
    name: '柳如烟',
    title: '春风楼老板娘',
    mapId: 'starter_village',
    x: -30,
    z: 42,
    services: ['heal', 'quests'],
    greeting:
      '哎哟，这位少侠风尘仆仆的，快进酒楼喝碗热茶歇歇脚！在我这儿疗伤回气分文不收~',
  },
  su_jinniang: {
    id: 'su_jinniang',
    name: '苏锦娘',
    title: '霓裳染坊掌柜',
    mapId: 'starter_village',
    x: -30,
    z: -34,
    services: ['dye'],
    greeting:
      '晴雪苍穹蓝也好，赤霄墨焰红也罢，披上一袭飘逸披风，才算真正踏入江湖！',
  },
  shen_xingyuan: {
    id: 'shen_xingyuan',
    name: '沈行远',
    title: '江湖驿站总管',
    mapId: 'starter_village',
    x: 36,
    z: -34,
    services: ['teleport'],
    greeting:
      '完成一转分宗后，老夫即可为你开启通往江湖十域与「无极雪境」的跨界传送阵！',
  },

  lu_feiyu: {
    id: 'lu_feiyu',
    name: '陆飞羽',
    title: '桃溪驿使',
    mapId: 'taoxi_road',
    x: 0,
    z: -16,
    services: ['teleport', 'quests'],
    greeting:
      '十里桃林风声虽美，林外花豹与山贼却不可大意，需要回青墨镇补给随时找我！',
  },
  hua_xiaoman: {
    id: 'hua_xiaoman',
    name: '花小满',
    title: '桃花行商',
    mapId: 'taoxi_road',
    x: 14,
    z: -4,
    services: ['shop', 'quests'],
    greeting:
      '中高阶金创药、山参精华、强化石和十至二十级神兵备齐了，锦斑花豹皮有多少我收多少！',
  },
  lu_sanchui: {
    id: 'lu_sanchui',
    name: '鲁三锤',
    title: '官道铁匠',
    mapId: 'taoxi_road',
    x: -14,
    z: -4,
    services: ['forge'],
    greeting:
      '俺是铁千锤的三徒弟！出师打到二十级新刀不用回城，原地直接免费无损继承强化！',
  },
  wen_qingxue: {
    id: 'wen_qingxue',
    name: '温晴雪',
    title: '桃溪茶娘',
    mapId: 'taoxi_road',
    x: -12,
    z: 12,
    services: ['heal'],
    greeting:
      '刚采集山泉与桃花瓣煮的热茶，快饮一盏，瞬间回满气血内力！',
  },
  zhou_butou: {
    id: 'zhou_butou',
    name: '周捕头',
    title: '驿道巡察官',
    mapId: 'taoxi_road',
    x: 12,
    z: 12,
    services: ['quests'],
    greeting:
      '青峰寨那帮山贼天天写打油诗挑衅官府！少侠若能肃清外道余孽并教训三当家，重重有赏！',
  },
  ...EXTENDED_WORLD_NPCS,
};

export function getNpcsForMap(mapId: MapId): NpcDef[] {
  return Object.values(WORLD_NPCS).filter((n) => n.mapId === mapId);
}
