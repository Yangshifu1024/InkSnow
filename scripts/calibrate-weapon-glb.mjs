import fs from 'node:fs';
import path from 'node:path';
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

function parseArgs(argv) {
  const positional = [];
  let gripFrac = 0.14;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--grip-frac' && i + 1 < argv.length) {
      gripFrac = Number(argv[++i]);
    } else {
      positional.push(a);
    }
  }
  if (positional.length < 2) {
    console.error(
      'Usage: node scripts/calibrate-weapon-glb.mjs <input.glb> <output.glb> [--grip-frac 0.14]',
    );
    process.exit(1);
  }
  return {
    inputPath: path.resolve(process.cwd(), positional[0]),
    outputPath: path.resolve(process.cwd(), positional[1]),
    gripFrac,
  };
}

function parseGlbChunks(buf) {
  const magic = buf.readUInt32LE(0);
  if (magic !== 0x46546c67) {
    throw new Error('Input file is not a valid binary GLB');
  }
  const version = buf.readUInt32LE(4);
  if (version !== 2) {
    throw new Error(`Unsupported glTF version: ${version}`);
  }
  let offset = 12;
  let jsonChunk = null;
  const extraChunks = [];
  while (offset + 8 <= buf.length) {
    const chunkLen = buf.readUInt32LE(offset);
    const chunkType = buf.readUInt32LE(offset + 4);
    const chunkData = buf.subarray(offset + 8, offset + 8 + chunkLen);
    if (chunkType === 0x4e4f534a && jsonChunk === null) {
      jsonChunk = chunkData;
    } else {
      extraChunks.push({ type: chunkType, data: chunkData });
    }
    offset += 8 + chunkLen;
  }
  if (!jsonChunk) {
    throw new Error('GLB missing JSON chunk');
  }
  return {
    json: JSON.parse(jsonChunk.toString('utf8')),
    extraChunks,
  };
}

function writeGlb(outputPath, json, extraChunks) {
  const rawJson = Buffer.from(JSON.stringify(json), 'utf8');
  const jsonPad = (4 - (rawJson.length % 4)) % 4;
  const paddedJson = Buffer.concat([rawJson, Buffer.alloc(jsonPad, 0x20)]);

  let totalLen = 12 + 8 + paddedJson.length;
  const paddedExtras = extraChunks.map((ch) => {
    const pad = (4 - (ch.data.length % 4)) % 4;
    const padded = pad > 0 ? Buffer.concat([ch.data, Buffer.alloc(pad, 0x00)]) : ch.data;
    totalLen += 8 + padded.length;
    return { type: ch.type, data: padded };
  });

  const out = Buffer.alloc(totalLen);
  out.writeUInt32LE(0x46546c67, 0);
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(totalLen, 8);

  let pos = 12;
  out.writeUInt32LE(paddedJson.length, pos);
  out.writeUInt32LE(0x4e4f534a, pos + 4);
  paddedJson.copy(out, pos + 8);
  pos += 8 + paddedJson.length;

  for (const ch of paddedExtras) {
    out.writeUInt32LE(ch.data.length, pos);
    out.writeUInt32LE(ch.type, pos + 4);
    ch.data.copy(out, pos + 8);
    pos += 8 + ch.data.length;
  }

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, out);
}

async function main() {
  const { inputPath, outputPath, gripFrac } = parseArgs(process.argv.slice(2));
  await MeshoptDecoder.ready;

  const buf = fs.readFileSync(inputPath);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.parseAsync(
    buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
    '',
  );
  gltf.scene.updateMatrixWorld(true);

  const worldVerts = [];
  const v = new THREE.Vector3();
  gltf.scene.traverse((obj) => {
    if (obj.isMesh && obj.geometry?.attributes?.position) {
      const posAttr = obj.geometry.attributes.position;
      for (let i = 0; i < posAttr.count; i++) {
        v.fromBufferAttribute(posAttr, i).applyMatrix4(obj.matrixWorld);
        worldVerts.push(v.clone());
      }
    }
  });
  if (worldVerts.length === 0) {
    throw new Error(`No mesh vertices found in ${inputPath}`);
  }

  const rawBox = new THREE.Box3().setFromPoints(worldVerts);
  const rawSize = rawBox.getSize(new THREE.Vector3());
  const longIdx = rawSize.x >= rawSize.y && rawSize.x >= rawSize.z ? 0 : rawSize.y >= rawSize.z ? 1 : 2;
  const minL = rawBox.min.getComponent(longIdx);
  const maxL = rawBox.max.getComponent(longIdx);
  const rawSpan = maxL - minL || 1;

  const botSum = new THREE.Vector3();
  const topSum = new THREE.Vector3();
  let botN = 0;
  let topN = 0;
  for (const p of worldVerts) {
    const frac = (p.getComponent(longIdx) - minL) / rawSpan;
    if (frac < 0.2) {
      botSum.add(p);
      botN++;
    } else if (frac > 0.8) {
      topSum.add(p);
      topN++;
    }
  }
  const botCenter = botSum.divideScalar(botN || 1);
  const topCenter = topSum.divideScalar(topN || 1);
  const shaft = topCenter.clone().sub(botCenter);
  if (shaft.lengthSq() < 1e-8) {
    shaft.set(0, 1, 0);
  } else {
    shaft.normalize();
  }

  const up = new THREE.Vector3(0, 1, 0);
  const qStraighten = new THREE.Quaternion().setFromUnitVectors(shaft, up);
  const tiltDegFixed = Number(((Math.acos(Math.max(-1, Math.min(1, shaft.dot(up)))) * 180) / Math.PI).toFixed(2));

  const rotatedVerts = worldVerts.map((p) => p.clone().applyQuaternion(qStraighten));
  const rotBox = new THREE.Box3().setFromPoints(rotatedVerts);
  const rotSize = rotBox.getSize(new THREE.Vector3());
  const rotCenter = rotBox.getCenter(new THREE.Vector3());
  const targetGripY = rotBox.min.y + gripFrac * rotSize.y;
  const band = 0.06 * rotSize.y;

  let gripXSum = 0;
  let gripZSum = 0;
  let gripCount = 0;
  for (const p of rotatedVerts) {
    if (Math.abs(p.y - targetGripY) <= band) {
      gripXSum += p.x;
      gripZSum += p.z;
      gripCount++;
    }
  }
  const gripX = gripCount > 0 ? gripXSum / gripCount : rotCenter.x;
  const gripZ = gripCount > 0 ? gripZSum / gripCount : rotCenter.z;
  const translation = new THREE.Vector3(-gripX, -targetGripY, -gripZ);

  const finalBox = new THREE.Box3().setFromPoints(
    rotatedVerts.map((p) => p.clone().add(translation)),
  );

  const { json, extraChunks } = parseGlbChunks(buf);
  const sceneIdx = json.scene ?? 0;
  const sceneObj = json.scenes?.[sceneIdx];
  if (!sceneObj || !Array.isArray(sceneObj.nodes)) {
    throw new Error('GLB scene has no root nodes array');
  }
  if (!Array.isArray(json.nodes)) json.nodes = [];

  const rotNodeIdx = json.nodes.length;
  json.nodes.push({
    name: 'weapon_calib_rot',
    children: [...sceneObj.nodes],
    rotation: [qStraighten.x, qStraighten.y, qStraighten.z, qStraighten.w].map((n) =>
      Number(n.toFixed(6)),
    ),
  });
  const rootNodeIdx = json.nodes.length;
  json.nodes.push({
    name: 'weapon_calib_root',
    children: [rotNodeIdx],
    translation: [translation.x, translation.y, translation.z].map((n) => Number(n.toFixed(6))),
  });
  sceneObj.nodes = [rootNodeIdx];

  writeGlb(outputPath, json, extraChunks);

  console.log(
    JSON.stringify({
      input: path.basename(inputPath),
      output: path.basename(outputPath),
      tiltDegFixed,
      gripY: Number(targetGripY.toFixed(4)),
      finalBBoxMin: finalBox.min.toArray().map((n) => Number(n.toFixed(4))),
      finalBBoxMax: finalBox.max.toArray().map((n) => Number(n.toFixed(4))),
    }),
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
