import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const SOURCE_DIR = path.join(ROOT_DIR, 'assets/raw/scenes/starter_village');
const SCENES_ROOT_DIR = path.join(ROOT_DIR, 'assets/raw/scenes');
const ROOT_ISO_DIR = path.join(ROOT_DIR, 'apps/client/public/assets/iso');

const BUILDING_SPECS = [
  {
    outKey: 'sv_moxue_hall',
    srcRel: 'buildings/sv_moxue_hall.jpg',
    label: '墨雪堂',
    flipX: false,
    anchorX: 0.49,
    anchorY: 0.785,
    worldUnitsWidth: 23.5,
    edgeWhiteMinC: 204,
    edgeWhiteMaxDiff: 10,
    removeInteriorWhite: false,
  },
  {
    outKey: 'sv_bailian_forge',
    srcRel: 'buildings/sv_bailian_forge.jpg',
    label: '百炼坊',
    flipX: true,
    anchorX: 0.51,
    anchorY: 0.78,
    worldUnitsWidth: 18.5,
    edgeWhiteMinC: 204,
    edgeWhiteMaxDiff: 10,
    removeInteriorWhite: false,
  },
  {
    outKey: 'sv_jubao_shop',
    srcRel: 'buildings/sv_jubao_shop.jpg',
    label: '聚宝斋',
    flipX: false,
    anchorX: 0.49,
    anchorY: 0.77,
    worldUnitsWidth: 19.0,
    edgeWhiteMinC: 204,
    edgeWhiteMaxDiff: 10,
    removeInteriorWhite: false,
  },
  {
    outKey: 'sv_chunfeng_inn',
    srcRel: 'buildings/sv_chunfeng_inn.jpg',
    label: '春风楼',
    flipX: true,
    anchorX: 0.51,
    anchorY: 0.775,
    worldUnitsWidth: 19.2,
    edgeWhiteMinC: 204,
    edgeWhiteMaxDiff: 10,
    removeInteriorWhite: false,
  },
  {
    outKey: 'sv_jinxiu_dye',
    srcRel: 'buildings/sv_jinxiu_dye.jpg',
    label: '霓裳染坊',
    flipX: true,
    anchorX: 0.51,
    anchorY: 0.8,
    worldUnitsWidth: 15.5,
    edgeWhiteMinC: 204,
    edgeWhiteMaxDiff: 10,
    removeInteriorWhite: false,
  },
  {
    outKey: 'sv_yizhan_pavilion',
    srcRel: 'buildings/sv_yizhan_pavilion.jpg',
    label: '江湖驿站',
    flipX: false,
    anchorX: 0.5,
    anchorY: 0.785,
    worldUnitsWidth: 15.0,
    edgeWhiteMinC: 204,
    edgeWhiteMaxDiff: 10,
    removeInteriorWhite: false,
  },
  {
    outKey: 'sv_gaze_pavilion',
    srcRel: 'landmarks/sv_gaze_pavilion.jpg',
    label: '晴雪亭',
    flipX: false,
    anchorX: 0.5,
    anchorY: 0.79,
    worldUnitsWidth: 11.5,
    edgeWhiteMinC: 204,
    edgeWhiteMaxDiff: 10,
    removeInteriorWhite: { minC: 242, maxDiff: 8, minArea: 24 },
  },
  {
    outKey: 'sv_town_gate_n',
    srcRel: 'landmarks/sv_town_gate.jpg',
    label: '北城门',
    flipX: false,
    anchorX: 0.5,
    anchorY: 0.81,
    worldUnitsWidth: 13.2,
    edgeWhiteMinC: 198,
    edgeWhiteMaxDiff: 10,
    removeInteriorWhite: { minC: 210, maxDiff: 9, minArea: 30 },
  },
  {
    outKey: 'sv_town_gate_s',
    srcRel: 'landmarks/sv_town_gate.jpg',
    label: '南城门',
    flipX: false,
    anchorX: 0.5,
    anchorY: 0.81,
    worldUnitsWidth: 13.2,
    edgeWhiteMinC: 198,
    edgeWhiteMaxDiff: 10,
    removeInteriorWhite: { minC: 210, maxDiff: 9, minArea: 30 },
  },
  {
    outKey: 'sv_town_gate_w',
    srcRel: 'landmarks/sv_town_gate.jpg',
    label: '西城门',
    flipX: true,
    anchorX: 0.5,
    anchorY: 0.81,
    worldUnitsWidth: 13.2,
    edgeWhiteMinC: 198,
    edgeWhiteMaxDiff: 10,
    removeInteriorWhite: { minC: 210, maxDiff: 9, minArea: 30 },
  },
  {
    outKey: 'sv_town_gate_e',
    srcRel: 'landmarks/sv_town_gate.jpg',
    label: '东城门',
    flipX: true,
    anchorX: 0.5,
    anchorY: 0.81,
    worldUnitsWidth: 13.2,
    edgeWhiteMinC: 198,
    edgeWhiteMaxDiff: 10,
    removeInteriorWhite: { minC: 210, maxDiff: 9, minArea: 30 },
  },
  {
    outKey: 'tx_camp_tent',
    srcRel: 'taoxi_road/buildings/tx_camp_tent.jpg',
    label: '桃溪营帐',
    flipX: false,
    anchorX: 0.5,
    anchorY: 0.8,
    worldUnitsWidth: 11.0,
    edgeWhiteMinC: 204,
    edgeWhiteMaxDiff: 10,
    removeInteriorWhite: false,
  },
  {
    outKey: 'tx_bandit_gate',
    srcRel: 'taoxi_road/buildings/tx_bandit_gate.jpg',
    label: '青峰寨门',
    flipX: false,
    anchorX: 0.5,
    anchorY: 0.82,
    worldUnitsWidth: 14.5,
    edgeWhiteMinC: 200,
    edgeWhiteMaxDiff: 10,
    removeInteriorWhite: { minC: 222, maxDiff: 10, minArea: 20 },
  },
  {
    outKey: 'tx_watchtower',
    srcRel: 'taoxi_road/buildings/tx_watchtower.jpg',
    label: '青峰哨塔',
    flipX: false,
    anchorX: 0.5,
    anchorY: 0.84,
    worldUnitsWidth: 8.5,
    edgeWhiteMinC: 200,
    edgeWhiteMaxDiff: 10,
    removeInteriorWhite: { minC: 222, maxDiff: 10, minArea: 14 },
  },
];

const LANDMARK_SPECS = [
  {
    outKey: 'sv_plaza_medallion',
    srcRel: 'landmarks/sv_plaza_medallion.jpg',
    label: '青墨广场金纹圆阵',
    flipX: false,
    anchorX: 0.5,
    anchorY: 0.5,
    worldUnitsWidth: 52.0,
    maxDim: 1024,
    removeInteriorWhite: false,
  },
  {
    outKey: 'sv_teleport_circle',
    srcRel: 'landmarks/sv_teleport_circle.jpg',
    label: '晴雪传驿星阵',
    flipX: false,
    anchorX: 0.5,
    anchorY: 0.5,
    worldUnitsWidth: 12.5,
    maxDim: 512,
    removeInteriorWhite: false,
  },
  {
    outKey: 'sv_dye_rack',
    srcRel: 'landmarks/sv_dye_rack.jpg',
    label: '锦绣染布架',
    flipX: false,
    anchorX: 0.5,
    anchorY: 0.86,
    worldUnitsWidth: 6.4,
    maxDim: 380,
    removeInteriorWhite: { minC: 247, maxDiff: 6, minArea: 28 },
  },
  {
    outKey: 'sv_forge_furnace',
    srcRel: 'landmarks/sv_forge_furnace.jpg',
    label: '百炼铜炉',
    flipX: false,
    anchorX: 0.5,
    anchorY: 0.86,
    worldUnitsWidth: 3.8,
    maxDim: 320,
    removeInteriorWhite: false,
  },
  {
    outKey: 'sv_market_stall',
    srcRel: 'landmarks/sv_market_stall.jpg',
    label: '江湖商摊',
    flipX: false,
    anchorX: 0.5,
    anchorY: 0.86,
    worldUnitsWidth: 5.4,
    maxDim: 360,
    removeInteriorWhite: { minC: 236, maxDiff: 12, minArea: 24 },
  },
  {
    outKey: 'sv_wood_bridge',
    srcRel: 'landmarks/sv_wood_bridge.jpg',
    label: '东溪木拱桥',
    flipX: true,
    anchorX: 0.5,
    anchorY: 0.62,
    worldUnitsWidth: 18.5,
    maxDim: 520,
    removeInteriorWhite: { minC: 242, maxDiff: 8, minArea: 18 },
  },
  {
    outKey: 'sv_stone_bridge',
    srcRel: 'landmarks/sv_stone_bridge.jpg',
    label: '东门清溪拱桥',
    flipX: false,
    anchorX: 0.5,
    anchorY: 0.62,
    worldUnitsWidth: 19.0,
    maxDim: 520,
    removeInteriorWhite: { minC: 244, maxDiff: 7, minArea: 18 },
  },
  {
    outKey: 'sv_waterwheel',
    srcRel: 'props/prop_waterwheel.jpg',
    label: '东溪木水车',
    flipX: false,
    anchorX: 0.5,
    anchorY: 0.85,
    worldUnitsWidth: 6.8,
    maxDim: 420,
    removeInteriorWhite: { minC: 238, maxDiff: 10, minArea: 16 },
  },
  {
    outKey: 'sv_banner_righteous',
    srcRel: 'props/prop_faction_banner.jpg',
    label: '青云正盟旌旗',
    flipX: false,
    anchorX: 0.5,
    anchorY: 0.92,
    worldUnitsWidth: 2.6,
    maxDim: 360,
    removeInteriorWhite: { minC: 244, maxDiff: 8, minArea: 12 },
  },
  {
    outKey: 'sv_banner_evil',
    srcRel: 'props/prop_faction_banner.jpg',
    label: '赤霄豪盟旌旗',
    flipX: true,
    tintMode: 'banner_evil',
    anchorX: 0.5,
    anchorY: 0.92,
    worldUnitsWidth: 2.6,
    maxDim: 360,
    removeInteriorWhite: { minC: 244, maxDiff: 8, minArea: 12 },
  },
  {
    outKey: 'tx_bandit_banner',
    srcRel: 'taoxi_road/landmarks/tx_bandit_banner.jpg',
    label: '青峰战旗',
    flipX: false,
    anchorX: 0.5,
    anchorY: 0.88,
    worldUnitsWidth: 4.0,
    maxDim: 360,
    edgeWhiteMinC: 206,
    edgeWhiteMaxDiff: 10,
    removeInteriorWhite: { minC: 230, maxDiff: 10, minArea: 16 },
  },
];

const PROP_SPECS = [
  {
    outKey: 'peach_tree',
    srcRel: 'props/prop_peach_tree.jpg',
    anchorX: 0.5,
    anchorY: 0.92,
    worldUnitsWidth: 6.2,
    sway: true,
    maxDim: 340,
    removeInteriorWhite: { minC: 240, maxDiff: 10, minArea: 12 },
  },
  {
    outKey: 'pine_tree',
    srcRel: 'props/prop_pine_tree.jpg',
    anchorX: 0.5,
    anchorY: 0.92,
    worldUnitsWidth: 6.0,
    sway: true,
    maxDim: 340,
    removeInteriorWhite: { minC: 238, maxDiff: 10, minArea: 12 },
  },
  {
    outKey: 'maple_tree',
    srcRel: 'props/prop_maple_tree.jpg',
    anchorX: 0.5,
    anchorY: 0.92,
    worldUnitsWidth: 6.2,
    sway: true,
    maxDim: 340,
    removeInteriorWhite: { minC: 240, maxDiff: 10, minArea: 12 },
  },
  {
    outKey: 'oak_tree',
    srcRel: 'props/prop_oak_tree.jpg',
    anchorX: 0.5,
    anchorY: 0.92,
    worldUnitsWidth: 6.4,
    sway: true,
    maxDim: 340,
    removeInteriorWhite: { minC: 240, maxDiff: 10, minArea: 12 },
  },
  {
    outKey: 'willow_tree',
    srcRel: 'props/prop_willow_tree.jpg',
    anchorX: 0.5,
    anchorY: 0.92,
    worldUnitsWidth: 5.8,
    sway: true,
    maxDim: 340,
    removeInteriorWhite: { minC: 240, maxDiff: 10, minArea: 12 },
  },
  {
    outKey: 'bamboo',
    srcRel: 'props/prop_bamboo.jpg',
    anchorX: 0.5,
    anchorY: 0.91,
    worldUnitsWidth: 4.2,
    sway: true,
    maxDim: 280,
    removeInteriorWhite: { minC: 238, maxDiff: 10, minArea: 12 },
  },
  {
    outKey: 'lantern',
    srcRel: 'props/prop_stone_lantern.jpg',
    anchorX: 0.5,
    anchorY: 0.9,
    worldUnitsWidth: 1.9,
    sway: false,
    maxDim: 240,
    removeInteriorWhite: false,
  },
  {
    outKey: 'stone_lion_l',
    srcRel: 'props/prop_stone_lion.jpg',
    flipX: false,
    anchorX: 0.5,
    anchorY: 0.88,
    worldUnitsWidth: 2.4,
    sway: false,
    maxDim: 240,
    removeInteriorWhite: false,
  },
  {
    outKey: 'stone_lion_r',
    srcRel: 'props/prop_stone_lion.jpg',
    flipX: true,
    anchorX: 0.5,
    anchorY: 0.88,
    worldUnitsWidth: 2.4,
    sway: false,
    maxDim: 240,
    removeInteriorWhite: false,
  },
  {
    outKey: 'moon_gate',
    srcRel: 'props/prop_moon_gate.jpg',
    anchorX: 0.5,
    anchorY: 0.85,
    worldUnitsWidth: 6.6,
    sway: false,
    maxDim: 340,
    removeInteriorWhite: { minC: 238, maxDiff: 10, minArea: 40 },
  },
  {
    outKey: 'tea_table',
    srcRel: 'props/prop_tea_table.jpg',
    anchorX: 0.5,
    anchorY: 0.86,
    worldUnitsWidth: 3.2,
    sway: false,
    maxDim: 240,
    removeInteriorWhite: { minC: 242, maxDiff: 8, minArea: 12 },
  },
  {
    outKey: 'weapon_rack',
    srcRel: 'props/prop_weapon_rack.jpg',
    anchorX: 0.5,
    anchorY: 0.88,
    worldUnitsWidth: 3.0,
    sway: false,
    maxDim: 260,
    removeInteriorWhite: { minC: 240, maxDiff: 10, minArea: 12 },
  },
  {
    outKey: 'flower_shrub',
    srcRel: 'props/prop_flower_shrub.jpg',
    anchorX: 0.5,
    anchorY: 0.89,
    worldUnitsWidth: 2.6,
    sway: true,
    maxDim: 240,
    removeInteriorWhite: { minC: 242, maxDiff: 8, minArea: 10 },
  },
  {
    outKey: 'camellia_bush',
    srcRel: 'props/prop_camellia_bush.jpg',
    anchorX: 0.5,
    anchorY: 0.89,
    worldUnitsWidth: 2.3,
    sway: false,
    maxDim: 240,
    removeInteriorWhite: { minC: 242, maxDiff: 8, minArea: 10 },
  },
  {
    outKey: 'wildflower_yellow',
    srcRel: 'props/prop_wildflower_yellow.jpg',
    anchorX: 0.5,
    anchorY: 0.88,
    worldUnitsWidth: 2.0,
    sway: false,
    maxDim: 220,
    removeInteriorWhite: { minC: 240, maxDiff: 10, minArea: 10 },
  },
  {
    outKey: 'reed',
    srcRel: 'props/prop_reed_cluster.jpg',
    anchorX: 0.5,
    anchorY: 0.88,
    worldUnitsWidth: 2.6,
    sway: true,
    maxDim: 240,
    removeInteriorWhite: { minC: 242, maxDiff: 8, minArea: 10 },
  },
  {
    outKey: 'tall_grass',
    srcRel: 'props/prop_tall_grass.jpg',
    anchorX: 0.5,
    anchorY: 0.88,
    worldUnitsWidth: 2.2,
    sway: true,
    maxDim: 220,
    removeInteriorWhite: { minC: 240, maxDiff: 10, minArea: 10 },
  },
  {
    outKey: 'fern',
    srcRel: 'props/prop_tall_grass.jpg',
    flipX: true,
    anchorX: 0.5,
    anchorY: 0.88,
    worldUnitsWidth: 2.1,
    sway: false,
    maxDim: 220,
    removeInteriorWhite: { minC: 240, maxDiff: 10, minArea: 10 },
  },
  {
    outKey: 'boulder',
    srcRel: 'props/prop_boulder.jpg',
    anchorX: 0.5,
    anchorY: 0.85,
    worldUnitsWidth: 3.8,
    sway: false,
    maxDim: 260,
    removeInteriorWhite: false,
  },
  {
    outKey: 'moss_rock',
    srcRel: 'props/prop_moss_rock.jpg',
    anchorX: 0.5,
    anchorY: 0.84,
    worldUnitsWidth: 2.5,
    sway: false,
    maxDim: 220,
    removeInteriorWhite: false,
  },
  {
    outKey: 'trail_sign',
    srcRel: 'props/prop_trail_sign.jpg',
    anchorX: 0.5,
    anchorY: 0.9,
    worldUnitsWidth: 2.1,
    sway: false,
    maxDim: 240,
    removeInteriorWhite: { minC: 240, maxDiff: 10, minArea: 12 },
  },
  {
    outKey: 'camp_fire',
    srcRel: 'props/prop_camp_fire.jpg',
    anchorX: 0.5,
    anchorY: 0.84,
    worldUnitsWidth: 2.5,
    sway: false,
    maxDim: 240,
    removeInteriorWhite: { minC: 242, maxDiff: 8, minArea: 10 },
  },
  {
    outKey: 'goods_chest',
    srcRel: 'props/prop_goods_crate.jpg',
    anchorX: 0.5,
    anchorY: 0.88,
    worldUnitsWidth: 2.4,
    sway: false,
    maxDim: 240,
    removeInteriorWhite: false,
  },
  {
    outKey: 'peony_pot',
    srcRel: 'props/prop_flower_pot.jpg',
    anchorX: 0.5,
    anchorY: 0.88,
    worldUnitsWidth: 1.9,
    sway: false,
    maxDim: 220,
    removeInteriorWhite: { minC: 242, maxDiff: 8, minArea: 10 },
  },
  {
    outKey: 'plum_bonsai',
    srcRel: 'props/prop_flower_pot.jpg',
    flipX: true,
    anchorX: 0.5,
    anchorY: 0.88,
    worldUnitsWidth: 2.0,
    sway: false,
    maxDim: 220,
    removeInteriorWhite: { minC: 242, maxDiff: 8, minArea: 10 },
  },
];

function findBrowserExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function buildHtml(buildingSpecs, landmarkSpecs, propSpecs, only = '') {
  return `<!doctype html>
<html>
<head><meta charset="utf-8"><title>Iso Building, Landmark & Prop Processor</title></head>
<body>
<script type="module">
const BUILDING_SPECS = ${JSON.stringify(buildingSpecs)};
const LANDMARK_SPECS = ${JSON.stringify(landmarkSpecs)};
const PROP_SPECS = ${JSON.stringify(propSpecs)};
const DEFAULT_MAX_DIM = 600;
const PADDING = 6;

async function postJson(url, body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error('POST failed: ' + res.status);
  return res.json();
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load ' + url));
    img.src = url;
  });
}

function processImage(img, spec) {
  const natW = img.naturalWidth;
  const natH = img.naturalHeight;
  let sx = 0, sy = 0, sw = natW, sh = natH;
  if (spec.cropRect) {
    const [rx0, ry0, rx1, ry1] = spec.cropRect;
    sx = Math.max(0, Math.floor(rx0 * natW));
    sy = Math.max(0, Math.floor(ry0 * natH));
    sw = Math.max(1, Math.min(natW - sx, Math.ceil((rx1 - rx0) * natW)));
    sh = Math.max(1, Math.min(natH - sy, Math.ceil((ry1 - ry0) * natH)));
  }

  const w = sw;
  const h = sh;
  const src = document.createElement('canvas');
  src.width = w;
  src.height = h;
  const ctx = src.getContext('2d', { willReadFrequently: true });
  if (spec.flipX) {
    ctx.translate(w, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);

  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;
  const total = w * h;
  const visited = new Uint8Array(total);
  const isBg = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const isWhiteLike = (idx, minThresh = 224, diffThresh = 18) => {
    const o = idx * 4;
    const r = data[o];
    const g = data[o + 1];
    const b = data[o + 2];
    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    return minC >= minThresh && (maxC - minC) <= diffThresh;
  };

  const edgeMinC = spec.edgeWhiteMinC ?? 224;
  const edgeMaxDiff = spec.edgeWhiteMaxDiff ?? 18;
  const enqueue = (idx) => {
    if (!visited[idx] && isWhiteLike(idx, edgeMinC, edgeMaxDiff)) {
      visited[idx] = 1;
      isBg[idx] = 1;
      queue[tail++] = idx;
    }
  };

  for (let x = 0; x < w; x++) {
    enqueue(x);
    enqueue((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    enqueue(y * w);
    enqueue(y * w + (w - 1));
  }

  while (head < tail) {
    const idx = queue[head++];
    const x = idx % w;
    const y = (idx - x) / w;
    if (x > 0) enqueue(idx - 1);
    if (x < w - 1) enqueue(idx + 1);
    if (y > 0) enqueue(idx - w);
    if (y < h - 1) enqueue(idx + w);
  }

  // Optional interior white hole removal (for gates, stalls, waterwheel spokes, moon gates, trees, etc.)
  if (spec.removeInteriorWhite) {
    const cfg = typeof spec.removeInteriorWhite === 'object'
      ? spec.removeInteriorWhite
      : { minC: 238, maxDiff: 10, minArea: 14 };
    const holeVisited = new Uint8Array(total);
    const compQueue = new Int32Array(total);
    for (let i = 0; i < total; i++) {
      if (isBg[i] || holeVisited[i] || !isWhiteLike(i, cfg.minC, cfg.maxDiff)) continue;
      let ch = 0, ct = 0;
      holeVisited[i] = 1;
      compQueue[ct++] = i;
      while (ch < ct) {
        const idx = compQueue[ch++];
        const x = idx % w;
        const y = (idx - x) / w;
        const neighbors = [];
        if (x > 0) neighbors.push(idx - 1);
        if (x < w - 1) neighbors.push(idx + 1);
        if (y > 0) neighbors.push(idx - w);
        if (y < h - 1) neighbors.push(idx + w);
        for (const nb of neighbors) {
          if (!isBg[nb] && !holeVisited[nb] && isWhiteLike(nb, cfg.minC, cfg.maxDiff)) {
            holeVisited[nb] = 1;
            compQueue[ct++] = nb;
          }
        }
      }
      if (ct >= cfg.minArea) {
        for (let k = 0; k < ct; k++) {
          isBg[compQueue[k]] = 1;
        }
      }
    }
  }

  // Pass 1: Clear background & optional banner cloth recolor
  for (let i = 0; i < total; i++) {
    if (isBg[i]) {
      data[i * 4 + 3] = 0;
    } else if (spec.tintMode === 'banner_evil') {
      const o = i * 4;
      const r = data[o];
      const g = data[o + 1];
      const b = data[o + 2];
      if (b > r + 24 && b > 100 && g > r + 10) {
        const lum = Math.min(1.25, (0.299 * r + 0.587 * g + 0.114 * b) / 215);
        data[o] = Math.min(255, Math.max(0, Math.round(205 * lum + 28)));
        data[o + 1] = Math.min(255, Math.max(0, Math.round(52 * lum)));
        data[o + 2] = Math.min(255, Math.max(0, Math.round(42 * lum)));
      }
    }
  }

  // Pass 2: Soften 3px fringe adjacent to background to eliminate white & light-grey studio halo
  for (let pass = 0; pass < 3; pass++) {
    const toSoften = [];
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const idx = y * w + x;
        const a = data[idx * 4 + 3];
        if (a === 0) continue;
        const hasBgNeighbor =
          data[(idx - 1) * 4 + 3] <= 32 ||
          data[(idx + 1) * 4 + 3] <= 32 ||
          data[(idx - w) * 4 + 3] <= 32 ||
          data[(idx + w) * 4 + 3] <= 32;
        if (!hasBgNeighbor) continue;
        const o = idx * 4;
        const r = data[o];
        const g = data[o + 1];
        const b = data[o + 2];
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        if (lum >= 198 && (maxC - minC) <= 22) {
          const factor = Math.max(0, Math.min(1, (236 - lum) / (236 - 184)));
          toSoften.push([o, Math.round(a * factor)]);
        }
      }
    }
    for (const [o, nextA] of toSoften) {
      data[o + 3] = nextA;
    }
  }

  ctx.putImageData(imgData, 0, 0);

  // Compute tight opaque bounding box
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] > 14) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  minX = Math.max(0, minX - PADDING);
  minY = Math.max(0, minY - PADDING);
  maxX = Math.min(w - 1, maxX + PADDING);
  maxY = Math.min(h - 1, maxY + PADDING);
  const cw = maxX - minX + 1;
  const ch = maxY - minY + 1;

  const maxDim = spec.maxDim ?? DEFAULT_MAX_DIM;
  const scale = Math.min(1, maxDim / Math.max(cw, ch));
  const outW = Math.max(1, Math.round(cw * scale));
  const outH = Math.max(1, Math.round(ch * scale));

  const out = document.createElement('canvas');
  out.width = outW;
  out.height = outH;
  const octx = out.getContext('2d');
  octx.imageSmoothingEnabled = true;
  octx.imageSmoothingQuality = 'high';
  octx.drawImage(src, minX, minY, cw, ch, 0, 0, outW, outH);

  return { canvas: out, width: outW, height: outH };
}

async function processGroup(specs, subDir, manifestName, mode) {
  const manifest = {};
  for (const spec of specs) {
    const img = await loadImage('/src/' + spec.srcRel);
    const { canvas, width, height } = processImage(img, spec);
    const dataUrl = canvas.toDataURL('image/png');
    await postJson('/save?rel=' + encodeURIComponent(subDir + '/' + spec.outKey + '.png'), {
      encoding: 'base64',
      content: dataUrl.split(',')[1],
    });
    if (mode === 'prop') {
      manifest[spec.outKey] = {
        image: './assets/iso/' + subDir + '/' + spec.outKey + '.png',
        width,
        height,
        anchorX: spec.anchorX,
        anchorY: spec.anchorY,
        worldUnitsWidth: spec.worldUnitsWidth,
        sway: Boolean(spec.sway),
        pixelArt: false,
      };
    } else {
      manifest[spec.outKey] = {
        image: './assets/iso/' + subDir + '/' + spec.outKey + '.png',
        label: spec.label,
        width,
        height,
        anchorX: spec.anchorX,
        anchorY: spec.anchorY,
        worldUnitsWidth: spec.worldUnitsWidth,
        pixelArt: false,
      };
    }
  }
  await postJson('/save?rel=' + encodeURIComponent(subDir + '/' + manifestName), {
    encoding: 'utf8',
    content: JSON.stringify(manifest, null, 2) + '\\n',
  });
  return Object.keys(manifest).length;
}

async function main() {
  const only = ${JSON.stringify(only)};
  const bCount = !only || only === 'buildings' ? await processGroup(BUILDING_SPECS, 'buildings', 'buildings_manifest.json', 'building') : 0;
  const lCount = !only || only === 'landmarks' ? await processGroup(LANDMARK_SPECS, 'landmarks', 'landmarks_manifest.json', 'building') : 0;
  const pCount = !only || only === 'props' ? await processGroup(PROP_SPECS, 'props', 'props_manifest.json', 'prop') : 0;
  await postJson('/done', { only: only || 'all', buildings: bCount, landmarks: lCount, props: pCount });
}

main().catch(async (err) => {
  await postJson('/error', { error: err?.stack || String(err) });
});
</script>
</body>
</html>`;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

async function main() {
  const argv = process.argv.slice(2);
  let only = '';
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--only' && i + 1 < argv.length) only = argv[++i];
    else if (argv[i].startsWith('--only=')) only = argv[i].slice('--only='.length);
  }
  const browserPath = findBrowserExecutable();
  if (!browserPath) {
    throw new Error('Could not find Chrome/Edge executable.');
  }
  fs.mkdirSync(path.join(ROOT_ISO_DIR, 'buildings'), { recursive: true });
  fs.mkdirSync(path.join(ROOT_ISO_DIR, 'landmarks'), { recursive: true });
  fs.mkdirSync(path.join(ROOT_ISO_DIR, 'props'), { recursive: true });

  let resolveDone;
  let rejectDone;
  const donePromise = new Promise((res, rej) => {
    resolveDone = res;
    rejectDone = rej;
  });

  const html = buildHtml(BUILDING_SPECS, LANDMARK_SPECS, PROP_SPECS, only);
  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
    try {
      if (req.method === 'GET' && reqUrl.pathname === '/index.html') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(html);
        return;
      }
      if (req.method === 'GET' && reqUrl.pathname.startsWith('/src/')) {
        const rel = decodeURIComponent(reqUrl.pathname.slice('/src/'.length));
        const baseDir = rel.startsWith('taoxi_road/') ? SCENES_ROOT_DIR : SOURCE_DIR;
        const full = path.resolve(baseDir, rel);
        if (!full.startsWith(baseDir) || !fs.existsSync(full)) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
        const ct = full.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg';
        res.writeHead(200, { 'Content-Type': ct });
        fs.createReadStream(full).pipe(res);
        return;
      }
      if (req.method === 'POST' && reqUrl.pathname === '/save') {
        const rel = reqUrl.searchParams.get('rel') ?? '';
        const target = path.resolve(ROOT_ISO_DIR, rel);
        if (!rel || !target.startsWith(ROOT_ISO_DIR)) {
          res.writeHead(400);
          res.end('Invalid rel');
          return;
        }
        fs.mkdirSync(path.dirname(target), { recursive: true });
        const body = await readJsonBody(req);
        if (body.encoding === 'base64') {
          fs.writeFileSync(target, Buffer.from(body.content, 'base64'));
        } else {
          fs.writeFileSync(target, body.content, 'utf8');
        }
        console.log(`[iso-buildings] Wrote ${rel} (${(fs.statSync(target).size / 1024).toFixed(1)} KB)`);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{"ok":true}');
        return;
      }
      if (req.method === 'POST' && reqUrl.pathname === '/done') {
        const summary = await readJsonBody(req);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{"ok":true}');
        resolveDone(summary);
        return;
      }
      if (req.method === 'POST' && reqUrl.pathname === '/error') {
        const payload = await readJsonBody(req);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{"ok":true}');
        rejectDone(new Error(payload.error || 'Unknown error'));
        return;
      }
      res.writeHead(404);
      res.end('Not found');
    } catch (err) {
      res.writeHead(500);
      res.end(String(err));
    }
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'inksnow-iso-bldg-'));

  const child = spawn(
    browserPath,
    [
      '--headless=new',
      '--no-sandbox',
      '--no-first-run',
      '--no-default-browser-check',
      `--user-data-dir=${userDataDir}`,
      `http://127.0.0.1:${port}/index.html`,
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );

  const timeout = setTimeout(() => rejectDone(new Error('Timed out after 90s')), 90_000);
  try {
    const summary = await donePromise;
    console.log('[iso-buildings] Complete:', JSON.stringify(summary));
  } finally {
    clearTimeout(timeout);
    child.kill();
    server.close();
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {}
  }
}

main().catch((err) => {
  console.error('[iso-buildings] FAILED:', err);
  process.exit(1);
});
