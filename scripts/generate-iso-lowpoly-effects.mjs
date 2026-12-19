import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_ASSETS_DIR = path.join(ROOT_DIR, 'apps/client/public/assets');
const EFFECTS_OUT_DIR = path.join(PUBLIC_ASSETS_DIR, 'iso/effects');
const LANDMARK_TELEPORT_PATH = path.join(PUBLIC_ASSETS_DIR, 'iso/landmarks/sv_teleport_circle.png');
const THREE_DIR = path.join(ROOT_DIR, 'node_modules/three');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
};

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

function buildGeneratorHtml() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>InkSnow Low-Poly Effects & Icons Generator</title>
  <script type="importmap">
    {
      "imports": {
        "three": "/node_modules/three/build/three.module.js",
        "three/examples/jsm/": "/node_modules/three/examples/jsm/"
      }
    }
  </script>
</head>
<body>
<pre id="log">Starting Low-Poly effects generator...</pre>
<script type="module">
import * as THREE from 'three';

const logEl = document.getElementById('log');
const log = (msg) => {
  logEl.textContent += '\\n' + msg;
  console.log('[lowpoly-fx]', msg);
};

async function postJson(url, data) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!res.ok) throw new Error(\`POST \${url} failed: \${res.status} \${await res.text()}\`);
  return res.json();
}

async function savePng(relPath, canvas) {
  const dataUrl = canvas.toDataURL('image/png');
  return postJson(\`/save?rel=\${encodeURIComponent(relPath)}\`, {
    encoding: 'base64',
    content: dataUrl.split(',')[1],
  });
}

async function saveJson(relPath, obj) {
  return postJson(\`/save?rel=\${encodeURIComponent(relPath)}\`, {
    encoding: 'utf8',
    content: JSON.stringify(obj, null, 2) + '\\n',
  });
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load image: ' + url));
    img.src = url;
  });
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function fillTri(ctx, x1, y1, x2, y2, x3, y3, fillStyle, alpha = 1) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = fillStyle;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.lineTo(x3, y3);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function fillPoly(ctx, pts, fillStyle, alpha = 1) {
  if (pts.length < 3) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = fillStyle;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawDiamondShard(ctx, cx, cy, len, wid, angle, colA, colB, alpha = 1) {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const tip = [cx + cos * len, cy + sin * len];
  const tail = [cx - cos * len * 0.6, cy - sin * len * 0.6];
  const left = [cx - sin * wid, cy + cos * wid];
  const right = [cx + sin * wid, cy - cos * wid];
  fillTri(ctx, tip[0], tip[1], left[0], left[1], tail[0], tail[1], colA, alpha);
  fillTri(ctx, tip[0], tip[1], tail[0], tail[1], right[0], right[1], colB, alpha);
}

// ---------------------------------------------------------------------------
// 1. Low-Poly Star Teleport Array: gowaypoint.png (4 x 256x130) & icon (96x96)
// ---------------------------------------------------------------------------
async function generateWaypointAssets() {
  log('Generating gowaypoint.png & gowaypoint_icon.png...');
  const baseImg = await loadImage('/teleport_circle.png');
  const FRAME_W = 256;
  const FRAME_H = 130;
  const COLS = 4;
  const SS = 2; // 2x supersampled canvas for crisp faceted vectors
  const SW = FRAME_W * SS;
  const SH = FRAME_H * SS;

  const sheet = makeCanvas(FRAME_W * COLS, FRAME_H);
  const sctx = sheet.getContext('2d');
  sctx.imageSmoothingEnabled = true;
  sctx.imageSmoothingQuality = 'high';

  const drawFrame = (frameCanvas, frameIdx) => {
    const ctx = frameCanvas.getContext('2d');
    ctx.clearRect(0, 0, SW, SH);
    const phase = frameIdx / COLS;
    const pulse = 0.5 + 0.5 * Math.sin(phase * Math.PI * 2);

    const cx = SW * 0.5;
    const cy = SH * 0.54;
    const targetH = 98 * SS;
    const targetW = targetH * (baseImg.naturalWidth / baseImg.naturalHeight);

    // Subtle luminous jade-cyan ground aura behind stone disc
    ctx.save();
    const grad = ctx.createRadialGradient(cx, cy, targetW * 0.12, cx, cy, targetW * 0.56);
    grad.addColorStop(0, \`rgba(125, 211, 252, \${0.26 + 0.14 * pulse})\`);
    grad.addColorStop(0.65, \`rgba(56, 189, 248, \${0.10 + 0.06 * pulse})\`);
    grad.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(cx, cy, targetW * 0.56, targetH * 0.56, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Base Low-Poly sv_teleport_circle
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(baseImg, cx - targetW * 0.5, cy - targetH * 0.5, targetW, targetH);
    ctx.restore();

    // Faceted 8-point inner star glint synchronized to sv_teleport_circle star core
    const starAlpha = 0.34 + 0.36 * pulse;
    const outerR = targetW * (0.28 + 0.02 * pulse);
    const innerR = targetW * 0.11;
    const starPts = [];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + phase * Math.PI * 0.25;
      const r = i % 2 === 0 ? outerR : innerR;
      starPts.push([cx + Math.cos(a) * r, cy - 3 * SS + Math.sin(a) * r * 0.54]);
    }
    for (let i = 0; i < 16; i++) {
      const p0 = starPts[i];
      const p1 = starPts[(i + 1) % 16];
      const col = i % 2 === 0 ? '#ffffff' : '#bae6fd';
      fillTri(ctx, cx, cy - 3 * SS, p0[0], p0[1], p1[0], p1[1], col, starAlpha);
    }

    // Expanding crisp Low-Poly octagonal perimeter rim + vertex diamond glints
    const octScale = 1.0 + 0.06 * pulse;
    const octRx = targetW * 0.515 * octScale;
    const octRy = targetH * 0.505 * octScale;
    const octPts = [];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      octPts.push([cx + Math.cos(a) * octRx, cy + Math.sin(a) * octRy]);
    }
    ctx.save();
    ctx.strokeStyle = \`rgba(186, 230, 253, \${0.42 + 0.36 * pulse})\`;
    ctx.lineWidth = 2.4 * SS;
    ctx.beginPath();
    ctx.moveTo(octPts[0][0], octPts[0][1]);
    for (let i = 1; i < octPts.length; i++) ctx.lineTo(octPts[i][0], octPts[i][1]);
    ctx.closePath();
    ctx.stroke();

    ctx.strokeStyle = \`rgba(224, 242, 254, \${0.35 + 0.35 * (1 - pulse)})\`;
    ctx.lineWidth = 1.5 * SS;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const px = cx + Math.cos(a) * targetW * 0.38;
      const py = cy - 2 * SS + Math.sin(a) * targetH * 0.36;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
    ctx.restore();

    for (let i = 0; i < 8; i++) {
      const p = octPts[i];
      drawDiamondShard(
        ctx,
        p[0],
        p[1],
        4.2 * SS,
        2.6 * SS,
        -Math.PI / 2,
        '#ffffff',
        '#7dd3fc',
        0.55 + 0.35 * pulse,
      );
    }

    // 6 seamless looping rising Low-Poly crystal motes
    for (let k = 0; k < 6; k++) {
      const u = (phase + k / 6) % 1;
      const angle = (k / 6) * Math.PI * 2 + 0.4;
      const ringR = targetW * (0.24 + (k % 2) * 0.14);
      const mx = cx + Math.cos(angle) * ringR;
      const baseY = cy + Math.sin(angle) * ringR * 0.5;
      const riseY = baseY - u * (46 * SS);
      const moteAlpha = Math.sin(u * Math.PI) * 0.92;
      const size = (4.8 + (k % 3) * 1.4) * SS;
      drawDiamondShard(
        ctx,
        mx,
        riseY,
        size,
        size * 0.48,
        -Math.PI / 2,
        k % 2 === 0 ? '#ffffff' : '#fef3c7',
        '#38bdf8',
        moteAlpha,
      );
    }
  };

  let iconSource = null;
  for (let i = 0; i < COLS; i++) {
    const fc = makeCanvas(SW, SH);
    drawFrame(fc, i);
    sctx.drawImage(fc, 0, 0, SW, SH, i * FRAME_W, 0, FRAME_W, FRAME_H);
    if (i === 1) iconSource = fc;
  }

  await savePng('gowaypoint.png', sheet);

  // Static HUD icon 96x96
  const icon = makeCanvas(96, 96);
  const ictx = icon.getContext('2d');
  ictx.imageSmoothingEnabled = true;
  ictx.imageSmoothingQuality = 'high';
  // Center the 256x130 star array vertically inside 96x96 with gentle glow
  const iconGrad = ictx.createRadialGradient(48, 50, 8, 48, 50, 44);
  iconGrad.addColorStop(0, 'rgba(125, 211, 252, 0.35)');
  iconGrad.addColorStop(1, 'rgba(125, 211, 252, 0)');
  ictx.fillStyle = iconGrad;
  ictx.fillRect(0, 0, 96, 96);

  const drawW = 88;
  const drawH = drawW * (FRAME_H / FRAME_W);
  ictx.drawImage(iconSource, 0, 0, SW, SH, (96 - drawW) * 0.5, (96 - drawH) * 0.52, drawW, drawH);
  await savePng('gowaypoint_icon.png', icon);

  return {
    image: './assets/iso/effects/gowaypoint.png',
    frameWidth: FRAME_W,
    frameHeight: FRAME_H,
    cols: COLS,
    frames: COLS,
    fps: 6,
    anchorX: 0.5,
    anchorY: 0.5,
    pixelArt: false,
  };
}

// ---------------------------------------------------------------------------
// 2. Smooth Low-Poly Faceted Slash VFX (160x128 per frame, pixelArt: false)
// ---------------------------------------------------------------------------
const SLASH_PALETTES = {
  frost: {
    leading: '#ffffff',
    innerLight: '#e0f2fe',
    innerMid: '#bae6fd',
    bodyLight: '#7dd3fc',
    bodyMid: '#38bdf8',
    bodyDark: '#0ea5e9',
    outerTail: '#0284c7',
    shardA: '#ffffff',
    shardB: '#7dd3fc',
    glowRgba: 'rgba(56, 189, 248, 0.28)',
  },
  ember: {
    leading: '#fef3c7',
    innerLight: '#fde68a',
    innerMid: '#fda4af',
    bodyLight: '#fb7185',
    bodyMid: '#f43f5e',
    bodyDark: '#e11d48',
    outerTail: '#9f1239',
    shardA: '#fef3c7',
    shardB: '#fb7185',
    glowRgba: 'rgba(244, 63, 94, 0.28)',
  },
};

function drawFacetedArcRibbon(ctx, opts) {
  const {
    cx,
    cy,
    rx,
    ry,
    rot = 0,
    a0,
    a1,
    segments = 14,
    maxWidth,
    pal,
    alpha = 1,
    taperPower = 0.72,
    ridgeBias = 0.36,
  } = opts;
  if (Math.abs(a1 - a0) < 0.04 || maxWidth <= 0.5 || alpha <= 0.02) return;

  const cosR = Math.cos(rot);
  const sinR = Math.sin(rot);
  const toWorld = (lx, ly) => [cx + lx * cosR - ly * sinR, cy + lx * sinR + ly * cosR];

  const outerPts = [];
  const ridgePts = [];
  const innerPts = [];

  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    const a = a0 + (a1 - a0) * u;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    // Sharp sword-qi profile: thin tail -> broad crest near u=0.78 -> razor tip at u=1
    const envelope = Math.sin(Math.pow(u, taperPower) * Math.PI);
    const w = maxWidth * (0.08 + 0.92 * envelope);
    const rOutX = rx + w * (1 - ridgeBias);
    const rOutY = ry + w * (1 - ridgeBias) * (ry / rx);
    const rMidX = rx;
    const rMidY = ry;
    const rInX = Math.max(4, rx - w * ridgeBias);
    const rInY = Math.max(4, ry - w * ridgeBias * (ry / rx));

    outerPts.push(toWorld(ca * rOutX, sa * rOutY));
    ridgePts.push(toWorld(ca * rMidX, sa * rMidY));
    innerPts.push(toWorld(ca * rInX, sa * rInY));
  }

  // Soft volumetric glow pass underneath facets
  ctx.save();
  ctx.globalAlpha = alpha * 0.42;
  ctx.fillStyle = pal.glowRgba;
  ctx.beginPath();
  ctx.moveTo(outerPts[0][0], outerPts[0][1]);
  for (let i = 1; i < outerPts.length; i++) ctx.lineTo(outerPts[i][0], outerPts[i][1]);
  for (let i = innerPts.length - 1; i >= 0; i--) ctx.lineTo(innerPts[i][0], innerPts[i][1]);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Flat-shaded Low-Poly triangular facets across outer and inner bands
  for (let i = 0; i < segments; i++) {
    const u = (i + 0.5) / segments;
    const segAlpha = alpha * (0.35 + 0.65 * Math.pow(u, 0.55));
    const alt = i % 2 === 0;

    // Outer band: 2 triangles
    const oCol1 = u > 0.7 ? (alt ? pal.bodyLight : pal.innerMid) : (alt ? pal.bodyDark : pal.outerTail);
    const oCol2 = u > 0.7 ? (alt ? pal.innerMid : pal.bodyMid) : (alt ? pal.bodyMid : pal.bodyDark);
    fillTri(
      ctx,
      outerPts[i][0], outerPts[i][1],
      outerPts[i + 1][0], outerPts[i + 1][1],
      ridgePts[i][0], ridgePts[i][1],
      oCol1,
      segAlpha * 0.92,
    );
    fillTri(
      ctx,
      outerPts[i + 1][0], outerPts[i + 1][1],
      ridgePts[i + 1][0], ridgePts[i + 1][1],
      ridgePts[i][0], ridgePts[i][1],
      oCol2,
      segAlpha * 0.95,
    );

    // Inner leading ridge band: brightest crystalline facets
    const iCol1 = u > 0.55 ? (alt ? pal.leading : pal.innerLight) : (alt ? pal.innerLight : pal.bodyLight);
    const iCol2 = u > 0.65 ? pal.leading : (alt ? pal.innerMid : pal.innerLight);
    fillTri(
      ctx,
      ridgePts[i][0], ridgePts[i][1],
      ridgePts[i + 1][0], ridgePts[i + 1][1],
      innerPts[i][0], innerPts[i][1],
      iCol1,
      segAlpha,
    );
    fillTri(
      ctx,
      ridgePts[i + 1][0], ridgePts[i + 1][1],
      innerPts[i + 1][0], innerPts[i + 1][1],
      innerPts[i][0], innerPts[i][1],
      iCol2,
      segAlpha,
    );
  }

  // Razor-sharp faceted tip spearhead
  const last = segments;
  const tipDirX = outerPts[last][0] - outerPts[last - 1][0];
  const tipDirY = outerPts[last][1] - outerPts[last - 1][1];
  const tipLen = Math.hypot(tipDirX, tipDirY) || 1;
  const leadTip = [
    ridgePts[last][0] + (tipDirX / tipLen) * maxWidth * 0.55,
    ridgePts[last][1] + (tipDirY / tipLen) * maxWidth * 0.55,
  ];
  fillTri(
    ctx,
    outerPts[last][0], outerPts[last][1],
    leadTip[0], leadTip[1],
    ridgePts[last][0], ridgePts[last][1],
    pal.innerLight,
    alpha,
  );
  fillTri(
    ctx,
    ridgePts[last][0], ridgePts[last][1],
    leadTip[0], leadTip[1],
    innerPts[last][0], innerPts[last][1],
    pal.leading,
    alpha,
  );
}

function generateSlashEffects() {
  const FRAME_W = 160;
  const FRAME_H = 128;
  const SS = 2;
  const SW = FRAME_W * SS;
  const SH = FRAME_H * SS;
  const manifestEntries = {};

  for (const variant of ['frost', 'ember']) {
    const pal = SLASH_PALETTES[variant];

    // A. slash_arc_{variant} (9 frames)
    {
      const FRAMES = 9;
      const sheet = makeCanvas(FRAME_W * FRAMES, FRAME_H);
      const sctx = sheet.getContext('2d');
      sctx.imageSmoothingEnabled = true;
      sctx.imageSmoothingQuality = 'high';

      for (let i = 0; i < FRAMES; i++) {
        const fc = makeCanvas(SW, SH);
        const ctx = fc.getContext('2d');
        const t = i / (FRAMES - 1);
        const head = -1.95 + Math.pow(t, 0.72) * 2.45;
        const tail = -2.55 + Math.pow(Math.max(0, t - 0.1) / 0.9, 1.35) * 2.75;
        const alpha = t < 0.15 ? 0.75 + (t / 0.15) * 0.25 : t > 0.65 ? 1 - (t - 0.65) / 0.35 : 1;
        const widthMul = t < 0.4 ? 0.78 + t * 0.55 : 1.0 - (t - 0.4) * 0.62;

        // Primary Low-Poly faceted blade crescent
        drawFacetedArcRibbon(ctx, {
          cx: 146,
          cy: 152,
          rx: 118,
          ry: 74,
          rot: -0.18,
          a0: tail,
          a1: head,
          segments: 14,
          maxWidth: 48 * widthMul,
          pal,
          alpha,
        });

        // Secondary trailing faceted inner echo
        if (i >= 1 && i <= 6) {
          drawFacetedArcRibbon(ctx, {
            cx: 148,
            cy: 158,
            rx: 88,
            ry: 54,
            rot: -0.16,
            a0: tail + 0.1,
            a1: head - 0.12,
            segments: 10,
            maxWidth: 22 * widthMul,
            pal,
            alpha: alpha * 0.7,
          });
        }

        // Flying Low-Poly diamond crystal shards along the slash trail
        if (i >= 2) {
          for (let s = 0; s < 7; s++) {
            const st = Math.min(1, (t - 0.15 + s * 0.04) * 1.15);
            const ang = -2.2 + s * 0.42 - 0.18;
            const rDist = 110 + st * (18 + (s % 3) * 10);
            const sx = 146 + Math.cos(ang) * rDist;
            const sy = 152 + Math.sin(ang) * rDist * 0.64;
            const shardAlpha = alpha * (0.85 - s * 0.07);
            drawDiamondShard(
              ctx,
              sx,
              sy,
              10 + (s % 3) * 4,
              4 + (s % 2) * 2,
              ang + 1.1,
              pal.shardA,
              pal.shardB,
              Math.max(0, shardAlpha),
            );
          }
        }

        sctx.drawImage(fc, 0, 0, SW, SH, i * FRAME_W, 0, FRAME_W, FRAME_H);
      }

      const key = \`slash_arc_\${variant}\`;
      manifestEntries[key] = {
        canvas: sheet,
        meta: {
          image: \`./assets/iso/effects/\${key}.png\`,
          frameWidth: FRAME_W,
          frameHeight: FRAME_H,
          cols: FRAMES,
          frames: FRAMES,
          fps: 26,
          anchorX: 0.45,
          anchorY: 0.55,
          pixelArt: false,
        },
      };
    }

    // B. slash_cleave_{variant} (10 frames)
    {
      const FRAMES = 10;
      const sheet = makeCanvas(FRAME_W * FRAMES, FRAME_H);
      const sctx = sheet.getContext('2d');
      sctx.imageSmoothingEnabled = true;
      sctx.imageSmoothingQuality = 'high';

      for (let i = 0; i < FRAMES; i++) {
        const fc = makeCanvas(SW, SH);
        const ctx = fc.getContext('2d');
        const impactX = 160;
        const impactY = 178;

        // 1. Isometric Low-Poly ground shockwave star & faceted ring (frames 2..9)
        if (i >= 2) {
          const gt = (i - 2) / 7;
          const gAlpha = gt < 0.25 ? 0.6 + gt * 1.6 : Math.max(0, 1 - (gt - 0.25) / 0.75);
          const rx = 42 + gt * 84;
          const ry = rx * 0.5;

          // Faceted isometric octagon ring
          const segs = 12;
          const thick = (24 - gt * 14);
          for (let s = 0; s < segs; s++) {
            const a0 = (s / segs) * Math.PI * 2;
            const a1 = ((s + 1) / segs) * Math.PI * 2;
            const ox0 = impactX + Math.cos(a0) * rx;
            const oy0 = impactY + Math.sin(a0) * ry;
            const ox1 = impactX + Math.cos(a1) * rx;
            const oy1 = impactY + Math.sin(a1) * ry;
            const ix0 = impactX + Math.cos(a0) * Math.max(6, rx - thick);
            const iy0 = impactY + Math.sin(a0) * Math.max(3, ry - thick * 0.5);
            const ix1 = impactX + Math.cos(a1) * Math.max(6, rx - thick);
            const iy1 = impactY + Math.sin(a1) * Math.max(3, ry - thick * 0.5);
            fillTri(ctx, ox0, oy0, ox1, oy1, ix0, iy0, s % 2 === 0 ? pal.bodyLight : pal.bodyDark, gAlpha * 0.78);
            fillTri(ctx, ox1, oy1, ix1, iy1, ix0, iy0, s % 2 === 0 ? pal.leading : pal.innerLight, gAlpha * 0.85);
          }

          // Radiating Low-Poly ground spikes
          for (let k = 0; k < 6; k++) {
            const ka = (k / 6) * Math.PI * 2 + 0.25;
            const dist = 26 + gt * 78;
            drawDiamondShard(
              ctx,
              impactX + Math.cos(ka) * dist,
              impactY + Math.sin(ka) * dist * 0.5,
              18 * (1 - gt * 0.45),
              7.5 * (1 - gt * 0.45),
              ka,
              pal.leading,
              pal.bodyMid,
              gAlpha * 0.9,
            );
          }
        }

        // 2. Overhead descending vertical-diagonal faceted blade cleave (frames 0..6)
        if (i <= 6) {
          const ct = i / 6;
          const cAlpha = ct < 0.2 ? 0.75 + ct * 1.25 : Math.max(0, 1 - Math.max(0, ct - 0.55) / 0.45);
          const head = -1.30 + Math.pow(ct, 0.68) * 2.35;
          const tail = -2.05 + Math.pow(Math.max(0, ct - 0.12) / 0.88, 1.2) * 2.85;

          drawFacetedArcRibbon(ctx, {
            cx: impactX - 18,
            cy: 134,
            rx: 90,
            ry: 84,
            rot: 0.20,
            a0: tail,
            a1: head,
            segments: 14,
            maxWidth: 44 * (1 - ct * 0.28),
            pal,
            alpha: cAlpha,
          });
        }

        // 3. Explosive upward crystal splinter burst at moment of impact (frames 2..8)
        if (i >= 2 && i <= 8) {
          const bt = (i - 2) / 6;
          const bAlpha = Math.max(0, 1 - bt * 0.95);
          for (let k = 0; k < 7; k++) {
            const upAngle = -Math.PI * 0.88 + (k / 6) * Math.PI * 0.76;
            const d = 24 + bt * (64 + (k % 2) * 26);
            drawDiamondShard(
              ctx,
              impactX + Math.cos(upAngle) * d,
              impactY - 6 + Math.sin(upAngle) * d,
              15 * (1 - bt * 0.4),
              6 * (1 - bt * 0.35),
              upAngle,
              pal.shardA,
              pal.shardB,
              bAlpha,
            );
          }
        }

        sctx.drawImage(fc, 0, 0, SW, SH, i * FRAME_W, 0, FRAME_W, FRAME_H);
      }

      const key = \`slash_cleave_\${variant}\`;
      manifestEntries[key] = {
        canvas: sheet,
        meta: {
          image: \`./assets/iso/effects/\${key}.png\`,
          frameWidth: FRAME_W,
          frameHeight: FRAME_H,
          cols: FRAMES,
          frames: FRAMES,
          fps: 22,
          anchorX: 0.5,
          anchorY: 0.65,
          pixelArt: false,
        },
      };
    }

    // C. slash_sweep_{variant} (9 frames - 2:1 isometric 360 cyclone)
    {
      const FRAMES = 9;
      const sheet = makeCanvas(FRAME_W * FRAMES, FRAME_H);
      const sctx = sheet.getContext('2d');
      sctx.imageSmoothingEnabled = true;
      sctx.imageSmoothingQuality = 'high';

      for (let i = 0; i < FRAMES; i++) {
        const fc = makeCanvas(SW, SH);
        const ctx = fc.getContext('2d');
        const t = i / (FRAMES - 1);
        const alpha = t < 0.14 ? 0.65 + (t / 0.14) * 0.35 : t > 0.66 ? 1 - (t - 0.66) / 0.34 : 1;
        const spin = t * Math.PI * 1.45;
        const scale = 0.84 + Math.sin(t * Math.PI) * 0.16;

        // Dual opposing Low-Poly isometric cyclone crescents
        for (let arm = 0; arm < 2; arm++) {
          const offset = arm * Math.PI;
          drawFacetedArcRibbon(ctx, {
            cx: 160,
            cy: 148,
            rx: 120 * scale,
            ry: 62 * scale,
            rot: 0,
            a0: spin + offset - 2.35,
            a1: spin + offset + 0.15,
            segments: 14,
            maxWidth: 34 * (1 - Math.max(0, t - 0.5) * 0.7),
            pal,
            alpha,
          });
          drawFacetedArcRibbon(ctx, {
            cx: 160,
            cy: 148,
            rx: 84 * scale,
            ry: 43 * scale,
            rot: 0,
            a0: spin + offset - 1.9,
            a1: spin + offset - 0.05,
            segments: 10,
            maxWidth: 18 * (1 - Math.max(0, t - 0.5) * 0.7),
            pal,
            alpha: alpha * 0.78,
          });
        }

        // Orbiting faceted diamond shards
        for (let k = 0; k < 8; k++) {
          const ka = spin + (k / 8) * Math.PI * 2;
          const rMul = 1.0 + 0.18 * t;
          const sx = 160 + Math.cos(ka) * 124 * scale * rMul;
          const sy = 148 + Math.sin(ka) * 64 * scale * rMul;
          drawDiamondShard(
            ctx,
            sx,
            sy,
            11 + (k % 2) * 4,
            4.5,
            ka + Math.PI / 2,
            pal.shardA,
            pal.shardB,
            alpha * 0.9,
          );
        }

        sctx.drawImage(fc, 0, 0, SW, SH, i * FRAME_W, 0, FRAME_W, FRAME_H);
      }

      const key = \`slash_sweep_\${variant}\`;
      manifestEntries[key] = {
        canvas: sheet,
        meta: {
          image: \`./assets/iso/effects/\${key}.png\`,
          frameWidth: FRAME_W,
          frameHeight: FRAME_H,
          cols: FRAMES,
          frames: FRAMES,
          fps: 22,
          anchorX: 0.5,
          anchorY: 0.58,
          pixelArt: false,
        },
      };
    }
  }

  return manifestEntries;
}

// ---------------------------------------------------------------------------
// 3. True 3D Low-Poly Faceted Quest Indicators (Three.js)
// ---------------------------------------------------------------------------
function createExclamationMesh(material) {
  const group = new THREE.Group();

  // Faceted tapered 6-sided golden/emerald crystal column
  const stemGeo = new THREE.CylinderGeometry(0.32, 0.13, 1.38, 6);
  stemGeo.computeVertexNormals();
  const stem = new THREE.Mesh(stemGeo, material);
  stem.position.y = 0.42;
  group.add(stem);

  // Faceted crown cap on top of stem
  const capGeo = new THREE.ConeGeometry(0.32, 0.24, 6);
  capGeo.computeVertexNormals();
  const cap = new THREE.Mesh(capGeo, material);
  cap.position.y = 1.23;
  group.add(cap);

  // Faceted gem dot underneath
  const dotGeo = new THREE.OctahedronGeometry(0.28, 0);
  dotGeo.computeVertexNormals();
  const dot = new THREE.Mesh(dotGeo, material);
  dot.position.y = -0.66;
  dot.scale.set(1.05, 1.05, 0.88);
  group.add(dot);

  return group;
}

function createQuestionMesh(material) {
  const group = new THREE.Group();

  // Crisp faceted polygon '?' hook
  const shape = new THREE.Shape();
  shape.moveTo(-0.54, 0.68);
  shape.lineTo(-0.54, 1.04);
  shape.lineTo(-0.22, 1.32);
  shape.lineTo(0.28, 1.32);
  shape.lineTo(0.58, 1.02);
  shape.lineTo(0.58, 0.58);
  shape.lineTo(0.18, 0.26);
  shape.lineTo(0.18, -0.06);
  shape.lineTo(-0.16, -0.06);
  shape.lineTo(-0.16, 0.38);
  shape.lineTo(0.22, 0.64);
  shape.lineTo(0.22, 0.94);
  shape.lineTo(0.02, 1.02);
  shape.lineTo(-0.20, 0.94);
  shape.lineTo(-0.20, 0.68);
  shape.closePath();

  const extrudeGeo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.22,
    bevelEnabled: true,
    bevelThickness: 0.10,
    bevelSize: 0.08,
    bevelSegments: 1,
    curveSegments: 1,
  });
  extrudeGeo.translate(0, 0, -0.11);
  const hookGeo = extrudeGeo.toNonIndexed();
  hookGeo.computeVertexNormals();
  const hook = new THREE.Mesh(hookGeo, material);
  group.add(hook);

  const dotGeo = new THREE.OctahedronGeometry(0.26, 0);
  dotGeo.computeVertexNormals();
  const dot = new THREE.Mesh(dotGeo, material);
  dot.position.set(0.01, -0.58, 0);
  dot.scale.set(1.05, 1.05, 0.88);
  group.add(dot);

  return group;
}

async function generateQuestIndicators() {
  log('Generating 3D Low-Poly quest indicators...');
  const RENDER_SIZE = 300;
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    preserveDrawingBuffer: true,
  });
  renderer.setPixelRatio(1);
  renderer.setSize(RENDER_SIZE, RENDER_SIZE);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.18;
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  scene.add(new THREE.AmbientLight(0xfffdf8, 0.72));
  scene.add(new THREE.HemisphereLight(0xffffff, 0xcad6c6, 1.35));

  const keyLight = new THREE.DirectionalLight(0xfff8e6, 1.85);
  keyLight.position.set(8, 14, 16);
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight(0xdff2ff, 0.85);
  fillLight.position.set(-12, 6, 12);
  scene.add(fillLight);

  const rimLight = new THREE.DirectionalLight(0xffffff, 0.75);
  rimLight.position.set(-8, -6, -12);
  scene.add(rimLight);

  const camera = new THREE.OrthographicCamera(-1.56, 1.56, 1.56, -1.56, 0.1, 50);
  camera.position.set(0, 0.20, 12);
  camera.lookAt(0, 0.20, 0);

  const SPECS = [
    {
      key: 'quest_ready',
      kind: 'exclamation',
      color: 0xfbbf24,
      emissive: 0x92400e,
      emissiveIntensity: 0.28,
      metalness: 0.20,
      roughness: 0.34,
    },
    {
      key: 'green_quest_ready',
      kind: 'exclamation',
      color: 0x34d399,
      emissive: 0x065f46,
      emissiveIntensity: 0.26,
      metalness: 0.16,
      roughness: 0.36,
    },
    {
      key: 'quest_done',
      kind: 'question',
      color: 0xfbbf24,
      emissive: 0x92400e,
      emissiveIntensity: 0.28,
      metalness: 0.20,
      roughness: 0.34,
    },
  ];

  const FRAME_W = 75;
  const FRAME_H = 75;
  const COLS = 6;
  const FRAMES = 30;
  const ROWS = 5;
  const manifestEntries = {};

  for (const spec of SPECS) {
    const mat = new THREE.MeshStandardMaterial({
      color: spec.color,
      emissive: spec.emissive,
      emissiveIntensity: spec.emissiveIntensity,
      metalness: spec.metalness,
      roughness: spec.roughness,
      flatShading: true,
    });
    const mesh = spec.kind === 'exclamation' ? createExclamationMesh(mat) : createQuestionMesh(mat);

    // Center bounding box vertically in orthographic camera
    const box = new THREE.Box3().setFromObject(mesh);
    const center = box.getCenter(new THREE.Vector3());
    mesh.position.set(-center.x, 0.20 - center.y, -center.z);

    const pivot = new THREE.Group();
    pivot.add(mesh);
    scene.add(pivot);

    const sheet = makeCanvas(FRAME_W * COLS, FRAME_H * ROWS);
    const sctx = sheet.getContext('2d');
    sctx.imageSmoothingEnabled = true;
    sctx.imageSmoothingQuality = 'high';

    for (let i = 0; i < FRAMES; i++) {
      const t = i / FRAMES;
      pivot.rotation.y = Math.sin(t * Math.PI * 2) * 0.42;
      pivot.rotation.z = Math.cos(t * Math.PI * 2) * 0.05;
      pivot.rotation.x = 0.08;
      pivot.position.y = Math.sin(t * Math.PI * 2) * 0.075;
      mat.emissiveIntensity = spec.emissiveIntensity + (0.5 + 0.5 * Math.sin(t * Math.PI * 2)) * 0.14;

      renderer.render(scene, camera);

      const col = i % COLS;
      const row = Math.floor(i / COLS);
      sctx.drawImage(
        renderer.domElement,
        0,
        0,
        RENDER_SIZE,
        RENDER_SIZE,
        col * FRAME_W,
        row * FRAME_H,
        FRAME_W,
        FRAME_H,
      );
    }

    await savePng(\`\${spec.key}.png\`, sheet);

    // Static crisp 96x96 3/4 icon
    pivot.rotation.set(0.08, 0.28, 0);
    pivot.position.set(0, 0, 0);
    mat.emissiveIntensity = spec.emissiveIntensity + 0.08;
    renderer.render(scene, camera);

    const icon = makeCanvas(96, 96);
    const ictx = icon.getContext('2d');
    ictx.imageSmoothingEnabled = true;
    ictx.imageSmoothingQuality = 'high';
    ictx.drawImage(renderer.domElement, 0, 0, RENDER_SIZE, RENDER_SIZE, 0, 0, 96, 96);
    await savePng(\`\${spec.key}_icon.png\`, icon);

    scene.remove(pivot);
    pivot.traverse((obj) => {
      if (obj.isMesh) obj.geometry?.dispose?.();
    });
    mat.dispose();

    manifestEntries[spec.key] = {
      image: \`./assets/iso/effects/\${spec.key}.png\`,
      frameWidth: FRAME_W,
      frameHeight: FRAME_H,
      cols: COLS,
      frames: FRAMES,
      fps: 18,
      anchorX: 0.5,
      anchorY: 0.9,
      pixelArt: false,
    };
  }

  renderer.dispose();
  return manifestEntries;
}

async function main() {
  const questManifest = await generateQuestIndicators();
  const gowaypointMeta = await generateWaypointAssets();
  const slashEntries = generateSlashEffects();

  const finalManifest = {
    quest_ready: questManifest.quest_ready,
    green_quest_ready: questManifest.green_quest_ready,
    quest_done: questManifest.quest_done,
    gowaypoint: gowaypointMeta,
  };

  for (const [key, entry] of Object.entries(slashEntries)) {
    await savePng(\`\${key}.png\`, entry.canvas);
    finalManifest[key] = entry.meta;
  }

  await saveJson('misc_manifest.json', finalManifest);
  await postJson('/done', { keys: Object.keys(finalManifest) });
}

main().catch(async (err) => {
  console.error(err);
  try {
    await postJson('/error', { error: err?.stack || String(err) });
  } catch {}
});
</script>
</body>
</html>`;
}

async function main() {
  const browserPath = findBrowserExecutable();
  if (!browserPath) {
    throw new Error('Could not find Chrome/Chromium/Edge executable.');
  }
  if (!fs.existsSync(LANDMARK_TELEPORT_PATH)) {
    throw new Error(`Missing Low-Poly teleport circle landmark: ${LANDMARK_TELEPORT_PATH}`);
  }

  fs.mkdirSync(EFFECTS_OUT_DIR, { recursive: true });
  const html = buildGeneratorHtml();

  let resolveDone;
  let rejectDone;
  const donePromise = new Promise((res, rej) => {
    resolveDone = res;
    rejectDone = rej;
  });

  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
    try {
      if (req.method === 'GET' && reqUrl.pathname === '/generator.html') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(html);
        return;
      }
      if (req.method === 'GET' && reqUrl.pathname === '/teleport_circle.png') {
        res.writeHead(200, { 'Content-Type': 'image/png' });
        fs.createReadStream(LANDMARK_TELEPORT_PATH).pipe(res);
        return;
      }
      if (req.method === 'GET' && reqUrl.pathname.startsWith('/node_modules/three/')) {
        serveFileSafe(THREE_DIR, reqUrl.pathname.slice('/node_modules/three/'.length), res);
        return;
      }
      if (req.method === 'POST' && reqUrl.pathname === '/save') {
        const rel = reqUrl.searchParams.get('rel') ?? '';
        const target = path.resolve(EFFECTS_OUT_DIR, rel);
        if (!rel || !target.startsWith(EFFECTS_OUT_DIR)) {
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
        resolveDone(summary);
        return;
      }
      if (req.method === 'POST' && reqUrl.pathname === '/error') {
        const payload = await readJsonBody(req);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{"ok":true}');
        rejectDone(new Error(payload.error || 'Unknown generator error'));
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
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'inksnow-lowpoly-fx-'));

  console.log('[lowpoly-fx] Launching headless Chrome to generate Low-Poly effects & quest icons...');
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
      `http://127.0.0.1:${port}/generator.html`,
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );

  let stderrTail = '';
  child.stderr.on('data', (d) => {
    stderrTail = (stderrTail + d.toString()).slice(-1500);
  });

  const timeout = setTimeout(() => {
    rejectDone(new Error(`Low-Poly effects generator timed out after 120s. stderr: ${stderrTail}`));
  }, 120_000);

  try {
    const summary = await donePromise;
    console.log('[lowpoly-fx] Complete:', JSON.stringify(summary));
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
  console.error('[lowpoly-fx] FAILED:', err);
  process.exit(1);
});
