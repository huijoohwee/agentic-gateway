import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createGatewayMcpHttpServer, resolveMcpHttpAccess } from '../mcp/http.mjs';
import { DEFAULT_INSTRUCTIONS, MODERN_PROTOCOL_VERSION, createGatewayMcpServer } from '../mcp/server.mjs';
import { registerGatewayWebMcp } from '../mcp/webmcp.mjs';
import { createGatewayServer } from '../server.mjs';

const CLI = fileURLToPath(new URL('../bin/agentic-gateway-mcp.mjs', import.meta.url));
const NAMES = ['list', 'describe', 'profile', 'query'].map(name => `gateway.tables.${name}`);
const tableNames = server => server.listTools().map(tool => tool.name).filter(name => name.startsWith('gateway.tables.'));
const meta = { 'io.modelcontextprotocol/protocolVersion': MODERN_PROTOCOL_VERSION, 'io.modelcontextprotocol/clientCapabilities': {} };

function source(calls = []) {
  const answer = method => async (input, options) => { calls.push({ method, input, options }); return { method }; };
  return { list: answer('list'), describe: answer('describe'), profile: answer('profile'), query: answer('query') };
}

test('table tools appear only with a source, in the all and tables profiles, and are read-only', () => {
  for (const profile of ['all', 'tables']) assert.deepEqual(tableNames(createGatewayMcpServer({ env: {}, profile })), []);
  for (const profile of ['all', 'tables']) {
    const server = createGatewayMcpServer({ env: {}, profile, tableSource: source() });
    assert.deepEqual(tableNames(server), NAMES);
    for (const tool of server.listTools().filter(item => NAMES.includes(item.name))) {
      assert.deepEqual(tool.annotations, { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });
      for (const [key, value] of Object.entries(tool.inputSchema.properties)) assert.ok(value.description, `${tool.name}.${key}`);
      // Hosts prefix a plugin's tools and drop any name over 128 characters.
      assert.ok(`mcp__plugin_agentic-gateway_agentic_gateway__${tool.name}`.length <= 128);
    }
  }
  assert.deepEqual(tableNames(createGatewayMcpServer({ env: {}, profile: 'open-data', tableSource: source() })), []);
  assert.throws(() => createGatewayMcpServer({ env: {}, tableSource: { list() {} } }), { code: 'TABLE_SOURCE_INVALID' });
});

test('the server tells a host that it is a SQL data source only when it is one', async () => {
  const discover = { jsonrpc: '2.0', id: 1, method: 'server/discover', params: { _meta: meta } };
  const told = async options => (await createGatewayMcpServer({ env: {}, ...options }).handleRequest(discover)).result.instructions;
  assert.equal(await told({}), DEFAULT_INSTRUCTIONS);
  assert.match(await told({ tableSource: source() }), /read-only SQL data source/);
});

test('calls reach the source with checked input and a cancel signal, and its refusals reach the caller', async () => {
  const calls = [], tableSource = source(calls), server = createGatewayMcpServer({ env: {}, tableSource });
  const { signal } = new AbortController();
  assert.deepEqual(await server.callTool('gateway.tables.query', { sql: 'SELECT 1\n', maxRows: 5 }, { signal }), { method: 'query' });
  assert.deepEqual(calls, [{ method: 'query', input: { sql: 'SELECT 1\n', maxRows: 5 }, options: { signal } }]);
  for (const [name, input] of [
    ['query', {}], ['query', { sql: 'SELECT 1', maxRows: 1001 }], ['query', { sql: 'SELECT 1', path: '/etc' }],
    ['describe', { table: 'a; DROP TABLE a' }], ['profile', { table: 'shops', columns: [] }],
  ]) await assert.rejects(server.callTool(`gateway.tables.${name}`, input), undefined, JSON.stringify(input));
  assert.equal(calls.length, 1);

  tableSource.query = async () => { throw Object.assign(new Error('no such column: nope'), { code: 'SQL_REFUSED' }); };
  const reply = await server.handleRequest({ jsonrpc: '2.0', id: 2, method: 'tools/call',
    params: { name: 'gateway.tables.query', arguments: { sql: 'SELECT nope' }, _meta: meta } });
  assert.equal(reply.result.isError, true);
  assert.deepEqual(reply.result.structuredContent, { ok: false, code: 'SQL_REFUSED', message: 'no such column: nope' });
});

test('HTTP refuses local tables without caller authentication, loopback included', async () => {
  const refused = { code: 'MCP_AUTH_REQUIRED' }, options = { env: {}, tableSource: source(), host: '127.0.0.1', port: 0 };
  assert.throws(() => resolveMcpHttpAccess(createGatewayMcpServer(options), { env: {} }), refused);
  await assert.rejects(createGatewayMcpHttpServer(options), refused);
  await assert.rejects(createGatewayServer({ host: '127.0.0.1', port: 0, revision: null, env: {}, mcpOptions: options }), refused);
  const token = 't'.repeat(40), env = { AGENTIC_GATEWAY_MCP_BEARER_TOKEN: token };
  const handle = await createGatewayMcpHttpServer({ ...options, env });
  try {
    const call = headers => fetch(handle.endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...headers },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'gateway.tables.list', arguments: {} } }) });
    assert.equal((await call({})).status, 401);
    const answer = await call({ Authorization: `Bearer ${token}` });
    assert.deepEqual((await answer.json()).result.structuredContent, { method: 'list' });
  } finally { await handle.close(); }
});

test('browser WebMCP never registers table tools', async () => {
  const names = [], target = { registerTool: tool => { names.push(tool.name); } };
  await registerGatewayWebMcp(target, { tableSource: source() });
  assert.ok(names.length > 0 && !names.some(name => /gateway[._]tables/.test(name)));
});

test('the command line loads a source module by flag or environment and reports a bad one', t => {
  const dir = mkdtempSync(join(tmpdir(), 'gateway-tables-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const good = join(dir, 'good.mjs'), bad = join(dir, 'bad.mjs');
  writeFileSync(good, "const say = name => async input => ({ name, input });\nexport const openTableSource = () => ({ list: say('list'), describe: say('describe'), profile: say('profile'), query: say('query') });\n");
  writeFileSync(bad, 'export const other = 1;\n');
  const run = (args, env = {}) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', timeout: 15_000, env: { PATH: process.env.PATH, ...env } });
  const call = ['--call=gateway.tables.describe', '{"table":"shops"}'], expected = { name: 'describe', input: { table: 'shops' } };
  assert.deepEqual(JSON.parse(run([`--tables=${good}`, '--profile=tables', ...call]).stdout), expected);
  assert.deepEqual(JSON.parse(run(call, { AGENTIC_GATEWAY_TABLES: good }).stdout), expected);
  assert.equal(run(call, { AGENTIC_GATEWAY_TABLES: ' ' }).status, 1);
  const wrong = run([`--tables=${bad}`, '--list-tools']);
  assert.equal(wrong.status, 1);
  assert.match(wrong.stderr, /exports openTableSource/);
  assert.equal(run(['--tables=', '--list-tools']).status, 2);
  assert.match(run([`--tables=${good}`, '--http', '--port=0']).stderr, /AGENTIC_GATEWAY_MCP_BEARER_TOKEN/);
});
