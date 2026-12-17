import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const SOURCE_DIR = path.join(ROOT_DIR, 'assets/scenes/starter_village');
const OUT_DIR = path.join(ROOT_DIR, 'apps/client/public/assets/iso/buildings');

const BUILDING_SPECS = [
  {
    outKey: 'sv_moxue_hall',
    srcRel: 'buildings/sv_moxue_hall.jpg',
    label: '墨雪堂',
    flipX: false,
    anchorX: 0.49,
    anchorY: 0.785,
    worldUnitsWidth: 19.15,
  },
  {
    outKey: 'sv_bailian_forge',
    srcRel: 'buildings/sv_bailian_forge.jpg',
    label: '百炼坊',
    flipX: true,
    anchorX: 0.51,
    anchorY: 0.78,
    worldUnitsWidth: 16.436,
  },
  {
    outKey: 'sv_jubao_shop',
    srcRel: 'buildings/sv_jubao_shop.jpg',
    label: '聚宝斋',
    flipX: false,
    anchorX: 0.49,
    anchorY: 0.77,
    worldUnitsWidth: 17.251,
  },
  {
    outKey: 'sv_chunfeng_inn',
    srcRel: 'buildings/sv_chunfeng_inn.jpg',
    label: '春风楼',
    flipX: true,
    anchorX: 0.51,
    anchorY: 0.775,
    worldUnitsWidth: 17.685,
  },
  {
    outKey: 'sv_jinxiu_dye',
    srcRel: 'buildings/sv_jinxiu_dye.jpg',
    label: '霓裳染坊',
    flipX: true,
    anchorX: 0.51,
    anchorY: 0.80,
    worldUnitsWidth: 13.447,
  },
  {
    outKey: 'sv_yizhan_pavilion',
    srcRel: 'buildings/sv_yizhan_pavilion.jpg',
    label: '江湖驿站',
    flipX: false,
    anchorX: 0.50,
    anchorY: 0.785,
    worldUnitsWidth: 12.699,
  },
  {
    outKey: 'sv_gaze_pavilion',
    srcRel: 'landmarks/sv_gaze_pavilion.jpg',
    label: '晴雪亭',
    flipX: false,
    anchorX: 0.50,
    anchorY: 0.79,
    worldUnitsWidth: 10.528,
  },
  {
    outKey: 'sv_town_gate_n',
    srcRel: 'landmarks/sv_town_gate.jpg',
    label: '北城门',
    flipX: false,
    anchorX: 0.50,
    anchorY: 0.81,
    worldUnitsWidth: 12.5,
  },
  {
    outKey: 'sv_town_gate_s',
    srcRel: 'landmarks/sv_town_gate.jpg',
    label: '南城门',
    flipX: false,
    anchorX: 0.50,
    anchorY: 0.81,
    worldUnitsWidth: 12.5,
  },
  {
    outKey: 'sv_town_gate_w',
    srcRel: 'landmarks/sv_town_gate.jpg',
    label: '西城门',
    flipX: true,
    anchorX: 0.50,
    anchorY: 0.81,
    worldUnitsWidth: 12.5,
  },
  {
    outKey: 'sv_town_gate_e',
    srcRel: 'landmarks/sv_town_gate.jpg',
    label: '东城门',
    flipX: true,
    anchorX: 0.50,
    anchorY: 0.81,
    worldUnitsWidth: 12.5,
  },
];

function findBrowserExecutable() {
  const candidates = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function buildHtml(specs) {
  return `<!doctype html>
<html>
<head><meta charset="utf-8"><title>Iso Building Processor</title></head>
<body>
<script type="module">
const SPECS = ${JSON.stringify(specs)};
const MAX_DIM = 600;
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

function processImage(img, flipX) {
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const src = document.createElement('canvas');
  src.width = w;
  src.height = h;
  const ctx = src.getContext('2d', { willReadFrequently: true });
  if (flipX) {
    ctx.translate(w, 0);
    ctx.scale(-1, 1);
  }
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

  // Pass 1: Clear connected background
  for (let i = 0; i < total; i++) {
    if (isBg[i]) {
      data[i * 4 + 3] = 0;
    }
  }

  // Pass 2: Soften 2px fringe adjacent to background to eliminate white halo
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

  // Compute tight opaque bounding box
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

  const scale = Math.min(1, MAX_DIM / Math.max(cw, ch));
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
  const manifest = {};
  for (const spec of SPECS) {
    const img = await loadImage('/src/' + spec.srcRel);
    const { canvas, width, height } = processImage(img, spec.flipX);
    const dataUrl = canvas.toDataURL('image/png');
    await postJson('/save?rel=' + encodeURIComponent(spec.outKey + '.png'), {
      encoding: 'base64',
      content: dataUrl.split(',')[1],
    });
    manifest[spec.outKey] = {
      image: './assets/iso/buildings/' + spec.outKey + '.png',
      label: spec.label,
      width,
      height,
      anchorX: spec.anchorX,
      anchorY: spec.anchorY,
      worldUnitsWidth: spec.worldUnitsWidth,
    };
  }
  await postJson('/save?rel=buildings_manifest.json', {
    encoding: 'utf8',
    content: JSON.stringify(manifest, null, 2) + '\\n',
  });
  await postJson('/done', { count: Object.keys(manifest).length });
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
  const browserPath = findBrowserExecutable();
  if (!browserPath) {
    throw new Error('Could not find Chrome/Edge executable.');
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });

  let resolveDone;
  let rejectDone;
  const donePromise = new Promise((res, rej) => {
    resolveDone = res;
    rejectDone = rej;
  });

  const html = buildHtml(BUILDING_SPECS);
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
        const full = path.resolve(SOURCE_DIR, rel);
        if (!full.startsWith(SOURCE_DIR) || !fs.existsSync(full)) {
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
        const target = path.resolve(OUT_DIR, rel);
        if (!rel || !target.startsWith(OUT_DIR)) {
          res.writeHead(400);
          res.end('Invalid rel');
          return;
        }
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
      '--no-first-run',
      '--no-default-browser-check',
      `--user-data-dir=${userDataDir}`,
      `http://127.0.0.1:${port}/index.html`,
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );

  const timeout = setTimeout(() => rejectDone(new Error('Timed out after 60s')), 60_000);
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
