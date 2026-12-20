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
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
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

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) {
      args[key] = next;
      i++;
    } else {
      args[key] = true;
    }
  }
  return args;
}

function buildHtml(config) {
  return `<!doctype html>
<html>
<head><meta charset="utf-8"><title>Iso Terrain Slicer</title></head>
<body>
<script>
const CFG = ${JSON.stringify(config)};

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
  if (!res.ok) throw new Error('POST failed ' + res.status + ' on ' + url);
  return res.json();
}

function pointInConvexDiamond(x0, y0, x1, y1, topPt, rightPt, bottomPt, leftPt, padPx) {
  const cx = (leftPt[0] + rightPt[0]) * 0.5;
  const cy = (topPt[1] + bottomPt[1]) * 0.5;
  const hw = (rightPt[0] - leftPt[0]) * 0.5 + padPx;
  const hh = (bottomPt[1] - topPt[1]) * 0.5 + padPx;
  const nearX = cx < x0 ? x0 : cx > x1 ? x1 : cx;
  const nearY = cy < y0 ? y0 : cy > y1 ? y1 : cy;
  if (Math.abs(nearX - cx) / hw + Math.abs(nearY - cy) / hh <= 1.001) return true;
  // Also keep elevated northern crest chunks when stripPaper is active
  if (CFG.stripPaper && y0 < topPt[1] && x1 >= leftPt[0] + hw * 0.5 && x0 <= rightPt[0] - hw * 0.5) {
    return true;
  }
  return false;
}

async function runNormalize() {
  const img = await loadImage('/src_image');
  const outW = CFG.width;
  const outH = CFG.height;
  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  let bg = CFG.bg || '';
  if (!bg) {
    const probe = document.createElement('canvas');
    probe.width = 16;
    probe.height = 16;
    const pctx = probe.getContext('2d', { willReadFrequently: true });
    pctx.drawImage(img, 0, 0, 16, 16);
    const d = pctx.getImageData(0, 0, 16, 16).data;
    const corners = [0, 15, 240, 255];
    let r = 0, g = 0, b = 0;
    for (const idx of corners) {
      r += d[idx * 4];
      g += d[idx * 4 + 1];
      b += d[idx * 4 + 2];
    }
    bg = 'rgb(' + Math.round(r / 4) + ',' + Math.round(g / 4) + ',' + Math.round(b / 4) + ')';
  }

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, outW, outH);

  const scale = Math.min(outW / img.naturalWidth, outH / img.naturalHeight);
  const dw = Math.round(img.naturalWidth * scale);
  const dh = Math.round(img.naturalHeight * scale);
  const dx = Math.round((outW - dw) * 0.5);
  const dy = Math.round((outH - dh) * 0.5);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, dx, dy, dw, dh);

  await postJson('/save', {
    relPath: CFG.outFile,
    dataUrl: canvas.toDataURL('image/png'),
  });
  await postJson('/done', { ok: true, mode: 'normalize', outW, outH, dw, dh, dx, dy });
}

async function runExportUi() {
  const img = await loadImage('/src_image');
  if (CFG.webpFile) {
    const c = document.createElement('canvas');
    c.width = CFG.webpW || 2048;
    c.height = CFG.webpH || 1024;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, c.width, c.height);
    await postJson('/save-abs', {
      absPath: CFG.webpFile,
      dataUrl: c.toDataURL('image/webp', CFG.quality ?? 0.9),
    });
  }
  if (CFG.pngFile) {
    const c = document.createElement('canvas');
    c.width = CFG.pngW || 1280;
    c.height = CFG.pngH || 640;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, c.width, c.height);
    await postJson('/save-abs', {
      absPath: CFG.pngFile,
      dataUrl: c.toDataURL('image/png'),
    });
  }
  await postJson('/done', { ok: true, mode: 'export-ui' });
}

function stripOuterPaperAndBottomSlab(fullCanvas, topPt, rightPt, bottomPt, leftPt) {
  const w = fullCanvas.width;
  const h = fullCanvas.height;
  // Operate on a 2048x1024 mask canvas for speed & crisp soft edges
  const mw = Math.min(2048, w);
  const mh = Math.min(1024, h);
  const s = mw / w;
  const probe = document.createElement('canvas');
  probe.width = mw;
  probe.height = mh;
  const pctx = probe.getContext('2d', { willReadFrequently: true });
  pctx.drawImage(fullCanvas, 0, 0, mw, mh);
  const id = pctx.getImageData(0, 0, mw, mh);
  const d = id.data;

  // Paper reference color averaged from 4 corners
  const cCoords = [[8, 8], [mw - 9, 8], [8, mh - 9], [mw - 9, mh - 9]];
  let br = 0, bg = 0, bb = 0;
  for (const [cx, cy] of cCoords) {
    const i = (cy * mw + cx) * 4;
    br += d[i]; bg += d[i + 1]; bb += d[i + 2];
  }
  br /= 4; bg /= 4; bb /= 4;

  const isPaper = (idx) => {
    const i = idx * 4;
    return Math.abs(d[i] - br) + Math.abs(d[i + 1] - bg) + Math.abs(d[i + 2] - bb) <= 34;
  };

  // Flood fill from all 4 outer edges
  const visited = new Uint8Array(mw * mh);
  const queue = new Int32Array(mw * mh);
  let head = 0, tail = 0;
  const trySeed = (x, y) => {
    const idx = y * mw + x;
    if (visited[idx]) return;
    if (isPaper(idx)) { visited[idx] = 1; queue[tail++] = idx; }
  };
  for (let x = 0; x < mw; x++) { trySeed(x, 0); trySeed(x, mh - 1); }
  for (let y = 0; y < mh; y++) { trySeed(0, y); trySeed(mw - 1, y); }
  while (head < tail) {
    const idx = queue[head++];
    const x = idx % mw;
    const y = (idx - x) / mw;
    if (x > 0) trySeed(x - 1, y);
    if (x + 1 < mw) trySeed(x + 1, y);
    if (y > 0) trySeed(x, y - 1);
    if (y + 1 < mh) trySeed(x, y + 1);
  }

  // Build clean alpha mask: keep foreground AND trim below bottom-left / bottom-right ground edges
  const lx = leftPt[0] * s, ly = leftPt[1] * s;
  const bx = bottomPt[0] * s, by = bottomPt[1] * s;
  const rx = rightPt[0] * s, ry = rightPt[1] * s;

  const maskData = pctx.createImageData(mw, mh);
  const md = maskData.data;
  for (let y = 0; y < mh; y++) {
    for (let x = 0; x < mw; x++) {
      const idx = y * mw + x;
      let alpha = visited[idx] ? 0 : 255;
      if (alpha > 0) {
        // Below left->bottom line?
        if (x < bx && bx > lx) {
          const lineY = ly + ((x - lx) / (bx - lx)) * (by - ly);
          if (y > lineY + 1) alpha = 0;
        }
        // Below bottom->right line?
        if (x >= bx && rx > bx) {
          const lineY = by + ((x - bx) / (rx - bx)) * (ry - by);
          if (y > lineY + 1) alpha = 0;
        }
      }
      const p = idx * 4;
      md[p] = 255; md[p + 1] = 255; md[p + 2] = 255; md[p + 3] = alpha;
    }
  }
  pctx.putImageData(maskData, 0, 0);

  // Softly feather mask edges onto full canvas
  const softMask = document.createElement('canvas');
  softMask.width = w;
  softMask.height = h;
  const smctx = softMask.getContext('2d');
  smctx.filter = 'blur(4px)';
  smctx.drawImage(probe, 0, 0, w, h);
  smctx.filter = 'none';

  const fctx = fullCanvas.getContext('2d');
  fctx.globalCompositeOperation = 'destination-in';
  fctx.drawImage(softMask, 0, 0);
  fctx.globalCompositeOperation = 'source-over';
}

async function runSlice() {
  const img = await loadImage('/src_image');
  const fullW = CFG.fullWidth;
  const fullH = CFG.fullHeight;
  const chunkW = CFG.chunkWidth;
  const chunkH = CFG.chunkHeight;
  const cols = Math.ceil(fullW / chunkW);
  const rows = Math.ceil(fullH / chunkH);

  const uvLeft = CFG.uvLeft;
  const uvRight = CFG.uvRight;
  const uvTop = CFG.uvTop;
  const uvBottom = CFG.uvBottom;
  const centerV = CFG.centerV;

  const topPt = [fullW * 0.5, fullH * uvTop];
  const rightPt = [fullW * uvRight, fullH * centerV];
  const bottomPt = [fullW * 0.5, fullH * uvBottom];
  const leftPt = [fullW * uvLeft, fullH * centerV];

  const full = document.createElement('canvas');
  full.width = fullW;
  full.height = fullH;
  const fctx = full.getContext('2d');
  fctx.imageSmoothingEnabled = true;
  fctx.imageSmoothingQuality = 'high';
  fctx.drawImage(img, 0, 0, fullW, fullH);

  if (CFG.stripPaper) {
    stripOuterPaperAndBottomSlab(full, topPt, rightPt, bottomPt, leftPt);
  } else {
    const mask = document.createElement('canvas');
    mask.width = fullW;
    mask.height = fullH;
    const mctx = mask.getContext('2d');
    mctx.filter = 'blur(5px)';
    mctx.fillStyle = '#ffffff';
    mctx.beginPath();
    mctx.moveTo(topPt[0], topPt[1]);
    mctx.lineTo(rightPt[0], rightPt[1]);
    mctx.lineTo(bottomPt[0], bottomPt[1]);
    mctx.lineTo(leftPt[0], leftPt[1]);
    mctx.closePath();
    mctx.fill();
    mctx.filter = 'none';
    fctx.globalCompositeOperation = 'destination-in';
    fctx.drawImage(mask, 0, 0);
    fctx.globalCompositeOperation = 'source-over';
  }

  const chunkCanvas = document.createElement('canvas');
  chunkCanvas.width = chunkW;
  chunkCanvas.height = chunkH;
  const cctx = chunkCanvas.getContext('2d', { willReadFrequently: true });
  const mime = CFG.format === 'png' ? 'image/png' : 'image/webp';
  const quality = CFG.quality ?? 0.88;
  const validChunks = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x0 = c * chunkW;
      const y0 = r * chunkH;
      const x1 = Math.min(fullW, x0 + chunkW);
      const y1 = Math.min(fullH, y0 + chunkH);
      if (!pointInConvexDiamond(x0, y0, x1, y1, topPt, rightPt, bottomPt, leftPt, 24)) {
        continue;
      }
      cctx.clearRect(0, 0, chunkW, chunkH);
      cctx.drawImage(full, x0, y0, x1 - x0, y1 - y0, 0, 0, x1 - x0, y1 - y0);
      // Skip completely transparent chunks
      const sample = cctx.getImageData(0, 0, chunkW, chunkH).data;
      let hasOpaque = false;
      for (let i = 3; i < sample.length; i += 64) {
        if (sample[i] > 4) { hasOpaque = true; break; }
      }
      if (!hasOpaque) continue;

      const key = 'chunk_' + r + '_' + c;
      const dataUrl =
        mime === 'image/png'
          ? chunkCanvas.toDataURL('image/png')
          : chunkCanvas.toDataURL('image/webp', quality);
      await postJson('/save', {
        relPath: key + '.' + CFG.format,
        dataUrl,
      });
      validChunks.push(key);
    }
  }

  let waterMaskFile;
  if (CFG.hasWaterMask) {
    const wm = await loadImage('/water_mask');
    const wmCanvas = document.createElement('canvas');
    wmCanvas.width = Math.min(2048, fullW);
    wmCanvas.height = Math.min(1024, fullH);
    const wctx = wmCanvas.getContext('2d', { willReadFrequently: true });
    wctx.imageSmoothingEnabled = true;
    wctx.imageSmoothingQuality = 'high';
    wctx.drawImage(wm, 0, 0, wmCanvas.width, wmCanvas.height);
    // Convert grayscale luminance mask into white+alpha so PixiJS 8 sprite masking stays clean
    const imgData = wctx.getImageData(0, 0, wmCanvas.width, wmCanvas.height);
    const d = imgData.data;
    for (let i = 0; i < d.length; i += 4) {
      const lum = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
      d[i] = 255;
      d[i + 1] = 255;
      d[i + 2] = 255;
      d[i + 3] = lum;
    }
    wctx.putImageData(imgData, 0, 0);
    waterMaskFile = 'water_mask.webp';
    await postJson('/save', {
      relPath: waterMaskFile,
      dataUrl: wmCanvas.toDataURL('image/webp', 0.85),
    });
  }

  const manifest = {
    mapId: CFG.mapId,
    version: 1,
    fullWidth: fullW,
    fullHeight: fullH,
    chunkWidth: chunkW,
    chunkHeight: chunkH,
    cols,
    rows,
    format: CFG.format,
    diamondVerticesUv: {
      top: [0.5, uvTop],
      right: [uvRight, centerV],
      bottom: [0.5, uvBottom],
      left: [uvLeft, centerV],
    },
    ...(waterMaskFile ? { waterMask: waterMaskFile } : {}),
    chunks: validChunks,
  };
  await postJson('/save-json', {
    relPath: 'terrain_manifest.json',
    json: manifest,
  });
  await postJson('/done', { ok: true, mode: 'slice', count: validChunks.length });
}

(async () => {
  try {
    if (CFG.mode === 'normalize') {
      await runNormalize();
    } else if (CFG.mode === 'export-ui') {
      await runExportUi();
    } else {
      await runSlice();
    }
  } catch (err) {
    await postJson('/done', { ok: false, error: String(err && err.stack ? err.stack : err) });
  }
})();
</script>
</body>
</html>`;
}

function getMimeType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  return 'image/jpeg';
}

async function runWithBrowser(config, filesToServe, outDir) {
  const browserPath = findBrowserExecutable();
  if (!browserPath) {
    throw new Error('Could not find Chrome or Edge executable (set CHROME_PATH).');
  }
  if (outDir) fs.mkdirSync(outDir, { recursive: true });
  const html = buildHtml(config);
  let resolveDone;
  let rejectDone;
  const donePromise = new Promise((resolve, reject) => {
    resolveDone = resolve;
    rejectDone = reject;
  });

  const server = http.createServer((req, res) => {
    const reqUrl = (req.url || '/').split('?')[0];
    if (reqUrl === '/' || reqUrl === '/index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }
    if (filesToServe[reqUrl]) {
      const target = filesToServe[reqUrl];
      res.writeHead(200, { 'Content-Type': getMimeType(target) });
      fs.createReadStream(target).pipe(res);
      return;
    }
    if (
      req.method === 'POST' &&
      (reqUrl === '/save' || reqUrl === '/save-abs' || reqUrl === '/save-json' || reqUrl === '/done')
    ) {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        try {
          const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          if (reqUrl === '/save') {
            const base64 = payload.dataUrl.split(',')[1];
            const dst = path.join(outDir, payload.relPath);
            fs.mkdirSync(path.dirname(dst), { recursive: true });
            fs.writeFileSync(dst, Buffer.from(base64, 'base64'));
          } else if (reqUrl === '/save-abs') {
            const base64 = payload.dataUrl.split(',')[1];
            fs.mkdirSync(path.dirname(payload.absPath), { recursive: true });
            fs.writeFileSync(payload.absPath, Buffer.from(base64, 'base64'));
          } else if (reqUrl === '/save-json') {
            const dst = path.join(outDir, payload.relPath);
            fs.mkdirSync(path.dirname(dst), { recursive: true });
            fs.writeFileSync(dst, JSON.stringify(payload.json, null, 2) + '\n', 'utf8');
          } else if (reqUrl === '/done') {
            if (payload.ok) resolveDone(payload);
            else rejectDone(new Error(payload.error || 'Browser task failed'));
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true }));
        } catch (err) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: String(err) }));
        }
      });
      return;
    }
    res.writeHead(404);
    res.end('Not found');
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'inksnow-terrain-'));
  const proc = spawn(
    browserPath,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      `--user-data-dir=${userDataDir}`,
      `http://127.0.0.1:${port}/`,
    ],
    { stdio: 'ignore' },
  );

  try {
    return await donePromise;
  } finally {
    proc.kill();
    server.close();
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    } catch {
      // Windows headless Chrome may hold lock briefly on exit
    }
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.src) {
    console.error(
      'Usage:\n' +
        '  Slice:     node scripts/slice-iso-terrain.mjs --map <map_id> --src <img_path> [--full-width 8192 --full-height 4096 --chunk-width 1024 --chunk-height 512 --margin 0.03125 --uv-left --uv-right --uv-top --uv-bottom --center-v --strip-paper --quality 0.88 --format webp --water-mask <mask_path>]\n' +
        '  Normalize: node scripts/slice-iso-terrain.mjs --normalize-concept --src <img_path> --dst <out_png> [--width 2048 --height 1024 --bg #F4EBDC]\n' +
        '  Export UI: node scripts/slice-iso-terrain.mjs --export-ui --src <img_path> [--webp <out_webp> --png <out_png> --quality 0.90]',
    );
    process.exit(1);
  }

  const srcAbs = path.resolve(ROOT_DIR, String(args.src));
  if (!fs.existsSync(srcAbs)) {
    throw new Error(`Source image not found: ${srcAbs}`);
  }

  if (args['normalize-concept']) {
    if (!args.dst) throw new Error('--dst is required for --normalize-concept');
    const dstAbs = path.resolve(ROOT_DIR, String(args.dst));
    const result = await runWithBrowser(
      {
        mode: 'normalize',
        width: Number(args.width ?? 2048),
        height: Number(args.height ?? 1024),
        bg: typeof args.bg === 'string' ? args.bg : '',
        outFile: path.basename(dstAbs),
      },
      { '/src_image': srcAbs },
      path.dirname(dstAbs),
    );
    console.log(JSON.stringify({ dst: dstAbs, ...result }, null, 2));
    return;
  }

  if (args['export-ui']) {
    const webpFile = args.webp ? path.resolve(ROOT_DIR, String(args.webp)) : '';
    const pngFile = args.png ? path.resolve(ROOT_DIR, String(args.png)) : '';
    if (!webpFile && !pngFile) throw new Error('--webp or --png is required for --export-ui');
    const result = await runWithBrowser(
      {
        mode: 'export-ui',
        webpFile,
        pngFile,
        webpW: Number(args['webp-w'] ?? 2048),
        webpH: Number(args['webp-h'] ?? 1024),
        pngW: Number(args['png-w'] ?? 1280),
        pngH: Number(args['png-h'] ?? 640),
        quality: Number(args.quality ?? 0.9),
      },
      { '/src_image': srcAbs },
      '',
    );
    console.log(JSON.stringify({ webpFile, pngFile, ...result }, null, 2));
    return;
  }

  if (!args.map) throw new Error('--map <map_id> is required for terrain slicing');
  const mapId = String(args.map);
  if (!/^[a-z0-9_]+$/.test(mapId)) {
    throw new Error(`Invalid snake_case map id: ${mapId}`);
  }
  const outDir = path.join(ROOT_DIR, 'apps/client/public/assets/iso/terrain', mapId);
  const filesToServe = { '/src_image': srcAbs };
  let hasWaterMask = false;
  if (args['water-mask']) {
    const wmAbs = path.resolve(ROOT_DIR, String(args['water-mask']));
    if (!fs.existsSync(wmAbs)) throw new Error(`Water mask not found: ${wmAbs}`);
    filesToServe['/water_mask'] = wmAbs;
    hasWaterMask = true;
  }

  const margin = Number(args.margin ?? 0.03125);
  const config = {
    mode: 'slice',
    mapId,
    fullWidth: Number(args['full-width'] ?? 8192),
    fullHeight: Number(args['full-height'] ?? 4096),
    chunkWidth: Number(args['chunk-width'] ?? 1024),
    chunkHeight: Number(args['chunk-height'] ?? 512),
    uvLeft: args['uv-left'] !== undefined ? Number(args['uv-left']) : margin,
    uvRight: args['uv-right'] !== undefined ? Number(args['uv-right']) : 1 - margin,
    uvTop: args['uv-top'] !== undefined ? Number(args['uv-top']) : margin,
    uvBottom: args['uv-bottom'] !== undefined ? Number(args['uv-bottom']) : 1 - margin,
    centerV: args['center-v'] !== undefined ? Number(args['center-v']) : 0.5,
    stripPaper: Boolean(args['strip-paper']),
    quality: Number(args.quality ?? 0.88),
    format: args.format === 'png' ? 'png' : 'webp',
    hasWaterMask,
  };
  const result = await runWithBrowser(config, filesToServe, outDir);
  console.log(JSON.stringify({ outDir, ...result }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
