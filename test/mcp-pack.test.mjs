import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = rel => readFileSync(join(root, rel), 'utf8');
const readJson = rel => JSON.parse(read(rel));

function collectDeclarationFiles(dir = '') {
  const full = join(root, dir);
  const found = [];
  for (const entry of readdirSync(full, { withFileTypes: true })) {
    if (['.git', 'node_modules'].includes(entry.name)) continue;
    const rel = dir ? `${dir}/${entry.name}` : entry.name;
    if (entry.isDirectory()) found.push(...collectDeclarationFiles(rel));
    else if (entry.isFile() && entry.name.endsWith('.d.mts')) found.push(rel);
  }
  return found.sort();
}

function parseDeclaredValueExports(dtsRel, seen = new Set()) {
  if (seen.has(dtsRel)) return [];
  seen.add(dtsRel);
  const dtsSource = read(dtsRel);
  const cleaned = dtsSource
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

test('server.json satisfies Official MCP Registry contract and syncs version with package.json', () => {
  const pkg = readJson('package.json');
  const srv = readJson('server.json');

  assert.equal(srv.$schema, 'https://static.modelcontextprotocol.io/schemas/2025-10-17/server.schema.json');
  assert.equal(srv.name, 'io.github.huijoohwee/agentic-gateway');
  assert.equal(srv.version, pkg.version);
  assert.ok(typeof srv.description === 'string' && srv.description.length > 0 && srv.description.length <= 100);
  assert.deepEqual(srv.repository, {
    url: 'https://github.com/huijoohwee/agentic-gateway',
    source: 'github',
  });

  assert.ok(Array.isArray(srv.packages) && srv.packages.length === 1);
  const [npmPkg] = srv.packages;
  assert.equal(npmPkg.registryType, 'npm');
  assert.equal(npmPkg.registryBaseUrl, 'https://registry.npmjs.org');
  assert.equal(npmPkg.identifier, pkg.name);
  assert.equal(npmPkg.version, pkg.version);
  assert.deepEqual(npmPkg.transport, { type: 'stdio' });

  assert.ok(Array.isArray(npmPkg.packageArguments) && npmPkg.packageArguments.length >= 4);
  const argNames = npmPkg.packageArguments.map(arg => arg.name);
  for (const flag of ['--stdio', '--owners', '--allow-dev-presets', '--enable-tier2']) {
    assert.ok(argNames.includes(flag), `missing packageArgument ${flag}`);
  }
  assert.ok(npmPkg.packageArguments.every(arg => arg.type === 'named' && arg.isRequired === false));

  assert.ok(Array.isArray(npmPkg.environmentVariables));
  const saltEnv = npmPkg.environmentVariables.find(v => v.name === 'HITPAY_WEBHOOK_SALT');
  assert.ok(saltEnv && saltEnv.isSecret === true);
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
    'io.github.huijoohwee/agentic-gateway',
  ]) {
    assert.ok(text.includes(requiredToken), `docs/MCP.md missing documented token: ${requiredToken}`);
  }
});

test('.gitignore excludes node_modules, *.tgz, .DS_Store, and .local-plans/', () => {
  const entries = read('.gitignore')
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line && !line.startsWith('#'));
  for (const pattern of ['node_modules/', '*.tgz', '.DS_Store', '.local-plans/']) {
    assert.ok(
      entries.includes(pattern) || entries.includes(pattern.replace(/\/$/, '')),
      `.gitignore missing ${pattern}`,
    );
  }
});

test('.github/workflows/release-mcp.yml defines least-privilege tag/manual verification and OIDC publish gates', () => {
  const workflow = read('.github/workflows/release-mcp.yml');
  assert.match(workflow, /tags:\s*\n\s*-\s*'v\*\.\*\.\*'/);
  assert.match(workflow, /\bworkflow_dispatch:/);
  assert.match(workflow, /^permissions:\s*\n\s*contents:\s*read/m);
  assert.match(workflow, /\bid-token:\s*write\b/);
  assert.match(workflow, /\bnpm ci --ignore-scripts\b/);
  assert.match(workflow, /\bnpm test\b/);
  assert.match(workflow, /test\/mcp-pack\.test\.mjs/);
  assert.match(workflow, /\bnpm pack\b/);
  assert.match(workflow, /--omit=dev/);
  assert.match(workflow, /\bnpm publish --provenance --access public\b/);
  assert.match(workflow, /\bmcp-publisher\b/);
  for (const shaPin of [
    'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1',
    'actions/setup-node@820762786026740c76f36085b0efc47a31fe5020',
  ]) {
    assert.ok(workflow.includes(shaPin), `release-mcp.yml missing SHA-pinned action ${shaPin}`);
  }
});

test('every declared .d.mts file matches its .mjs runtime value exports 1-to-1', async () => {
  const expectedCoreAndConnectorDts = [
    'resolver.d.mts',
    'presets.d.mts',
    'provider-profiles.d.mts',
    'references.d.mts',
    'connectors/github-mcp.d.mts',
    'connectors/google-maps-mcp.d.mts',
    'connectors/hitpay.d.mts',
    'connectors/hosted-mcp.d.mts',
    'connectors/hyperframes.d.mts',
    'connectors/moomoo-coverage.d.mts',
    'connectors/moomoo-financials.d.mts',
    'connectors/moomoo-indicators.d.mts',
    'connectors/moomoo-market-rest.d.mts',
    'connectors/moomoo-market-snapshot.d.mts',
    'connectors/moomoo-quote-socket.d.mts',
    'connectors/moomoo-reference-data.d.mts',
    'connectors/moomoo-rt-data.d.mts',
    'connectors/moomoo-search-discovery.d.mts',
    'connectors/moomoo-securities-history.d.mts',
    'connectors/moomoo-stock-screen.d.mts',
    'connectors/moomoo-trade-event.d.mts',
    'connectors/moomoo-watchlist.d.mts',
    'connectors/moomoo.d.mts',
    'connectors/openai-audio.d.mts',
    'connectors/stripe-payment-link.d.mts',
    'transfer/browser-files.d.mts',
    'transfer/copied-page.d.mts',
    'transfer/record-export.d.mts',
  ];

  const discovered = collectDeclarationFiles();
  for (const requiredPath of expectedCoreAndConnectorDts) {
    assert.ok(discovered.includes(requiredPath), `missing declaration file ${requiredPath}`);
  }

  for (const dtsRel of discovered) {
    const mjsRel = dtsRel.replace(/\.d\.mts$/, '.mjs');
    assert.ok(existsSync(join(root, mjsRel)), `orphan declaration without runtime module: ${dtsRel}`);
    const declared = parseDeclaredValueExports(dtsRel);
    const runtimeMod = await import(pathToFileURL(join(root, mjsRel)).href);
    const runtimeExports = Object.keys(runtimeMod).sort();
    assert.deepEqual(
      declared,
      runtimeExports,
      `export parity mismatch between ${dtsRel} and ${mjsRel}`,
    );
  }

  // Verify AbortSignal cancellation options are typed on core async entrypoints.
  assert.match(read('resolver.d.mts'), /options\?:\s*\{\s*signal\?:\s*AbortSignal\s*\}/);
  assert.match(read('presets.d.mts'), /options\?:\s*\{\s*signal\?:\s*AbortSignal\s*\}/);
  assert.match(read('references.d.mts'), /options\?:\s*\{\s*signal\?:\s*AbortSignal\s*\}/);
});
