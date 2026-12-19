import fs from 'node:fs';
import path from 'node:path';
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
const PUBLIC_ASSETS_DIR = path.join(ROOT_DIR, 'apps/client/public/assets');
const PROCESSED_ASSETS_DIR = path.join(ROOT_DIR, 'assets/processed');

const SNAKE_CASE_NAME_RE = /^[a-z0-9_]+(\.[a-z0-9]+)?$/;
const DISALLOWED_SOURCE_EXTS = new Set(['.fbx', '.blend', '.psd', '.raw', '.tga']);

const SIZE_BUDGET_BYTES = {
  characters: 1.5 * 1024 * 1024,
  npcs: 800 * 1024,
  monsters: 1.2 * 1024 * 1024,
  weapons: 500 * 1024,
  cloaks: 500 * 1024,
  buildings: 2.5 * 1024 * 1024,
  landmarks: 2.5 * 1024 * 1024,
  env: 500 * 1024,
  animJson: 512 * 1024,
};

function walkDir(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    results.push({ full, name: entry.name, isDir: entry.isDirectory() });
    if (entry.isDirectory()) {
      results.push(...walkDir(full));
    }
  }
  return results;
}

function getModelCategory(relPath) {
  const normalized = relPath.split(path.sep).join('/');
  if (normalized.startsWith('characters/')) return 'characters';
  if (normalized.startsWith('npcs/')) return 'npcs';
  if (normalized.startsWith('monsters/')) return 'monsters';
  if (normalized.startsWith('weapons/')) return 'weapons';
  if (normalized.startsWith('cloaks/')) return 'cloaks';
  if (normalized.startsWith('env/buildings/')) return 'buildings';
  if (normalized.startsWith('env/landmarks/')) return 'landmarks';
  if (normalized.startsWith('env/')) return 'env';
  return 'other';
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

async function main() {
  await MeshoptDecoder.ready;
  const gltfLoader = new GLTFLoader();
  gltfLoader.setMeshoptDecoder(MeshoptDecoder);

  const errors = [];
  const warnings = [];
  const notes = [];
  const glbReports = [];
  const animReports = [];

  if (!fs.existsSync(PUBLIC_ASSETS_DIR)) {
    console.error(`Missing runtime assets directory: ${PUBLIC_ASSETS_DIR}`);
    process.exit(1);
  }
  if (!fs.existsSync(PROCESSED_ASSETS_DIR)) {
    console.error(`Missing processed offline assets directory: ${PROCESSED_ASSETS_DIR}`);
    process.exit(1);
  }

  for (const entry of walkDir(PUBLIC_ASSETS_DIR)) {
    const rel = path.relative(PUBLIC_ASSETS_DIR, entry.full).split(path.sep).join('/');
    if (entry.name.startsWith('.')) continue;

    if (!SNAKE_CASE_NAME_RE.test(entry.name)) {
      errors.push(`Naming violation (must be lowercase snake_case): ${rel}`);
    }

    if (entry.isDir) continue;
    const ext = path.extname(entry.name).toLowerCase();

    if (DISALLOWED_SOURCE_EXTS.has(ext)) {
      errors.push(`Source asset must live in assets/raw/, not public/assets/: ${rel}`);
      continue;
    }

    if (ext === '.glb') {
      errors.push(`Zero-.glb runtime policy violation (move offline GLBs to assets/processed/): ${rel}`);
      continue;
    }

    if (rel.startsWith('anims/') || rel.startsWith('animations/')) {
      errors.push(`Offline animation JSON must live in assets/processed/animations/, not public/assets/: ${rel}`);
    }
  }

  const entries = walkDir(PROCESSED_ASSETS_DIR);
  for (const entry of entries) {
    const rel = path.relative(PROCESSED_ASSETS_DIR, entry.full).split(path.sep).join('/');
    if (entry.name.startsWith('.')) continue;

    if (!SNAKE_CASE_NAME_RE.test(entry.name)) {
      errors.push(`Naming violation (must be lowercase snake_case): ${rel}`);
    }

    if (entry.isDir) continue;
    const ext = path.extname(entry.name).toLowerCase();
    const stat = fs.statSync(entry.full);

    if (DISALLOWED_SOURCE_EXTS.has(ext)) {
      errors.push(`Source asset must live in assets/raw/, not assets/processed/: ${rel}`);
      continue;
    }

    if (ext === '.glb') {
      const category = getModelCategory(rel);
      const maxBytes = SIZE_BUDGET_BYTES[category] ?? 1.5 * 1024 * 1024;
      if (stat.size > maxBytes) {
        errors.push(
          `GLB size budget exceeded (${(stat.size / 1024).toFixed(1)} KB > ${(maxBytes / 1024).toFixed(0)} KB): ${rel}`,
        );
      }

      const buf = fs.readFileSync(entry.full);
      const gltf = await gltfLoader.parseAsync(
        buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
        '',
      );
      const triangles = countSceneTriangles(gltf.scene);

      if (category === 'characters') {
        if (triangles > 25000) {
          errors.push(`Character triangle count exceeds hard cap (${triangles} > 25000): ${rel}`);
        } else if (triangles > 15000) {
          warnings.push(`Character triangles slightly above 15k target (${triangles}): ${rel}`);
        }

        const nodeExists = (name) => Boolean(gltf.scene.getObjectByName(name));
        const hasTripoRig = ['BoneRoot', 'Hip', 'R_Hand', 'L_Hand', 'Spine02'].every(nodeExists);
        const hasMixamoRig = [
          'mixamorigHips',
          'mixamorigRightHand',
          'mixamorigLeftHand',
          'mixamorigSpine2',
        ].every(nodeExists);
        if (!hasTripoRig && !hasMixamoRig) {
          const missingTripo = ['BoneRoot', 'Hip', 'R_Hand', 'L_Hand', 'Spine02'].filter(
            (b) => !nodeExists(b),
          );
          const missingMixamo = [
            'mixamorigHips',
            'mixamorigRightHand',
            'mixamorigLeftHand',
            'mixamorigSpine2',
          ].filter((b) => !nodeExists(b));
          errors.push(
            `Character GLB missing required bones (Tripo missing [${missingTripo.join(', ')}] / Mixamo missing [${missingMixamo.join(', ')}]): ${rel}`,
          );
        }
      }

      for (const clip of gltf.animations ?? []) {
        const hipTrack = clip.tracks.find((t) => t.name === 'Hip.position');
        if (hipTrack && hipTrack.values.length >= 6) {
          const x0 = hipTrack.values[0];
          const z0 = hipTrack.values[2];
          let maxDrift = 0;
          for (let i = 0; i < hipTrack.values.length; i += 3) {
            const d = Math.hypot(hipTrack.values[i] - x0, hipTrack.values[i + 2] - z0);
            if (d > maxDrift) maxDrift = d;
          }
          if (maxDrift > 0.25) {
            notes.push(
              `Embedded clip "${clip.name}" in ${rel} has ${maxDrift.toFixed(2)}m Hip XZ drift (stripped at runtime by EntityVisualAdapter.stripHorizontalRootMotion)`,
            );
          }
        }
      }

      glbReports.push({
        file: rel,
        category,
        sizeKB: Number((stat.size / 1024).toFixed(1)),
        triangles,
        animations: (gltf.animations ?? []).length,
        ...(category === 'characters'
          ? {
              hasHandSockets: Boolean(
                gltf.scene.getObjectByName('weapon_socket_r') &&
                  gltf.scene.getObjectByName('weapon_socket_l'),
              ),
            }
          : {}),
      });
    } else if (ext === '.json' && rel.startsWith('animations/')) {
      if (stat.size > SIZE_BUDGET_BYTES.animJson) {
        errors.push(
          `Animation JSON exceeds 512 KB (${(stat.size / 1024).toFixed(1)} KB): ${rel}`,
        );
      }
      let json;
      try {
        json = JSON.parse(fs.readFileSync(entry.full, 'utf8'));
      } catch (err) {
        errors.push(`Invalid animation JSON (${err instanceof Error ? err.message : String(err)}): ${rel}`);
        continue;
      }
      if (typeof json.duration !== 'number' || !Number.isFinite(json.duration) || json.duration <= 0) {
        errors.push(`Animation JSON invalid duration: ${rel}`);
      }
      if (!Array.isArray(json.tracks) || json.tracks.length === 0) {
        errors.push(`Animation JSON missing tracks array: ${rel}`);
      } else {
        let invalidNum = false;
        for (const tr of json.tracks) {
          if (!Array.isArray(tr.times) || !Array.isArray(tr.values)) {
            invalidNum = true;
            break;
          }
          if (tr.times.some((n) => !Number.isFinite(n)) || tr.values.some((n) => !Number.isFinite(n))) {
            invalidNum = true;
            break;
          }
        }
        if (invalidNum) {
          errors.push(`Animation JSON contains NaN/Infinity or malformed track arrays: ${rel}`);
        }
      }
      animReports.push({
        file: rel,
        name: json.name ?? 'unnamed',
        sizeKB: Number((stat.size / 1024).toFixed(1)),
        durationSec: json.duration,
        tracks: Array.isArray(json.tracks) ? json.tracks.length : 0,
      });
    }
  }

  console.log(
    JSON.stringify(
      {
        checkedDir: PUBLIC_ASSETS_DIR,
        processedDir: PROCESSED_ASSETS_DIR,
        glbs: glbReports,
        anims: animReports,
        warnings,
        notes,
        errors,
      },
      null,
      2,
    ),
  );

  if (errors.length > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
