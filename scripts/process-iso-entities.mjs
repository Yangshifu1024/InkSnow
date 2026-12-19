import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const ASSETS_DIR = path.join(ROOT_DIR, 'assets/raw');
const ISO_OUT_DIR = path.join(ROOT_DIR, 'apps/client/public/assets/iso');

const LANDMARK_SPECS = [
  { key: 'sv_wood_bridge', srcRel: 'scenes/starter_village/landmarks/sv_wood_bridge.jpg', label: '东溪木拱桥', maxDim: 460, anchorX: 0.5, anchorY: 0.62, worldUnitsWidth: 16.5 },
  { key: 'sv_forge_furnace', srcRel: 'scenes/starter_village/landmarks/sv_forge_furnace.jpg', label: '淬火锻造炉', maxDim: 280, anchorX: 0.5, anchorY: 0.84, worldUnitsWidth: 4.8 },
  { key: 'sv_market_stall', srcRel: 'scenes/starter_village/landmarks/sv_market_stall.jpg', label: '自由摆摊木亭', maxDim: 340, anchorX: 0.5, anchorY: 0.82, worldUnitsWidth: 6.8 },
  { key: 'sv_dye_rack', srcRel: 'scenes/starter_village/landmarks/sv_dye_rack.jpg', label: '晾布彩绸架', maxDim: 320, anchorX: 0.5, anchorY: 0.84, worldUnitsWidth: 5.8 },
];

const NPC_SPECS = [
  // starter_village (8)
  { key: 'gu_qingchuan', srcRel: 'npcs/starter_village/gu_qingchuan_concept.jpg' },
  { key: 'lie_qianshan', srcRel: 'npcs/starter_village/lie_qianshan_concept.jpg' },
  { key: 'liu_ruyan', srcRel: 'npcs/starter_village/liu_ruyan_concept.jpg' },
  { key: 'qian_manguan', srcRel: 'npcs/starter_village/qian_manguan_concept.jpg' },
  { key: 'shen_qingya', srcRel: 'npcs/starter_village/shen_qingya_concept.jpg' },
  { key: 'shen_xingyuan', srcRel: 'npcs/starter_village/shen_xingyuan_concept.jpg' },
  { key: 'su_jinniang', srcRel: 'npcs/starter_village/su_jinniang_concept.jpg' },
  { key: 'tie_qianchui', srcRel: 'npcs/starter_village/tie_qianchui_concept.jpg' },
  // taoxi_road (5)
  { key: 'hua_xiaoman', srcRel: 'npcs/taoxi_road/hua_xiaoman_concept.jpg' },
  { key: 'lu_feiyu', srcRel: 'npcs/taoxi_road/lu_feiyu_concept.jpg' },
  { key: 'lu_sanchui', srcRel: 'npcs/taoxi_road/lu_sanchui_concept.jpg' },
  { key: 'wen_qingxue', srcRel: 'npcs/taoxi_road/wen_qingxue_concept.jpg' },
  { key: 'zhou_butou', srcRel: 'npcs/taoxi_road/zhou_butou_concept.jpg' },
];

const MONSTER_SPECS = [
  // starter_village (6)
  { key: 'boar', srcRel: 'monsters/starter_village/boar_concept.jpg' },
  { key: 'fox', srcRel: 'monsters/starter_village/fox_concept.jpg' },
  { key: 'grey_wolf', srcRel: 'monsters/starter_village/grey_wolf_concept.jpg' },
  { key: 'mad_bull', srcRel: 'monsters/starter_village/mad_bull_concept.jpg' },
  { key: 'toad', srcRel: 'monsters/starter_village/toad_concept.jpg' },
  { key: 'wild_cat', srcRel: 'monsters/starter_village/wild_cat_concept.jpg' },
  // taoxi_road (4)
  { key: 'taoxi_bandit', srcRel: 'monsters/taoxi_road/taoxi_bandit_iso.jpg' },
  { key: 'taoxi_chieftain', srcRel: 'monsters/taoxi_road/taoxi_chieftain_iso.jpg' },
  { key: 'taoxi_leopard', srcRel: 'monsters/taoxi_road/taoxi_leopard_concept.jpg' },
  { key: 'taoxi_patrol', srcRel: 'monsters/taoxi_road/taoxi_patrol_iso.jpg' },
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

function buildHtml(payload) {
  return `<!doctype html>
<html>
<head><meta charset="utf-8"><title>Iso 2D Entity & Landmark Processor</title></head>
<body>
<script type="module">
const PAYLOAD = ${JSON.stringify(payload)};
const PADDING = 4;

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

function cutoutAndResize(img, maxDim) {
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const src = document.createElement('canvas');
  src.width = w;
  src.height = h;
  const ctx = src.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);

  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;
  const total = w * h;
  const visited = new Uint8Array(total);
  const isBg = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const isWhiteLike = (idx) => {
    const o = idx * 4;
    const r = data[o];
    const g = data[o + 1];
    const b = data[o + 2];
    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    return minC >= 224 && (maxC - minC) <= 18;
  };

  const enqueue = (idx) => {
    if (!visited[idx] && isWhiteLike(idx)) {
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

  for (let i = 0; i < total; i++) {
    if (isBg[i]) data[i * 4 + 3] = 0;
  }

  for (let pass = 0; pass < 2; pass++) {
    const toSoften = [];
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const idx = y * w + x;
        const a = data[idx * 4 + 3];
        if (a === 0) continue;
        const hasBgNeighbor =
          data[(idx - 1) * 4 + 3] === 0 ||
          data[(idx + 1) * 4 + 3] === 0 ||
          data[(idx - w) * 4 + 3] === 0 ||
          data[(idx + w) * 4 + 3] === 0;
        if (!hasBgNeighbor) continue;
        const o = idx * 4;
        const r = data[o];
        const g = data[o + 1];
        const b = data[o + 2];
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        if (lum >= 195 && (maxC - minC) <= 24) {
          const factor = Math.max(0, Math.min(1, (238 - lum) / (238 - 185)));
          toSoften.push([o, Math.round(a * factor)]);
        }
      }
    }
    for (const [o, nextA] of toSoften) {
      data[o + 3] = nextA;
    }
  }

  ctx.putImageData(imgData, 0, 0);

  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] > 12) {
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

async function main() {
  const filterTokens = PAYLOAD.filter
    ? String(PAYLOAD.filter).split(',').map((s) => s.trim()).filter(Boolean)
    : [];
  const matchesFilter = (key) =>
    filterTokens.length === 0 || filterTokens.some((tok) => key.startsWith(tok));

  // 1. Landmarks
  const landmarksManifest = { ...(PAYLOAD.existingManifests?.landmarks || {}) };
  if (!PAYLOAD.only || PAYLOAD.only === 'landmarks') {
    for (const spec of PAYLOAD.landmarks) {
      if (!matchesFilter(spec.key)) continue;
      const img = await loadImage('/assets/' + spec.srcRel);
      const { canvas, width, height } = cutoutAndResize(img, spec.maxDim);
      const dataUrl = canvas.toDataURL('image/png');
      await postJson('/save?rel=' + encodeURIComponent('landmarks/' + spec.key + '.png'), {
        encoding: 'base64',
        content: dataUrl.split(',')[1],
      });
      landmarksManifest[spec.key] = {
        ...(landmarksManifest[spec.key] || {}),
        image: './assets/iso/landmarks/' + spec.key + '.png',
        label: spec.label,
        width,
        height,
        anchorX: spec.anchorX,
        anchorY: spec.anchorY,
        worldUnitsWidth: spec.worldUnitsWidth,
      };
    }
    await postJson('/save?rel=landmarks/landmarks_manifest.json', {
      encoding: 'utf8',
      content: JSON.stringify(landmarksManifest, null, 2) + '\\n',
    });
  }

  // 2. NPCs
  const npcsManifest = { ...(PAYLOAD.existingManifests?.npcs || {}) };
  if (!PAYLOAD.only || PAYLOAD.only === 'npcs') {
    for (const spec of PAYLOAD.npcs) {
      if (!matchesFilter(spec.key)) continue;
      const img = await loadImage('/assets/' + spec.srcRel);
      const { canvas, width, height } = cutoutAndResize(img, 200);
      const dataUrl = canvas.toDataURL('image/png');
      await postJson('/save?rel=' + encodeURIComponent('npcs/' + spec.key + '.png'), {
        encoding: 'base64',
        content: dataUrl.split(',')[1],
      });
      npcsManifest[spec.key] = {
        ...(npcsManifest[spec.key] || {}),
        image: './assets/iso/npcs/' + spec.key + '.png',
        width,
        height,
        anchorX: 0.5,
        anchorY: 0.94,
      };
    }
    await postJson('/save?rel=npcs/npcs_manifest.json', {
      encoding: 'utf8',
      content: JSON.stringify(npcsManifest, null, 2) + '\\n',
    });
  }

  // 3. Monsters
  const monstersManifest = { ...(PAYLOAD.existingManifests?.monsters || {}) };
  if (!PAYLOAD.only || PAYLOAD.only === 'monsters') {
    for (const spec of PAYLOAD.monsters) {
      if (!matchesFilter(spec.key)) continue;
      const img = await loadImage('/assets/' + spec.srcRel);
      const { canvas, width, height } = cutoutAndResize(img, 200);
      const dataUrl = canvas.toDataURL('image/png');
      await postJson('/save?rel=' + encodeURIComponent('monsters/' + spec.key + '.png'), {
        encoding: 'base64',
        content: dataUrl.split(',')[1],
      });
      const prev = monstersManifest[spec.key] || {};
      monstersManifest[spec.key] = {
        ...prev,
        image: './assets/iso/monsters/' + spec.key + '.png',
        width,
        height,
        anchorX: 0.5,
        anchorY: 0.92,
      };
    }
    await postJson('/save?rel=monsters/monsters_manifest.json', {
      encoding: 'utf8',
      content: JSON.stringify(monstersManifest, null, 2) + '\\n',
    });
  }

  await postJson('/done', {
    only: PAYLOAD.only || 'all',
    filter: PAYLOAD.filter || '',
    landmarks: Object.keys(landmarksManifest).length,
    npcs: Object.keys(npcsManifest).length,
    monsters: Object.keys(monstersManifest).length,
  });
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

function readExistingManifest(relPath) {
  const full = path.join(ISO_OUT_DIR, relPath);
  if (!fs.existsSync(full)) return {};
  try {
    return JSON.parse(fs.readFileSync(full, 'utf8'));
  } catch {
    return {};
  }
}

async function main() {
  const argv = process.argv.slice(2);
  let only = '';
  let filter = '';
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--only' && i + 1 < argv.length) only = argv[++i];
    else if (argv[i].startsWith('--only=')) only = argv[i].slice('--only='.length);
    else if (argv[i] === '--filter' && i + 1 < argv.length) filter = argv[++i];
    else if (argv[i].startsWith('--filter=')) filter = argv[i].slice('--filter='.length);
  }
  const browserPath = findBrowserExecutable();
  if (!browserPath) {
    throw new Error('Could not find Chrome/Edge executable.');
  }

  let resolveDone;
  let rejectDone;
  const donePromise = new Promise((res, rej) => {
    resolveDone = res;
    rejectDone = rej;
  });

  const html = buildHtml({
    only,
    filter,
    landmarks: LANDMARK_SPECS,
    npcs: NPC_SPECS,
    monsters: MONSTER_SPECS,
    existingManifests: {
      landmarks: readExistingManifest('landmarks/landmarks_manifest.json'),
      npcs: readExistingManifest('npcs/npcs_manifest.json'),
      monsters: readExistingManifest('monsters/monsters_manifest.json'),
    },
  });

  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
    try {
      if (req.method === 'GET' && reqUrl.pathname === '/index.html') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(html);
        return;
      }
      if (req.method === 'GET' && reqUrl.pathname.startsWith('/assets/')) {
        const rel = decodeURIComponent(reqUrl.pathname.slice('/assets/'.length));
        const full = path.resolve(ASSETS_DIR, rel);
        if (!full.startsWith(ASSETS_DIR) || !fs.existsSync(full)) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
        res.writeHead(200, { 'Content-Type': 'image/jpeg' });
        fs.createReadStream(full).pipe(res);
        return;
      }
      if (req.method === 'POST' && reqUrl.pathname === '/save') {
        const rel = reqUrl.searchParams.get('rel') ?? '';
        const target = path.resolve(ISO_OUT_DIR, rel);
        if (!rel || !target.startsWith(ISO_OUT_DIR)) {
          res.writeHead(400);
          res.end('Invalid rel');
          return;
        }
        const body = await readJsonBody(req);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        if (body.encoding === 'base64') {
          fs.writeFileSync(target, Buffer.from(body.content, 'base64'));
        } else {
          fs.writeFileSync(target, body.content, 'utf8');
        }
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
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'inksnow-iso-ent-'));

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
    console.log('[iso-entities] Complete:', JSON.stringify(summary));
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
  console.error('[iso-entities] FAILED:', err);
  process.exit(1);
});
