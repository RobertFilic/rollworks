#!/usr/bin/env node
/**
 * Optimize a .glb/.gltf for the game: dedup, weld, simplify, prune, quantize, meshopt-compress.
 * Usage: npm run optimize-model -- <input.glb|gltf> [output.glb] [--ratio 0.5]
 * The game loads the result with GLTFLoader + MeshoptDecoder (see docs of the render lead).
 */
import { statSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions';
import { dedup, meshopt, prune, quantize, simplify, weld } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';

const args = process.argv.slice(2);
let ratio = 0.5;
const files = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--ratio') ratio = Number(args[++i]);
  else if (args[i].startsWith('--ratio=')) ratio = Number(args[i].slice(8));
  else files.push(args[i]);
}
if (files.length < 1 || files.length > 2 || !(ratio > 0 && ratio <= 1)) {
  console.error('Usage: optimize-model <input.glb|gltf> [output.glb] [--ratio 0.5]   (ratio in (0, 1])');
  process.exit(1);
}
const input = resolve(files[0]);
const output = resolve(files[1] ?? join(dirname(input), `${basename(input, extname(input))}.opt.glb`));

function triangles(doc) {
  let n = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const idx = prim.getIndices();
      const pos = prim.getAttribute('POSITION');
      n += idx ? idx.getCount() / 3 : pos ? pos.getCount() / 3 : 0;
    }
  }
  return Math.round(n);
}
const kb = (bytes) => `${(bytes / 1024).toFixed(1)} KB`;

await MeshoptEncoder.ready;
await MeshoptSimplifier.ready;

const io = new NodeIO().registerExtensions([EXTMeshoptCompression, KHRMeshQuantization]).registerDependencies({
  'meshopt.encoder': MeshoptEncoder,
});
const doc = await io.read(input);
const before = triangles(doc);

await doc.transform(
  dedup(),
  weld(),
  simplify({ simplifier: MeshoptSimplifier, ratio, error: 0.01 }),
  prune(),
  quantize(),
  meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
);
await io.write(output, doc);

const after = triangles(doc);
console.log(`${basename(input)} -> ${output}`);
console.log(`triangles: ${before} -> ${after}`);
console.log(`size:      ${kb(statSync(input).size)} -> ${kb(statSync(output).size)}`);
