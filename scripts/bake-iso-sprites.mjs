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
const PROCESSED_ASSETS_DIR = path.join(ROOT_DIR, 'assets/processed');
const SOURCE_CLOAKS_DIR = path.join(ROOT_DIR, 'assets/raw/cloaks');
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

function parseArgs(argv) {
  let filter = '';
  let dryRun = false;
  let pixelArt = false;
  let splitWeapon = false;
  let splitCloak = false;
  let cloaksOnly = false;
  let cloakPreviewOut = '';
  let frameSize = 0;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--filter' && i + 1 < argv.length) {
      filter = argv[++i];
    } else if (a.startsWith('--filter=')) {
      filter = a.slice('--filter='.length);
    } else if (a === '--dry-run') {
      dryRun = true;
    } else if (a === '--pixel') {
      pixelArt = true;
    } else if (a === '--split-weapon') {
      splitWeapon = true;
    } else if (a === '--split-cloak') {
      splitCloak = true;
    } else if (a === '--cloaks-only') {
      cloaksOnly = true;
    } else if (a === '--cloak-preview' && i + 1 < argv.length) {
      cloakPreviewOut = argv[++i];
    } else if (a.startsWith('--cloak-preview=')) {
      cloakPreviewOut = a.slice('--cloak-preview='.length);
    } else if (a === '--frame-size' && i + 1 < argv.length) {
      frameSize = Number(argv[++i]) || 0;
    } else if (a.startsWith('--frame-size=')) {
      frameSize = Number(a.slice('--frame-size='.length)) || 0;
    }
  }
  const resolvedFrameSize =
    Number.isInteger(frameSize) && frameSize > 0 ? frameSize : pixelArt ? 96 : 256;
  return {
    filter,
    dryRun,
    pixelArt,
    splitWeapon,
    splitCloak,
    cloaksOnly,
    cloakPreviewOut,
    frameSize: resolvedFrameSize,
  };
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
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

const SECT_ORDER = ['blade', 'sword', 'spear', 'medic', 'bow', 'twinblade'];
const CHAR_GLB_RE = /^(blade|sword|spear|medic|bow|twinblade)_(male|female)_(t0|t[1-5]_(?:righteous|evil))\.glb$/;
const WEAPON_GLB_RE = /^(blade|sword|spear|medic|bow|twinblade)_wp_(t0|t[1-5]_(?:righteous|evil)|lv1|lv(?:10|20|30|40|50|60|70|80|90|100)_(?:righteous|evil))\.glb$/;

const TIER_WEAPON_SCALE = {
  t0: 0.9,
  t1_righteous: 1.0,
  t1_evil: 1.0,
  t2_righteous: 1.12,
  t2_evil: 1.12,
  t3_righteous: 1.24,
  t3_evil: 1.24,
  t4_righteous: 1.36,
  t4_evil: 1.36,
  t5_righteous: 1.5,
  t5_evil: 1.5,
  lv1: 0.9,
  lv10_righteous: 0.98,
  lv10_evil: 0.98,
  lv20_righteous: 1.05,
  lv20_evil: 1.05,
  lv30_righteous: 1.12,
  lv30_evil: 1.12,
  lv40_righteous: 1.19,
  lv40_evil: 1.19,
  lv50_righteous: 1.26,
  lv50_evil: 1.26,
  lv60_righteous: 1.33,
  lv60_evil: 1.33,
  lv70_righteous: 1.4,
  lv70_evil: 1.4,
  lv80_righteous: 1.47,
  lv80_evil: 1.47,
  lv90_righteous: 1.54,
  lv90_evil: 1.54,
  lv100_righteous: 1.62,
  lv100_evil: 1.62,
};

const STARTER_WEAPON_VARIANTS = [];

function parseFilterTokens(filterPrefix = '') {
  if (!filterPrefix) return [];
  return String(filterPrefix)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function matchesCharFilter(key, tokens) {
  if (tokens.length === 0) return true;
  return tokens.some((tok) => key.startsWith(tok));
}

function matchesWeaponFilter(key, sect, tokens) {
  if (tokens.length === 0) return true;
  return tokens.some(
    (tok) => key.startsWith(tok) || tok === sect || tok === `${sect}_`,
  );
}

function tierRank(tier) {
  if (tier === 't0' || tier === 'lv1') return 0;
  const lvM = tier.match(/^lv(\d+)_(righteous|evil)$/);
  if (lvM) return Number(lvM[1]) * 10 + (lvM[2] === 'righteous' ? 1 : 2);
  const m = tier.match(/^t(\d+)_(righteous|evil)$/);
  return m ? Number(m[1]) * 10 + (m[2] === 'righteous' ? 1 : 2) : 99;
}

function discoverWeaponSpecs(filterPrefix = '') {
  const weaponsRoot = path.join(PROCESSED_ASSETS_DIR, 'weapons');
  const charsDir = path.join(PROCESSED_ASSETS_DIR, 'characters');
  if (!fs.existsSync(weaponsRoot) || !fs.existsSync(charsDir)) return [];

  const filterTokens = parseFilterTokens(filterPrefix);
  const charFiles = fs.readdirSync(charsDir);
  const parsed = [];

  for (const sect of SECT_ORDER) {
    const sectDir = path.join(weaponsRoot, sect);
    if (!fs.existsSync(sectDir) || !fs.statSync(sectDir).isDirectory()) continue;

    for (const fileName of fs.readdirSync(sectDir)) {
      const m = fileName.match(WEAPON_GLB_RE);
      if (!m) continue;
      const key = fileName.slice(0, -4);
      const [, parsedSect, tier] = m;
      if (parsedSect !== sect) continue;

      if (!matchesWeaponFilter(key, sect, filterTokens)) {
        continue;
      }

      const preferredDriver = `${sect}_male_t0.glb`;
      const driverFile = fs.existsSync(path.join(charsDir, preferredDriver))
        ? preferredDriver
        : charFiles.find((cf) => cf.startsWith(`${sect}_`) && cf.endsWith('.glb'));
      if (!driverFile) continue;

      parsed.push({
        key,
        sect,
        tier,
        driverFile,
        weaponRel: `weapons/${sect}/${key}.glb`,
        scaleMultiplier: TIER_WEAPON_SCALE[tier] ?? 1,
        colorGrade: null,
      });
    }
  }

  for (const variant of STARTER_WEAPON_VARIANTS) {
    if (!matchesWeaponFilter(variant.key, variant.sect, filterTokens)) continue;
    const weaponRel = `weapons/${variant.sect}/${variant.baseWeaponKey}.glb`;
    if (!fs.existsSync(path.join(PROCESSED_ASSETS_DIR, weaponRel))) continue;
    const preferredDriver = `${variant.sect}_male_t0.glb`;
    const driverFile = fs.existsSync(path.join(charsDir, preferredDriver))
      ? preferredDriver
      : charFiles.find((cf) => cf.startsWith(`${variant.sect}_`) && cf.endsWith('.glb'));
    if (!driverFile) continue;

    parsed.push({
      key: variant.key,
      sect: variant.sect,
      tier: variant.tier,
      driverFile,
      weaponRel,
      scaleMultiplier: variant.scaleMultiplier ?? 1,
      colorGrade: variant.colorGrade ?? null,
    });
  }

  parsed.sort((a, b) => {
    const sa = SECT_ORDER.indexOf(a.sect);
    const sb = SECT_ORDER.indexOf(b.sect);
    if (sa !== sb) return sa - sb;
    const ta = tierRank(a.tier);
    const tb = tierRank(b.tier);
    if (ta !== tb) return ta - tb;
    return a.key.localeCompare(b.key);
  });

  return parsed.map(({ key, sect, tier, driverFile, weaponRel, scaleMultiplier, colorGrade }) => {
    const sectSlashRel = `animations/humanoid/${sect}/slash_01.json`;
    const slashUrl = fs.existsSync(path.join(PROCESSED_ASSETS_DIR, sectSlashRel))
      ? `/assets/${sectSlashRel}`
      : '/assets/animations/humanoid/blade/slash_01.json';
    const weaponHand = sect === 'twinblade' ? 'dual' : sect === 'bow' ? 'left' : 'right';
    return {
      key,
      sect,
      tier,
      driverCharUrl: `/assets/characters/${driverFile}`,
      weaponUrl: `/assets/${weaponRel}`,
      slashUrl,
      weaponHand,
      scaleMultiplier,
      colorGrade,
    };
  });
}

const CLOAK_GLB_RE = /^cloak_t([1-6])_(righteous|evil)(_raw)?\.glb$/;
const CLOAK_TARGET_HEIGHT_BY_TIER = {
  1: 0.56,
  2: 0.6,
  3: 0.64,
  4: 0.68,
  5: 0.72,
  6: 0.76,
};

const CLOAK_YAW_OFFSET_DEFAULT = -Math.PI / 2;

function discoverCloakSpecs(filterPrefix = '') {
  const charsDir = path.join(PROCESSED_ASSETS_DIR, 'characters');
  if (!fs.existsSync(SOURCE_CLOAKS_DIR) || !fs.existsSync(charsDir)) return [];

  const filterTokens = parseFilterTokens(filterPrefix);
  const charFiles = fs.readdirSync(charsDir);
  const preferredDriver = 'blade_male_t0.glb';
  const driverFile = fs.existsSync(path.join(charsDir, preferredDriver))
    ? preferredDriver
    : charFiles.find((cf) => cf.endsWith('.glb'));
  if (!driverFile) return [];

  const byKey = new Map();
  for (const fileName of fs.readdirSync(SOURCE_CLOAKS_DIR)) {
    const m = fileName.match(CLOAK_GLB_RE);
    if (!m) continue;
    const tier = Number(m[1]);
    const faction = m[2];
    const isRaw = Boolean(m[3]);
    const key = `cloak_t${tier}_${faction}`;
    if (
      filterTokens.length > 0 &&
      !filterTokens.some((tok) => key.startsWith(tok) || tok === faction || tok === 'cloak')
    ) {
      continue;
    }
    const existing = byKey.get(key);
    if (!existing || (existing.isRaw && !isRaw)) {
      byKey.set(key, { key, tier, faction, fileName, isRaw });
    }
  }

  return [...byKey.values()]
    .sort((a, b) => {
      if (a.tier !== b.tier) return a.tier - b.tier;
      return a.faction === b.faction ? 0 : a.faction === 'righteous' ? -1 : 1;
    })
    .map(({ key, tier, faction, fileName }) => ({
      key,
      tier,
      faction,
      driverCharUrl: `/assets/characters/${driverFile}`,
      cloakUrl: `/source-cloaks/${fileName}`,
      slashUrl: '/assets/animations/humanoid/blade/slash_01.json',
      targetHeightM: CLOAK_TARGET_HEIGHT_BY_TIER[tier] ?? 0.86,
      cloakYawOffset: CLOAK_YAW_OFFSET_DEFAULT,
    }));
}

function discoverCharSpecs(filterPrefix = '') {
  const charsDir = path.join(PROCESSED_ASSETS_DIR, 'characters');
  if (!fs.existsSync(charsDir)) return [];

  const filterTokens = parseFilterTokens(filterPrefix);
  const parsed = [];
  for (const fileName of fs.readdirSync(charsDir)) {
    const m = fileName.match(CHAR_GLB_RE);
    if (!m) continue;
    const key = fileName.slice(0, -4);
    if (!matchesCharFilter(key, filterTokens)) continue;
    const [, sect, gender, tier] = m;
    parsed.push({ key, sect, gender, tier });
  }

  parsed.sort((a, b) => {
    const sa = SECT_ORDER.indexOf(a.sect);
    const sb = SECT_ORDER.indexOf(b.sect);
    if (sa !== sb) return sa - sb;
    const ta = tierRank(a.tier);
    const tb = tierRank(b.tier);
    if (ta !== tb) return ta - tb;
    if (a.gender !== b.gender) return a.gender === 'male' ? -1 : 1;
    return a.key.localeCompare(b.key);
  });

  return parsed.map(({ key, sect, tier }) => {
    const weaponRel = `weapons/${sect}/${sect}_wp_${tier}.glb`;
    const weaponUrl = fs.existsSync(path.join(PROCESSED_ASSETS_DIR, weaponRel))
      ? `/assets/${weaponRel}`
      : null;

    const sectSlashRel = `animations/humanoid/${sect}/slash_01.json`;
    const slashUrl = fs.existsSync(path.join(PROCESSED_ASSETS_DIR, sectSlashRel))
      ? `/assets/${sectSlashRel}`
      : '/assets/animations/humanoid/blade/slash_01.json';

    const weaponHand = sect === 'twinblade' ? 'dual' : sect === 'bow' ? 'left' : 'right';
    return {
      key,
      sect,
      charUrl: `/assets/characters/${key}.glb`,
      weaponUrl,
      slashUrl,
      weaponHand,
    };
  });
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
  const {
    filter,
    dryRun,
    pixelArt,
    splitWeapon,
    splitCloak,
    cloaksOnly,
    cloakPreviewOut,
    frameSize,
  } = parseArgs(process.argv.slice(2));
  const browserPath = findBrowserExecutable();
  const specs = cloaksOnly ? [] : discoverCharSpecs(filter);
  const weaponSpecs = cloaksOnly || !splitWeapon ? [] : discoverWeaponSpecs(filter);
  const cloakSpecs = splitCloak || cloaksOnly ? discoverCloakSpecs(filter) : [];

  if (dryRun) {
    console.log(
      JSON.stringify(
        {
          browserPath,
          filter: filter || null,
          pixelArt,
          splitWeapon,
          splitCloak,
          cloaksOnly,
          frameSize,
          specsCount: specs.length,
          specs,
          weaponSpecsCount: weaponSpecs.length,
          weaponSpecs,
          cloakSpecsCount: cloakSpecs.length,
          cloakSpecs,
        },
        null,
        2,
      ),
    );
    return;
  }

  if (!browserPath) {
    throw new Error(
      'Could not find Chrome or Edge executable for headless sprite baking (set CHROME_PATH if installed elsewhere).',
    );
  }

  fs.mkdirSync(ISO_OUT_DIR, { recursive: true });
  if (!cloaksOnly) {
    exportStaticIsoMaps();
  }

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
            filter: filter || null,
            pixelArt,
            splitWeapon,
            splitCloak,
            cloaksOnly,
            wantCloakPreview: Boolean(cloakPreviewOut),
            frameSize,
            specs,
            weaponSpecs,
            cloakSpecs,
          }),
        );
        return;
      }
      if (req.method === 'GET' && reqUrl.pathname === '/baker.html') {
        const html = fs.readFileSync(path.join(__dirname, 'iso-baker.html'));
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(html);
        return;
      }
      if (
        req.method === 'GET' &&
        (reqUrl.pathname.startsWith('/assets/characters/') ||
          reqUrl.pathname.startsWith('/assets/weapons/') ||
          reqUrl.pathname.startsWith('/assets/cloaks/') ||
          reqUrl.pathname.startsWith('/assets/animations/'))
      ) {
        serveFileSafe(PROCESSED_ASSETS_DIR, reqUrl.pathname.slice('/assets/'.length), res);
        return;
      }
      if (req.method === 'GET' && reqUrl.pathname.startsWith('/assets/')) {
        serveFileSafe(PUBLIC_ASSETS_DIR, reqUrl.pathname.slice('/assets/'.length), res);
        return;
      }
      if (req.method === 'GET' && reqUrl.pathname.startsWith('/source-cloaks/')) {
        serveFileSafe(SOURCE_CLOAKS_DIR, reqUrl.pathname.slice('/source-cloaks/'.length), res);
        return;
      }
      if (req.method === 'GET' && reqUrl.pathname.startsWith('/node_modules/three/')) {
        serveFileSafe(THREE_DIR, reqUrl.pathname.slice('/node_modules/three/'.length), res);
        return;
      }
      if (req.method === 'POST' && reqUrl.pathname === '/save') {
        const rel = reqUrl.searchParams.get('rel') ?? '';
        if (rel === '__cloak_preview__' && cloakPreviewOut) {
          const body = await readJsonBody(req);
          fs.mkdirSync(path.dirname(cloakPreviewOut), { recursive: true });
          fs.writeFileSync(cloakPreviewOut, Buffer.from(body.content, 'base64'));
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end('{"ok":true}');
          return;
        }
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

  const timeoutMs = Math.max(
    300_000,
    (specs.length + weaponSpecs.length + cloakSpecs.length) * 18_000,
  );
  const timeout = setTimeout(() => {
    rejectBake(new Error(`Isometric baker timed out after ${Math.round(timeoutMs / 1000)}s. stderr: ${stderrTail}`));
  }, timeoutMs);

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
