import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import {
  dedup,
  draco,
  meshopt,
  prune,
  quantize,
  simplify,
  textureCompress,
  weld,
} from '@gltf-transform/functions';
import draco3d from 'draco3dgltf';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';

function printHelp() {
  console.log(`Usage: node scripts/optimize-glb.mjs <input.glb> <output.glb> [options]

Options:
  --compress <meshopt|draco|none>   Geometry compression codec (default: meshopt)
  --prune <true|false>              Prune unreferenced nodes/bones (default: false)
  --simplify <ratio>                Optional mesh decimation ratio (0..1, e.g. 0.5)
  --texture-size <px>               Max texture width/height (default: 2048)
  --texture-format <webp|png|jpeg>  Target texture format (default: webp)
  -h, --help                        Show this help message`);
}

function parseArgs(argv) {
  const positional = [];
  const opts = {
    help: false,
    compress: 'meshopt',
    prune: false,
    simplify: null,
    textureSize: 2048,
    textureFormat: 'webp',
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      opts.help = true;
    } else if (arg === '--compress' && i + 1 < argv.length) {
      opts.compress = argv[++i];
    } else if (arg === '--prune' && i + 1 < argv.length) {
      opts.prune = argv[++i] === 'true';
    } else if (arg === '--simplify' && i + 1 < argv.length) {
      opts.simplify = Number(argv[++i]);
    } else if (arg === '--texture-size' && i + 1 < argv.length) {
      opts.textureSize = Number(argv[++i]);
    } else if (arg === '--texture-format' && i + 1 < argv.length) {
      opts.textureFormat = argv[++i];
    } else {
      positional.push(arg);
    }
  }

  return { positional, opts };
}

async function main() {
  const { positional, opts } = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    return;
  }

  if (positional.length < 2) {
    printHelp();
    process.exit(1);
  }

  const inputPath = path.resolve(process.cwd(), positional[0]);
  const outputPath = path.resolve(process.cwd(), positional[1]);

  if (!['meshopt', 'draco', 'none'].includes(opts.compress)) {
    throw new Error(`Unsupported --compress mode: ${opts.compress}`);
  }

  await MeshoptDecoder.ready;
  await MeshoptEncoder.ready;
  await MeshoptSimplifier.ready;

  const dracoDecoder = await draco3d.createDecoderModule();
  const dracoEncoder = await draco3d.createEncoderModule();

  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({
      'meshopt.decoder': MeshoptDecoder,
      'meshopt.encoder': MeshoptEncoder,
      'draco3d.decoder': dracoDecoder,
      'draco3d.encoder': dracoEncoder,
    });

  const doc = await io.read(inputPath);
  const transforms = [dedup(), weld()];

  if (opts.simplify !== null && Number.isFinite(opts.simplify) && opts.simplify > 0 && opts.simplify < 1) {
    transforms.push(
      simplify({
        simplifier: MeshoptSimplifier,
        ratio: opts.simplify,
        error: 0.001,
      }),
    );
  }

  let sharpModule = null;
  try {
    const imported = await import('sharp');
    sharpModule = imported.default ?? imported;
  } catch {
    sharpModule = null;
  }

  if (sharpModule) {
    transforms.push(
      textureCompress({
        encoder: sharpModule,
        targetFormat: opts.textureFormat,
        resize: [opts.textureSize, opts.textureSize],
      }),
    );
  }

  if (opts.prune) {
    transforms.push(prune());
  }

  if (opts.compress === 'meshopt') {
    transforms.push(
      quantize(),
      meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
    );
  } else if (opts.compress === 'draco') {
    transforms.push(draco());
  } else {
    transforms.push(quantize());
  }

  await doc.transform(...transforms);

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  await io.write(outputPath, doc);

  const inKB = (fs.statSync(inputPath).size / 1024).toFixed(1);
  const outKB = (fs.statSync(outputPath).size / 1024).toFixed(1);
  console.log(
    JSON.stringify({
      input: inputPath,
      output: outputPath,
      compress: opts.compress,
      prune: opts.prune,
      inKB: Number(inKB),
      outKB: Number(outKB),
    }),
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
