import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

globalThis.window = { URL: { createObjectURL: () => '' } };
globalThis.document = {
  createElementNS: () => ({ addEventListener: () => {}, setAttribute: () => {}, style: {} }),
};
globalThis.self = globalThis;
globalThis.createImageBitmap = async () => ({ width: 1, height: 1, close() {} });
globalThis.Image = class {
  height = 1;
  onload = null;
  onerror = null;
  set src(_v) {
    queueMicrotask(() => {
      this.onload?.();
    });
  }
};

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const GLTF_TRANSFORM_BIN = path.join(ROOT_DIR, 'node_modules/@gltf-transform/cli/bin/cli.js');
const ADD_SOCKETS_SCRIPT = path.join(__dirname, 'add-hand-sockets-glb.mjs');
const CALIBRATE_WEAPON_SCRIPT = path.join(__dirname, 'calibrate-weapon-glb.mjs');

const CHAR_MAX_BYTES = 1.5 * 1024 * 1024;
const WEAPON_MAX_BYTES = 500 * 1024;
const CLOAK_MAX_BYTES = 500 * 1024;
const MTIME_CHECKOUT_GRACE_MS = 10_000;

const SECTS = ['blade', 'sword', 'spear', 'medic', 'bow', 'twinblade'];
const MIXAMO_REQUIRED_BONES = [
  'mixamorigHips',
  'mixamorigRightHand',
  'mixamorigLeftHand',
  'mixamorigSpine2',
];

function printHelp() {
  console.log(`Usage:
  pnpm process:tripo --inspect <model.glb>
  pnpm process:tripo character <input_rigged.glb> <public_out.glb>
  pnpm process:tripo weapon <input_raw.glb> <public_out.glb> [--grip-frac 0.14]
  pnpm process:tripo cloak <input_raw.glb> <public_out.glb>
  pnpm process:tripo sync-all [--sect <blade|sword|spear|medic|bow|twinblade|cloaks>] [--force]

Notes:
  - Uses local @gltf-transform/cli directly via Node (works identically on macOS/Windows/Linux).
  - character forces --prune false so Mixamo leaf bones are never stripped, injects weapon_socket_r/l, and enforces <= 1.5 MB.
  - weapon enforces <= 500 KB and runs calibrate-weapon-glb.mjs (grip at origin, tip along +Y).`);
}

function runNodeScript(scriptPath, args) {
  const res = spawnSync(process.execPath, [scriptPath, ...args], {
    cwd: ROOT_DIR,
    encoding: 'utf8',
  });
  if (res.status !== 0) {
    const detail = (res.stderr || res.stdout || '').trim();
    throw new Error(`Command failed (${path.basename(scriptPath)} ${args.join(' ')}): ${detail}`);
  }
  return res.stdout?.trim() ?? '';
}

function normalizeNodeName(name) {
  return typeof name === 'string' ? name.replace(/:/g, '') : '';
}

function getBone(scene, targetName) {
  let hit = null;
  scene.traverse((obj) => {
    if (!hit && normalizeNodeName(obj.name) === targetName) {
      hit = obj;
    }
  });
  return hit;
}

function countSceneTriangles(scene) {
  let tris = 0;
  scene.traverse((obj) => {
    if (obj.isMesh && obj.geometry) {
      const geom = obj.geometry;
      if (geom.index) {
        tris += geom.index.count / 3;
      } else if (geom.attributes?.position) {
        tris += geom.attributes.position.count / 3;
      }
    }
  });
  return Math.round(tris);
}

let cachedLoader = null;
async function getLoader() {
  if (!cachedLoader) {
    await MeshoptDecoder.ready;
    cachedLoader = new GLTFLoader();
    cachedLoader.setMeshoptDecoder(MeshoptDecoder);
  }
  return cachedLoader;
}

async function inspectGlb(filePath) {
  const resolved = path.resolve(ROOT_DIR, filePath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`File not found: ${resolved}`);
  }
  const stat = fs.statSync(resolved);
  const buf = fs.readFileSync(resolved);
  const loader = await getLoader();
  const gltf = await loader.parseAsync(
    buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
    '',
  );
  gltf.scene.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(gltf.scene);
  const height = Number((box.max.y - box.min.y).toFixed(4));
  const triangles = countSceneTriangles(gltf.scene);
  const animations = (gltf.animations ?? []).length;

  const missingBones = MIXAMO_REQUIRED_BONES.filter((b) => !getBone(gltf.scene, b));
  const hasMixamoRig = missingBones.length === 0;
  const hasHandSockets = Boolean(
    getBone(gltf.scene, 'weapon_socket_r') && getBone(gltf.scene, 'weapon_socket_l'),
  );

  const worldY = (name) => {
    const node = getBone(gltf.scene, name);
    if (!node) return null;
    const v = new THREE.Vector3();
    node.getWorldPosition(v);
    return v.y;
  };

  const hipsRaw = worldY('mixamorigHips');
  const neckRaw = worldY('mixamorigNeck');
  const headTopRaw = worldY('mixamorigHeadTop_End');

  const normY = (raw) =>
    raw !== null && height > 0 ? Number(((raw - box.min.y) / height).toFixed(4)) : null;

  const hipsY = normY(hipsRaw);
  const neckY = normY(neckRaw);
  const headTopY = normY(headTopRaw);
  const approxHeadRatio =
    neckRaw !== null && headTopRaw !== null && headTopRaw - neckRaw > 0.01
      ? Number(((headTopRaw - box.min.y) / (headTopRaw - neckRaw)).toFixed(2))
      : null;

  const notes = [];
  let proportionStatus = 'N/A';
  if (hasMixamoRig) {
    const issues = [];
    if (hipsY !== null && (hipsY < 0.32 || hipsY > 0.43)) {
      issues.push(`hipsY=${hipsY} out of [0.32, 0.43]`);
    }
    if (neckY !== null && (neckY < 0.51 || neckY > 0.62)) {
      issues.push(`neckY=${neckY} out of [0.51, 0.62]`);
    }
    if (headTopY !== null && (headTopY < 0.65 || headTopY > 0.76)) {
      issues.push(`headTopY=${headTopY} out of [0.65, 0.76]`);
    }
    if (approxHeadRatio !== null && (approxHeadRatio < 4.1 || approxHeadRatio > 5.8)) {
      issues.push(`approxHeadRatio=${approxHeadRatio} out of [4.1, 5.8]`);
    }
    if (issues.length > 0) {
      proportionStatus = 'WARN';
      notes.push(`Potential proportion drift (check against blade_male_t0 ruler): ${issues.join('; ')}`);
    } else {
      proportionStatus = 'PASS';
    }
  }
  if (animations > 0) {
    notes.push(`Expected 0 embedded animations, found ${animations}`);
  }
  if (triangles > 25000) {
    notes.push(`Triangles (${triangles}) exceed 25,000 hard limit`);
  }

  return {
    file: path.relative(ROOT_DIR, resolved).split(path.sep).join('/'),
    sizeBytes: stat.size,
    sizeKB: Number((stat.size / 1024).toFixed(1)),
    triangles,
    animations,
    hasMixamoRig,
    missingBones,
    hasHandSockets,
    bboxMinY: Number(box.min.y.toFixed(4)),
    bboxMaxY: Number(box.max.y.toFixed(4)),
    height,
    hipsY,
    neckY,
    headTopY,
    approxHeadRatio,
    proportionStatus,
    notes,
  };
}

async function processCharacter(inputArg, outputArg) {
  const inputPath = path.resolve(ROOT_DIR, inputArg);
  const outputPath = path.resolve(ROOT_DIR, outputArg);
  const rawReport = await inspectGlb(inputPath);

  if (!rawReport.hasMixamoRig) {
    throw new Error(
      `${rawReport.file} missing required Mixamo 53-bone nodes: [${rawReport.missingBones.join(', ')}]`,
    );
  }
  if (rawReport.animations > 0) {
    throw new Error(
      `${rawReport.file} contains ${rawReport.animations} embedded animations (must export static rigged GLB with animations: 0)`,
    );
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'inksnow-tripo-char-'));
  try {
    const tmpOpt = path.join(tmpDir, 'opt.glb');
    const tmpSock = path.join(tmpDir, 'sock.glb');

    runNodeScript(GLTF_TRANSFORM_BIN, [
      'optimize',
      inputPath,
      tmpOpt,
      '--compress',
      'meshopt',
      '--texture-compress',
      'webp',
      '--texture-size',
      '2048',
      '--prune',
      'false',
    ]);

    if (fs.statSync(tmpOpt).size > CHAR_MAX_BYTES) {
      runNodeScript(GLTF_TRANSFORM_BIN, [
        'optimize',
        inputPath,
        tmpOpt,
        '--compress',
        'meshopt',
        '--texture-compress',
        'webp',
        '--texture-size',
        '1024',
        '--prune',
        'false',
      ]);
    }

    runNodeScript(ADD_SOCKETS_SCRIPT, [tmpOpt, tmpSock]);
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.copyFileSync(tmpSock, outputPath);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  const finalReport = await inspectGlb(outputPath);
  if (finalReport.sizeBytes > CHAR_MAX_BYTES) {
    throw new Error(`Character size ${finalReport.sizeKB} KB exceeds 1536 KB budget: ${finalReport.file}`);
  }
  if (finalReport.triangles > 25000) {
    throw new Error(`Character triangles ${finalReport.triangles} exceed 25,000 cap: ${finalReport.file}`);
  }
  if (!finalReport.hasHandSockets) {
    throw new Error(`Missing weapon_socket_r/l after processing: ${finalReport.file}`);
  }
  return finalReport;
}

async function processWeapon(inputArg, outputArg, gripFrac = 0.14) {
  const inputPath = path.resolve(ROOT_DIR, inputArg);
  const outputPath = path.resolve(ROOT_DIR, outputArg);
  if (!fs.existsSync(inputPath)) {
    throw new Error(`File not found: ${inputPath}`);
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'inksnow-tripo-wp-'));
  try {
    const tmpOpt = path.join(tmpDir, 'opt.glb');
    const tmpCal = path.join(tmpDir, 'cal.glb');

    runNodeScript(GLTF_TRANSFORM_BIN, [
      'optimize',
      inputPath,
      tmpOpt,
      '--compress',
      'meshopt',
      '--texture-compress',
      'webp',
      '--texture-size',
      '1024',
    ]);

    if (fs.statSync(tmpOpt).size > WEAPON_MAX_BYTES) {
      runNodeScript(GLTF_TRANSFORM_BIN, [
        'optimize',
        inputPath,
        tmpOpt,
        '--compress',
        'meshopt',
        '--texture-compress',
        'webp',
        '--texture-size',
        '512',
      ]);
    }

    runNodeScript(CALIBRATE_WEAPON_SCRIPT, [tmpOpt, tmpCal, '--grip-frac', String(gripFrac)]);
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.copyFileSync(tmpCal, outputPath);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  const finalReport = await inspectGlb(outputPath);
  if (finalReport.sizeBytes > WEAPON_MAX_BYTES) {
    throw new Error(`Weapon size ${finalReport.sizeKB} KB exceeds 500 KB budget: ${finalReport.file}`);
  }
  const minTopY = gripFrac >= 0.45 ? 0.35 : 0.5;
  if (!(finalReport.bboxMinY < 0 && finalReport.bboxMaxY > minTopY)) {
    throw new Error(
      `Weapon calibration out of bounds (bboxMinY=${finalReport.bboxMinY}, bboxMaxY=${finalReport.bboxMaxY}): ${finalReport.file}`,
    );
  }
  return finalReport;
}

async function processCloak(inputArg, outputArg) {
  const inputPath = path.resolve(ROOT_DIR, inputArg);
  const outputPath = path.resolve(ROOT_DIR, outputArg);
  if (!fs.existsSync(inputPath)) {
    throw new Error(`File not found: ${inputPath}`);
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'inksnow-tripo-cloak-'));
  try {
    const tmpOpt = path.join(tmpDir, 'opt.glb');
    runNodeScript(GLTF_TRANSFORM_BIN, [
      'optimize',
      inputPath,
      tmpOpt,
      '--compress',
      'meshopt',
      '--texture-compress',
      'webp',
      '--texture-size',
      '1024',
    ]);

    if (fs.statSync(tmpOpt).size > CLOAK_MAX_BYTES) {
      runNodeScript(GLTF_TRANSFORM_BIN, [
        'optimize',
        inputPath,
        tmpOpt,
        '--compress',
        'meshopt',
        '--texture-compress',
        'webp',
        '--texture-size',
        '512',
      ]);
    }

    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.copyFileSync(tmpOpt, outputPath);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  const finalReport = await inspectGlb(outputPath);
  if (finalReport.sizeBytes > CLOAK_MAX_BYTES) {
    throw new Error(`Cloak size ${finalReport.sizeKB} KB exceeds 500 KB budget: ${finalReport.file}`);
  }
  return finalReport;
}

async function isOutputUpToDate(srcPath, dstPath, kind) {
  if (!fs.existsSync(dstPath)) return false;
  const srcStat = fs.statSync(srcPath);
  const dstStat = fs.statSync(dstPath);
  if (dstStat.mtimeMs + MTIME_CHECKOUT_GRACE_MS < srcStat.mtimeMs) {
    return false;
  }
  try {
    const rep = await inspectGlb(dstPath);
    if (kind === 'character') {
      return (
        rep.sizeBytes <= CHAR_MAX_BYTES &&
        rep.triangles <= 25000 &&
        rep.animations === 0 &&
        rep.hasMixamoRig &&
        rep.hasHandSockets
      );
    }
    if (kind === 'weapon') {
      return rep.sizeBytes <= WEAPON_MAX_BYTES && rep.bboxMinY < 0 && rep.bboxMaxY > 0.5;
    }
    return rep.sizeBytes <= CLOAK_MAX_BYTES;
  } catch {
    return false;
  }
}

async function syncAll({ sect = null, force = false }) {
  const validFilter = sect === null || SECTS.includes(sect) || sect === 'cloaks';
  if (!validFilter) {
    throw new Error(`Invalid --sect "${sect}". Expected one of: ${[...SECTS, 'cloaks'].join(', ')}`);
  }

  const targetSects = sect === 'cloaks' ? [] : sect ? [sect] : SECTS;
  const tasks = [];

  for (const s of targetSects) {
    const charDir = path.join(ROOT_DIR, 'assets/raw/characters', s);
    if (fs.existsSync(charDir)) {
      for (const f of fs.readdirSync(charDir).sort()) {
        if (!f.endsWith('_rigged.glb')) continue;
        const key = f.slice(0, -'_rigged.glb'.length);
        tasks.push({
          kind: 'character',
          key,
          src: path.join(charDir, f),
          dst: path.join(ROOT_DIR, 'assets/processed/characters', `${key}.glb`),
        });
      }
    }

    const wpDir = path.join(ROOT_DIR, 'assets/raw/weapons', s);
    if (fs.existsSync(wpDir)) {
      for (const f of fs.readdirSync(wpDir).sort()) {
        if (!f.endsWith('_raw.glb')) continue;
        const key = f.slice(0, -'_raw.glb'.length);
        tasks.push({
          kind: 'weapon',
          key,
          src: path.join(wpDir, f),
          dst: path.join(ROOT_DIR, 'assets/processed/weapons', s, `${key}.glb`),
        });
      }
    }
  }

  if (!sect || sect === 'cloaks') {
    const cloakDir = path.join(ROOT_DIR, 'assets/raw/cloaks');
    if (fs.existsSync(cloakDir)) {
      for (const f of fs.readdirSync(cloakDir).sort()) {
        if (!f.endsWith('_raw.glb')) continue;
        const key = f.slice(0, -'_raw.glb'.length);
        tasks.push({
          kind: 'cloak',
          key,
          src: path.join(cloakDir, f),
          dst: path.join(ROOT_DIR, 'assets/processed/cloaks', `${key}.glb`),
        });
      }
    }
  }

  let processed = 0;
  let skipped = 0;
  const failed = [];

  for (const t of tasks) {
    if (!force && (await isOutputUpToDate(t.src, t.dst, t.kind))) {
      skipped++;
      continue;
    }
    try {
      let report;
      if (t.kind === 'character') {
        report = await processCharacter(t.src, t.dst);
      } else if (t.kind === 'weapon') {
        const gripFrac = t.key.startsWith('bow_') ? 0.5 : 0.14;
        report = await processWeapon(t.src, t.dst, gripFrac);
      } else {
        report = await processCloak(t.src, t.dst);
      }
      processed++;
      console.log(
        `[process-tripo] OK ${t.kind} ${t.key}: ${report.sizeKB} KB, tris=${report.triangles}, prop=${report.proportionStatus}`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      failed.push({ key: t.key, kind: t.kind, error: msg });
      console.error(`[process-tripo] FAIL ${t.kind} ${t.key}: ${msg}`);
    }
  }

  console.log(
    JSON.stringify(
      {
        sect: sect ?? 'all',
        totalDiscovered: tasks.length,
        processed,
        skipped,
        failedCount: failed.length,
        failed,
      },
      null,
      2,
    ),
  );

  if (failed.length > 0) {
    process.exit(1);
  }
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.length === 0 || argv.includes('-h') || argv.includes('--help')) {
    printHelp();
    return;
  }

  const cmd = argv[0];
  if (cmd === '--inspect') {
    if (!argv[1]) throw new Error('Missing model path for --inspect');
    const report = await inspectGlb(argv[1]);
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  if (cmd === 'character') {
    if (!argv[1] || !argv[2]) throw new Error('Usage: character <input_rigged.glb> <public_out.glb>');
    const report = await processCharacter(argv[1], argv[2]);
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  if (cmd === 'weapon') {
    if (!argv[1] || !argv[2]) {
      throw new Error('Usage: weapon <input_raw.glb> <public_out.glb> [--grip-frac 0.14]');
    }
    let gripFrac = 0.14;
    const gripIdx = argv.indexOf('--grip-frac');
    if (gripIdx !== -1 && argv[gripIdx + 1]) {
      gripFrac = Number(argv[gripIdx + 1]);
      if (!Number.isFinite(gripFrac) || gripFrac <= 0 || gripFrac >= 1) {
        throw new Error(`Invalid --grip-frac: ${argv[gripIdx + 1]}`);
      }
    }
    const report = await processWeapon(argv[1], argv[2], gripFrac);
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  if (cmd === 'cloak') {
    if (!argv[1] || !argv[2]) throw new Error('Usage: cloak <input_raw.glb> <public_out.glb>');
    const report = await processCloak(argv[1], argv[2]);
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  if (cmd === 'sync-all') {
    let sect = null;
    const sectIdx = argv.indexOf('--sect');
    if (sectIdx !== -1 && argv[sectIdx + 1]) {
      sect = argv[sectIdx + 1];
    }
    const force = argv.includes('--force');
    await syncAll({ sect, force });
    return;
  }

  throw new Error(`Unknown command "${cmd}". Run with --help for usage.`);
}

main().catch((err) => {
  console.error('[process-tripo] ERROR:', err instanceof Error ? err.message : err);
  process.exit(1);
});
