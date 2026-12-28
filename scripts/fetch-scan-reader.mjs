/*
 * Puts the files that the in-browser music reader loads on demand into
 * public/reader/, where Vite serves and copies them:
 *
 *   models/<sha256>/<file>  homr's recognition models, as homr-web asks for them
 *   models.json             which of them a page needs, for lib/scores/reader-models.ts
 *   pdf/                    the image decoders PDF.js needs for scanned PDFs
 *   credits.txt             who made all this, so each published copy carries it
 *
 * They are fetched here, rather than kept in git, because they are large and
 * never change: homr-web pins each model's SHA-256, and a file that does not
 * match stops the build. Downloads are kept in node_modules/.cache.
 */
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import JSZip from 'jszip';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const target = join(root, 'public/reader');
const cache = join(root, 'node_modules/.cache/scan-reader');

const HOMR = 'https://github.com/liebharc/homr/releases/download/onnx_checkpoints';
const HOMR_WEB = 'https://github.com/jymen/homr-web/releases/download/models-homr0.7.0';
const RAPID_OCR = 'https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.9.2/onnx';

/** Where each model is published. homr's own are zipped one by one. */
function sourceOf(file) {
  if (file.startsWith('tab-digits-')) return `${HOMR_WEB}/${file}`;
  if (file.startsWith('PP-OCRv6_det')) return `${RAPID_OCR}/PP-OCRv6/det/${file}`;
  if (file.startsWith('PP-OCRv6_rec')) return `${RAPID_OCR}/PP-OCRv6/rec/${file}`;
  if (file.startsWith('ch_ppocr')) return `${RAPID_OCR}/PP-OCRv4/cls/${file}`;
  return `${HOMR}/${file.replace(/\.onnx$/, '.zip')}`;
}

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

async function download(file) {
  const url = sourceOf(file);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!url.endsWith('.zip')) return bytes;

  const zip = await JSZip.loadAsync(bytes);
  const entry = Object.values(zip.files).find((item) => item.name.endsWith(file));
  if (!entry) throw new Error(`${url} does not contain ${file}`);
  return entry.async('nodebuffer');
}

async function model(hash, file) {
  const cached = join(cache, file);
  const kept = await readFile(cached).catch(() => null);
  if (kept && sha256(kept) === hash) return kept;

  const bytes = await download(file);
  const actual = sha256(bytes);
  if (actual !== hash) throw new Error(`${file} hashes to ${actual}, expected ${hash}`);
  await writeFile(cached, bytes);
  return bytes;
}

const { ARTIFACTS, DEFAULT_CATALOG, resolveRole } = await import(
  pathToFileURL(join(root, 'node_modules/homr-web/dist/models/manifest.js')).href
);

await rm(target, { recursive: true, force: true });
await mkdir(cache, { recursive: true });

let total = 0;
for (const [id, artifact] of Object.entries(ARTIFACTS)) {
  // Only homr-web's experimental all-GPU decoder uses this one.
  if (id === 'decoder-396-web-fp16') continue;
  const [hash, file] = artifact.urlPath.split('/');
  const bytes = await model(hash, file);
  await mkdir(join(target, 'models', hash), { recursive: true });
  await writeFile(join(target, 'models', hash, file), bytes);
  total += bytes.length;
}

const neededOn = (backend) =>
  ['segnet', 'encoder', 'decoder'].map((role) => {
    const placement = { artifactsFor: backend, provider: backend };
    const { urlPath, bytes } = resolveRole(DEFAULT_CATALOG, role, placement).artifact;
    return { path: urlPath, bytes };
  });
await writeFile(
  join(target, 'models.json'),
  JSON.stringify({ graphics: neededOn('webgpu'), processor: neededOn('wasm') })
);

await cp(join(root, 'node_modules/pdfjs-dist/wasm'), join(target, 'pdf'), { recursive: true });
await cp(join(root, 'THIRD_PARTY_NOTICES.md'), join(target, 'credits.txt'));
console.log(`Scan reader ready in public/reader (${Math.round(total / 1e6)} MB of models).`);
