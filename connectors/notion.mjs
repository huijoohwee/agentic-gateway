import { createReadonlyMcpSession } from './readonly-mcp.mjs';
import { createRecordReader, freezeRecord, normalizeRecordResult, recordObject, recordText, requireRecord, reviewRecordMapping } from './record-snapshot-internal.mjs';
export { projectRecordSnapshot } from './record-snapshot.mjs';

export function createNotionClient(binding, options = {}) {
  const config = recordObject(binding, ['sourceId', 'principalId', 'dataSourceId', 'maxRows', 'resultMapping', 'reserve']);
  recordText(config.sourceId, true); recordText(config.principalId, true);
  requireRecord(typeof config.dataSourceId === 'string' && /^(?:[a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/iu.test(config.dataSourceId), 'SOURCE');
  requireRecord(Number.isInteger(config.maxRows) && config.maxRows >= 1 && config.maxRows <= 100, 'ROW_LIMIT');
  requireRecord(typeof config.reserve === 'function', 'HOST_REQUIRED');
  const resultMapping = reviewRecordMapping(config.resultMapping);
  const source = freezeRecord({ provider: 'notion', sourceId: config.sourceId, collectionId: config.dataSourceId, principalId: config.principalId });
  const args = freezeRecord({ mode: 'rows', data_source_url: `collection://${config.dataSourceId}`, limit: config.maxRows });
  const session = createReadonlyMcpSession({ provider: 'notion', endpoint: 'https://mcp.notion.com/mcp', sourceId: source.sourceId,
    principalId: source.principalId, protocolVersion: '2026-07-28', tools: ['notion-query-data-sources'],
    reserve: effect => config.reserve.call(binding, effect) }, options);
  return createRecordReader(signal => session.run(async callTool => {
    const result = await callTool('notion-query-data-sources', args);
    return normalizeRecordResult(result, { source, mapping: resultMapping, maxRows: config.maxRows,
      fetchedAt: new Date().toISOString(), textFormat: 'provider-markdown' });
  }, { signal }));
}
