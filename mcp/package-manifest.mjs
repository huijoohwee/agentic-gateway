// Pure, idempotent Wave 2 package.json transformer for publishing agentic-gateway as an MCP Server.

export const MCP_PACKAGE_NAME = 'io.github.huijoohwee/agentic-gateway';
export const MCP_BIN_NAME = 'agentic-gateway-mcp';
export const MCP_BIN_PATH = './bin/agentic-gateway-mcp.mjs';
export const MCP_NODE_ENGINE = '>=22.23.0';
export const MCP_HOMEPAGE = 'https://github.com/huijoohwee/agentic-gateway#readme';
export const MCP_BUGS_URL = 'https://github.com/huijoohwee/agentic-gateway/issues';

export const MCP_KEYWORDS = Object.freeze([
  'mcp',
  'mcp-server',
  'model-context-protocol',
  'streamable-http',
  'webmcp',
  'open-data',
  'agentic-gateway',
  'capabilities',
]);

export const MCP_SUITE_FILES = Object.freeze([
  'test/mcp-server.test.mjs',
  'test/mcp-stdio.test.mjs',
  'test/mcp-http.test.mjs',
  'test/mcp-security.test.mjs',
  'test/mcp-pack.test.mjs',
  'test/open-data-primitives.test.mjs',
  'test/open-data-tools.test.mjs',
]);

export const MCP_SUBPATH_EXPORTS = Object.freeze({
  './mcp/server': Object.freeze({ types: './mcp/server.d.mts', default: './mcp/server.mjs' }),
  './mcp/stdio': Object.freeze({ types: './mcp/stdio.d.mts', default: './mcp/stdio.mjs' }),
  './mcp/http': Object.freeze({ types: './mcp/http.d.mts', default: './mcp/http.mjs' }),
  './mcp/profiles': Object.freeze({ types: './mcp/profiles.d.mts', default: './mcp/profiles.mjs' }),
  './mcp/webmcp': Object.freeze({ types: './mcp/webmcp.d.mts', default: './mcp/webmcp.mjs' }),
  './mcp/schemas': Object.freeze({ types: './mcp/schemas.d.mts', default: './mcp/schemas.mjs' }),
  './mcp/tools': Object.freeze({ types: './mcp/tools.d.mts', default: './mcp/tools.mjs' }),
  './mcp/tools-open-data': Object.freeze({
    types: './mcp/tools-open-data.d.mts',
    default: './mcp/tools-open-data.mjs',
  }),
  './mcp/resources': Object.freeze({ types: './mcp/resources.d.mts', default: './mcp/resources.mjs' }),
  './mcp/prompts': Object.freeze({ types: './mcp/prompts.d.mts', default: './mcp/prompts.mjs' }),
  './mcp/package-manifest': Object.freeze({
    types: './mcp/package-manifest.d.mts',
    default: './mcp/package-manifest.mjs',
  }),
  './connectors/open-data-http': Object.freeze({
    types: './connectors/open-data-http.d.mts',
    default: './connectors/open-data-http.mjs',
  }),
  './connectors/open-data-analytics': Object.freeze({
    types: './connectors/open-data-analytics.d.mts',
    default: './connectors/open-data-analytics.mjs',
  }),
  './connectors/open-data-catalog': Object.freeze({
    types: './connectors/open-data-catalog.d.mts',
    default: './connectors/open-data-catalog.mjs',
  }),
  './connectors/open-data-sg-rail': Object.freeze({
    types: './connectors/open-data-sg-rail.d.mts',
    default: './connectors/open-data-sg-rail.mjs',
  }),
  './skills/gateway-mcp': './skills/gateway-mcp/SKILL.md',
  './skills/open-data-research': './skills/open-data-research/SKILL.md',
  './skills/table-analysis': './skills/table-analysis/SKILL.md',
  './server.json': './server.json',
});

export const MCP_PACKAGE_FILES = Object.freeze([
  'bin/agentic-gateway-mcp.mjs',
  'mcp',
  'skills',
  'plugins',
  '.claude-plugin',
  '.cursor-plugin',
  '.mcp.json',
  'server.json',
  'docs/MCP.md',
  'docs/open-data.md',
  'docs/tables.md',
  'resolver.mjs',
  'resolver.d.mts',
  'presets.mjs',
  'presets.d.mts',
  'provider-profiles.mjs',
  'provider-profiles.d.mts',
  'references.mjs',
  'references.d.mts',
  'references/index.json',
  'references/pin.json',
  'references/browse.json',
  'references/owners.json',
  'references/README.md',
  'catalog/index.json',
  'catalog/pin.json',
  'catalog/bodies',
  'connectors',
  'transfer',
  'vendor/agentic-base',
  'qualification/provider-handoff.md',
  'qualification/hyperframes/index.html',
  'qualification/hyperframes/open-studio/index.html',
  'README.md',
]);

const EXCLUDED_RAW_CATALOG_FILES = new Set([
  'catalog',
  'catalog/PROMPT-PRESETS.md',
  'catalog/LICENSE.agentic-os',
]);

function upgradeExportEntry(target) {
  if (typeof target === 'string') {
    if (target.endsWith('.mjs')) {
      return { types: target.replace(/\.mjs$/, '.d.mts'), default: target };
    }
    return target;
  }
  if (target && typeof target === 'object' && !Array.isArray(target)) {
    const def = target.default;
    if (typeof def === 'string' && def.endsWith('.mjs')) {
      const types = typeof target.types === 'string' ? target.types : def.replace(/\.mjs$/, '.d.mts');
      const rest = { ...target };
      delete rest.types;
      delete rest.default;
      return { types, ...rest, default: def };
    }
    return { ...target };
  }
  return target;
}

export function applyGatewayMcpPackageManifest(pkg) {
  if (!pkg || typeof pkg !== 'object' || Array.isArray(pkg)) {
    throw new TypeError('Expected a package.json object');
  }

  const next = structuredClone(pkg);
  delete next.private;

  next.mcpName = MCP_PACKAGE_NAME;
  next.bin = { ...(next.bin ?? {}), [MCP_BIN_NAME]: MCP_BIN_PATH };
  next.engines = { ...(next.engines ?? {}), node: MCP_NODE_ENGINE };

  const existingKeywords = Array.isArray(next.keywords)
    ? next.keywords.filter(item => typeof item === 'string' && item.trim())
    : [];
  next.keywords = [...new Set([...existingKeywords, ...MCP_KEYWORDS])];
  next.homepage = typeof next.homepage === 'string' && next.homepage.trim() ? next.homepage : MCP_HOMEPAGE;
  next.bugs =
    next.bugs && typeof next.bugs === 'object' && !Array.isArray(next.bugs) && typeof next.bugs.url === 'string'
      ? { ...next.bugs }
      : { url: MCP_BUGS_URL };

  const upgradedExports = {};
  for (const [subpath, target] of Object.entries(next.exports ?? {})) {
    upgradedExports[subpath] = upgradeExportEntry(target);
  }
  for (const [subpath, target] of Object.entries(MCP_SUBPATH_EXPORTS)) {
    upgradedExports[subpath] = typeof target === 'string' ? target : { ...target };
  }
  next.exports = upgradedExports;

  const preservedExtraFiles = Array.isArray(next.files)
    ? next.files.filter(
        entry =>
          typeof entry === 'string' &&
          entry.trim() &&
          !EXCLUDED_RAW_CATALOG_FILES.has(entry) &&
          !MCP_PACKAGE_FILES.includes(entry),
      )
    : [];
  next.files = [...MCP_PACKAGE_FILES, ...preservedExtraFiles];

  const scripts = { ...(next.scripts ?? {}) };
  const baseTest = typeof scripts.test === 'string' && scripts.test.trim() ? scripts.test.trim() : 'node --test';
  const existingTokens = new Set(baseTest.split(/\s+/));
  const missingSuites = baseTest === "node --test 'test/*.test.mjs'" ? []
    : MCP_SUITE_FILES.filter(file => !existingTokens.has(file));
  scripts.test = missingSuites.length ? `${baseTest} ${missingSuites.join(' ')}` : baseTest;
  next.scripts = scripts;

  return next;
}
