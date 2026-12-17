import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildIsoMapData } from '../packages/shared/dist/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_ASSETS_DIR = path.join(ROOT_DIR, 'apps/client/public/assets');
const ISO_OUT_DIR = path.join(PUBLIC_ASSETS_DIR, 'iso');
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

function exportStaticIsoMaps() {
  const mapsOutDir = path.join(ISO_OUT_DIR, 'maps');
  fs.mkdirSync(mapsOutDir, { recursive: true });
  for (const mapId of ['starter_village', 'taoxi_road']) {
    const data = buildIsoMapData(mapId);
    const outPath = path.join(mapsOutDir, `${mapId}.json`);
    fs.writeFileSync(outPath, JSON.stringify(data));
    console.log(`[bake-iso] Exported static map ${outPath} (${(fs.statSync(outPath).size / 1024).toFixed(1)} KB)`);
  }
}

async function main() {
  const browserPath = findBrowserExecutable();
  if (!browserPath) {
    throw new Error('Could not find Chrome or Edge executable for headless sprite baking.');
  }

  fs.mkdirSync(ISO_OUT_DIR, { recursive: true });
  exportStaticIsoMaps();

  let resolveBake;
  let rejectBake;
  const bakePromise = new Promise((res, rej) => {
    resolveBake = res;
    rejectBake = rej;
  });

  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
    try {
      if (req.method === 'GET' && reqUrl.pathname === '/baker.html') {
        const html = fs.readFileSync(path.join(__dirname, 'iso-baker.html'));
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(html);
        return;
      }
      if (req.method === 'GET' && reqUrl.pathname.startsWith('/assets/')) {
        serveFileSafe(PUBLIC_ASSETS_DIR, reqUrl.pathname.slice('/assets/'.length), res);
        return;
      }
      if (req.method === 'GET' && reqUrl.pathname.startsWith('/node_modules/three/')) {
        serveFileSafe(THREE_DIR, reqUrl.pathname.slice('/node_modules/three/'.length), res);
        return;
      }
      if (req.method === 'POST' && reqUrl.pathname === '/save') {
        const rel = reqUrl.searchParams.get('rel') ?? '';
        const target = path.resolve(ISO_OUT_DIR, rel);
        if (!rel || !target.startsWith(ISO_OUT_DIR)) {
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
        rejectBake(new Error(payload.error || 'Unknown baker error'));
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
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  const url = `http://127.0.0.1:${port}/baker.html`;
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'inksnow-iso-baker-'));

  console.log(`[bake-iso] Launching headless browser: ${browserPath}`);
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
      url,
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );

  let stderrTail = '';
  child.stderr.on('data', (d) => {
    stderrTail = (stderrTail + d.toString()).slice(-1500);
  });

  const timeout = setTimeout(() => {
    rejectBake(new Error(`Isometric baker timed out after 240s. stderr: ${stderrTail}`));
  }, 240_000);

  try {
    const summary = await bakePromise;
    console.log('[bake-iso] Success:', JSON.stringify(summary));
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
  console.error('[bake-iso] FAILED:', err);
  process.exit(1);
});
