import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  MCP_BIN_NAME,
  MCP_BIN_PATH,
  MCP_NODE_ENGINE,
  MCP_PACKAGE_NAME,
  MCP_SUBPATH_EXPORTS,
  MCP_SUITE_FILES,
  applyGatewayMcpPackageManifest,
} from '../mcp/package-manifest.mjs';
import { withNpmEntry } from '../tools/add-npm-entry.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = rel => readFileSync(join(root, rel), 'utf8');
const readJson = rel => JSON.parse(read(rel));

function collectDeclarationFiles(baseDir, dir = '') {
  const full = join(baseDir, dir);
  const found = [];
  for (const entry of readdirSync(full, { withFileTypes: true })) {
    if (['.git', 'node_modules', '.DS_Store', '.local-plans'].includes(entry.name)) continue;
    const rel = dir ? `${dir}/${entry.name}` : entry.name;
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) found.push(...collectDeclarationFiles(baseDir, rel));
    else if (entry.isFile() && entry.name.endsWith('.d.mts')) found.push(rel);
  }
  return found.sort();
}

function parseDeclaredValueExports(dtsRel, seen = new Set()) {
  if (seen.has(dtsRel)) return [];
  seen.add(dtsRel);
  const cleaned = read(dtsRel)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '');
  const names = new Set();
  for (const match of cleaned.matchAll(/\bexport\s+(?:declare\s+)?(?:async\s+)?(?:function|const|let|var|class)\s+([A-Za-z_$][\w$]*)/g)) {
    names.add(match[1]);
  }
  for (const match of cleaned.matchAll(/\bexport\s*\{([^}]+)\}/g)) {
    for (const part of match[1].split(',')) {
      const token = part.trim();
      if (!token || /^type\s+/.test(token)) continue;
      const alias = token.split(/\s+as\s+/i).pop().trim();
      if (/^[A-Za-z_$][\w$]*$/.test(alias)) names.add(alias);
    }
  }
  for (const match of cleaned.matchAll(/\bexport\s*\*\s*from\s*['"]([^'"]+)['"]/g)) {
    const spec = match[1].replace(/\.mjs$/, '.d.mts');
    const targetRel = join(dirname(dtsRel), spec);
    if (existsSync(join(root, targetRel))) {
      for (const item of parseDeclaredValueExports(targetRel, seen)) names.add(item);
    }
  }
  return [...names].sort();
}

function runStdioSession(binPath, cwd, messages) {
  return new Promise((resolve, reject) => {
    const child = spawn(binPath, ['--stdio'], {
      cwd,
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.once('error', reject);
    child.once('close', exitCode => resolve({ exitCode, stdout, stderr }));
    for (const msg of messages) child.stdin.write(JSON.stringify(msg) + '\n');
    child.stdin.end();
  });
}

test('server.json satisfies Official MCP Registry contract and syncs version with package.json', () => {
  const pkg = readJson('package.json');
  const srv = readJson('server.json');

  assert.equal(srv.$schema, 'https://static.modelcontextprotocol.io/schemas/2025-10-17/server.schema.json');
  assert.equal(srv.name, MCP_PACKAGE_NAME);
  assert.equal(srv.version, pkg.version);
  assert.ok(typeof srv.description === 'string' && srv.description.length > 0 && srv.description.length <= 100);
  assert.deepEqual(srv.repository, {
    url: 'https://github.com/huijoohwee/agentic-gateway',
    source: 'github',
  });

  assert.equal(srv.packages, undefined, 'the release adds the npm entry after publishing; until then the name is not ours');
  const released = withNpmEntry(srv, pkg);
  assert.deepEqual({ ...released, packages: undefined }, { ...srv, packages: undefined });
  assert.equal(released.packages.length, 1);
  const [npmPkg] = released.packages;
  assert.equal(npmPkg.registryType, 'npm');
  assert.equal(npmPkg.registryBaseUrl, 'https://registry.npmjs.org');
  assert.equal(npmPkg.identifier, pkg.name);
  assert.equal(npmPkg.version, pkg.version);
  assert.deepEqual(npmPkg.transport, { type: 'stdio' });

  const argNames = npmPkg.packageArguments.map(arg => arg.name);
  for (const flag of ['--stdio', '--owners', '--allow-dev-presets', '--enable-tier2']) {
    assert.ok(argNames.includes(flag), `missing packageArgument ${flag}`);
  }
  assert.ok(npmPkg.packageArguments.every(arg => arg.type === 'named' && arg.isRequired === false));

  const saltEnv = npmPkg.environmentVariables.find(v => v.name === 'HITPAY_WEBHOOK_SALT');
  assert.ok(saltEnv && saltEnv.isSecret === true);

  assert.throws(() => withNpmEntry(released, pkg), /already names a registry package/);
  assert.throws(() => withNpmEntry(srv, { ...pkg, version: '9.9.9' }), /Version drift/);
  assert.throws(() => withNpmEntry(srv, { ...pkg, mcpName: 'io.github.other/name' }), /mcpName/);
});

test('the release step writes the npm entry into server.json once and refuses a second run', t => {
  const dir = mkdtempSync(join(tmpdir(), 'agentic-gateway-npm-entry-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const file of ['server.json', 'package.json']) cpSync(join(root, file), join(dir, file));
  const run = () => execFileSync(process.execPath, [join(root, 'tools/add-npm-entry.mjs')], { cwd: dir, encoding: 'utf8', stdio: 'pipe' });
  run();
  const written = readFileSync(join(dir, 'server.json'), 'utf8');
  assert.deepEqual(JSON.parse(written), withNpmEntry(readJson('server.json'), readJson('package.json')));
  assert.throws(run, /already names a registry package/);
  assert.equal(readFileSync(join(dir, 'server.json'), 'utf8'), written);
});

test('docs/MCP.md enforces <= 12,000 UTF-8 bytes, <= 120 chars/line, and required sections', () => {
  const raw = readFileSync(join(root, 'docs/MCP.md'));
  assert.ok(raw.byteLength > 0 && raw.byteLength <= 12_000, `docs/MCP.md byteLength ${raw.byteLength} > 12000`);

  const text = raw.toString('utf8');
  const lines = text.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    assert.ok(
      lines[index].length <= 120,
      `docs/MCP.md:${index + 1} exceeds 120 chars (${lines[index].length}): ${lines[index]}`,
    );
  }

  for (const requiredToken of [
    'mcpServers',
    '2026-07-28',
    '2025-11-25',
    '262_144',
    'MAX_IN_FLIGHT = 8',
    'notifications/cancelled',
    'createGatewayMcpServer',
    'registerGatewayWebMcp',
    'Tier 0',
    'Tier 1',
    'Tier 2',
    'Tier 3',
    '--owners',
    '--allow-dev-presets',
    MCP_PACKAGE_NAME,
  ]) {
    assert.ok(text.includes(requiredToken), `docs/MCP.md missing documented token: ${requiredToken}`);
  }
});

test('.gitignore and .github/workflows/release-mcp.yml enforce hygiene and OIDC gates', () => {
  const entries = read('.gitignore')
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line && !line.startsWith('#'));
  assert.ok(entries.includes('node_modules'), '.gitignore must exclude node_modules without trailing slash');
  for (const pattern of ['*.tgz', '.DS_Store', '.local-plans/']) {
    assert.ok(entries.includes(pattern), `.gitignore missing ${pattern}`);
  }

  const workflow = read('.github/workflows/release-mcp.yml');
  assert.match(workflow, /tags:\s*\n\s*-\s*'v\*\.\*\.\*'/);
  assert.match(workflow, /\bworkflow_dispatch:/);
  assert.match(workflow, /^permissions:\s*\n\s*contents:\s*read/m);
  assert.match(workflow, /\bid-token:\s*write\b/);
  assert.match(workflow, /\bnpm ci --ignore-scripts\b/);
  assert.match(workflow, /\bnpm test\b/);
  assert.doesNotMatch(workflow, /node --test .*mcp-.*\.test\.mjs/);
  assert.match(workflow, /\bnpm pack\b/);
  assert.match(workflow, /--omit=dev/);
  assert.match(workflow, /\bnpm publish --provenance --access public\b/);
  assert.match(workflow, /\bmcp-publisher\b/);
  assert.doesNotMatch(workflow, /releases\/latest\//, 'release tools must be pinned');
  assert.match(workflow, /PUBLISHER_SHA256: [0-9a-f]{64}$/m);
  assert.match(workflow, /sha256sum --check --strict/);
  const steps = ['sha256sum --check', 'npm publish --provenance', 'node tools/add-npm-entry.mjs', '/mcp-publisher" publish'];
  const order = steps.map(step => workflow.indexOf(step));
  assert.ok(order.every((at, index) => at > (order[index - 1] ?? -1)),
    'verify release tools, publish to npm, add the entry, then register');
});

test('every declared .d.mts file matches its .mjs runtime value exports 1-to-1', async () => {
  const discovered = collectDeclarationFiles(root);
  assert.ok(discovered.length >= 36, `expected >= 36 .d.mts files, found ${discovered.length}`);

  for (const dtsRel of discovered) {
    const mjsRel = dtsRel.replace(/\.d\.mts$/, '.mjs');
    assert.ok(existsSync(join(root, mjsRel)), `orphan declaration without runtime module: ${dtsRel}`);
    const declared = parseDeclaredValueExports(dtsRel);
    const runtimeMod = await import(pathToFileURL(join(root, mjsRel)).href);
    assert.deepEqual(
      declared,
      Object.keys(runtimeMod).sort(),
      `export parity mismatch between ${dtsRel} and ${mjsRel}`,
    );
  }

  assert.match(read('resolver.d.mts'), /options\?:\s*\{\s*signal\?:\s*AbortSignal\s*\}/);
  assert.match(read('presets.d.mts'), /options\?:\s*\{\s*signal\?:\s*AbortSignal\s*\}/);
  assert.match(read('references.d.mts'), /options\?:\s*\{\s*signal\?:\s*AbortSignal\s*\}/);
});

test('applyGatewayMcpPackageManifest is pure, idempotent, and upgrades all exports/files/scripts', () => {
  const rawPkg = readJson('package.json');
  const snapshotBefore = JSON.stringify(rawPkg);
  const upgraded = applyGatewayMcpPackageManifest(rawPkg);
  assert.equal(JSON.stringify(rawPkg), snapshotBefore, 'input package.json must not be mutated');
  assert.deepEqual(applyGatewayMcpPackageManifest(upgraded), upgraded, 'transformer must be idempotent');

  assert.equal(Object.hasOwn(upgraded, 'private'), false);
  assert.equal(upgraded.mcpName, MCP_PACKAGE_NAME);
  assert.deepEqual(upgraded.bin, { [MCP_BIN_NAME]: MCP_BIN_PATH });
  assert.equal(upgraded.engines.node, MCP_NODE_ENGINE);
  assert.ok(Array.isArray(upgraded.keywords) && upgraded.keywords.includes('mcp-server'));
  assert.ok(upgraded.homepage.startsWith('https://github.com/huijoohwee/agentic-gateway'));
  assert.ok(upgraded.bugs.url.endsWith('/issues'));

  // Preserves #75 ./connectors/github-mcp and attaches types-first condition to every .mjs export.
  assert.deepEqual(upgraded.exports['./connectors/github-mcp'], {
    types: './connectors/github-mcp.d.mts',
    default: './connectors/github-mcp.mjs',
  });
  for (const [subpath, target] of Object.entries(upgraded.exports)) {
    if (target && typeof target === 'object') {
      assert.equal(Object.keys(target)[0], 'types', `types must precede default on ${subpath}`);
      assert.ok(target.types.endsWith('.d.mts') && target.default.endsWith('.mjs'));
    }
  }
  for (const key of Object.keys(MCP_SUBPATH_EXPORTS)) {
    assert.ok(Object.hasOwn(upgraded.exports, key), `missing MCP subpath export ${key}`);
  }

  assert.equal(rawPkg.scripts.test, "node --test 'test/*.test.mjs'");
  assert.equal(upgraded.scripts.test, rawPkg.scripts.test);
  const narrow = applyGatewayMcpPackageManifest({ ...rawPkg, scripts: { test: 'node --test test/resolver.test.mjs' } });
  for (const suite of MCP_SUITE_FILES) {
    assert.match(suite, /^test\/[^/]+\.test\.mjs$/);
    assert.ok(existsSync(join(root, suite)) && narrow.scripts.test.includes(suite), suite);
  }
  assert.equal(upgraded.files.includes('catalog'), false);
  assert.equal(upgraded.files.includes('catalog/PROMPT-PRESETS.md'), false);
  assert.equal(upgraded.files.includes('catalog/LICENSE.agentic-os'), false);

  const cliOut = execFileSync(process.execPath, [join(root, 'bin/agentic-gateway-manifest.mjs'), '--stdout'], {
    cwd: root,
    encoding: 'utf8',
  });
  assert.deepEqual(JSON.parse(cliOut), upgraded);
});

function stagePackage(source, stage) {
  const excluded = new Set(['.git', 'node_modules', '.DS_Store', '.local-plans', 'package.json']);
  cpSync(source, stage, {
    recursive: true,
    dereference: false,
    filter: path => !excluded.has(relative(source, path).split(sep, 1)[0]),
  });
  const pkg = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8'));
  const manifest = applyGatewayMcpPackageManifest(pkg);
  writeFileSync(join(stage, 'package.json'), JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
  return manifest;
}

test('pack staging never writes through a linked manifest or copies checkout state', t => {
  const scratch = mkdtempSync(join(tmpdir(), 'gateway-stage-'));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const source = join(scratch, 'source'), stage = join(scratch, 'stage'), target = join(scratch, 'original');
  mkdirSync(source);
  mkdirSync(join(source, 'node_modules'));
  writeFileSync(join(source, '.git'), 'gitdir: ignored');
  writeFileSync(target, '{}');
  symlinkSync(target, join(source, 'package.json'));
  stagePackage(source + sep, stage);
  assert.equal(readFileSync(target, 'utf8'), '{}');
  assert.equal(JSON.parse(readFileSync(join(stage, 'package.json'))).mcpName, MCP_PACKAGE_NAME);
  assert.deepEqual(readdirSync(stage), ['package.json']);
});

test('clean-room npm pack tarball extraction and standalone zero-dep stdio E2E smoke test', async t => {
  const scratch = mkdtempSync(join(tmpdir(), 'agy-gateway-pack-e2e-'));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));

  const stageDir = join(scratch, 'stage');
  const tarballDir = join(scratch, 'tarballs');
  const extractDir = join(scratch, 'extracted');
  const upgradedPkg = stagePackage(root, stageDir);

  mkdirSync(tarballDir, { recursive: true });
  mkdirSync(extractDir, { recursive: true });

  const packOut = execFileSync('npm', ['pack', '--pack-destination', tarballDir, '--json'], {
    cwd: stageDir,
    encoding: 'utf8',
  });
  const [packMeta] = JSON.parse(packOut);
  const tgzPath = join(tarballDir, packMeta.filename);
  assert.ok(existsSync(tgzPath), 'packed tarball must exist');

  execFileSync('tar', ['-xzf', tgzPath, '-C', extractDir]);
  const pkgRoot = join(extractDir, 'package');
  assert.equal(existsSync(join(pkgRoot, 'node_modules')), false, 'clean-room package must have zero node_modules');

  // Verify bin target & 0755 executable permissions.
  const binRel = upgradedPkg.bin[MCP_BIN_NAME].replace(/^\.\//, '');
  const extractedBin = join(pkgRoot, binRel);
  assert.ok(existsSync(extractedBin), 'packed bin entrypoint must exist');
  assert.equal(statSync(extractedBin).mode & 0o777, 0o755, 'packed bin entrypoint must have mode 0755');

  // Verify every exports target exists in the extracted clean-room package.
  for (const [subpath, target] of Object.entries(upgradedPkg.exports)) {
    const targets = typeof target === 'string' ? [target] : Object.values(target);
    for (const relTarget of targets) {
      const cleanRel = relTarget.replace(/^\.\//, '');
      if (cleanRel.includes('*')) {
        const [prefix, suffix] = cleanRel.split('*');
        const dirEntries = readdirSync(join(pkgRoot, prefix.replace(/\/$/, '')));
        const matches = dirEntries.filter(name => name.endsWith(suffix));
        const expectedBodies = new Set(readJson('catalog/index.json').presets.map(p => p.bodyDigest)).size;
        assert.equal(matches.length, expectedBodies, `wildcard export ${subpath} must pack all ${expectedBodies} preset bodies`);
      } else {
        assert.ok(existsSync(join(pkgRoot, cleanRel)), `export ${subpath} target missing in pack: ${cleanRel}`);
      }
    }
  }

  // Verify excluded build inputs vs included required metadata/declarations.
  assert.equal(existsSync(join(pkgRoot, 'catalog/PROMPT-PRESETS.md')), false);
  assert.equal(existsSync(join(pkgRoot, 'catalog/LICENSE.agentic-os')), false);
  for (const requiredFile of [
    'server.json',
    'docs/MCP.md',
    'qualification/provider-handoff.md',
    'references/browse.json',
    'references/owners.json',
  ]) {
    assert.ok(existsSync(join(pkgRoot, requiredFile)), `missing required packed file ${requiredFile}`);
  }
  const packedDts = collectDeclarationFiles(pkgRoot);
  assert.equal(packedDts.length, collectDeclarationFiles(root).length, `expected all .d.mts files in tarball, found ${packedDts.length}`);

  const modernMeta = {
    'io.modelcontextprotocol/protocolVersion': '2026-07-28',
    'io.modelcontextprotocol/clientCapabilities': {},
    'io.modelcontextprotocol/clientInfo': { name: 'clean-room-pack', version: '0.1.0' },
  };
  const modern = await runStdioSession(extractedBin, pkgRoot, [
    { jsonrpc: '2.0', id: 1, method: 'server/discover', params: { _meta: modernMeta } },
    { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'gateway.profiles.discover', arguments: {}, _meta: modernMeta } },
  ]);
  assert.equal(modern.exitCode, 0);
  assert.equal(modern.stderr, '');
  const modernReplies = modern.stdout.trim().split('\n').map(line => JSON.parse(line));
  assert.equal(modernReplies.length, 2);
  assert.equal(modernReplies[0].result.resultType, 'complete');
  assert.equal(modernReplies[1].result.isError, false);
  assert.equal(modernReplies[1].result.structuredContent.count, 11);
  assert.ok(
    modernReplies[1].result.structuredContent.profiles.some(
      p => p.manifest?.id === 'vcs/github-mcp' && p.mcpToolName === 'vcs.github-mcp',
    ),
  );

  // Live clean-room stdio E2E: Legacy 2025-11-25 initialize -> tools/list (29) + resources/list (12).
  const legacy = await runStdioSession(extractedBin, pkgRoot, [
    {
      jsonrpc: '2.0',
      id: 'init-1',
      method: 'initialize',
      params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'clean-room-pack', version: '0.1.0' } },
    },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', id: 't-1', method: 'tools/list', params: {} },
    { jsonrpc: '2.0', id: 'r-1', method: 'resources/list', params: {} },
  ]);
  assert.equal(legacy.exitCode, 0);
  assert.equal(legacy.stderr, '');
  const legacyReplies = legacy.stdout.trim().split('\n').map(line => JSON.parse(line));
  assert.equal(legacyReplies.length, 3);
  const legacyById = new Map(legacyReplies.map(msg => [msg.id, msg]));
  assert.equal(legacyById.get('init-1').result.protocolVersion, '2025-11-25');
  assert.equal(legacyById.get('t-1').result.tools.length, 37);
  assert.equal(legacyById.get('r-1').result.resources.length, 12);
});

test('the Worker build consumes protected push evidence before upload', () => {
  const workflow = read('.github/workflows/deploy-cloudflare-worker.yml');
  const proof = workflow.indexOf('protectedPushEvidence({');
  assert.ok(proof > workflow.indexOf('npm ci') && workflow.indexOf('npm ci') >= 0);
  assert.ok(proof < workflow.indexOf('npm run build:cloudflare'));
  assert.ok(workflow.indexOf('npm run build:cloudflare') < workflow.indexOf('cf deploy'));
  assert.match(workflow, /tip.trim\(\) !== revision/);
});
