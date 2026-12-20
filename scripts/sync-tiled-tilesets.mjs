import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const ISO_PUBLIC_DIR = path.join(ROOT_DIR, 'apps/client/public/assets/iso');
const TILED_DIR = path.join(ROOT_DIR, 'assets/tiled');
const TILESETS_DIR = path.join(TILED_DIR, 'tilesets');
const MAPS_DIR = path.join(TILED_DIR, 'maps');

const TILED_VERSION = '1.12.2';
const FORMAT_VERSION = '1.10';

const MANIFEST_SPECS = [
  {
    name: 'buildings',
    category: 'building',
    manifestRel: 'buildings/buildings_manifest.json',
    alignment: 'bottom',
  },
  {
    name: 'landmarks',
    category: 'landmark',
    manifestRel: 'landmarks/landmarks_manifest.json',
    alignment: 'bottom',
  },
  {
    name: 'props',
    category: 'prop',
    manifestRel: 'props/props_manifest.json',
    alignment: 'bottom',
  },
  {
    name: 'npcs',
    category: 'npc',
    manifestRel: 'npcs/npcs_manifest.json',
    alignment: 'bottom',
  },
  {
    name: 'tiles',
    category: 'tile',
    manifestRel: 'tiles/tiles_manifest.json',
    alignment: 'bottom',
  },
];

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodeRgbaPng(width, height, rgba) {
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    raw[y * (1 + width * 4)] = 0;
    rgba.copy(raw, y * (1 + width * 4) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function generateCollisionFlagsAssets() {
  const tileW = 112;
  const tileH = 56;
  const count = 4;
  const width = tileW * count;
  const height = tileH;
  const rgba = Buffer.alloc(width * height * 4, 0);

  const specs = [
    { id: 0, fill: [34, 197, 94, 110], border: [21, 128, 61, 220], name: 'walkable_override', cellFlag: 0 },
    { id: 1, fill: [239, 68, 68, 125], border: [185, 28, 28, 235], name: 'blocked', cellFlag: 32 },
    { id: 2, fill: [59, 130, 246, 125], border: [29, 78, 216, 235], name: 'water', cellFlag: 64 },
    { id: 3, fill: [168, 85, 247, 125], border: [107, 33, 168, 235], name: 'los_blocked', cellFlag: 96 },
  ];

  const hw = tileW / 2;
  const hh = tileH / 2;
  for (const s of specs) {
    const ox = s.id * tileW;
    for (let y = 0; y < tileH; y++) {
      for (let x = 0; x < tileW; x++) {
        const dx = Math.abs(x + 0.5 - hw) / hw;
        const dy = Math.abs(y + 0.5 - hh) / hh;
        const manhattan = dx + dy;
        if (manhattan <= 1.0) {
          const isEdge = manhattan >= 0.88;
          const col = isEdge ? s.border : s.fill;
          const idx = (y * width + (ox + x)) * 4;
          rgba[idx] = col[0];
          rgba[idx + 1] = col[1];
          rgba[idx + 2] = col[2];
          rgba[idx + 3] = col[3];
        }
      }
    }
  }

  const pngPath = path.join(TILESETS_DIR, 'collision_flags.png');
  fs.writeFileSync(pngPath, encodeRgbaPng(width, height, rgba));

  const tsj = {
    columns: count,
    image: 'collision_flags.png',
    imageheight: height,
    imagewidth: width,
    margin: 0,
    name: 'collision_flags',
    spacing: 0,
    tilecount: count,
    tiledversion: TILED_VERSION,
    tileheight: tileH,
    tiles: specs.map((s) => ({
      id: s.id,
      type: s.name,
      properties: [
        { name: 'overrideKind', type: 'string', value: s.name },
        { name: 'cellFlag', type: 'int', value: s.cellFlag },
      ],
    })),
    tilewidth: tileW,
    type: 'tileset',
    version: FORMAT_VERSION,
  };

  const tsjPath = path.join(TILESETS_DIR, 'collision_flags.tsj');
  fs.writeFileSync(tsjPath, JSON.stringify(tsj, null, 2) + '\n', 'utf8');
  return { name: 'collision_flags', tilecount: count, tsjPath };
}

function loadExistingTileIds(tsjPath) {
  const map = new Map();
  if (!fs.existsSync(tsjPath)) return { map, nextId: 0 };
  try {
    const existing = JSON.parse(fs.readFileSync(tsjPath, 'utf8'));
    let maxId = -1;
    for (const tile of existing.tiles ?? []) {
      const keyProp = (tile.properties ?? []).find((p) => p.name === 'assetKey');
      if (keyProp && typeof keyProp.value === 'string' && typeof tile.id === 'number') {
        map.set(keyProp.value, tile.id);
        if (tile.id > maxId) maxId = tile.id;
      }
    }
    return { map, nextId: maxId + 1 };
  } catch {
    return { map, nextId: 0 };
  }
}

function buildProps(assetKey, category, entry) {
  const props = [
    { name: 'assetKey', type: 'string', value: assetKey },
    { name: 'category', type: 'string', value: category },
  ];
  if (typeof entry.anchorX === 'number') {
    props.push({ name: 'anchorX', type: 'float', value: entry.anchorX });
  }
  if (typeof entry.anchorY === 'number') {
    props.push({ name: 'anchorY', type: 'float', value: entry.anchorY });
  }
  if (typeof entry.worldUnitsWidth === 'number') {
    props.push({ name: 'worldUnitsWidth', type: 'float', value: entry.worldUnitsWidth });
  }
  if (typeof entry.label === 'string') {
    props.push({ name: 'label', type: 'string', value: entry.label });
  }
  if (typeof entry.hasBakedPlaque === 'boolean') {
    props.push({ name: 'hasBakedPlaque', type: 'bool', value: entry.hasBakedPlaque });
  }
  if (typeof entry.sway === 'boolean') {
    props.push({ name: 'sway', type: 'bool', value: entry.sway });
  }
  if (typeof entry.tileScale === 'number') {
    props.push({ name: 'tileScale', type: 'float', value: entry.tileScale });
  }
  return props;
}

function syncManifestTileset(spec) {
  const manifestPath = path.join(ISO_PUBLIC_DIR, spec.manifestRel);
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Missing manifest: ${manifestPath}`);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const tsjPath = path.join(TILESETS_DIR, `${spec.name}.tsj`);
  const { map: existingIds, nextId: initialNextId } = loadExistingTileIds(tsjPath);
  let nextId = initialNextId;

  const keys = Object.keys(manifest).sort();
  const tiles = [];
  let maxW = 1;
  let maxH = 1;

  for (const key of keys) {
    const entry = manifest[key];
    const relFromPublicAssets = String(entry.image).replace(/^\.\//, '');
    const imgAbs = path.join(ROOT_DIR, 'apps/client/public', relFromPublicAssets);
    if (!fs.existsSync(imgAbs)) {
      throw new Error(`Missing image referenced by ${spec.name}.${key}: ${imgAbs}`);
    }
    const relFromTilesets = path.relative(TILESETS_DIR, imgAbs).split(path.sep).join('/');
    const id = existingIds.has(key) ? existingIds.get(key) : nextId++;
    const w = Number(entry.width) || 1;
    const h = Number(entry.height) || 1;
    if (w > maxW) maxW = w;
    if (h > maxH) maxH = h;

    tiles.push({
      id,
      image: relFromTilesets,
      imageheight: h,
      imagewidth: w,
      type: spec.category,
      properties: buildProps(key, spec.category, entry),
    });
  }

  tiles.sort((a, b) => a.id - b.id);

  const tsj = {
    columns: 0,
    grid: {
      height: 1,
      orientation: 'orthogonal',
      width: 1,
    },
    margin: 0,
    name: spec.name,
    objectalignment: spec.alignment,
    spacing: 0,
    tilecount: tiles.length,
    tiledversion: TILED_VERSION,
    tileheight: maxH,
    tiles,
    tilewidth: maxW,
    type: 'tileset',
    version: FORMAT_VERSION,
  };

  fs.writeFileSync(tsjPath, JSON.stringify(tsj, null, 2) + '\n', 'utf8');
  return { name: spec.name, tilecount: tiles.length, tsjPath };
}

function main() {
  fs.mkdirSync(TILESETS_DIR, { recursive: true });
  fs.mkdirSync(MAPS_DIR, { recursive: true });

  const results = [];
  results.push(generateCollisionFlagsAssets());
  for (const spec of MANIFEST_SPECS) {
    results.push(syncManifestTileset(spec));
  }

  console.log(JSON.stringify({ ok: true, tilesets: results }, null, 2));
}

main();
