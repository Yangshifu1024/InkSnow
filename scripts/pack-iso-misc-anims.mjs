import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DEFAULT_SRC_DIR = 'C:\\Users\\yangs\\Downloads\\steam-main\\steam-main\\content\\animations\\misc';
const OUT_DIR = path.join(ROOT_DIR, 'apps/client/public/assets/iso/effects');

const ANIM_SPECS = [
  {
    key: 'quest_ready',
    pattern: 'quest_ready_{i}.png',
    startIndex: 1,
    frames: 30,
    cols: 6,
    frameWidth: 75,
    frameHeight: 75,
    fps: 18,
    anchorX: 0.5,
    anchorY: 0.9,
  },
  {
    key: 'green_quest_ready',
    pattern: 'green_quest_ready_{i}.png',
    startIndex: 1,
    frames: 30,
    cols: 6,
    frameWidth: 75,
    frameHeight: 75,
    fps: 18,
    anchorX: 0.5,
    anchorY: 0.9,
  },
  {
    key: 'quest_done',
    pattern: 'quest_done_{i}.png',
    startIndex: 1,
    frames: 30,
    cols: 6,
    frameWidth: 75,
    frameHeight: 75,
    fps: 18,
    anchorX: 0.5,
    anchorY: 0.9,
  },
  {
    key: 'gowaypoint',
    pattern: 'gowaypoint_{i}.png',
    startIndex: 1,
    frames: 4,
    cols: 4,
    frameWidth: 128,
    frameHeight: 65,
    fps: 6,
    anchorX: 0.5,
    anchorY: 0.5,
  },
  {
    key: 'return_obelisk',
    pattern: 'return_obelisk_{i}.png',
    startIndex: 1,
    frames: 6,
    cols: 6,
    frameWidth: 52,
    frameHeight: 95,
    fps: 7,
    anchorX: 0.5,
    anchorY: 0.88,
  },
];

const STATIC_ICONS = [
  { src: 'quest_ready_1.png', dest: 'quest_ready_icon.png' },
  { src: 'green_quest_ready_1.png', dest: 'green_quest_ready_icon.png' },
  { src: 'quest_done_0.png', dest: 'quest_done_icon.png' },
  { src: 'gowaypoint_1.png', dest: 'gowaypoint_icon.png' },
];

function parseSrcDir() {
  const args = process.argv.slice(2);
  const idx = args.indexOf('--src');
  if (idx !== -1 && args[idx + 1]) {
    return path.resolve(args[idx + 1]);
  }
  return DEFAULT_SRC_DIR;
}

function stitchSheetsWithDotNet(jobs) {
  const psScript = `
Add-Type -AssemblyName System.Drawing
$jobsJson = Get-Content -Raw -Encoding UTF8 $env:INK_MISC_JOBS
$jobs = ConvertFrom-Json $jobsJson
foreach ($job in $jobs) {
  $rows = [int][Math]::Ceiling($job.files.Count / [double]$job.cols)
  $sheetW = [int]($job.cols * $job.frameWidth)
  $sheetH = [int]($rows * $job.frameHeight)
  $bmp = New-Object System.Drawing.Bitmap($sheetW, $sheetH, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.Clear([System.Drawing.Color]::Transparent)
  $g.CompositingMode = [System.Drawing.Drawing2D.CompositingMode]::SourceCopy
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::NearestNeighbor
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::Half
  for ($i = 0; $i -lt $job.files.Count; $i++) {
    $col = $i % [int]$job.cols
    $row = [int][Math]::Floor($i / [int]$job.cols)
    $src = [System.Drawing.Image]::FromFile($job.files[$i])
    $destRect = New-Object System.Drawing.Rectangle(($col * [int]$job.frameWidth), ($row * [int]$job.frameHeight), [int]$job.frameWidth, [int]$job.frameHeight)
    $g.DrawImage($src, $destRect)
    $src.Dispose()
  }
  $g.Dispose()
  $bmp.Save($job.outPath, [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
}
`;
  const tmpFile = path.join(os.tmpdir(), `inksnow_pack_misc_${Date.now()}.json`);
  fs.writeFileSync(tmpFile, JSON.stringify(jobs), 'utf8');
  try {
    const res = spawnSync('powershell.exe', ['-NoProfile', '-Command', psScript], {
      env: { ...process.env, INK_MISC_JOBS: tmpFile },
      encoding: 'utf8',
    });
    if (res.status !== 0) {
      throw new Error(`PowerShell stitch failed (${res.status}): ${res.stderr || res.stdout}`);
    }
  } finally {
    try {
      fs.unlinkSync(tmpFile);
    } catch {
      // Ignore cleanup error
    }
  }
}

function main() {
  const srcDir = parseSrcDir();
  if (!fs.existsSync(srcDir)) {
    throw new Error(`Source directory not found: ${srcDir}`);
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const jobs = [];
  const manifest = {};

  for (const spec of ANIM_SPECS) {
    const files = [];
    for (let offset = 0; offset < spec.frames; offset++) {
      const idx = spec.startIndex + offset;
      const fileName = spec.pattern.replace('{i}', String(idx));
      const fullPath = path.join(srcDir, fileName);
      if (!fs.existsSync(fullPath)) {
        throw new Error(`Missing source frame: ${fullPath}`);
      }
      files.push(fullPath);
    }
    const outFileName = `${spec.key}.png`;
    const outPath = path.join(OUT_DIR, outFileName);
    jobs.push({
      key: spec.key,
      files,
      cols: spec.cols,
      frameWidth: spec.frameWidth,
      frameHeight: spec.frameHeight,
      outPath,
    });
    manifest[spec.key] = {
      image: `./assets/iso/effects/${outFileName}`,
      frameWidth: spec.frameWidth,
      frameHeight: spec.frameHeight,
      cols: spec.cols,
      frames: spec.frames,
      fps: spec.fps,
      anchorX: spec.anchorX,
      anchorY: spec.anchorY,
    };
  }

  stitchSheetsWithDotNet(jobs);

  for (const icon of STATIC_ICONS) {
    const srcPath = path.join(srcDir, icon.src);
    if (!fs.existsSync(srcPath)) {
      throw new Error(`Missing static icon source: ${srcPath}`);
    }
    fs.copyFileSync(srcPath, path.join(OUT_DIR, icon.dest));
  }

  const manifestPath = path.join(OUT_DIR, 'misc_manifest.json');
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

  const summary = ANIM_SPECS.map((spec) => {
    const p = path.join(OUT_DIR, `${spec.key}.png`);
    const buf = fs.readFileSync(p);
    return {
      key: spec.key,
      width: buf.readUInt32BE(16),
      height: buf.readUInt32BE(20),
      sizeKB: Number((buf.length / 1024).toFixed(1)),
      frames: spec.frames,
    };
  });
  console.log(JSON.stringify({ outDir: OUT_DIR, sheets: summary, icons: STATIC_ICONS.length }, null, 2));
}

main();
