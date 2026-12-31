import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createGatewayMcpHttpServer } from '../mcp/http.mjs';
import { MODERN_PROTOCOL_VERSION, createGatewayMcpServer } from '../mcp/server.mjs';
import { SKILLS_EXTENSION } from '../mcp/skills.mjs';

const ROOT = fileURLToPath(new URL('../skills/', import.meta.url));
const CLI = fileURLToPath(new URL('../bin/agentic-gateway-mcp.mjs', import.meta.url));
const _meta = { 'io.modelcontextprotocol/protocolVersion': MODERN_PROTOCOL_VERSION, 'io.modelcontextprotocol/clientCapabilities': {} };
const request = (method, params = {}, id = 1) => ({ jsonrpc: '2.0', id, method, params: { _meta, ...params } });
const answer = async () => ({}), tableSource = { list: answer, describe: answer, profile: answer, query: answer };
const ask = async (server, method, params) => (await server.handleRequest(request(method, params)));
const names = async server => (await ask(server, 'skills/list')).result?.skills.map(skill => skill.frontmatter.name);

test('every listed skill file has the size and digest of the bytes that are read', async () => {
  const server = createGatewayMcpServer({ env: {}, tableSource });
  assert.deepEqual((await ask(server, 'server/discover')).result.capabilities, { tools: {}, resources: {}, prompts: {}, extensions: { [SKILLS_EXTENSION]: {} } });
  const { result } = await ask(server, 'skills/list');
  assert.deepEqual([result.resultType, result.ttlMs, result.cacheScope], ['complete', 300_000, 'public']);
  assert.deepEqual(result.skills.map(skill => skill.frontmatter.name).sort(), readdirSync(ROOT).filter(name => !name.startsWith('.')).sort());
  for (const skill of result.skills) {
    const { name } = skill.frontmatter, folder = join(ROOT, name);
    assert.equal(skill.uri, `skill://${name}/SKILL.md`);
    assert.deepEqual(skill.resources.map(file => file.uri).sort(),
      readdirSync(folder, { recursive: true }).filter(path => path.endsWith('.md')).map(path => `skill://${name}/${path}`).sort());
    for (const { uri, digest, size } of skill.resources) {
      const read = (await ask(server, 'resources/read', { uri })).result, [content] = read.contents, bytes = Buffer.from(content.text);
      assert.deepEqual([read.resultType, content.uri, content.mimeType, bytes.byteLength], ['complete', uri, 'text/markdown', size]);
      assert.equal(digest, `sha256:${createHash('sha256').update(bytes).digest('hex')}`);
    }
    assert.deepEqual((await ask(server, 'skills/get', { uri: skill.uri })).result.skill, skill);
  }
});

test('skill frontmatter is plain one-line text, as the server reads it', () => {
  for (const name of readdirSync(ROOT).filter(item => !item.startsWith('.'))) {
    const [, block] = /^---\n([\s\S]*?)\n---\n/.exec(readFileSync(join(ROOT, name, 'SKILL.md'), 'utf8'));
    const lines = block.split('\n');
    assert.equal(lines[0], `name: ${name}`);
    assert.match(lines[1], /^description: [A-Z]/);
    // Anything else would need a YAML parser: quotes, comments, nested keys or a second colon.
    for (const line of lines) assert.doesNotMatch(line.slice(line.indexOf(': ') + 2), /^["'[{|>&*!%@`-]|: | #|:$/, line);
    assert.equal(lines.length, 2);
  }
});

test('a skill is served only beside its tools, and not by a host with its own package reader', async () => {
  const served = options => names(createGatewayMcpServer({ env: {}, ...options }));
  assert.deepEqual(await served({ profile: 'tables', tableSource }), ['table-analysis']);
  assert.deepEqual(await served({ profile: 'open-data' }), ['open-data-research']);
  assert.deepEqual(await served({}), ['gateway-mcp', 'open-data-research']);
  for (const options of [{ profile: 'tables' }, { profile: 'commerce' }, { readPackageText: async () => '{}' }]) {
    const server = createGatewayMcpServer({ env: {}, ...options });
    assert.equal((await ask(server, 'server/discover')).result.capabilities.extensions, undefined);
    for (const method of ['skills/list', 'skills/get']) assert.equal((await ask(server, method)).error.code, -32601);
  }
});

test('only listed files can be read, and the 2025-11-25 handshake is unchanged', async () => {
  const server = createGatewayMcpServer({ env: {}, profile: 'tables', tableSource });
  for (const uri of ['skill://table-analysis/../../package.json', 'skill://table-analysis/%2e%2e/%2e%2e/package.json', 'skill://table-analysis/',
    'skill://table-analysis', 'skill://gateway-mcp/SKILL.md', 'skill:///etc/passwd', 'SKILL://table-analysis/SKILL.md', undefined, 7]) {
    for (const method of ['resources/read', 'skills/get']) assert.equal((await ask(server, method, { uri })).error.code, -32602, `${method} ${uri}`);
  }
  assert.equal((await ask(server, 'skills/get', { uri: 'skill://table-analysis/SKILL.md', path: '/etc' })).error.code, -32602);
  assert.equal((await ask(server, 'skills/list', { cursor: 'x' })).error.code, -32602);

  const legacy = createGatewayMcpServer({ env: {}, tableSource });
  const hello = await legacy.handleRequest({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'test', version: '1' } } });
  assert.deepEqual(hello.result.capabilities, { tools: {}, resources: {}, prompts: {} });
  await legacy.handleRequest({ jsonrpc: '2.0', method: 'notifications/initialized' });
  assert.equal((await legacy.handleRequest({ jsonrpc: '2.0', id: 2, method: 'skills/list', params: {} })).error.code, -32601);
});

test('skills reach a caller over HTTP and over stdio', async t => {
  const handle = await createGatewayMcpHttpServer({ host: '127.0.0.1', port: 0, env: {} });
  t.after(() => handle.close());
  const response = await fetch(handle.endpoint, { method: 'POST', body: JSON.stringify(request('skills/list')),
    headers: { 'Content-Type': 'application/json', 'MCP-Protocol-Version': MODERN_PROTOCOL_VERSION, 'Mcp-Method': 'skills/list' } });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).result.skills.length, 2);

  const dir = mkdtempSync(join(tmpdir(), 'gateway-skills-')), source = join(dir, 'source.mjs');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(source, 'const say = async () => ({});\nexport const openTableSource = () => ({ list: say, describe: say, profile: say, query: say });\n');
  // From another folder, as a host starts it.
  const child = spawn(process.execPath, [CLI, '--stdio', '--profile=tables', `--tables=${source}`], { cwd: dir, env: {}, stdio: ['pipe', 'pipe', 'inherit'] });
  t.after(() => child.kill());
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const over = async message => { child.stdin.write(JSON.stringify(message) + '\n'); return JSON.parse((await lines.next()).value).result; };
  assert.ok((await over(request('server/discover', {}, 1))).capabilities.extensions[SKILLS_EXTENSION]);
  const [skill] = (await over(request('skills/list', {}, 2))).skills;
  assert.equal(skill.frontmatter.name, 'table-analysis');
  assert.match((await over(request('resources/read', { uri: skill.uri }, 3))).contents[0].text, /^---\nname: table-analysis\n/);
});
