import { createReadonlyMcpSession } from './readonly-mcp.mjs';
import { createRecordReader, freezeRecord, normalizeRecordResult, recordArray, recordObject, recordText, requireRecord, reviewRecordMapping } from './record-snapshot-internal.mjs';
export { projectRecordSnapshot } from './record-snapshot.mjs';

export function createAirtableClient(binding, options = {}) {
  const config = recordObject(binding, ['sourceId', 'principalId', 'baseId', 'tableId', 'fieldIds', 'maxRows', 'protocolVersion', 'resultMapping', 'reserve']);
  recordText(config.sourceId, true); recordText(config.principalId, true);
  const identifier = (value, prefix) => {
    recordText(value, true);
    requireRecord(value.length <= 128 && value.startsWith(prefix) && /^[A-Za-z0-9]+$/u.test(value) && value.length > prefix.length, 'SOURCE');
    return value;
  };
  identifier(config.baseId, 'app'); identifier(config.tableId, 'tbl');
  const fieldIds = recordArray(config.fieldIds, 1, 64).map(value => identifier(value, 'fld'));
  requireRecord(new Set(fieldIds).size === fieldIds.length, 'FIELDS');
  requireRecord(Number.isInteger(config.maxRows) && config.maxRows >= 1 && config.maxRows <= 100, 'ROW_LIMIT');
  requireRecord(['2025-06-18', '2026-07-28'].includes(config.protocolVersion), 'PROTOCOL');
  requireRecord(typeof config.reserve === 'function', 'HOST_REQUIRED');
  const resultMapping = reviewRecordMapping(config.resultMapping);
  const source = freezeRecord({ provider: 'airtable', sourceId: config.sourceId,
    collectionId: `${config.baseId}/${config.tableId}`, principalId: config.principalId });
  const args = freezeRecord({ baseId: config.baseId, tableId: config.tableId, fieldIds, pageSize: config.maxRows });
  const session = createReadonlyMcpSession({ provider: 'airtable', endpoint: 'https://mcp.airtable.com/mcp', sourceId: source.sourceId,
    principalId: source.principalId, protocolVersion: config.protocolVersion, tools: ['list_records_for_table'],
    reserve: effect => config.reserve.call(binding, effect) }, options);
  return createRecordReader(signal => session.run(async callTool => {
    const result = await callTool('list_records_for_table', args);
    return normalizeRecordResult(result, { source, mapping: resultMapping, maxRows: config.maxRows,
      fetchedAt: new Date().toISOString(), textFormat: 'plain' });
  }, { signal }));
}
