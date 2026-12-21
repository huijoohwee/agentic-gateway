// Build the allowlisted, subpath-safe static reference browser for Cloudflare Pages.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildGatewayAppIcons,
  buildGatewayDocumentCsp,
  buildGatewayServiceWorker,
  buildGatewayWebManifest,
} from './pwa-surface.mjs';
import { renderReferenceBrowserHtml } from './gateway-reference-page.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE_PATH = '/agentic-gateway/';
const MAX_FILE_BYTES = 500_000;
const ROUTE_ASSETS = Object.freeze([
  ['reference-view.css', 'tools/reference-view.css'],
  ['reference-view.mjs', 'tools/reference-view.mjs'],
  ['resolver.mjs', 'resolver.mjs'],
  ['vendor/agentic-base/record-links.mjs', 'vendor/agentic-base/record-links.mjs'],
  ['transfer/browser-files.mjs', 'transfer/browser-files.mjs'],
  ['transfer/record-export.mjs', 'transfer/record-export.mjs'],
  ['connectors/web-app-manifest.mjs', 'connectors/web-app-manifest.mjs'],
  ['connectors/web-app-capabilities.mjs', 'connectors/web-app-capabilities.mjs'],
  ['references/index.json', 'references/index.json'],
  ['references/pin.json', 'references/pin.json'],
  ['references/browse.json', 'references/browse.json'],
]);

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const toFilePath = value => fileURLToPath(value);

function sourceRevision() {
  const dirty = execFileSync('git', ['status', '--porcelain', '--untracked-files=all'], {
    cwd: ROOT, encoding: 'utf8',
  }).trim();
  if (dirty) throw new Error('Pages export requires a committed, clean Gateway source tree');
  const revision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
  if (!/^[0-9a-f]{40}$/u.test(revision)) throw new Error('Gateway source revision is invalid');
  return revision;
}

async function packageAssets() {
  const cssPath = toFilePath(import.meta.resolve('@agentic-base/views-react/browser.css'));
  const annotationPath = toFilePath(import.meta.resolve('agentic-design-system/annotation-targets'));
  const basePackage = path.resolve(path.dirname(cssPath), '..', '..', '..');
  const designSystemPackage = path.resolve(path.dirname(annotationPath), '..');
  return [
    ['shared/base.css', cssPath],
    ['shared/base.js', path.join(path.dirname(cssPath), 'browser-data-view.js')],
    ['shared/annotation-targets.js', annotationPath],
    ['LICENSE', path.join(ROOT, 'LICENSE')],
    ['licenses/agentic-base-views-react.txt', path.join(basePackage, 'LICENSE')],
    ['licenses/agentic-design-system.txt', path.join(designSystemPackage, 'LICENSE')],
    ['licenses/react.txt', path.resolve(ROOT, 'node_modules/react/LICENSE')],
    ['licenses/react-dom.txt', path.resolve(ROOT, 'node_modules/react-dom/LICENSE')],
    ['licenses/agentic-base-record-links.txt', path.join(ROOT, 'vendor/agentic-base/LICENSE')],
  ];
}

async function addFile(outputRoot, fileMap, relativePath, bytes) {
  if (!Buffer.isBuffer(bytes)) bytes = Buffer.from(bytes);
  if (bytes.byteLength >= MAX_FILE_BYTES) {
    throw new RangeError(`Pages asset must be smaller than ${MAX_FILE_BYTES} bytes: ${relativePath}`);
  }
  if (fileMap.has(relativePath)) throw new Error(`Duplicate Pages asset path: ${relativePath}`);
  const target = path.resolve(outputRoot, relativePath);
  if (!target.startsWith(outputRoot + path.sep)) throw new Error(`Pages asset path escapes output: ${relativePath}`);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, bytes, { flag: 'wx' });
  fileMap.set(relativePath, bytes);
}

export async function buildPages({ outputDir }) {
  if (typeof outputDir !== 'string' || !path.isAbsolute(outputDir)) {
    throw new TypeError('Usage: node tools/build-pages.mjs --output=<absolute-new-directory>');
  }
  const root = path.resolve(outputDir);
  if (root === ROOT || root.startsWith(ROOT + path.sep)) throw new Error('Pages output must be outside the Gateway source tree');
  const parent = await fs.realpath(path.dirname(root));
  if (parent === ROOT || parent.startsWith(ROOT + path.sep)) throw new Error('Pages output parent must be outside the Gateway source tree');
  const revision = sourceRevision();
  const fileMap = new Map();
  await fs.mkdir(root); // Refuse existing output rather than preserve stale or user bytes.

  const referenceIndex = JSON.parse(await fs.readFile(path.join(ROOT, 'references/index.json'), 'utf8'));
  const referencePin = JSON.parse(await fs.readFile(path.join(ROOT, 'references/pin.json'), 'utf8'));
  const icons = buildGatewayAppIcons();
  const generated = [
    ['index.html', renderReferenceBrowserHtml(referenceIndex.entries, { basePath: BASE_PATH, localReferences: true })],
    ['manifest.webmanifest', buildGatewayWebManifest({
      baseUrl: `https://airvio.co${BASE_PATH}manifest.webmanifest`, basePath: BASE_PATH,
    })],
    ['sw.js', buildGatewayServiceWorker({
      cacheVersion: `pin-${referencePin.indexDigest.slice(0, 16)}`, basePath: BASE_PATH,
    })],
    ['icons/icon-any.svg', icons.anySvg],
    ['icons/icon-maskable.svg', icons.maskableSvg],
    ['gateway-security.json', JSON.stringify({
      schema: 'agentic-gateway/pages-security/v1', contentSecurityPolicy: buildGatewayDocumentCsp(),
    }) + '\n'],
  ];
  for (const [relativePath, body] of generated) await addFile(root, fileMap, relativePath, Buffer.from(body));

  for (const [relativePath, sourcePath] of ROUTE_ASSETS) {
    await addFile(root, fileMap, relativePath, await fs.readFile(path.join(ROOT, sourcePath)));
  }
  for (const [relativePath, sourcePath] of await packageAssets()) {
    let bytes = await fs.readFile(sourcePath);
    if (relativePath === 'shared/base.js') {
      // Drop blank wrapper lines from the upstream bundle without touching code or license notices.
      bytes = Buffer.from(bytes.toString('utf8').split(/\r?\n/u).filter(line => line.trim()).join('\n') + '\n');
    }
    await addFile(root, fileMap, relativePath, bytes);
  }

  const files = [...fileMap].map(([relativePath, bytes]) => ({
    path: relativePath, bytes: bytes.byteLength, sha256: sha256(bytes),
  })).sort((left, right) => left.path.localeCompare(right.path));
  const payloadBytes = files.reduce((total, file) => total + file.bytes, 0);
  const manifest = {
    schema: 'agentic-gateway/static-pages-release/v1',
    source: { repository: 'huijoohwee/agentic-gateway', revision },
    basePath: BASE_PATH,
    fileCount: files.length,
    payloadBytes,
    files,
  };
  await addFile(root, fileMap, 'release.json', Buffer.from(JSON.stringify(manifest, null, 2) + '\n'));
  const totalBytes = [...fileMap.values()].reduce((total, bytes) => total + bytes.byteLength, 0);
  return { outputDir: root, sourceRevision: revision, fileCount: fileMap.size, totalBytes };
}

const args = process.argv.slice(2);
const output = args.find(value => value.startsWith('--output='));
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!output || args.length !== 1) throw new TypeError('Usage: node tools/build-pages.mjs --output=<absolute-new-directory>');
  console.log(JSON.stringify(await buildPages({ outputDir: output.slice('--output='.length) })));
}
