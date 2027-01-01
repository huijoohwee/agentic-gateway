// Build or run the Worker locally with only the package assets it needs.
import { createGatewaySkillStore, publicSkillManifest } from '../mcp/skills.mjs';
import { createGatewayHandler } from './gateway-http.mjs';
import { spawn } from 'node:child_process';
import { access, copyFile, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MAX_ASSET_BYTES = 500_000;
const MAX_WORKER_CHUNK_BYTES = 500_000;
const STATIC_PACKAGE_FILES = [
  'package.json',
  'catalog/index.json',
  'catalog/pin.json',
  'connectors/profiles.json',
  'connectors/moomoo-catalog.json',
  'connectors/moomoo-fields.json',
  'qualification/hyperframes/index.html',
  'qualification/hyperframes/open-studio/index.html',
];
async function copyBounded(source, target) {
  const absoluteSource = resolve(ROOT, source);
  const absoluteTarget = resolve(target);
  const targetRoot = resolve(target, '..');
  if (absoluteTarget !== targetRoot && !absoluteTarget.startsWith(targetRoot + sep)) {
    throw new Error(`Asset destination escapes staging directory: ${target}`);
  }
  const bytes = await readFile(absoluteSource);
  if (bytes.byteLength >= MAX_ASSET_BYTES) {
    throw new RangeError(`Cloudflare asset exceeds ${MAX_ASSET_BYTES} bytes: ${source}`);
  }
  await mkdir(dirname(absoluteTarget), { recursive: true });
  await copyFile(absoluteSource, absoluteTarget);
  return bytes.byteLength;
}

async function stageAssets(publicDir) {
  let totalBytes = 0;
  const runtimeDir = join(publicDir, '__gateway-runtime');
  for (const relativePath of STATIC_PACKAGE_FILES) {
    totalBytes += await copyBounded(relativePath, join(runtimeDir, relativePath));
  }

  const tools = ['gateway.open_data.catalog'];
  const [entry] = await createGatewaySkillStore(tools).list();
  const manifest = publicSkillManifest(entry);
  const guide = createGatewaySkillStore(tools, { manifest, read: async path => {
    const target = join(runtimeDir, path);
    totalBytes += await copyBounded(path, target);
    return readFile(target);
  } });
  if (!guide) throw Error('Invalid public guide');
  for (const {uri} of entry.resources) await guide.read(uri);

  const presetIndex = JSON.parse(await readFile(resolve(ROOT, 'catalog/index.json'), 'utf8'));
  for (const preset of presetIndex.presets ?? []) {
    if (!/^[a-f0-9]{64}$/u.test(preset.bodyDigest ?? '')) {
      throw new Error(`Invalid preset body digest: ${preset.id ?? 'unknown'}`);
    }
    const path = `catalog/bodies/${preset.bodyDigest}.txt`;
    totalBytes += await copyBounded(path, join(runtimeDir, path));
  }

  const { publicAssets } = await createGatewayHandler({ mcpOptions: { env: {} } });
  const routes = {};
  const rules = [];
  for (const { path, body, headers, allowQuery } of publicAssets()) {
    const target = join(publicDir, path === '/' ? 'index.html' : path.slice(1));
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, body, { flag: 'wx' });
    totalBytes += body.byteLength;
    routes[path] = { allowQuery, headers };
    rules.push(path, ...Object.entries(headers).map(([name, value]) => '  ' + name + ': ' + value));
  }
  await writeFile(join(publicDir, '_headers'), rules.join('\n') + '\n');
  return { manifest, routes, count: entry.resources.length + STATIC_PACKAGE_FILES.length +
    (presetIndex.presets ?? []).length + Object.keys(routes).length + 1, totalBytes };
}

function viteConfig(publicDir, outDir, {manifest, routes}) {
  return [
    'import { defineConfig } from "vite";',
    'import { cloudflare } from "@cloudflare/vite-plugin";',
    'export default defineConfig({',
    '  plugins: [cloudflare()],',
    '  define: ' + JSON.stringify({ __GATEWAY_GUIDE__: manifest, __GATEWAY_ROUTES__: routes }) + ',',
    `  publicDir: ${JSON.stringify(publicDir)},`,
    '  build: {',
    `    outDir: ${JSON.stringify(outDir)},`,
    '    emptyOutDir: true,',
    '    rolldownOptions: {',
    '      output: {',
    '        codeSplitting: { groups: [{ name: "gateway", test: /.*/, minSize: 1, maxSize: 400000 }] },',
    '        strictExecutionOrder: true,',
    '      },',
    '    },',
    '  },',
    '});',
    '',
  ].join('\n');
}

async function verifyWorkerChunks() {
  const bundleDir = resolve(ROOT, '.cloudflare/output/v1/workers/default/bundle');
  const chunks = [];
  async function visit(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) await visit(path);
      else if (/\.(?:js|mjs|cjs)$/u.test(entry.name)) chunks.push({ path, bytes: (await stat(path)).size });
    }
  }
  await visit(bundleDir);
  if (chunks.length === 0) throw new Error(`Cloudflare build produced no Worker chunks: ${bundleDir}`);
  const oversized = chunks.filter(chunk => chunk.bytes >= MAX_WORKER_CHUNK_BYTES);
  if (oversized.length) {
    throw new RangeError(`Cloudflare Worker chunk must be smaller than ${MAX_WORKER_CHUNK_BYTES} bytes: ${oversized.map(({ path, bytes }) => `${path} (${bytes} bytes)`).join(', ')}`);
  }
  process.stdout.write(`Verified ${chunks.length} Cloudflare Worker chunks below ${MAX_WORKER_CHUNK_BYTES} bytes (largest ${Math.max(...chunks.map(chunk => chunk.bytes))} bytes).\n`);
}

function runCloudflare(command) {
  const executable = resolve(ROOT, 'node_modules/.bin/cf');
  const child = spawn(executable, [command], { cwd: ROOT, stdio: 'inherit' });
  const forward = signal => child.kill(signal);
  process.on('SIGINT', forward);
  process.on('SIGTERM', forward);
  return new Promise((resolveExit, rejectExit) => {
    child.once('error', rejectExit);
    child.once('exit', (code, signal) => {
      process.off('SIGINT', forward);
      process.off('SIGTERM', forward);
      resolveExit(code ?? (signal ? 1 : 0));
    });
  });
}

const command = process.argv[2];
if (!['build', 'dev'].includes(command)) {
  throw new TypeError('Usage: node tools/cloudflare-runtime.mjs <build|dev>');
}
const configPath = resolve(ROOT, 'vite.config.mjs');
let configCreated = false;
let stageRoot;
try {
  if (!await access(resolve(ROOT, 'cloudflare.config.ts')).then(() => true, () => false)) {
    throw new Error('cloudflare.config.ts is required');
  }
  if (await access(configPath).then(() => true, () => false)) {
    throw new Error('Refusing to replace an existing vite.config.mjs');
  }
  await mkdir(resolve(ROOT, '.cloudflare'), { recursive: true });
  stageRoot = await mkdtemp(join(ROOT, '.cloudflare', 'gateway-'));
  const publicDir = join(stageRoot, 'assets');
  const outDir = join(stageRoot, 'client');
  const summary = await stageAssets(publicDir);
  await writeFile(configPath, viteConfig(publicDir, outDir, summary), { encoding: 'utf8', flag: 'wx' });
  configCreated = true;
  process.stdout.write(`Prepared ${summary.count} allowlisted assets (${summary.totalBytes} bytes) for cf ${command}.\n`);
  const exitCode = await runCloudflare(command);
  if (exitCode !== 0) process.exitCode = exitCode;
  else if (command === 'build') await verifyWorkerChunks();
} finally {
  if (configCreated) await rm(configPath, { force: true });
  if (stageRoot) await rm(stageRoot, { recursive: true, force: true });
}
