// Read-only table tools over a source the host supplies. Gateway holds no tables and no SQL engine of its own.
import { TIER1_ANNOTATIONS } from './schemas.mjs';

const METHODS = Object.freeze(['list', 'describe', 'profile', 'query']);

export const TABLES_INSTRUCTIONS =
  'This server is also a read-only SQL data source for tables on this computer. Call gateway.tables.list, then describe a table before you query it. Repeat the source, date, licence and caveat with every result.';

export function validateTableSource(source) {
  if (source === null || source === undefined) return null;
  if (typeof source !== 'object' || METHODS.some(name => typeof source[name] !== 'function')) {
    throw Object.assign(new TypeError(`A table source needs the functions ${METHODS.join(', ')}`), { code: 'TABLE_SOURCE_INVALID' });
  }
  return source;
}

export function buildTableSpecs({ spec, obj, str, int, tableSource }) {
  if (!tableSource) return [];
  const name = { pattern: '^[a-z][a-z0-9_]*$' };
  const table = str(64, { ...name, description: 'Table name from gateway.tables.list.' });
  const tool = (method, title, description, input) =>
    spec(`gateway.tables.${method}`, title, description, input, TIER1_ANNOTATIONS, (args, signal) => tableSource[method](args, { signal }));
  return [
    tool('list', 'List Database Tables',
      'List the tables of the local SQL data source with their meaning, row count, date and SQL dialect. Start here to explore the schema.',
      obj({ search: str(128, { description: 'Only tables whose name, meaning, columns or source contain every word.' }) })),
    tool('describe', 'Describe Table Schema',
      'Read one table\'s schema: what a row is, every column with its type and meaning, primary key, foreign keys to join on, sample rows, source, licence and caveat.',
      obj({ table }, ['table'])),
    tool('profile', 'Profile Table Data Quality',
      'Measure a table before analysis: exact row count and, for each column, empty values, distinct values, duplicates, range, percentiles, spread, letter-case variants and most common values.',
      obj({
        table,
        columns: { type: 'array', minItems: 1, maxItems: 64, uniqueItems: true, items: str(64, name), description: 'Only these columns. Omit for all of them.' },
      }, ['table'])),
    tool('query', 'Run Read-Only SQL Query',
      'Run one SELECT or WITH query over the local tables and get rows with their source, licence and caveats. It cannot change data. Aggregate in SQL; long results are cut and marked truncated.',
      obj({
        sql: str(16_000, { description: 'One SELECT or WITH query in the dialect that gateway.tables.list names.' }),
        maxRows: { ...int(1, 1000), description: 'Most rows to return. Default 100.' },
      }, ['sql'])),
  ];
}
