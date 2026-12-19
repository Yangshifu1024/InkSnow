import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { MONSTER_TEMPLATES } from '../packages/shared/dist/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const SOURCE_MONSTERS_DIR = path.join(ROOT_DIR, 'assets/raw/monsters');
const PUBLIC_ASSETS_DIR = path.join(ROOT_DIR, 'apps/client/public/assets');
const ISO_MONSTERS_DIR = path.join(PUBLIC_ASSETS_DIR, 'iso/monsters');
const THREE_DIR = path.join(ROOT_DIR, 'node_modules/three');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.glb': 'model/gltf-binary',
  '.wasm': 'application/wasm',
};

const STARTER_MONSTER_SPECS = [
  {
    key: 'toad',
    glbRel: 'starter_village/toad_animated.glb',
    attackStyle: 'leap',
    walkMode: 'clip',
    desiredVisiblePx: 50,
    facingYawOffset: -Math.PI / 2,
  },
  {
    key: 'wild_cat',
    glbRel: 'starter_village/wild_cat_animated.glb',
    attackStyle: 'pounce',
    walkMode: 'clip',
    desiredVisiblePx: 56,
    facingYawOffset: -Math.PI / 2,
  },
  {
    key: 'fox',
    glbRel: 'starter_village/fox_animated.glb',
    attackStyle: 'pounce',
    walkMode: 'clip',
    desiredVisiblePx: 62,
    facingYawOffset: -Math.PI / 2,
  },
  {
    key: 'boar',
    glbRel: 'starter_village/boar_animated.glb',
    attackStyle: 'gore',
    walkMode: 'clip',
    desiredVisiblePx: 70,
    facingYawOffset: -Math.PI / 2,
  },
  {
    key: 'grey_wolf',
    glbRel: 'starter_village/grey_wolf_animated.glb',
    attackStyle: 'pounce',
    walkMode: 'clip',
    desiredVisiblePx: 76,
    facingYawOffset: -Math.PI / 2,
  },
  {
    key: 'mad_bull',
    glbRel: 'starter_village/mad_bull_animated.glb',
    attackStyle: 'gore',
    walkMode: 'clip',
    desiredVisiblePx: 108,
    facingYawOffset: -Math.PI / 2,
  },
  {
    key: 'taoxi_bandit',
    glbRel: 'taoxi_road/taoxi_bandit_animated.glb',
    attackStyle: 'pounce',
    walkMode: 'clip',
    clipMap: { idle: 0, run: 1, attack: 2 },
    desiredVisiblePx: 78,
    facingYawOffset: -Math.PI / 2,
  },
  {
    key: 'taoxi_patrol',
    glbRel: 'taoxi_road/taoxi_patrol_animated.glb',
    attackStyle: 'pounce',
    walkMode: 'clip',
    clipMap: { idle: 0, run: 1, attack: 2 },
    desiredVisiblePx: 80,
    facingYawOffset: -Math.PI / 2,
  },
  {
    key: 'taoxi_chieftain',
    glbRel: 'taoxi_road/taoxi_chieftain_animated.glb',
    attackStyle: 'gore',
    walkMode: 'clip',
    clipMap: { idle: 0, run: 1, attack: 2 },
    desiredVisiblePx: 98,
    facingYawOffset: -Math.PI / 2,
  },
  {
    key: 'taoxi_leopard',
    glbRel: 'taoxi_road/taoxi_leopard_animated.glb',
    attackStyle: 'pounce',
    walkMode: 'clip',
    desiredVisiblePx: 74,
    facingYawOffset: -Math.PI / 2,
  },
];

function parseArgs(argv) {
  let filter = '';
  let frameSize = 192;
  let previewOut = '';
  let dryRun = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--filter' && i + 1 < argv.length) {
      filter = argv[++i];
    } else if (a.startsWith('--filter=')) {
      filter = a.slice('--filter='.length);
    } else if (a === '--frame-size' && i + 1 < argv.length) {
      frameSize = Number(argv[++i]) || 192;
    } else if (a.startsWith('--frame-size=')) {
      frameSize = Number(a.slice('--frame-size='.length)) || 192;
    } else if (a === '--preview' && i + 1 < argv.length) {
      previewOut = argv[++i];
    } else if (a.startsWith('--preview=')) {
      previewOut = a.slice('--preview='.length);
    } else if (a === '--dry-run') {
      dryRun = true;
    }
  }
  return { filter, frameSize, previewOut, dryRun };
}

function findBrowserExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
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
  res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream' });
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

async function main() {
  const { filter, frameSize, previewOut, dryRun } = parseArgs(process.argv.slice(2));
  const tokens = filter ? filter.split(',').map((s) => s.trim()).filter(Boolean) : [];
  const specs = STARTER_MONSTER_SPECS.filter((sp) => {
    const glbPath = path.join(SOURCE_MONSTERS_DIR, sp.glbRel);
    if (!fs.existsSync(glbPath)) return false;
    if (tokens.length === 0) return true;
    return tokens.some((t) => sp.key.includes(t));
  }).map((sp) => ({
    ...sp,
    glbUrl: `/source-monsters/${sp.glbRel}`,
    tplScale: MONSTER_TEMPLATES[sp.key]?.scale ?? 1.0,
  }));

  const browserPath = findBrowserExecutable();
  if (dryRun) {
    console.log(JSON.stringify({ browserPath, frameSize, specs }, null, 2));
    return;
  }
  if (!browserPath) {
    throw new Error('Could not find Chrome/Edge executable.');
  }
  if (specs.length === 0) {
    throw new Error('No monster GLB specs discovered in assets/raw/monsters/.');
  }

  fs.mkdirSync(ISO_MONSTERS_DIR, { recursive: true });

  let resolveBake;
  let rejectBake;
  const bakePromise = new Promise((res, rej) => {
    resolveBake = res;
    rejectBake = rej;
  });

  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
    try {
      if (req.method === 'GET' && reqUrl.pathname === '/specs') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            frameSize,
            wantPreview: Boolean(previewOut),
            specs,
          }),
        );
        return;
      }
      if (req.method === 'GET' && reqUrl.pathname === '/baker.html') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(fs.readFileSync(path.join(__dirname, 'iso-monster-baker.html')));
        return;
      }
      if (req.method === 'GET' && reqUrl.pathname === '/manifest') {
        const mfPath = path.join(ISO_MONSTERS_DIR, 'monsters_manifest.json');
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(fs.existsSync(mfPath) ? fs.readFileSync(mfPath) : '{}');
        return;
      }
      if (req.method === 'GET' && reqUrl.pathname.startsWith('/source-monsters/')) {
        serveFileSafe(SOURCE_MONSTERS_DIR, reqUrl.pathname.slice('/source-monsters/'.length), res);
        return;
      }
      if (req.method === 'GET' && reqUrl.pathname.startsWith('/node_modules/three/')) {
        serveFileSafe(THREE_DIR, reqUrl.pathname.slice('/node_modules/three/'.length), res);
        return;
      }
      if (req.method === 'POST' && reqUrl.pathname === '/save') {
        const rel = reqUrl.searchParams.get('rel') ?? '';
        if (rel === '__preview__' && previewOut) {
          const body = await readJsonBody(req);
          fs.mkdirSync(path.dirname(previewOut), { recursive: true });
          fs.writeFileSync(previewOut, Buffer.from(body.content, 'base64'));
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end('{"ok":true}');
          return;
        }
        const target = path.resolve(ISO_MONSTERS_DIR, rel);
        if (!rel || !target.startsWith(ISO_MONSTERS_DIR)) {
          res.writeHead(400);
          res.end('Invalid rel path');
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
        resolveBake(summary);
        return;
      }
      if (req.method === 'POST' && reqUrl.pathname === '/error') {
        const payload = await readJsonBody(req);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{"ok":true}');
        rejectBake(new Error(payload.error || 'Unknown monster baker error'));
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
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'inksnow-monster-baker-'));

  console.log(`[bake-monsters] Launching headless browser (${specs.length} monsters)...`);
  const child = spawn(
    browserPath,
    [
      '--headless=new',
      '--disable-gpu-sandbox',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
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
    rejectBake(new Error(`Monster baker timed out after 180s. stderr: ${stderrTail}`));
  }, 180_000);

  try {
    const summary = await bakePromise;
    console.log('[bake-monsters] Complete:', JSON.stringify(summary));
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
  console.error('[bake-monsters] FAILED:', err);
  process.exit(1);
});
