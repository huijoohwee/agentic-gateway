// Lark (Feishu) MCP tool specs: Tier 1 offline describe, Tier 2 $0-reserved read-only calls.
// Reuses the lark-cli bridge connectors; no credentials, writes or persistence.

const LARK_COMMON = {
  provider: 'lark', access: 'read', freeTier: true, providerHardCapUsd: 0, identity: 'user',
  reservation: 'per-call $0 via lark-cli whoami (no bearer token persisted)',
  env: ['lark-cli binary', 'LARK_APP_ID/LARK_APP_SECRET or authenticated profile', 'zero-cost-cap'],
  losses: ['host controls credentials, caller visibility and deployment stability',
    'query windows are not complete snapshots; schema drift between reads is rejected',
    'no writes, AI functions, automatic authentication, persistence or retries'],
};

export function buildLarkTier1Specs({ spec, obj, TIER1_ANNOTATIONS }) {
  return [
    spec('gateway.lark.describe', 'Describe Lark Read Contracts',
      'Inspect offline read-only contracts for Lark Base (Bitable), Base Database, Sheets, Docs and Wiki, with $0 reservation bounds and env requirements. No live call.',
      obj({ source: { type: 'string', enum: ['lark-base', 'lark-base-database', 'lark-sheets', 'lark-doc', 'lark-wiki'] } }),
      TIER1_ANNOTATIONS, async args => {
        const baseMod = await import('../connectors/lark-base.mjs');
        const dbMod = await import('../connectors/lark-base-database.mjs');
        const sheetsMod = await import('../connectors/lark-sheets.mjs');
        const docMod = await import('../connectors/lark-doc.mjs');
        const wikiMod = await import('../connectors/lark-wiki.mjs');
        const descriptors = {
          'lark-base': { contract: 'record-snapshot/v1', limits: baseMod.LARK_BASE_LIMITS,
            input: { sourceId: 'string', baseToken: 'string', tableId: 'string', viewId: 'string?', principalId: 'string', fieldIds: 'array<string>' },
            output: 'bounded record snapshot with columns, rows, raw records, schema signature and losses',
            features: ['fixed-table-identity', 'per-call-zero-cost-reservation', 'bounded-query-window', 'schema-drift-rejection', 'typed-scalar-projection'] },
          'lark-base-database': { contract: 'reviewed-sql-function/v1', limits: dbMod.LARK_DATABASE_LIMITS,
            input: { siteToken: 'string', environment: 'prod|preview', identity: 'user|bot', principalId: 'string', functions: 'array<{functionId, contractDigest}>', functionId: 'string', params: 'object' },
            output: 'bounded query-window rows with source, function and fetch-time provenance',
            features: ['reviewed-read-contract', 'fixed-site-identity', 'per-call-zero-cost-reservation', 'bounded-query-window', 'typed-scalar-projection'] },
          'lark-sheets': { contract: 'sheet-values/v1', limits: sheetsMod.LARK_SHEETS_LIMITS,
            input: { sourceId: 'string', spreadsheetToken: 'string', sheetId: 'string', range: 'A1:B2', principalId: 'string' },
            output: 'bounded sheet-range values with rows, source and fetch-time provenance',
            features: ['fixed-range-identity', 'per-call-zero-cost-reservation', 'bounded-query-window', 'typed-scalar-cells'] },
          'lark-doc': { contract: 'doc-content/v1', limits: docMod.LARK_DOC_LIMITS,
            input: { sourceId: 'string', documentId: 'string', principalId: 'string' },
            output: 'bounded document raw content with source and fetch-time provenance',
            features: ['fixed-document-identity', 'per-call-zero-cost-reservation', 'bounded-query-window', 'raw-text-projection'] },
          'lark-wiki': { contract: 'wiki-node/v1', limits: wikiMod.LARK_WIKI_LIMITS,
            input: { sourceId: 'string', spaceId: 'string', nodeToken: 'string', principalId: 'string' },
            output: 'bounded wiki node metadata and (for docx/doc) raw content with fetch-time provenance',
            features: ['fixed-node-identity', 'per-call-zero-cost-reservation', 'bounded-query-window', 'node-resolution'] },
        };
        return { ...LARK_COMMON, source: args.source, ...descriptors[args.source] };
      }),
  ];
}

export function buildLarkTier2Specs({ spec, obj, dynamicBag, TIER2_READ_ANNOTATIONS, ctx }) {
  return [
    spec('gateway.lark.call_readonly', 'Call Read-Only Lark ($0 Reserved)',
      'Invoke one read-only Lark Base (Bitable), Base Database, Sheets, Docs or Wiki read through the lark-cli bridge under a host $0 reservation. The host binding supplies the allowlisted config; readOnly is on and writes stay refused.',
      obj({ source: { type: 'string', enum: ['lark-base', 'lark-base-database', 'lark-sheets', 'lark-doc', 'lark-wiki'] }, arguments: dynamicBag }, ['source']),
      TIER2_READ_ANNOTATIONS, async (args, signal) => {
        const dispatch = {
          'lark-base': () => ctx.getLarkBaseClient(),
          'lark-base-database': () => ctx.getLarkDatabaseClient(),
          'lark-sheets': () => ctx.getLarkSheetsClient(),
          'lark-doc': () => ctx.getLarkDocClient(),
          'lark-wiki': () => ctx.getLarkWikiClient(),
        };
        const client = await dispatch[args.source]();
        const result = await client.read(args.arguments ?? {}, { signal });
        return { provider: 'lark', source: args.source, ...(args.source === 'lark-base-database' ? { result } : { snapshot: result }) };
      }),
  ];
}
