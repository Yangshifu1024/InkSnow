import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const ASSETS_DIR = path.join(ROOT_DIR, 'assets/raw');
const OUT_ICONS_DIR = path.join(ROOT_DIR, 'apps/client/public/assets/iso/icons');

const ICON_SIZE = 128;
const MAX_CONTENT_SPAN = 108; // ~84% of 128x128 canvas

const EXTENSION_SECTS = ['spear', 'medic', 'bow', 'twinblade'];
const TIERS = [1, 2, 3, 4, 5];
const CLOAK_TIERS = [1, 2, 3, 4, 5, 6];
const FACTIONS = ['righteous', 'evil'];

function buildSpecs() {
  const specs = [];

  // Sword t1..t5 (sword_wp_t0 is baked from GLB via bake-iso-weapon-icons.mjs)
  for (const t of TIERS) {
    for (const f of FACTIONS) {
      const key = `sword_wp_t${t}_${f}`;
      specs.push({
        key,
        srcRel: `weapons/sword/${key}_concept.jpg`,
        outRel: `weapons/${key}.png`,
      });
    }
  }

  // Other 4 extension sects: t0 + t1..t5 righteous/evil
  for (const sect of EXTENSION_SECTS) {
    const t0Key = `${sect}_wp_t0`;
    specs.push({
      key: t0Key,
      srcRel: `weapons/${sect}/${t0Key}_concept.jpg`,
      outRel: `weapons/${t0Key}.png`,
    });
    for (const t of TIERS) {
      for (const f of FACTIONS) {
        const key = `${sect}_wp_t${t}_${f}`;
        specs.push({
          key,
          srcRel: `weapons/${sect}/${key}_concept.jpg`,
          outRel: `weapons/${key}.png`,
        });
      }
    }
  }

  // Double-faction cloaks t1..t6
  for (const t of CLOAK_TIERS) {
    for (const f of FACTIONS) {
      const key = `cloak_t${t}_${f}`;
      specs.push({
        key,
        srcRel: `cloaks/${key}_concept.jpg`,
        outRel: `cloaks/${key}.png`,
      });
    }
  }

  return specs;
}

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

function serveFileSafe(baseDir, relPath, res) {
  const cleanRel = decodeURIComponent(relPath).replace(/^\/+/, '');
  const resolved = path.resolve(baseDir, cleanRel);
  if (!resolved.startsWith(baseDir)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  if (!fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  const ext = path.extname(resolved).toLowerCase();
  const mime =
    ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
  res.writeHead(200, { 'Content-Type': mime });
  fs.createReadStream(resolved).pipe(res);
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

const BAKER_HTML = `<!doctype html>
<html>
<head><meta charset="utf-8"><title>InkSnow Concept Icon Baker</title></head>
<body>
<script>
const ICON_SIZE = ${ICON_SIZE};
const MAX_SPAN = ${MAX_CONTENT_SPAN};

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load image: ' + url));
    img.src = url;
  });
}

function cutoutExteriorWhite(srcCanvas) {
  const w = srcCanvas.width;
  const h = srcCanvas.height;
  const ctx = srcCanvas.getContext('2d', { willReadFrequently: true });
  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;
  const total = w * h;
  const visited = new Uint8Array(total);
  const isBg = new Uint8Array(total);

  function matchesBg(idx) {
    const p = idx * 4;
    const r = d[p];
    const g = d[p + 1];
    const b = d[p + 2];
    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    return minC >= 224 && (maxC - minC) <= 16;
  }

  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  function trySeed(x, y) {
    const idx = y * w + x;
    if (visited[idx]) return;
    visited[idx] = 1;
    if (matchesBg(idx)) {
      isBg[idx] = 1;
      queue[tail++] = idx;
    }
  }

  for (let x = 0; x < w; x++) {
    trySeed(x, 0);
    trySeed(x, h - 1);
  }
  for (let y = 1; y < h - 1; y++) {
    trySeed(0, y);
    trySeed(w - 1, y);
  }

  while (head < tail) {
    const idx = queue[head++];
    const x = idx % w;
    const y = (idx - x) / w;
    const neighbors = [
      x > 0 ? idx - 1 : -1,
      x < w - 1 ? idx + 1 : -1,
      y > 0 ? idx - w : -1,
      y < h - 1 ? idx + w : -1,
    ];
    for (let k = 0; k < 4; k++) {
      const nIdx = neighbors[k];
      if (nIdx < 0 || visited[nIdx]) continue;
      visited[nIdx] = 1;
      if (matchesBg(nIdx)) {
        isBg[nIdx] = 1;
        queue[tail++] = nIdx;
      }
    }
  }

  for (let i = 0; i < total; i++) {
    if (isBg[i]) {
      d[i * 4 + 3] = 0;
    }
  }

  // Clear enclosed ultra-pure paper-white background pockets (e.g. inside bowstring arc,
  // fan spokes, jade pendant ring, twinblade pommel ring) without touching shaded silver/ivory facets.
  const pocketVisited = new Uint8Array(total);
  const pocketQueue = [];
  for (let i = 0; i < total; i++) {
    if (isBg[i] || pocketVisited[i]) continue;
    const p = i * 4;
    const r = d[p];
    const g = d[p + 1];
    const b = d[p + 2];
    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    if (minC < 251 || maxC - minC > 4) continue;

    pocketVisited[i] = 1;
    pocketQueue.length = 0;
    pocketQueue.push(i);
    let qHead = 0;
    while (qHead < pocketQueue.length) {
      const cur = pocketQueue[qHead++];
      const cx = cur % w;
      const cy = (cur - cx) / w;
      const nbrs = [
        cx > 0 ? cur - 1 : -1,
        cx < w - 1 ? cur + 1 : -1,
        cy > 0 ? cur - w : -1,
        cy < h - 1 ? cur + w : -1,
      ];
      for (let k = 0; k < 4; k++) {
        const nIdx = nbrs[k];
        if (nIdx < 0 || isBg[nIdx] || pocketVisited[nIdx]) continue;
        const np = nIdx * 4;
        const nr = d[np];
        const ng = d[np + 1];
        const nb = d[np + 2];
        const nMax = Math.max(nr, ng, nb);
        const nMin = Math.min(nr, ng, nb);
        if (nMin >= 244 && nMax - nMin <= 8) {
          pocketVisited[nIdx] = 1;
          pocketQueue.push(nIdx);
        }
      }
    }
    if (pocketQueue.length >= 25) {
      for (let k = 0; k < pocketQueue.length; k++) {
        d[pocketQueue[k] * 4 + 3] = 0;
      }
    }
  }

  // 2-pass edge de-fringe (soften bright near-white fringe pixels touching background, zero dark outline)
  for (let pass = 0; pass < 2; pass++) {
    const alphaSnap = new Uint8Array(total);
    for (let i = 0; i < total; i++) alphaSnap[i] = d[i * 4 + 3];

    const minThresh = pass === 0 ? 216 : 226;
    const diffThresh = pass === 0 ? 22 : 16;

    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const idx = y * w + x;
        const a = alphaSnap[idx];
        if (a < 20) continue;

        let adjBg = false;
        for (let dy = -1; dy <= 1 && !adjBg; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            if (alphaSnap[(y + dy) * w + (x + dx)] < 96) {
              adjBg = true;
              break;
            }
          }
        }
        if (!adjBg) continue;

        const p = idx * 4;
        const r = d[p];
        const g = d[p + 1];
        const b = d[p + 2];
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        const diff = maxC - minC;
        if (minC >= minThresh && diff <= diffThresh) {
          const avg = (r + g + b) / 3;
          const factor = Math.max(0, Math.min(1, (242 - avg) / 34));
          const newAlpha = Math.round(a * factor * (pass === 0 ? 0.55 : 0.7));
          d[p + 3] = newAlpha;
          if (newAlpha > 8) {
            const normA = newAlpha / 255;
            d[p] = Math.max(0, Math.min(255, Math.round((r - (1 - normA) * 255) / Math.max(normA, 0.25))));
            d[p + 1] = Math.max(0, Math.min(255, Math.round((g - (1 - normA) * 255) / Math.max(normA, 0.25))));
            d[p + 2] = Math.max(0, Math.min(255, Math.round((b - (1 - normA) * 255) / Math.max(normA, 0.25))));
          }
        }
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);

  // Tight bounding box
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (d[(y * w + x) * 4 + 3] > 20) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    throw new Error('Empty cutout bounding box');
  }

  const cropW = maxX - minX + 1;
  const cropH = maxY - minY + 1;
  const scale = MAX_SPAN / Math.max(cropW, cropH);
  const drawW = cropW * scale;
  const drawH = cropH * scale;
  const drawX = (ICON_SIZE - drawW) / 2;
  const drawY = (ICON_SIZE - drawH) / 2;

  const out = document.createElement('canvas');
  out.width = ICON_SIZE;
  out.height = ICON_SIZE;
  const octx = out.getContext('2d');
  octx.clearRect(0, 0, ICON_SIZE, ICON_SIZE);
  octx.imageSmoothingEnabled = true;
  octx.imageSmoothingQuality = 'high';
  octx.drawImage(srcCanvas, minX, minY, cropW, cropH, drawX, drawY, drawW, drawH);
  return out;
}

async function run() {
  try {
    const res = await fetch('/specs');
    const { specs } = await res.json();
    const files = [];

    for (const sp of specs) {
      const img = await loadImage(sp.srcUrl);
      const src = document.createElement('canvas');
      src.width = img.naturalWidth || img.width;
      src.height = img.naturalHeight || img.height;
      src.getContext('2d').drawImage(img, 0, 0);

      const out = cutoutExteriorWhite(src);
      const dataUrl = out.toDataURL('image/png');
      const b64 = dataUrl.slice('data:image/png;base64,'.length);

      const saveRes = await fetch('/save?rel=' + encodeURIComponent(sp.outRel), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: b64 }),
      });
      if (!saveRes.ok) {
        throw new Error('Save failed for ' + sp.outRel);
      }
      files.push(sp.outRel);
    }

    await fetch('/done', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ count: files.length, files }),
    });
  } catch (err) {
    await fetch('/error', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ error: err && err.stack ? err.stack : String(err) }),
    });
  }
}

run();
</script>
</body>
</html>`;

async function main() {
  const browserPath = findBrowserExecutable();
  if (!browserPath) {
    throw new Error('Could not find Chrome/Chromium/Edge executable.');
  }

  const specs = buildSpecs().map((sp) => {
    const fullSrc = path.join(ASSETS_DIR, sp.srcRel);
    if (!fs.existsSync(fullSrc)) {
      throw new Error(`Missing concept image: ${fullSrc}`);
    }
    return {
      key: sp.key,
      srcUrl: `/src/${sp.srcRel}`,
      outRel: sp.outRel,
    };
  });

  fs.mkdirSync(path.join(OUT_ICONS_DIR, 'weapons'), { recursive: true });
  fs.mkdirSync(path.join(OUT_ICONS_DIR, 'cloaks'), { recursive: true });

  let resolveDone;
  let rejectDone;
  const donePromise = new Promise((res, rej) => {
    resolveDone = res;
    rejectDone = rej;
  });

  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
    try {
      if (req.method === 'GET' && reqUrl.pathname === '/specs') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ specs }));
        return;
      }
      if (req.method === 'GET' && reqUrl.pathname === '/baker.html') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(BAKER_HTML);
        return;
      }
      if (req.method === 'GET' && reqUrl.pathname.startsWith('/src/')) {
        serveFileSafe(ASSETS_DIR, reqUrl.pathname.slice('/src/'.length), res);
        return;
      }
      if (req.method === 'POST' && reqUrl.pathname === '/save') {
        const rel = reqUrl.searchParams.get('rel') ?? '';
        const target = path.resolve(OUT_ICONS_DIR, rel);
        if (!rel || !target.startsWith(OUT_ICONS_DIR)) {
          res.writeHead(400);
          res.end('Invalid rel path');
          return;
        }
        const body = await readJsonBody(req);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, Buffer.from(body.content, 'base64'));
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
        rejectDone(new Error(payload.error || 'Unknown concept icon baker error'));
        return;
      }
      res.writeHead(404);
      res.end('Not found');
    } catch (err) {
      res.writeHead(500);
      res.end(err instanceof Error ? err.message : String(err));
    }
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'inksnow-concept-icon-baker-'));

  console.log(`[bake-concept-icons] Launching headless Chrome for ${specs.length} concept icons...`);
  const child = spawn(
    browserPath,
    [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu-sandbox',
      '--no-first-run',
      '--no-default-browser-check',
      `--user-data-dir=${userDataDir}`,
      `http://127.0.0.1:${port}/baker.html`,
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );

  let stderrTail = '';
  child.stderr.on('data', (d) => {
    stderrTail = (stderrTail + d.toString()).slice(-1500);
  });

  const timeout = setTimeout(() => {
    rejectDone(new Error(`Concept icon baker timed out after 120s. stderr: ${stderrTail}`));
  }, 120_000);

  try {
    const summary = await donePromise;
    console.log(`[bake-concept-icons] Complete: ${summary.count} icons generated.`);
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
  console.error('[bake-concept-icons] FAILED:', err);
  process.exit(1);
});
