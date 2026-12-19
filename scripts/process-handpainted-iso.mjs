import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

function findBrowserExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

/**
 * Config format (JSON file passed as CLI arg):
 * {
 *   "jobs": [
 *     {
 *       "type": "tile" | "cutout" | "webp",
 *       "src": "abs or repo-relative path",
 *       "dst": "abs or repo-relative path",
 *       "archive": "optional repo-relative archive copy path",
 *       "size": 512,              // for tile: output square size
 *       "cropRatio": 1.0,         // for tile: optional crop factor from center (e.g. 0.5)
 *       "crossfade": 0.14,        // for tile: seamless edge crossfade fraction (0 to disable)
 *       "maxDim": 640,            // for cutout: max output width/height
 *       "pad": 6,                 // for cutout: transparent margin around trimmed content
 *       "flipX": false,           // for cutout: optional horizontal flip
 *       "edgeWhiteMinC": 218,     // for cutout: flood-fill background brightness threshold
 *       "edgeWhiteMaxDiff": 24,   // for cutout: flood-fill neutral chroma tolerance
 *       "edgeWarmBias": true,     // for cutout: allow very light warm cream background pixels
 *       "removeInteriorWhite": false | { "minC": 225, "maxDiff": 20, "minArea": 80 },
 *       "defringePasses": 2,      // for cutout: peel/defringe bright halo on edge pixels
 *       "targetW": 1920,          // for webp: optional max width
 *       "targetH": 1080,          // for webp: optional max height
 *       "quality": 0.9            // for webp: 0..1
 *     }
 *   ]
 * }
 */
function buildHtml(jobs) {
  return `<!doctype html>
<html>
<head><meta charset="utf-8"><title>Hand-Painted Iso Processor</title></head>
<body>
<script>
const JOBS = ${JSON.stringify(jobs)};

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load ' + url));
    img.src = url;
  });
}

async function postJson(url, body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error('POST failed ' + res.status);
  return res.json();
}

function processTile(img, job) {
  const size = job.size || 512;
  const cropRatio = job.cropRatio || 1.0;
  const sw = Math.round(img.naturalWidth * cropRatio);
  const sh = Math.round(img.naturalHeight * cropRatio);
  const sx = Math.floor((img.naturalWidth - sw) * (job.cropX ?? 0.5));
  const sy = Math.floor((img.naturalHeight - sh) * (job.cropY ?? 0.5));

  const work = document.createElement('canvas');
  work.width = size;
  work.height = size;
  const wctx = work.getContext('2d', { willReadFrequently: true });
  wctx.imageSmoothingEnabled = true;
  wctx.imageSmoothingQuality = 'high';
  wctx.drawImage(img, sx, sy, sw, sh, 0, 0, size, size);

  const cf = job.crossfade ?? 0;
  if (cf > 0) {
    const src = wctx.getImageData(0, 0, size, size);
    const out = wctx.createImageData(size, size);
    const sd = src.data;
    const dd = out.data;
    const half = size >> 1;
    // Offset image by (half, half) and smoothly blend seams across a soft diamond band
    const band = Math.max(8, Math.round(size * cf));
    for (let y = 0; y < size; y++) {
      const dyEdge = Math.min(y, size - 1 - y);
      const wy = dyEdge < band ? 0.5 - 0.5 * Math.cos((dyEdge / band) * Math.PI) : 1.0;
      const oy = (y + half) % size;
      for (let x = 0; x < size; x++) {
        const dxEdge = Math.min(x, size - 1 - x);
        const wx = dxEdge < band ? 0.5 - 0.5 * Math.cos((dxEdge / band) * Math.PI) : 1.0;
        const w = Math.min(wx, wy);
        const ox = (x + half) % size;
        const i0 = (y * size + x) * 4;
        const i1 = (oy * size + ox) * 4;
        dd[i0] = Math.round(sd[i0] * w + sd[i1] * (1 - w));
        dd[i0 + 1] = Math.round(sd[i0 + 1] * w + sd[i1 + 1] * (1 - w));
        dd[i0 + 2] = Math.round(sd[i0 + 2] * w + sd[i1 + 2] * (1 - w));
        dd[i0 + 3] = 255;
      }
    }
    wctx.putImageData(out, 0, 0);
  }

  return { dataUrl: work.toDataURL('image/png'), width: size, height: size };
}

function isBgPixel(r, g, b, minC, maxDiff, allowWarm) {
  const mn = Math.min(r, g, b);
  const mx = Math.max(r, g, b);
  if (mn >= minC && mx - mn <= maxDiff) return true;
  if (allowWarm && r >= 232 && g >= 228 && b >= 218 && mx - mn <= 26) {
    // Exclude clearly yellow/pink objects
    if (r - b <= 24 && r >= g - 8) return true;
  }
  return false;
}

function processCutout(img, job) {
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const src = document.createElement('canvas');
  src.width = w;
  src.height = h;
  const sctx = src.getContext('2d', { willReadFrequently: true });
  if (job.flipX) {
    sctx.translate(w, 0);
    sctx.scale(-1, 1);
  }
  sctx.drawImage(img, 0, 0);
  const id = sctx.getImageData(0, 0, w, h);
  const data = id.data;

  const minC = job.edgeWhiteMinC ?? 218;
  const maxDiff = job.edgeWhiteMaxDiff ?? 22;
  const allowWarm = job.edgeWarmBias !== false;
  const visited = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;

  const trySeed = (x, y) => {
    const idx = y * w + x;
    if (visited[idx]) return;
    const p = idx * 4;
    if (isBgPixel(data[p], data[p + 1], data[p + 2], minC, maxDiff, allowWarm)) {
      visited[idx] = 1;
      queue[tail++] = idx;
    }
  };

  for (let x = 0; x < w; x++) { trySeed(x, 0); trySeed(x, h - 1); }
  for (let y = 0; y < h; y++) { trySeed(0, y); trySeed(w - 1, y); }

  // 4-connected BFS flood fill
  while (head < tail) {
    const idx = queue[head++];
    data[idx * 4 + 3] = 0;
    const x = idx % w;
    const y = (idx - x) / w;
    if (x > 0) trySeed(x - 1, y);
    if (x + 1 < w) trySeed(x + 1, y);
    if (y > 0) trySeed(x, y - 1);
    if (y + 1 < h) trySeed(x, y + 1);
  }

  // Optional interior white hole removal (for arches, moon gate, open pavilions)
  if (job.removeInteriorWhite) {
    const iwMin = job.removeInteriorWhite.minC ?? 232;
    const iwDiff = job.removeInteriorWhite.maxDiff ?? 16;
    const iwMinArea = job.removeInteriorWhite.minArea ?? 80;
    const iwMaxY = job.removeInteriorWhite.maxYRatio ? Math.floor(h * job.removeInteriorWhite.maxYRatio) : h;
    const seen = new Uint8Array(w * h);
    const comp = new Int32Array(w * h);
    for (let y = 0; y < iwMaxY; y++) {
      for (let x = 0; x < w; x++) {
        const start = y * w + x;
        if (seen[start] || data[start * 4 + 3] === 0) continue;
        const sp = start * 4;
        if (!isBgPixel(data[sp], data[sp + 1], data[sp + 2], iwMin, iwDiff, false)) continue;
        let ch = 0, ct = 0;
        seen[start] = 1;
        comp[ct++] = start;
        let touchesBottom = false;
        while (ch < ct) {
          const ci = comp[ch++];
          const cx = ci % w;
          const cy = (ci - cx) / w;
          if (cy >= iwMaxY - 1 && iwMaxY < h) touchesBottom = true;
          const nbrs = [];
          if (cx > 0) nbrs.push(ci - 1);
          if (cx + 1 < w) nbrs.push(ci + 1);
          if (cy > 0) nbrs.push(ci - w);
          if (cy + 1 < h) nbrs.push(ci + w);
          for (let ni = 0; ni < nbrs.length; ni++) {
            const n = nbrs[ni];
            if (seen[n] || data[n * 4 + 3] === 0) continue;
            const np = n * 4;
            if (isBgPixel(data[np], data[np + 1], data[np + 2], iwMin, iwDiff, false)) {
              seen[n] = 1;
              comp[ct++] = n;
            }
          }
        }
        if (ct >= iwMinArea && !touchesBottom) {
          for (let i = 0; i < ct; i++) {
            data[comp[i] * 4 + 3] = 0;
          }
        }
      }
    }
  }

  // Edge anti-halo defringe passes: soften pure-white fringe pixels adjacent to transparent background
  const defringePasses = job.defringePasses ?? 2;
  for (let pass = 0; pass < defringePasses; pass++) {
    const toFade = [];
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const idx = y * w + x;
        const p = idx * 4;
        if (data[p + 3] === 0) continue;
        const hasTrans =
          data[(idx - 1) * 4 + 3] === 0 ||
          data[(idx + 1) * 4 + 3] === 0 ||
          data[(idx - w) * 4 + 3] === 0 ||
          data[(idx + w) * 4 + 3] === 0;
        if (!hasTrans) continue;
        const r = data[p], g = data[p + 1], b = data[p + 2];
        const mn = Math.min(r, g, b);
        const mx = Math.max(r, g, b);
        if (mn >= 195 && mx - mn <= 30) {
          toFade.push(idx, 0);
        } else if (mn >= 175 && mx - mn <= 26) {
          toFade.push(idx, 1);
        }
      }
    }
    for (let i = 0; i < toFade.length; i += 2) {
      const idx = toFade[i];
      const mode = toFade[i + 1];
      if (mode === 0) {
        data[idx * 4 + 3] = 0;
      } else {
        data[idx * 4 + 3] = Math.round(data[idx * 4 + 3] * 0.45);
      }
    }
  }

  // Remove tiny isolated stray dust islands (area < minIslandArea)
  const minIsland = job.minIslandArea ?? 24;
  if (minIsland > 0) {
    const seen = new Uint8Array(w * h);
    const comp = new Int32Array(w * h);
    for (let idx = 0; idx < w * h; idx++) {
      if (seen[idx] || data[idx * 4 + 3] < 20) continue;
      let ch = 0, ct = 0;
      seen[idx] = 1;
      comp[ct++] = idx;
      while (ch < ct) {
        const ci = comp[ch++];
        const cx = ci % w;
        const cy = (ci - cx) / w;
        if (cx > 0 && !seen[ci - 1] && data[(ci - 1) * 4 + 3] >= 20) { seen[ci - 1] = 1; comp[ct++] = ci - 1; }
        if (cx + 1 < w && !seen[ci + 1] && data[(ci + 1) * 4 + 3] >= 20) { seen[ci + 1] = 1; comp[ct++] = ci + 1; }
        if (cy > 0 && !seen[ci - w] && data[(ci - w) * 4 + 3] >= 20) { seen[ci - w] = 1; comp[ct++] = ci - w; }
        if (cy + 1 < h && !seen[ci + w] && data[(ci + w) * 4 + 3] >= 20) { seen[ci + w] = 1; comp[ct++] = ci + w; }
      }
      if (ct < minIsland) {
        for (let i = 0; i < ct; i++) data[comp[i] * 4 + 3] = 0;
      }
    }
  }

  sctx.putImageData(id, 0, 0);

  // Trim bounding box
  let minX = w, maxX = -1, minY = h, maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] > 16) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) {
    throw new Error('Empty cutout for ' + job.dst);
  }
  const cw = maxX - minX + 1;
  const ch = maxY - minY + 1;
  const maxDim = job.maxDim ?? 600;
  const pad = job.pad ?? 6;
  const innerMax = Math.max(16, maxDim - pad * 2);
  const scale = Math.min(1, innerMax / Math.max(cw, ch));
  const dw = Math.max(1, Math.round(cw * scale));
  const dh = Math.max(1, Math.round(ch * scale));
  const outW = dw + pad * 2;
  const outH = dh + pad * 2;

  const out = document.createElement('canvas');
  out.width = outW;
  out.height = outH;
  const octx = out.getContext('2d');
  octx.imageSmoothingEnabled = true;
  octx.imageSmoothingQuality = 'high';
  octx.drawImage(src, minX, minY, cw, ch, pad, pad, dw, dh);

  return { dataUrl: out.toDataURL('image/png'), width: outW, height: outH };
}

function processWebp(img, job) {
  const tw = job.targetW || img.naturalWidth;
  const th = job.targetH || img.naturalHeight;
  const scale = Math.min(1, tw / img.naturalWidth, th / img.naturalHeight);
  const outW = Math.round(img.naturalWidth * scale);
  const outH = Math.round(img.naturalHeight * scale);
  const out = document.createElement('canvas');
  out.width = outW;
  out.height = outH;
  const octx = out.getContext('2d');
  octx.imageSmoothingEnabled = true;
  octx.imageSmoothingQuality = 'high';
  octx.drawImage(img, 0, 0, outW, outH);
  return { dataUrl: out.toDataURL('image/webp', job.quality ?? 0.9), width: outW, height: outH };
}

(async () => {
  const results = [];
  for (let i = 0; i < JOBS.length; i++) {
    const job = JOBS[i];
    const img = await loadImage('/src?i=' + i);
    let res;
    if (job.type === 'tile') res = processTile(img, job);
    else if (job.type === 'webp') res = processWebp(img, job);
    else res = processCutout(img, job);
    await postJson('/save?i=' + i, { dataUrl: res.dataUrl, width: res.width, height: res.height });
    results.push({ dst: job.dst, width: res.width, height: res.height });
  }
  await postJson('/done', { ok: true, results });
})().catch(async (err) => {
  await postJson('/done', { ok: false, error: String(err && err.stack || err) });
});
</script>
</body>
</html>`;
}

async function main() {
  const cfgPath = process.argv[2];
  if (!cfgPath) {
    console.error('Usage: node scripts/process-handpainted-iso.mjs <config.json>');
    process.exit(1);
  }
  const browser = findBrowserExecutable();
  if (!browser) {
    console.error('No Chrome/Edge executable found.');
    process.exit(1);
  }
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  const jobs = cfg.jobs.map((j) => ({
    ...j,
    srcAbs: path.isAbsolute(j.src) ? j.src : path.resolve(ROOT_DIR, j.src),
    dstAbs: path.isAbsolute(j.dst) ? j.dst : path.resolve(ROOT_DIR, j.dst),
    archiveAbs: j.archive
      ? path.isAbsolute(j.archive)
        ? j.archive
        : path.resolve(ROOT_DIR, j.archive)
      : null,
  }));

  for (const j of jobs) {
    if (!fs.existsSync(j.srcAbs)) {
      throw new Error(`Missing source file: ${j.srcAbs}`);
    }
    if (j.archiveAbs) {
      fs.mkdirSync(path.dirname(j.archiveAbs), { recursive: true });
      fs.copyFileSync(j.srcAbs, j.archiveAbs);
    }
    fs.mkdirSync(path.dirname(j.dstAbs), { recursive: true });
  }

  let finished = null;
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    if (url.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(buildHtml(jobs));
      return;
    }
    if (url.pathname === '/src') {
      const idx = Number(url.searchParams.get('i'));
      const j = jobs[idx];
      const ext = path.extname(j.srcAbs).toLowerCase();
      const ct = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
      res.writeHead(200, { 'Content-Type': ct });
      res.end(fs.readFileSync(j.srcAbs));
      return;
    }
    if (url.pathname === '/save' && req.method === 'POST') {
      const idx = Number(url.searchParams.get('i'));
      const j = jobs[idx];
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        const b64 = body.dataUrl.split(',')[1];
        const buf = Buffer.from(b64, 'base64');
        fs.writeFileSync(j.dstAbs, buf);
        console.log(`Saved ${path.relative(ROOT_DIR, j.dstAbs)} (${body.width}x${body.height}, ${(buf.length / 1024).toFixed(1)}KB)`);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
      });
      return;
    }
    if (url.pathname === '/done' && req.method === 'POST') {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        finished = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
      });
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'inksnow-hp-'));
  const proc = spawn(
    browser,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      `--user-data-dir=${userDataDir}`,
      `http://127.0.0.1:${port}/`,
    ],
    { stdio: 'ignore' },
  );

  const start = Date.now();
  while (!finished && Date.now() - start < 120000) {
    await new Promise((r) => setTimeout(r, 150));
  }
  try { proc.kill(); } catch {}
  try { server.close(); } catch {}
  try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}

  if (!finished || !finished.ok) {
    console.error('Processing failed:', finished?.error || 'timeout');
    process.exit(1);
  }
  console.log(`Done: ${finished.results.length} assets processed.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
