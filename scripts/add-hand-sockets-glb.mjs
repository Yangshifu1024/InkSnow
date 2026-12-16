import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';

function parseArgs(argv) {
  if (argv.length < 2) {
    console.error('Usage: node scripts/add-hand-sockets-glb.mjs <input.glb> <output.glb>');
    process.exit(1);
  }
  return {
    inputPath: path.resolve(process.cwd(), argv[0]),
    outputPath: path.resolve(process.cwd(), argv[1]),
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

function normalizeName(name) {
  return typeof name === 'string' ? name.replace(/:/g, '') : '';
}

function findNodeIndex(nodes, candidates) {
  for (const cand of candidates) {
    const idx = nodes.findIndex((n) => normalizeName(n?.name) === cand);
    if (idx !== -1) return idx;
  }
  return -1;
}

function findChildNode(nodes, parentNode, targetNormalizedName) {
  if (!Array.isArray(parentNode?.children)) return null;
  for (const childIdx of parentNode.children) {
    const child = nodes[childIdx];
    if (child && normalizeName(child.name) === targetNormalizedName) {
      return child;
    }
  }
  return null;
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function roundVec(arr) {
  return arr.map((n) => Number(n.toFixed(6)));
}

function upsertSocket(nodes, parentIdx, socketName, translation, eulerAngles) {
  const parent = nodes[parentIdx];
  if (!Array.isArray(parent.children)) {
    parent.children = [];
  }
  const quat = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(eulerAngles[0], eulerAngles[1], eulerAngles[2], 'YXZ'),
  );
  const rotation = roundVec([quat.x, quat.y, quat.z, quat.w]);
  const scale = [0.72, 0.72, 0.72];
  const roundedTranslation = roundVec(translation);

  let socketIdx = nodes.findIndex((n) => n?.name === socketName);
  if (socketIdx === -1) {
    socketIdx = nodes.length;
    nodes.push({
      name: socketName,
      translation: roundedTranslation,
      rotation,
      scale,
    });
  } else {
    // Detach from any previous parent to guarantee idempotency
    for (let i = 0; i < nodes.length; i++) {
      if (i !== parentIdx && Array.isArray(nodes[i]?.children)) {
        nodes[i].children = nodes[i].children.filter((cid) => cid !== socketIdx);
      }
    }
    nodes[socketIdx] = {
      ...nodes[socketIdx],
      name: socketName,
      translation: roundedTranslation,
      rotation,
      scale,
    };
  }

  if (!parent.children.includes(socketIdx)) {
    parent.children.push(socketIdx);
  }
  return nodes[socketIdx];
}

function main() {
  const { inputPath, outputPath } = parseArgs(process.argv.slice(2));
  const buf = fs.readFileSync(inputPath);
  const { json, extraChunks } = parseGlbChunks(buf);
  if (!Array.isArray(json.nodes)) {
    throw new Error(`GLB has no nodes array: ${inputPath}`);
  }

  const rightHandIdx = findNodeIndex(json.nodes, ['mixamorigRightHand', 'R_Hand']);
  const leftHandIdx = findNodeIndex(json.nodes, ['mixamorigLeftHand', 'L_Hand']);
  if (rightHandIdx === -1 || leftHandIdx === -1) {
    throw new Error(
      `Missing hand bones in ${inputPath} (right=${rightHandIdx}, left=${leftHandIdx})`,
    );
  }

  const rightHand = json.nodes[rightHandIdx];
  const rightMiddle1 = findChildNode(json.nodes, rightHand, 'mixamorigRightHandMiddle1');
  const rightY = rightMiddle1
    ? clamp((rightMiddle1.translation?.[1] ?? 0.05) * 0.88, 0.035, 0.058)
    : 0.045;
  const rightSocket = upsertSocket(
    json.nodes,
    rightHandIdx,
    'weapon_socket_r',
    [0, rightY, 0.015],
    [(-75 * Math.PI) / 180, -Math.PI / 2, 0],
  );

  const leftHand = json.nodes[leftHandIdx];
  const leftMiddle1 = findChildNode(json.nodes, leftHand, 'mixamorigLeftHandMiddle1');
  const leftY = leftMiddle1
    ? clamp((leftMiddle1.translation?.[1] ?? 0.05) * 0.88, 0.035, 0.058)
    : 0.045;
  const leftSocket = upsertSocket(
    json.nodes,
    leftHandIdx,
    'weapon_socket_l',
    [0, leftY, 0.015],
    [(-75 * Math.PI) / 180, (-135 * Math.PI) / 180, 0],
  );

  writeGlb(outputPath, json, extraChunks);
  console.log(
    JSON.stringify({
      file: path.basename(outputPath),
      rightParent: rightHand.name,
      weapon_socket_r: rightSocket.translation,
      leftParent: leftHand.name,
      weapon_socket_l: leftSocket.translation,
    }),
  );
}

main();
