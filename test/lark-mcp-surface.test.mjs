import { test } from 'node:test';
import assert from 'node:assert/strict';

const SOURCES = ['lark-base', 'lark-base-database', 'lark-sheets', 'lark-doc', 'lark-wiki'];

const CONTRACTS = {
  'lark-base': 'record-snapshot/v1',
  'lark-base-database': 'reviewed-sql-function/v1',
  'lark-sheets': 'sheet-values/v1',
  'lark-doc': 'doc-content/v1',
  'lark-wiki': 'wiki-node/v1',
};

const REFUSAL_CODES = {
  'lark-base': 'LARK_BASE_NOT_CONFIGURED',
  'lark-base-database': 'LARK_DATABASE_NOT_CONFIGURED',
  'lark-sheets': 'LARK_SHEETS_NOT_CONFIGURED',
  'lark-doc': 'LARK_DOC_NOT_CONFIGURED',
  'lark-wiki': 'LARK_WIKI_NOT_CONFIGURED',
};

const CLIENT_OPTIONS = {
  'lark-base': 'larkBaseClient',
  'lark-base-database': 'larkDatabaseClient',
  'lark-sheets': 'larkSheetsClient',
  'lark-doc': 'larkDocClient',
  'lark-wiki': 'larkWikiClient',
};

test('gateway.lark.describe returns offline read contracts for all five Lark sources', async () => {
  const { createGatewayToolRegistry } = await import('../mcp/tools.mjs');
  const registry = createGatewayToolRegistry({ enableTier2: true, env: {} });
  for (const source of SOURCES) {
    const result = await registry.executeRaw('gateway.lark.describe', { source });
    assert.equal(result.provider, 'lark');
    assert.equal(result.source, source);
    assert.equal(result.contract, CONTRACTS[source]);
    assert.equal(result.access, 'read');
    assert.equal(result.providerHardCapUsd, 0);
    assert.ok(Array.isArray(result.features) && result.features.length > 0);
    assert.ok(result.limits && typeof result.limits.maxBytes === 'number');
  }
});

test('gateway.lark.call_readonly refuses unconfigured sources with source-specific codes', async () => {
  const { createGatewayToolRegistry } = await import('../mcp/tools.mjs');
  const registry = createGatewayToolRegistry({ enableTier2: true, env: {} });
  for (const source of SOURCES) {
    const error = await registry.executeRaw('gateway.lark.call_readonly', { source, arguments: {} })
      .then(() => { throw new Error('should refuse'); })
      .catch(err => err);
    assert.equal(error.code, REFUSAL_CODES[source], `source ${source}`);
  }
});

test('gateway.lark.call_readonly dispatches to host-injected client per source', async () => {
  const { createGatewayToolRegistry } = await import('../mcp/tools.mjs');
  for (const source of SOURCES) {
    const isDatabase = source === 'lark-base-database';
    const payload = isDatabase
      ? { rows: [{ id: 1 }], functionId: 'fn_1' }
      : { contract: CONTRACTS[source], rows: [[1, 2]], source: { sourceId: 'src' } };
    const stubClient = Object.freeze({
      read: () => Promise.resolve(payload),
    });
    const options = { enableTier2: true, env: {} };
    options[CLIENT_OPTIONS[source]] = stubClient;
    const registry = createGatewayToolRegistry(options);
    const result = await registry.executeRaw('gateway.lark.call_readonly', { source, arguments: {} });
    assert.equal(result.provider, 'lark');
    assert.equal(result.source, source);
    if (isDatabase) {
      assert.deepEqual(result.result, payload);
    } else {
      assert.deepEqual(result.snapshot, payload);
    }
  }
});
