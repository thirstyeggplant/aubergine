#!/usr/bin/env node
// Writes each built file of the page under `web/dist/assets` once more as `.br` and `.gz`, beside it. The server
// sends the one a browser says it takes (`preCompressed` in daemon/src/server.ts), so nothing is compressed while a
// request waits, and a device that reaches the server from elsewhere is sent about a fifth of the bytes.
// Run by the web app's build, after Vite: `node scripts/compress-assets.mjs [folder]`. No dependencies.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

/** What is worth compressing beforehand: text, and large enough that the smaller answer matters. */
const COMPRESSED = /\.(js|css|svg|json|webmanifest)$/;
const COMPRESS_FROM_BYTES = 1024;

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const folder = path.resolve(process.argv[2] ?? path.join(root, 'web', 'dist', 'assets'));

let before = 0;
let after = 0;
for (const name of readdirSync(folder)) {
  if (!COMPRESSED.test(name)) continue;
  const bytes = readFileSync(path.join(folder, name));
  if (bytes.length < COMPRESS_FROM_BYTES) continue;
  const br = brotliCompressSync(bytes, {
    params: { [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY, [constants.BROTLI_PARAM_SIZE_HINT]: bytes.length },
  });
  writeFileSync(path.join(folder, `${name}.br`), br);
  writeFileSync(path.join(folder, `${name}.gz`), gzipSync(bytes, { level: 9 }));
  before += bytes.length;
  after += br.length;
}
const kB = (bytes) => `${(bytes / 1000).toFixed(0)} kB`;
console.log(`compressed beforehand: ${kB(before)} is ${kB(after)} as brotli`);
