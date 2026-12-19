import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const WEAPON_MODELS_DIR = path.join(ROOT_DIR, 'assets/processed/weapons');
const OUT_ICONS_DIR = path.join(ROOT_DIR, 'apps/client/public/assets/iso/icons/weapons');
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

const WEAPON_ICON_SPECS = [
  { key: 'wood_blade', glbRel: 'blade/blade_wp_lv1.glb' },
  { key: 'sword_wp_t0', glbRel: 'sword/sword_wp_t0.glb' },
  ...[10, 20, 30, 40, 50, 60, 70, 80, 90, 100].flatMap((lv) => [
    { key: `blade_wp_lv${lv}_righteous`, glbRel: `blade/blade_wp_lv${lv}_righteous.glb` },
    { key: `blade_wp_lv${lv}_evil`, glbRel: `blade/blade_wp_lv${lv}_evil.glb` },
  ]),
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
  const browserPath = findBrowserExecutable();
  if (!browserPath) {
    throw new Error('Could not find Chrome/Chromium/Edge executable.');
  }

  const specs = WEAPON_ICON_SPECS.map((sp) => {
    const fullPath = path.join(WEAPON_MODELS_DIR, sp.glbRel);
    if (!fs.existsSync(fullPath)) {
      throw new Error(`Missing weapon GLB: ${fullPath}`);
    }
    return {
      key: sp.key,
      glbUrl: `/models/${sp.glbRel}`,
    };
  });

  fs.mkdirSync(OUT_ICONS_DIR, { recursive: true });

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
        res.end(JSON.stringify({ iconSize: 128, specs }));
        return;
      }
      if (req.method === 'GET' && reqUrl.pathname === '/baker.html') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(fs.readFileSync(path.join(__dirname, 'iso-weapon-icon-baker.html')));
        return;
      }
      if (req.method === 'GET' && reqUrl.pathname.startsWith('/models/')) {
        serveFileSafe(WEAPON_MODELS_DIR, reqUrl.pathname.slice('/models/'.length), res);
        return;
      }
      if (req.method === 'GET' && reqUrl.pathname.startsWith('/node_modules/three/')) {
        serveFileSafe(THREE_DIR, reqUrl.pathname.slice('/node_modules/three/'.length), res);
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
        rejectDone(new Error(payload.error || 'Unknown weapon icon baker error'));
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
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'inksnow-weapon-icon-baker-'));

  console.log(`[bake-weapon-icons] Launching headless Chrome for ${specs.length} weapon icons...`);
  const child = spawn(
    browserPath,
    [
      '--headless=new',
      '--no-sandbox',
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
    rejectDone(new Error(`Weapon icon baker timed out after 120s. stderr: ${stderrTail}`));
  }, 120_000);

  try {
    const summary = await donePromise;
    console.log('[bake-weapon-icons] Complete:', JSON.stringify(summary));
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
  console.error('[bake-weapon-icons] FAILED:', err);
  process.exit(1);
});
