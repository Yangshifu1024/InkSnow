import { useEffect, useMemo, useState } from 'react';
import {
  MAP_ORDER,
  MONSTER_TEMPLATES,
  WORLD_MAPS,
  buildIsoMapData,
  getNpcsForMap,
  getSpawnZonesForMap,
  type MapId,
} from '@inksnow/shared';
import { zoneClient } from '../../net/colyseusClient.js';
import { useHudStore } from '../../state/hudStore.js';
import { ModalFrame, SealStamp } from '../components/WuxiaChrome.js';
import {
  CALIBRATED_2TO1_MAPS,
  buildProjectedNavPath,
  computeCalibratedImageRect,
  formatCompassDirection,
  getIsoMapPixelsPerMeter,
  isoMapPointToWorld,
  isoMapPointToWorld2To1,
  worldBoundsToIsoDiamondPoints,
  worldRectToIsoPolygonPoints,
  worldToIsoMapPoint,
  worldToIsoMapPoint2To1,
  yawToIsoMapHeadingDeg,
  yawToMapHeadingDeg,
} from '../components/mapProjection.js';

const LARGE_MAP_SIZE = 500;
const LARGE_MAP_HALF = LARGE_MAP_SIZE / 2;
const LARGE_MAP_2TO1_W = 640;
const LARGE_MAP_2TO1_H = 320;

const HAND_PAINTED_MAPS: Partial<Record<MapId, string>> = {
  starter_village: './assets/iso/ui/starter_village_map.png',
  taoxi_road: './assets/iso/ui/taoxi_road_map.png',
  cuisong_forest: './assets/iso/ui/cuisong_forest_map.png',
  redmaple_valley: './assets/iso/ui/redmaple_valley_map.png',
  waterfall_plank: './assets/iso/ui/waterfall_plank_map.png',
  bamboo_mist: './assets/iso/ui/bamboo_mist_map.png',
  herb_marsh: './assets/iso/ui/herb_marsh_map.png',
  crimson_forge: './assets/iso/ui/crimson_forge_map.png',
  snowlisten_pass: './assets/iso/ui/snowlisten_pass_map.png',
  snow_summit: './assets/iso/ui/snow_summit_map.png',
  paragon_realm: './assets/iso/ui/paragon_realm_map.png',
};

const PARADIGM_LABELS: Record<string, string> = {
  city: '主城枢纽',
  A: '中心营地 · 四向环带',
  B: '南麓营地 · 纵深推进',
  C: '盘山雪阶 · 绝巅双台',
  paragon: '公共无限秘境 · 同层共战',
};

interface RegionPlaqueDef {
  id: string;
  label: string;
  levelText: string;
  x: number;
  z: number;
  tone: 'jade' | 'vermilion' | 'gold';
}

const STARTER_VILLAGE_PLAQUES: RegionPlaqueDef[] = [
  { id: 'pl_bull_nw', label: '西北荒坡', levelText: 'Lv.10', x: -242, z: -242, tone: 'vermilion' },
  { id: 'pl_wolf_w', label: '西苍松林', levelText: 'Lv.8', x: -248, z: -48, tone: 'vermilion' },
  { id: 'pl_fox_n', label: '北郊枫林', levelText: 'Lv.4', x: 0, z: -216, tone: 'gold' },
  { id: 'pl_bull_ne', label: '东北石坪', levelText: 'Lv.10', x: 240, z: -240, tone: 'vermilion' },
  { id: 'pl_boar_sw', label: '西南竹林', levelText: 'Lv.6', x: -248, z: 224, tone: 'jade' },
  { id: 'pl_toad_s', label: '南门湿地', levelText: 'Lv.1', x: 24, z: 224, tone: 'jade' },
  { id: 'pl_boar_se', label: '东桥竹林', levelText: 'Lv.6', x: 274, z: 120, tone: 'jade' },
];

const TAOXI_ROAD_PLAQUES: RegionPlaqueDef[] = [
  { id: 'pl_tx_nw', label: '青峰前哨', levelText: 'Lv.20', x: -185, z: -185, tone: 'vermilion' },
  { id: 'pl_tx_ne', label: '青峰聚义坪', levelText: 'Lv.20', x: 185, z: -185, tone: 'vermilion' },
  { id: 'pl_tx_leop_n', label: '北花豹谷', levelText: 'Lv.16', x: 0, z: -154, tone: 'vermilion' },
  { id: 'pl_tx_leop_s', label: '南花豹谷', levelText: 'Lv.16', x: 0, z: 154, tone: 'vermilion' },
  { id: 'pl_tx_pat_e', label: '东巡山道', levelText: 'Lv.14', x: 112, z: 0, tone: 'gold' },
  { id: 'pl_tx_pat_w', label: '西溪密林', levelText: 'Lv.14', x: -112, z: 0, tone: 'gold' },
  { id: 'pl_tx_bandit_s', label: '桃溪南道', levelText: 'Lv.12', x: 0, z: 74, tone: 'jade' },
  { id: 'pl_tx_bandit_n', label: '桃溪北坡', levelText: 'Lv.12', x: 0, z: -74, tone: 'jade' },
];

const REGION_PLAQUES_BY_MAP: Partial<Record<MapId, RegionPlaqueDef[]>> = {
  starter_village: STARTER_VILLAGE_PLAQUES,
  taoxi_road: TAOXI_ROAD_PLAQUES,
  cuisong_forest: [
    { id: 'pl_cs_bear_sw', label: '巨熊林洞', levelText: 'Lv.29', x: -185, z: 185, tone: 'vermilion' },
    { id: 'pl_cs_pine_se', label: '断松岗', levelText: 'Lv.29', x: 185, z: 185, tone: 'vermilion' },
    { id: 'pl_cs_ape_n', label: '北松猿道', levelText: 'Lv.24', x: 0, z: -108, tone: 'gold' },
    { id: 'pl_cs_ape_s', label: '南松猿道', levelText: 'Lv.24', x: 0, z: 108, tone: 'gold' },
    { id: 'pl_cs_bear_e', label: '东深松径', levelText: 'Lv.27', x: 158, z: 0, tone: 'vermilion' },
    { id: 'pl_cs_bear_w', label: '西深松径', levelText: 'Lv.27', x: -158, z: 0, tone: 'vermilion' },
    { id: 'pl_cs_sq_e', label: '东松狸林', levelText: 'Lv.22', x: 74, z: 0, tone: 'jade' },
    { id: 'pl_cs_sq_w', label: '西松狸林', levelText: 'Lv.22', x: -74, z: 0, tone: 'jade' },
  ],
  redmaple_valley: [
    { id: 'pl_rm_nw', label: '西剑台', levelText: 'Lv.40', x: -155, z: -196, tone: 'vermilion' },
    { id: 'pl_rm_ne', label: '东剑台', levelText: 'Lv.40', x: 155, z: -196, tone: 'vermilion' },
    { id: 'pl_rm_frost', label: '霜叶北坡', levelText: 'Lv.37', x: 0, z: -112, tone: 'vermilion' },
    { id: 'pl_rm_mid_w', label: '西演武谷', levelText: 'Lv.34', x: -110, z: 12, tone: 'gold' },
    { id: 'pl_rm_mid_e', label: '东演武谷', levelText: 'Lv.34', x: 110, z: 12, tone: 'gold' },
    { id: 'pl_rm_south', label: '南枫前坡', levelText: 'Lv.32', x: 0, z: 112, tone: 'jade' },
  ],
  waterfall_plank: [
    { id: 'pl_wf_nw', label: '银练西瀑', levelText: 'Lv.50', x: -155, z: -196, tone: 'vermilion' },
    { id: 'pl_wf_ne', label: '银练东瀑', levelText: 'Lv.50', x: 155, z: -196, tone: 'vermilion' },
    { id: 'pl_wf_gorge', label: '激流悬潭', levelText: 'Lv.47', x: 0, z: -112, tone: 'vermilion' },
    { id: 'pl_wf_crab_w', label: '西石滩', levelText: 'Lv.44', x: -110, z: 10, tone: 'gold' },
    { id: 'pl_wf_crab_e', label: '东石滩', levelText: 'Lv.44', x: 110, z: 10, tone: 'gold' },
    { id: 'pl_wf_snail', label: '浅滩湿石', levelText: 'Lv.42', x: 0, z: 112, tone: 'jade' },
  ],
  bamboo_mist: [
    { id: 'pl_bm_nw', label: '西北阵坛', levelText: 'Lv.60', x: -185, z: -185, tone: 'vermilion' },
    { id: 'pl_bm_se', label: '东南阵坛', levelText: 'Lv.60', x: 185, z: 185, tone: 'vermilion' },
    { id: 'pl_bm_w', label: '西迷踪竹', levelText: 'Lv.57', x: -158, z: 0, tone: 'vermilion' },
    { id: 'pl_bm_e', label: '东迷踪竹', levelText: 'Lv.57', x: 158, z: 0, tone: 'vermilion' },
    { id: 'pl_bm_n', label: '北烟雨径', levelText: 'Lv.54', x: 0, z: -108, tone: 'gold' },
    { id: 'pl_bm_s', label: '南烟雨径', levelText: 'Lv.54', x: 0, z: 108, tone: 'gold' },
    { id: 'pl_bm_in_w', label: '西竹廊', levelText: 'Lv.52', x: -74, z: 0, tone: 'jade' },
    { id: 'pl_bm_in_e', label: '东竹廊', levelText: 'Lv.52', x: 74, z: 0, tone: 'jade' },
  ],
  herb_marsh: [
    { id: 'pl_hm_sw', label: '西南灵王池', levelText: 'Lv.70', x: -185, z: 185, tone: 'vermilion' },
    { id: 'pl_hm_ne', label: '东北灵王池', levelText: 'Lv.70', x: 185, z: -185, tone: 'vermilion' },
    { id: 'pl_hm_vn', label: '北古藤林', levelText: 'Lv.67', x: 0, z: -156, tone: 'vermilion' },
    { id: 'pl_hm_vs', label: '南古藤林', levelText: 'Lv.67', x: 0, z: 156, tone: 'vermilion' },
    { id: 'pl_hm_gw', label: '西花洲', levelText: 'Lv.64', x: -112, z: 0, tone: 'gold' },
    { id: 'pl_hm_ge', label: '东花洲', levelText: 'Lv.64', x: 112, z: 0, tone: 'gold' },
    { id: 'pl_hm_bn', label: '北花坪', levelText: 'Lv.62', x: 0, z: -74, tone: 'jade' },
    { id: 'pl_hm_bs', label: '南花坪', levelText: 'Lv.62', x: 0, z: 74, tone: 'jade' },
  ],
  crimson_forge: [
    { id: 'pl_cf_nw', label: '西天炉台', levelText: 'Lv.80', x: -155, z: -196, tone: 'vermilion' },
    { id: 'pl_cf_ne', label: '东天炉台', levelText: 'Lv.80', x: 155, z: -196, tone: 'vermilion' },
    { id: 'pl_cf_north', label: '炽焰高炉', levelText: 'Lv.77', x: 0, z: -112, tone: 'vermilion' },
    { id: 'pl_cf_mid_w', label: '西赤金道', levelText: 'Lv.74', x: -110, z: 10, tone: 'gold' },
    { id: 'pl_cf_mid_e', label: '东赤金道', levelText: 'Lv.74', x: 110, z: 10, tone: 'gold' },
    { id: 'pl_cf_south', label: '南矿堆场', levelText: 'Lv.72', x: 0, z: 112, tone: 'jade' },
  ],
  snowlisten_pass: [
    { id: 'pl_sp_nw', label: '西点将台', levelText: 'Lv.90', x: -155, z: -196, tone: 'vermilion' },
    { id: 'pl_sp_ne', label: '东点将台', levelText: 'Lv.90', x: 155, z: -196, tone: 'vermilion' },
    { id: 'pl_sp_cav', label: '镇岳骑坪', levelText: 'Lv.87', x: 0, z: -112, tone: 'vermilion' },
    { id: 'pl_sp_mid_w', label: '西演武营', levelText: 'Lv.84', x: -110, z: 10, tone: 'gold' },
    { id: 'pl_sp_mid_e', label: '东演武营', levelText: 'Lv.84', x: 110, z: 10, tone: 'gold' },
    { id: 'pl_sp_south', label: '南关校场', levelText: 'Lv.82', x: 0, z: 112, tone: 'jade' },
  ],
  snow_summit: [
    { id: 'pl_ss_nw', label: '西论剑台', levelText: 'Lv.100', x: -155, z: -196, tone: 'vermilion' },
    { id: 'pl_ss_ne', label: '东论剑台', levelText: 'Lv.100', x: 155, z: -196, tone: 'vermilion' },
    { id: 'pl_ss_cloud', label: '云海观剑', levelText: 'Lv.97', x: 0, z: -112, tone: 'vermilion' },
    { id: 'pl_ss_mid_w', label: '西盘山阶', levelText: 'Lv.94', x: -112, z: 10, tone: 'gold' },
    { id: 'pl_ss_mid_e', label: '东盘山阶', levelText: 'Lv.94', x: 112, z: 10, tone: 'gold' },
    { id: 'pl_ss_south', label: '晴雪山坪', levelText: 'Lv.92', x: 0, z: 112, tone: 'jade' },
  ],
  paragon_realm: [
    { id: 'pl_pr_north', label: '无极雪坛', levelText: 'Lv.100+', x: 0, z: -89, tone: 'vermilion' },
    { id: 'pl_pr_west', label: '西宗师原', levelText: 'Lv.100+', x: -78, z: -12, tone: 'gold' },
    { id: 'pl_pr_east', label: '东宗师原', levelText: 'Lv.100+', x: 78, z: -12, tone: 'gold' },
    { id: 'pl_pr_south', label: '南雪剑廊', levelText: 'Lv.100+', x: 0, z: 78, tone: 'jade' },
  ],
};

// 将各域安全营地 NPC 姓名错落排布在安全区内外缘（带细引线），彻底杜绝相互遮挡
const NPC_LABEL_POSITIONS: Record<string, { dx: number; dy: number; anchor?: 'start' | 'middle' | 'end' }> = {
  shen_qingya: { dx: 0, dy: -38, anchor: 'middle' },
  gu_qingchuan: { dx: -44, dy: -22, anchor: 'end' },
  su_jinniang: { dx: -48, dy: -4, anchor: 'end' },
  tie_qianchui: { dx: -44, dy: 16, anchor: 'end' },
  liu_ruyan: { dx: 24, dy: 24, anchor: 'start' },
  lie_qianshan: { dx: 44, dy: -28, anchor: 'start' },
  shen_xingyuan: { dx: 46, dy: -6, anchor: 'start' },
  qian_manguan: { dx: 42, dy: 14, anchor: 'start' },
  // 02 桃溪古道
  lu_feiyu: { dx: 0, dy: -36, anchor: 'middle' },
  hua_xiaoman: { dx: 42, dy: -16, anchor: 'start' },
  lu_sanchui: { dx: -42, dy: -16, anchor: 'end' },
  wen_qingxue: { dx: -40, dy: 24, anchor: 'end' },
  zhou_butou: { dx: 40, dy: 24, anchor: 'start' },
  // 03 翠松林海
  lin_shufeng: { dx: 0, dy: -36, anchor: 'middle' },
  song_renbo: { dx: 42, dy: -16, anchor: 'start' },
  shi_gandang: { dx: -42, dy: -16, anchor: 'end' },
  mu_wanqing: { dx: -40, dy: 24, anchor: 'end' },
  wei_changqing: { dx: 40, dy: 24, anchor: 'start' },
  // 04 红枫剑谷
  ye_zhiqiu: { dx: 0, dy: -34, anchor: 'middle' },
  zhu_suanpan: { dx: 42, dy: -14, anchor: 'start' },
  ding_liehuo: { dx: -42, dy: -14, anchor: 'end' },
  hong_xiuniang: { dx: -40, dy: 22, anchor: 'end' },
  situ_jian: { dx: 40, dy: 22, anchor: 'start' },
  // 05 飞瀑栈道
  jiang_zhulang: { dx: 0, dy: -34, anchor: 'middle' },
  shui_ruyu: { dx: 42, dy: -14, anchor: 'start' },
  lei_zhenzi: { dx: -42, dy: -14, anchor: 'end' },
  bai_hexian: { dx: -40, dy: 22, anchor: 'end' },
  mo_canghai: { dx: 40, dy: 22, anchor: 'start' },
  // 06 烟雨竹海
  zhu_qingyun: { dx: 0, dy: -36, anchor: 'middle' },
  mo_xiaoqiao: { dx: 42, dy: -16, anchor: 'start' },
  gongshu_tie: { dx: -42, dy: -16, anchor: 'end' },
  liu_yanyu: { dx: -40, dy: 24, anchor: 'end' },
  shen_mozhu: { dx: 40, dy: 24, anchor: 'start' },
  // 07 百草灵泽
  su_lingxi: { dx: 0, dy: -36, anchor: 'middle' },
  hu_yitie: { dx: 42, dy: -16, anchor: 'start' },
  xue_wanjin: { dx: -42, dy: -16, anchor: 'end' },
  bai_zhirou: { dx: -40, dy: 24, anchor: 'end' },
  yao_zhanglao: { dx: 40, dy: 24, anchor: 'start' },
  // 08 赤金熔炉谷
  jin_wuque: { dx: 0, dy: -34, anchor: 'middle' },
  wanbaolou_xiaoer: { dx: 42, dy: -14, anchor: 'start' },
  tie_bailian: { dx: -42, dy: -14, anchor: 'end' },
  yan_ruobing: { dx: -40, dy: 22, anchor: 'end' },
  ouye_ming: { dx: 40, dy: 22, anchor: 'start' },
  // 09 听雪雄关
  qin_polu: { dx: 0, dy: -34, anchor: 'middle' },
  qian_baiwan: { dx: 42, dy: -14, anchor: 'start' },
  huo_zhongchui: { dx: -42, dy: -14, anchor: 'end' },
  shen_tingxue: { dx: -40, dy: 22, anchor: 'end' },
  yue_zhenshan: { dx: 40, dy: 22, anchor: 'start' },
  // 10 映雪绝巅
  yun_xiaoyao: { dx: 0, dy: -34, anchor: 'middle' },
  xue_zhongsong: { dx: 42, dy: -14, anchor: 'start' },
  feng_zhuxue: { dx: -42, dy: -14, anchor: 'end' },
  ling_shuanghua: { dx: -40, dy: 22, anchor: 'end' },
  mo_shusheng: { dx: 40, dy: 22, anchor: 'start' },
  // ∞ 无极雪境
  wuji_jieyinshi: { dx: 0, dy: -34, anchor: 'middle' },
  xuejing_xingshang: { dx: 42, dy: -12, anchor: 'start' },
  han_tiejiang: { dx: -42, dy: -12, anchor: 'end' },
};

interface WorldMapModalProps {
  onMoveToWorld?: (x: number, z: number) => void;
}

/**
 * 方案 B 双轴宣纸古卷大地图：
 * - 青墨镇：1:1 真实坐标对齐的青绿山水手绘宣纸舆图 + 竖排地名签 + 圆形主角头像标 + 无缝竹纹边栏
 * - 九州十域：《九州十域山河舆图》水墨底衬 + 城池传送卷卡 + 无极雪境层数选择
 */
export function WorldMapModal({ onMoveToWorld }: WorldMapModalProps) {
  const { self, coords, playerYaw, minimapDots, navPath, worldMapInitialTab, setActiveModal } =
    useHudStore();
  const [activeTab, setActiveTab] = useState<'zone' | 'world'>(worldMapInitialTab);

  useEffect(() => {
    setActiveTab(worldMapInitialTab);
  }, [worldMapInitialTab]);

  const [hoverWorld, setHoverWorld] = useState<{ x: number; z: number } | null>(null);
  const [selectedTier, setSelectedTier] = useState<number>(
    Math.max(1, self?.paragonTier || 1),
  );

  const mapId = self?.mapId ?? 'starter_village';
  const mapCfg = WORLD_MAPS[mapId];
  const zoneNpcs = useMemo(() => getNpcsForMap(mapId), [mapId]);
  const spawnZones = useMemo(() => getSpawnZonesForMap(mapId), [mapId]);
  const isoMapData = useMemo(() => buildIsoMapData(mapId), [mapId]);

  if (!self) return null;

  const calibrated2To1 = CALIBRATED_2TO1_MAPS[mapId];
  const paintedMapUrl = calibrated2To1?.url ?? HAND_PAINTED_MAPS[mapId];
  const svgW = calibrated2To1 ? LARGE_MAP_2TO1_W : LARGE_MAP_SIZE;
  const svgH = calibrated2To1 ? LARGE_MAP_2TO1_H : LARGE_MAP_SIZE;
  const isoScale = getIsoMapPixelsPerMeter(mapCfg.halfExtent, svgW);
  const project = (x: number, z: number) =>
    calibrated2To1
      ? worldToIsoMapPoint2To1(x, z, mapCfg.halfExtent, LARGE_MAP_2TO1_W)
      : worldToIsoMapPoint(x, z, mapCfg.halfExtent, LARGE_MAP_SIZE);
  const paintedRect2To1 = calibrated2To1
    ? computeCalibratedImageRect(
        -LARGE_MAP_2TO1_W / 2,
        LARGE_MAP_2TO1_W / 2,
        -LARGE_MAP_2TO1_H / 2,
        LARGE_MAP_2TO1_H / 2,
        calibrated2To1.uv,
      )
    : null;

  const selfMapPt = project(coords.x, coords.z);
  const selfIsoHeadingDeg = yawToIsoMapHeadingDeg(playerYaw);
  const compassBearingDeg = yawToMapHeadingDeg(playerYaw);
  const compassDirLabel = formatCompassDirection(playerYaw);
  const safeZonePt = project(mapCfg.safeZone.x, mapCfg.safeZone.z);
  const projectedNavPath = buildProjectedNavPath(coords, navPath, project);
  const activeDest = navPath.length > 0 ? navPath[navPath.length - 1]! : null;
  const mapDiamondPoints = worldBoundsToIsoDiamondPoints(mapCfg.halfExtent, project);
  const gridSteps = [-200, -100, 0, 100, 200].filter(
    (v) => Math.abs(v) < mapCfg.halfExtent,
  );

  const heroPortraitUrl =
    self.sect === 'blade'
      ? self.gender === 'female'
        ? './assets/iso/ui/portrait_blade_female.png'
        : './assets/iso/ui/portrait_blade_male.png'
      : null;

  const navigateTo = (x: number, z: number) => {
    onMoveToWorld?.(x, z);
  };

  const clientPointToWorld = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const svgX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * svgW - svgW / 2;
    const svgY = ((e.clientY - rect.top) / Math.max(1, rect.height)) * svgH - svgH / 2;
    return calibrated2To1
      ? isoMapPointToWorld2To1(svgX, svgY, mapCfg.halfExtent, LARGE_MAP_2TO1_W)
      : isoMapPointToWorld(svgX, svgY, mapCfg.halfExtent, LARGE_MAP_SIZE);
  };

  return (
    <ModalFrame
      title={
        activeTab === 'zone'
          ? `${mapCfg.name}${self.mapId === 'paragon_realm' && self.paragonTier ? ` · T${self.paragonTier}` : ''} · 区域大地图`
          : '墨雪九州 · 十域与无极雪境舆图'
      }
      subtitle={
        activeTab === 'zone'
          ? '左键点击地图任意位置或右侧人物 / 刷怪区可自动寻路，与 2.5D 画面方向 1:1 对齐（右上为正北 -Z）'
          : '完成 Lv.10 一转分宗后可经由驿站传送阵前往江湖十域与巅峰「无极雪境」'
      }
      sealText="舆图"
      sealTone="vermilion"
      maxWidthClass="max-w-6xl"
      heightClass="h-[min(860px,92vh)]"
      closeLabel="关闭 (M)"
      headerActions={
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveTab('zone')}
            className={`rounded-t-lg border-x border-t px-3 py-1.5 text-xs font-bold transition ${
              activeTab === 'zone'
                ? 'inksnow-btn-jade border-[#2c5d4b]'
                : 'inksnow-paper-btn border-[#96774d] text-[#4c3c29]'
            }`}
          >
            当前区域大地图
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('world')}
            className={`rounded-t-lg border-x border-t px-3 py-1.5 text-xs font-bold transition ${
              activeTab === 'world'
                ? 'inksnow-btn-gold border-[#9e7221]'
                : 'inksnow-paper-btn border-[#96774d] text-[#4c3c29]'
            }`}
          >
            九州十域传送
          </button>
        </div>
      }
      onClose={() => setActiveModal(null)}
    >
      {activeTab === 'zone' ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
          {/* 左侧：青绿山水手绘宣纸古卷大地图画布（最大化展示） */}
          <div className="flex min-h-0 flex-1 items-center justify-center p-2">
            <div className="relative flex h-full w-full items-center justify-center overflow-hidden rounded-xl border border-[rgba(107,82,52,0.34)] bg-[#f3ead6] p-1 shadow-[inset_0_2px_10px_rgba(92,70,40,0.12)]">
              {/* 四角书法方位标（收紧贴合四角） */}
              <span className="pointer-events-none absolute right-2.5 top-2 z-10 text-center leading-tight">
                <span className="font-serif-wuxia block text-base font-bold text-[#9e2a1f]">北</span>
                <span className="text-[9.5px] font-semibold text-[#6f5d47]">(-Z)</span>
              </span>
              <span className="pointer-events-none absolute bottom-2 right-2.5 z-10 text-center leading-tight">
                <span className="font-serif-wuxia block text-base font-bold text-[#4a3c2b]">东</span>
                <span className="text-[9.5px] font-semibold text-[#6f5d47]">(+X)</span>
              </span>
              <span className="pointer-events-none absolute bottom-2 left-2.5 z-10 text-center leading-tight">
                <span className="font-serif-wuxia block text-base font-bold text-[#4a3c2b]">南</span>
                <span className="text-[9.5px] font-semibold text-[#6f5d47]">(+Z)</span>
              </span>
              <span className="pointer-events-none absolute left-2.5 top-2 z-10 text-center leading-tight">
                <span className="font-serif-wuxia block text-base font-bold text-[#4a3c2b]">西</span>
                <span className="text-[9.5px] font-semibold text-[#6f5d47]">(-X)</span>
              </span>

              <svg
                viewBox={`${-svgW / 2} ${-svgH / 2} ${svgW} ${svgH}`}
                onClick={(e) => {
                  const pt = clientPointToWorld(e);
                  navigateTo(pt.x, pt.z);
                }}
                onPointerMove={(e) => {
                  const pt = clientPointToWorld(e);
                  setHoverWorld({
                    x: Math.round(pt.x),
                    z: Math.round(pt.z),
                  });
                }}
                onPointerLeave={() => setHoverWorld(null)}
                className={`${calibrated2To1 ? 'aspect-[2/1]' : 'aspect-square'} h-full w-full max-h-full max-w-full cursor-crosshair`}
              >
                <defs>
                  <linearGradient id="worldMapFacingCone" x1="0" y1="0" x2="0" y2="-1">
                    <stop offset="0%" stopColor="rgba(226, 166, 52, 0.62)" />
                    <stop offset="100%" stopColor="rgba(226, 166, 52, 0)" />
                  </linearGradient>
                  <linearGradient id="wmLandGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="rgba(168, 198, 148, 0.72)" />
                    <stop offset="50%" stopColor="rgba(196, 214, 166, 0.78)" />
                    <stop offset="100%" stopColor="rgba(154, 188, 138, 0.72)" />
                  </linearGradient>
                  <clipPath id="wmHeroAvatarClip">
                    <circle cx={0} cy={0} r={10.5} />
                  </clipPath>
                </defs>

                {paintedMapUrl ? (
                  /* 1:1 真实坐标对齐的青绿山水手绘宣纸舆图底图 */
                  <image
                    href={paintedMapUrl}
                    x={paintedRect2To1 ? paintedRect2To1.x : -LARGE_MAP_HALF}
                    y={paintedRect2To1 ? paintedRect2To1.y : -LARGE_MAP_HALF}
                    width={paintedRect2To1 ? paintedRect2To1.w : LARGE_MAP_SIZE}
                    height={paintedRect2To1 ? paintedRect2To1.h : LARGE_MAP_SIZE}
                    preserveAspectRatio="none"
                    className="pointer-events-none"
                  />
                ) : (
                  /* 其余未绘制手绘底图区域的矢量回退 */
                  <g className="pointer-events-none">
                    <polygon
                      points={mapDiamondPoints}
                      fill="url(#wmLandGrad)"
                      stroke="#6b5234"
                      strokeWidth={1.6}
                    />
                    {gridSteps.map((v) => {
                      const xA = project(v, -mapCfg.halfExtent);
                      const xB = project(v, mapCfg.halfExtent);
                      const zA = project(-mapCfg.halfExtent, v);
                      const zB = project(mapCfg.halfExtent, v);
                      return (
                        <g
                          key={v}
                          stroke="rgba(96, 78, 52, 0.14)"
                          strokeDasharray={v === 0 ? undefined : '4 5'}
                          strokeWidth={v === 0 ? 1.1 : 0.75}
                        >
                          <line x1={xA.mx} y1={xA.my} x2={xB.mx} y2={xB.my} />
                          <line x1={zA.mx} y1={zA.my} x2={zB.mx} y2={zB.my} />
                        </g>
                      );
                    })}
                    {isoMapData.decals.map((d, idx) => {
                      if (d.kind === 'creek' && d.points && d.points.length >= 2) {
                        const pts = d.points
                          .map((p) => {
                            const mp = project(p.x, p.z);
                            return `${mp.mx.toFixed(1)},${mp.my.toFixed(1)}`;
                          })
                          .join(' ');
                        const strokeW = Math.max(5.5, d.w * isoScale);
                        return (
                          <polyline
                            key={`wm_decal_${idx}`}
                            points={pts}
                            fill="none"
                            stroke="#80c7ce"
                            strokeWidth={strokeW}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        );
                      }
                      const polyPts = worldRectToIsoPolygonPoints(d.x, d.z, d.w, d.d, project);
                      if (d.kind === 'plaza' || d.kind === 'camp_pad' || d.kind === 'road') {
                        return (
                          <polygon
                            key={`wm_decal_${idx}`}
                            points={polyPts}
                            fill="rgba(232, 214, 178, 0.85)"
                          />
                        );
                      }
                      if (d.kind === 'bridge') {
                        return (
                          <polygon
                            key={`wm_decal_${idx}`}
                            points={polyPts}
                            fill="#b85b3a"
                            stroke="#592817"
                            strokeWidth={1}
                          />
                        );
                      }
                      return null;
                    })}
                  </g>
                )}

                {/* 安全区淡青云虚线环 */}
                <g className="pointer-events-none">
                  <circle
                    cx={safeZonePt.mx}
                    cy={safeZonePt.my}
                    r={mapCfg.safeZone.radius * isoScale}
                    fill="rgba(88, 178, 186, 0.05)"
                    stroke="#2d7f91"
                    strokeDasharray="6 4.5"
                    strokeWidth={1.6}
                    opacity={0.78}
                  />
                  <text
                    x={safeZonePt.mx + mapCfg.safeZone.radius * isoScale * 0.62}
                    y={safeZonePt.my + mapCfg.safeZone.radius * isoScale * 0.88}
                    textAnchor="middle"
                    fontSize={9}
                    fontWeight={700}
                    fill="#1b5e70"
                    stroke="rgba(251, 245, 230, 0.96)"
                    strokeWidth={3}
                    paintOrder="stroke"
                  >
                    安全区 R={mapCfg.safeZone.radius}m
                  </text>
                </g>

                {/* 驿碑 / 传送点 */}
                {isoMapData.gameObjects
                  .filter((g) => g.kind === 'waypoint' || g.kind === 'portal')
                  .map((g) => {
                    const gp = project(g.x, g.z);
                    return (
                      <g key={g.id} className="pointer-events-none">
                        <polygon
                          points={`${gp.mx},${gp.my - 5.5} ${gp.mx + 5.5},${gp.my} ${gp.mx},${gp.my + 5.5} ${gp.mx - 5.5},${gp.my}`}
                          fill="#2e9d81"
                          stroke="#fff7e2"
                          strokeWidth={1.3}
                        />
                        <text
                          x={gp.mx}
                          y={gp.my + 14}
                          textAnchor="middle"
                          fontSize={7.8}
                          fontWeight={700}
                          fill="#1a5945"
                          stroke="rgba(250, 243, 226, 0.95)"
                          strokeWidth={2.5}
                          paintOrder="stroke"
                        >
                          {g.name}
                        </text>
                      </g>
                    );
                  })}

                {/* 古风竖排刷怪地名印签（手绘大域聚合去重，清晰通透不重叠） */}
                {REGION_PLAQUES_BY_MAP[mapId]
                  ? REGION_PLAQUES_BY_MAP[mapId]!.map(
                      (pl) => {
                        const pt = project(pl.x, pl.z);
                        const bgHex =
                          pl.tone === 'vermilion'
                            ? '#9b3528'
                            : pl.tone === 'gold'
                              ? '#9a6320'
                              : '#326b4a';
                        const charCount = pl.label.length;
                        const rectHeight = Math.max(48, charCount * 10.6 + 8);
                        const rectY = -rectHeight * 0.5 - 3;
                        const firstCharY = rectY + 11.5;
                        const levelY = rectY + rectHeight + 9;
                        return (
                          <g
                            key={pl.id}
                            transform={`translate(${pt.mx}, ${pt.my})`}
                            className="cursor-pointer"
                            onClick={(e) => {
                              e.stopPropagation();
                              navigateTo(pl.x, pl.z);
                            }}
                          >
                            <rect
                              x={-8.5}
                              y={rectY}
                              width={17}
                              height={rectHeight}
                              rx={3}
                              fill={bgHex}
                              fillOpacity={0.9}
                              stroke="#f6e7c6"
                              strokeWidth={1.1}
                            />
                            {pl.label.split('').map((ch, idx) => (
                              <text
                                key={idx}
                                x={0}
                                y={firstCharY + idx * 10.6}
                                textAnchor="middle"
                                fontSize={8.8}
                                fontWeight={700}
                                fill="#fff8e8"
                              >
                                {ch}
                              </text>
                            ))}
                            <text
                              x={0}
                              y={levelY}
                              textAnchor="middle"
                              fontSize={7.4}
                              fontWeight={700}
                              fill="#2d2217"
                              stroke="rgba(251, 245, 230, 0.95)"
                              strokeWidth={2.6}
                              paintOrder="stroke"
                            >
                              {pl.levelText}
                            </text>
                          </g>
                        );
                      },
                    )
                  : spawnZones.map((zone) => {
                      const cx = (zone.xMin + zone.xMax) * 0.5;
                      const cz = (zone.zMin + zone.zMax) * 0.5;
                      const center = project(cx, cz);
                      const tpl = MONSTER_TEMPLATES[zone.monsterId];
                      const isAggr = Boolean(tpl && tpl.aggroRange > 0);
                      return (
                        <g key={`lbl_${zone.id}`} className="pointer-events-none">
                          <text
                            x={center.mx}
                            y={center.my - 2}
                            textAnchor="middle"
                            fontSize={8.2}
                            fontWeight={700}
                            fill={isAggr ? '#8e281d' : '#1f543d'}
                            stroke="rgba(251, 245, 230, 0.92)"
                            strokeWidth={2.6}
                            paintOrder="stroke"
                          >
                            {zone.name}
                          </text>
                          {tpl && (
                            <text
                              x={center.mx}
                              y={center.my + 8}
                              textAnchor="middle"
                              fontSize={7.2}
                              fontWeight={600}
                              fill="#4d3d2c"
                              stroke="rgba(251, 245, 230, 0.9)"
                              strokeWidth={2.2}
                              paintOrder="stroke"
                            >
                              {tpl.name} Lv.{tpl.level}
                            </text>
                          )}
                        </g>
                      );
                    })}

                {/* 实时怪物、首领与其他侠客（小巧精致不抢戏） */}
                {minimapDots
                  .filter((d) => d.kind !== 'npc')
                  .map((d) => {
                    const pt = project(d.x, d.z);
                    return (
                      <circle
                        key={`${d.kind}_${d.id}`}
                        cx={pt.mx}
                        cy={pt.my}
                        r={d.kind === 'player' ? 3.8 : d.isBoss ? 4.8 : 2.3}
                        fill={
                          d.kind === 'player'
                            ? '#277fa2'
                            : d.isBoss
                              ? '#c43a24'
                              : d.isAggressive
                                ? '#cf4f38'
                                : '#3f8a62'
                        }
                        stroke="#fff8e8"
                        strokeWidth={0.85}
                      >
                        <title>{d.name}</title>
                      </circle>
                    );
                  })}

                {/* 固定 NPC 暖金灯标 + 细引线防重叠深墨名牌 */}
                {zoneNpcs.map((npc) => {
                  const pt = project(npc.x, npc.z);
                  const pos = NPC_LABEL_POSITIONS[npc.id];
                  const lx = pos ? pt.mx + pos.dx : pt.mx;
                  const ly = pos ? pt.my + pos.dy : pt.my - 12;
                  const anchor = pos?.anchor ?? 'middle';
                  return (
                    <g
                      key={npc.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        navigateTo(npc.x, npc.z);
                      }}
                      className="cursor-pointer"
                    >
                      {pos && (
                        <line
                          x1={pt.mx}
                          y1={pt.my}
                          x2={lx + (anchor === 'end' ? 3 : anchor === 'start' ? -3 : 0)}
                          y2={ly - 2.5}
                          stroke="rgba(76, 46, 10, 0.36)"
                          strokeWidth={0.85}
                        />
                      )}
                      <circle
                        cx={pt.mx}
                        cy={pt.my}
                        r={4.2}
                        fill="#e6a82e"
                        stroke="#4c2e0a"
                        strokeWidth={1.2}
                      />
                      <circle cx={pt.mx} cy={pt.my} r={1.5} fill="#fff8de" />
                      <text
                        x={lx}
                        y={ly}
                        textAnchor={anchor}
                        fontSize={8.4}
                        fontWeight={700}
                        fill="#261b10"
                        stroke="rgba(255, 250, 236, 0.96)"
                        strokeWidth={3}
                        paintOrder="stroke"
                      >
                        {npc.name}
                      </text>
                    </g>
                  );
                })}

                {/* 自动寻路实时路线、拐点与目标十字标 */}
                {projectedNavPath && (
                  <g className="pointer-events-none">
                    <polyline
                      points={projectedNavPath.pointsAttr}
                      fill="none"
                      stroke="rgba(22, 54, 42, 0.72)"
                      strokeWidth={4.8}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <polyline
                      points={projectedNavPath.pointsAttr}
                      fill="none"
                      stroke="#66ebb9"
                      strokeWidth={2.4}
                      strokeDasharray="6 4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    {projectedNavPath.points.slice(1, -1).map((pt, idx) => (
                      <circle
                        key={`nav_wp_${idx}`}
                        cx={pt.mx}
                        cy={pt.my}
                        r={2.5}
                        fill="#f2cf82"
                        stroke="#36220a"
                        strokeWidth={0.9}
                      />
                    ))}
                    <g
                      transform={`translate(${projectedNavPath.dest.mx}, ${projectedNavPath.dest.my})`}
                    >
                      <circle
                        r={7.5}
                        fill="rgba(102, 235, 185, 0.28)"
                        stroke="#236b52"
                        strokeWidth={1.6}
                      />
                      <path d="M -9.5 0 H 9.5 M 0 -9.5 V 9.5" stroke="#236b52" strokeWidth={1.3} />
                      <circle r={2.3} fill="#f2cf82" stroke="#36220a" strokeWidth={0.8} />
                    </g>
                  </g>
                )}

                {/* 当前玩家圆形头像标 + 2.5D 实时朝向扇形锥 */}
                <g
                  transform={`translate(${selfMapPt.mx}, ${selfMapPt.my})`}
                  className="pointer-events-none"
                >
                  <g transform={`rotate(${selfIsoHeadingDeg})`}>
                    <path
                      d="M 0 0 L -20 -36 A 41 41 0 0 1 20 -36 Z"
                      fill="url(#worldMapFacingCone)"
                    />
                  </g>
                  {heroPortraitUrl ? (
                    <g>
                      <circle r={12.2} fill="#f8f0dc" stroke="#6b5234" strokeWidth={1.8} />
                      <circle r={10.5} fill="none" stroke="#c89438" strokeWidth={1} />
                      <image
                        href={heroPortraitUrl}
                        x={-10.5}
                        y={-10.5}
                        width={21}
                        height={21}
                        preserveAspectRatio="xMidYMin slice"
                        clipPath="url(#wmHeroAvatarClip)"
                      />
                    </g>
                  ) : (
                    <g transform={`rotate(${selfIsoHeadingDeg})`}>
                      <path
                        d="M 0 -10.5 L 7.4 7.5 L 0 3.4 L -7.4 7.5 Z"
                        fill="#fffaf0"
                        stroke="#b83324"
                        strokeWidth={1.8}
                        strokeLinejoin="round"
                      />
                    </g>
                  )}
                </g>
              </svg>

              {/* 悬浮于画布底部中央的半透明宣纸坐标胶囊（零额外纵向占位） */}
              <div className="pointer-events-none absolute bottom-2 left-1/2 z-10 flex -translate-x-1/2 items-center gap-3 whitespace-nowrap rounded-full border border-[rgba(107,82,52,0.32)] bg-[#f7efdc]/88 px-3 py-0.5 text-[10.5px] text-[#4a3c2b] shadow-sm backdrop-blur-[3px]">
                <span>
                  悬停：
                  {hoverWorld ? (
                    <span className="font-mono font-bold text-[#241b12]">
                      ({hoverWorld.x}, {hoverWorld.z})
                    </span>
                  ) : (
                    '移动鼠标查看'
                  )}
                </span>
                {activeDest && (
                  <span className="font-semibold text-[#1e6a4f]">
                    目标：
                    <span className="font-mono">
                      ({activeDest.x}, {activeDest.z})
                    </span>
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* 右侧：紧凑竹纹细线边栏 */}
          <div className="flex min-h-0 w-full shrink-0 flex-col border-t border-[rgba(107,82,52,0.26)] bg-[#efe3c6]/50 px-3 py-3 lg:w-[216px] lg:border-l lg:border-t-0">
            {/* 朝向与坐标 */}
            <div className="shrink-0 border-b border-[rgba(107,82,52,0.24)] pb-2.5 text-center">
              <div className="flex items-center justify-center gap-2">
                <SealStamp text={`${compassDirLabel}`} tone="vermilion" size="sm" />
                <span className="font-serif-wuxia text-lg font-bold text-[#261c12]">
                  {Math.round(compassBearingDeg)}°
                </span>
              </div>
              <div className="mt-1 font-mono text-xs font-bold text-[#1e6a4f]">
                ({coords.x}, {coords.z})
              </div>
              <div className="mt-0.5 text-[11px] text-[#665540]">
                ±{mapCfg.halfExtent}m · Lv.{mapCfg.recommendedLevelMin}–{mapCfg.recommendedLevelMax}
              </div>
            </div>

            {/* 本域人物 */}
            <div className="flex min-h-0 flex-1 flex-col border-b border-[rgba(107,82,52,0.24)] py-2.5 text-xs">
              <div className="mb-1.5 flex shrink-0 items-center justify-between">
                <span className="font-serif-wuxia text-[13px] font-bold text-[#261c12]">
                  本域人物 ({zoneNpcs.length})
                </span>
                <span className="text-[10px] text-[#6e5d48]">点名寻路</span>
              </div>
              <div className="inksnow-scroll min-h-0 flex-1 space-y-1 overflow-y-auto pr-1">
                {zoneNpcs.map((n) => (
                  <div
                    key={n.id}
                    className="flex items-center justify-between gap-1.5 border-b border-[rgba(107,82,52,0.12)] py-1 text-[11px] last:border-b-0"
                  >
                    <button
                      type="button"
                      onClick={() => navigateTo(n.x, n.z)}
                      className="flex min-w-0 flex-1 items-center gap-1.5 truncate text-left font-bold text-[#2c2218] hover:text-[#1f634b]"
                      title={`寻路至 ${n.name} (${n.x}, ${n.z})`}
                    >
                      <span className="h-2 w-2 shrink-0 rounded-full border border-[#5a3b0f] bg-[#e6a82e]" />
                      <span className="truncate">{n.name}</span>
                    </button>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => navigateTo(n.x, n.z)}
                        className="text-[10px] font-semibold text-[#1f634b] hover:underline"
                      >
                        寻路
                      </button>
                      <button
                        type="button"
                        onClick={() => zoneClient.sendNpcInteract(n.id)}
                        className="inksnow-paper-btn rounded px-1.5 py-0.5 text-[10px] font-semibold"
                      >
                        交互
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* 刷怪分布 */}
            <div className="flex min-h-0 flex-1 flex-col border-b border-[rgba(107,82,52,0.24)] py-2.5 text-xs">
              <div className="mb-1.5 flex shrink-0 items-center justify-between">
                <span className="font-serif-wuxia text-[13px] font-bold text-[#261c12]">
                  刷怪分布 ({spawnZones.length})
                </span>
                <span className="text-[10px] text-[#6e5d48]">点往中心</span>
              </div>
              <div className="inksnow-scroll min-h-0 flex-1 space-y-1 overflow-y-auto pr-1">
                {spawnZones.map((zone) => {
                  const tpl = MONSTER_TEMPLATES[zone.monsterId];
                  const cx = Math.round((zone.xMin + zone.xMax) / 2);
                  const cz = Math.round((zone.zMin + zone.zMax) / 2);
                  const isAggr = Boolean(tpl && tpl.aggroRange > 0);
                  return (
                    <button
                      key={zone.id}
                      type="button"
                      onClick={() => navigateTo(cx, cz)}
                      className="flex w-full items-center justify-between gap-1.5 rounded px-1 py-1 text-left text-[11px] transition hover:bg-[#3f7c66]/10"
                    >
                      <span className="truncate font-semibold text-[#2e2419]">{zone.name}</span>
                      <span
                        className={`shrink-0 text-[10px] font-bold ${
                          isAggr ? 'text-[#9e2b1f]' : 'text-[#1f634b]'
                        }`}
                      >
                        {tpl ? `${tpl.name} Lv.${tpl.level}` : zone.monsterId}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 紧凑图例 */}
            <div className="shrink-0 pt-2.5 text-[10.5px] text-[#4e3f2e]">
              <div className="flex flex-wrap gap-x-3 gap-y-1.5 font-semibold">
                <span className="flex items-center gap-1">
                  <span className="inline-block h-2.5 w-2.5 rotate-45 border border-[#b83324] bg-[#fffaf0]" />
                  玩家
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block h-2.5 w-2.5 rounded-full border border-[#4c2e0a] bg-[#e6a82e]" />
                  NPC
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#3f8a62]" />
                  被动怪
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#cf4f38]" />
                  主动怪
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#c43a24]" />
                  首领
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block h-2.5 w-2.5 rounded-full border border-dashed border-[#2d7f91]" />
                  安全区
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block h-0.5 w-3.5 rounded bg-[#36b385]" />
                  寻路路线
                </span>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* 九州十域传送：《九州十域山河舆图》水墨底衬 + 宣纸竹木传送卷卡 */
        <div
          className="inksnow-scroll relative flex-1 overflow-y-auto p-5"
          style={{
            backgroundImage:
              "linear-gradient(180deg, rgba(247,240,222,0.58), rgba(238,226,198,0.7)), url('./assets/iso/ui/jiuzhou_world_map.png')",
            backgroundSize: 'cover',
            backgroundPosition: 'center',
          }}
        >
          <div className="grid gap-3.5 md:grid-cols-2 lg:grid-cols-3">
            {MAP_ORDER.map((mId) => {
              const cfg = WORLD_MAPS[mId];
              const isCurrent = self.mapId === mId;
              const npcs = getNpcsForMap(mId);
              const canEnter =
                self.level >= cfg.minLevelReq &&
                (!cfg.requiresTransfer1 || self.jobTier >= 1);
              const isParagon = mId === 'paragon_realm';

              return (
                <div
                  key={mId}
                  className={`flex flex-col justify-between rounded-xl border p-4 shadow-sm backdrop-blur-[4px] transition ${
                    isCurrent
                      ? 'border-[#3f7c66] bg-[#eef7f2]/90 ring-1 ring-[#3f7c66]/35'
                      : isParagon
                        ? 'border-[#317c98] bg-[#ebf4f8]/90'
                        : 'border-[rgba(107,82,52,0.4)] bg-[#fbf5e6]/86'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-serif-wuxia text-sm font-bold text-[#241b12]">
                        {cfg.name}
                      </h3>
                      <SealStamp
                        text={
                          isCurrent
                            ? isParagon && self.paragonTier
                              ? `当前 T${self.paragonTier}`
                              : '当前所在'
                            : isParagon
                              ? '巅峰 1+'
                              : `Lv.${cfg.recommendedLevelMin}–${cfg.recommendedLevelMax}`
                        }
                        tone={isCurrent ? 'jade' : isParagon ? 'azure' : 'gold'}
                        size="sm"
                      />
                    </div>
                    <p className="mt-1 text-[11px] text-[#5e4f3c]">{cfg.subtitle}</p>
                    <div className="mt-2.5 space-y-1 text-[11px] text-[#3a2f23]">
                      <div className="flex items-center justify-between text-[#5a4b38]">
                        <span>地形：{PARADIGM_LABELS[cfg.terrainParadigm]}</span>
                        <span>
                          {cfg.allMonstersPassive ? '安全区外被动怪' : '含主动怪 · 可PK'}
                        </span>
                      </div>
                      <div className="pt-1 text-[#5e4f3c]">本地图 NPC ({npcs.length} 位)：</div>
                      <div className="flex flex-wrap gap-1">
                        {npcs.map((n) => (
                          <button
                            key={n.id}
                            type="button"
                            disabled={!isCurrent}
                            onClick={() => zoneClient.sendNpcInteract(n.id)}
                            className="inksnow-paper-btn rounded px-1.5 py-0.5 text-[10px] font-semibold disabled:opacity-55"
                          >
                            {n.name}
                          </button>
                        ))}
                      </div>
                    </div>

                    {isParagon && (
                      <div className="mt-3 rounded-lg border border-[#317c98]/40 bg-[#e2f0f5]/90 p-2.5 text-[11px]">
                        <div className="mb-1.5 flex items-center justify-between font-semibold text-[#1a566e]">
                          <span>选择雪境层数 (Lv.{100 + 10 * (selectedTier - 1)})</span>
                          <span className="font-mono font-bold">T{selectedTier}</span>
                        </div>
                        <div className="flex items-center gap-1">
                          {[1, 2, 5, 10].map((t) => (
                            <button
                              key={t}
                              type="button"
                              onClick={() => setSelectedTier(t)}
                              className={`flex-1 rounded px-1.5 py-1 text-[10px] font-bold ${
                                selectedTier === t
                                  ? 'inksnow-btn-azure'
                                  : 'inksnow-paper-btn'
                              }`}
                            >
                              T{t}
                            </button>
                          ))}
                          <input
                            type="number"
                            min={1}
                            max={999}
                            value={selectedTier}
                            onChange={(e) =>
                              setSelectedTier(
                                Math.max(1, Math.min(999, Math.floor(Number(e.target.value) || 1))),
                              )
                            }
                            className="inksnow-input-paper w-14 rounded px-1.5 py-1 text-center text-[10px] font-bold"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={
                      (!isParagon && isCurrent) ||
                      (isParagon && isCurrent && (self.paragonTier || 1) === selectedTier) ||
                      !canEnter
                    }
                    onClick={() => {
                      zoneClient.sendSwitchMap(mId, isParagon ? selectedTier : undefined);
                      setActiveModal(null);
                    }}
                    className={`mt-3 w-full rounded-lg py-2 text-xs font-bold disabled:opacity-45 ${
                      isParagon ? 'inksnow-btn-azure' : 'inksnow-btn-jade'
                    }`}
                  >
                    {isParagon
                      ? !canEnter
                        ? '需 Lv.100 且一转后解锁'
                        : isCurrent && (self.paragonTier || 1) === selectedTier
                          ? `当前正在 T${selectedTier}`
                          : isCurrent
                            ? `切换至雪境 第 ${selectedTier} 层`
                            : `进入无极雪境 第 ${selectedTier} 层`
                      : isCurrent
                        ? '已在此地'
                        : canEnter
                          ? `传送至「${cfg.name}」`
                          : `需 Lv.${cfg.minLevelReq} 且一转解锁`}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </ModalFrame>
  );
}
