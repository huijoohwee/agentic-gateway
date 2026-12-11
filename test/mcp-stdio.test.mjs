import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import refIndexJson from '../references/index.json' with { type: 'json' };
import catalogIndexJson from '../catalog/index.json' with { type: 'json' };
import { RPC_CODES } from '../mcp/schemas.mjs';
import { MODERN_PROTOCOL_VERSION, LEGACY_PROTOCOL_VERSION, createGatewayMcpServer } from '../mcp/server.mjs';
import { MAX_LINE_BYTES, createLineFramer, createStdioConnection, runGatewayMcpStdio } from '../mcp/stdio.mjs';

const BIN_PATH = fileURLToPath(new URL('../bin/agentic-gateway-mcp.mjs', import.meta.url));

const MODERN_META = Object.freeze({
  'io.modelcontextprotocol/protocolVersion': MODERN_PROTOCOL_VERSION,
  'io.modelcontextprotocol/clientCapabilities': {},
  'io.modelcontextprotocol/clientInfo': { name: 'stdio-test', version: '0.1.0' },
});

function runCliProcess(args = [], stdinLines = [], envOverrides = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [BIN_PATH, ...args], {
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, ...envOverrides },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.once('error', reject);
    child.once('close', exitCode => resolve({ exitCode, stdout, stderr }));
    for (const line of stdinLines) {
      child.stdin.write((typeof line === 'string' ? line : JSON.stringify(line)) + '\n');
    }
    child.stdin.end();
  });
}

test('framer: handles chunked UTF-8, CRLF, and oversize frame discard + recovery', () => {
  const lines = [];
  let oversized = 0;
  const framer = createLineFramer({
    maxBytes: 64,
    onLine: line => lines.push(line),
    onOversize: () => { oversized += 1; },
  });

  const multibyte = Buffer.from('{"msg":"笔记"}\r\n', 'utf8');
  framer.push(multibyte.subarray(0, 10));
  framer.push(multibyte.subarray(10));
  framer.push('x'.repeat(40));
  framer.push('y'.repeat(40) + '\n{"after":true}\n');
  framer.end();

  assert.equal(oversized, 1);
  assert.deepEqual(lines, ['{"msg":"笔记"}', '{"after":true}']);
});

test('stdio connection: parse errors, duplicate IDs, MAX_IN_FLIGHT=8, cancellation, and timeout', async () => {
  const replies = [];
  let releaseSlow;
  const slowGate = new Promise(resolve => { releaseSlow = resolve; });
  let slowAborted = false;

  const baseServer = createGatewayMcpServer();
  const customServer = {
    async handleRequest(message, opts) {
      if (message?.method === 'tools/call' && message?.params?.name === 'slow.tool') {
        opts.signal?.addEventListener('abort', () => { slowAborted = true; }, { once: true });
        await slowGate;
        opts.signal?.throwIfAborted?.();
      }
      if (message?.method === 'tools/call' && message?.params?.name === 'hang.tool') {
        await new Promise((_, reject) => {
          opts.signal?.addEventListener('abort', () => reject(opts.signal.reason), { once: true });
        });
      }
      return baseServer.handleRequest(message, opts);
    },
  };

  const conn = createStdioConnection(customServer, {
    maxInFlight: 2,
    timeoutMs: 80,
    write: msg => { replies.push(msg); },
  });

  // 1. Parse error (-32700) does not kill connection
  conn.receiveLine('{malformed-json');
  await conn.idle();
  assert.equal(replies.at(-1).error.code, RPC_CODES.PARSE_ERROR);
  assert.equal(replies.at(-1).id, null);

  // 2. Start two in-flight requests, verify duplicate ID (-32600) and overload (-31000)
  conn.receive({ jsonrpc: '2.0', id: 'req-1', method: 'tools/call', params: { name: 'slow.tool', _meta: MODERN_META } });
  conn.receive({ jsonrpc: '2.0', id: 'req-1', method: 'ping', params: { _meta: MODERN_META } });
  conn.receive({ jsonrpc: '2.0', id: 'req-2', method: 'tools/call', params: { name: 'slow.tool', _meta: MODERN_META } });
  conn.receive({ jsonrpc: '2.0', id: 'req-3', method: 'ping', params: { _meta: MODERN_META } });

  // 3. Cancel req-1 via notifications/cancelled -> response suppressed & AbortSignal fired
  conn.receive({
    jsonrpc: '2.0',
    method: 'notifications/cancelled',
    params: { requestId: 'req-1', _meta: MODERN_META },
  });
  assert.equal(slowAborted, true);

  releaseSlow();
  await conn.idle();

  assert.equal(replies.some(r => r.id === 'req-1' && r.error?.code === RPC_CODES.INVALID_REQUEST), true);
  assert.equal(replies.some(r => r.id === 'req-1' && r.result !== undefined), false);
  assert.equal(replies.some(r => r.id === 'req-3' && r.error?.code === RPC_CODES.SERVER_OVERLOADED), true);

  // 4. Timeout produces -32603 MCP_TIMEOUT when client didn't cancel
  conn.receive({ jsonrpc: '2.0', id: 'hang-1', method: 'tools/call', params: { name: 'hang.tool', _meta: MODERN_META } });
  await conn.idle();
  const timeoutReply = replies.find(r => r.id === 'hang-1');
  assert.equal(timeoutReply.error.code, RPC_CODES.INTERNAL_ERROR);
  assert.equal(timeoutReply.error.data.code, 'MCP_TIMEOUT');

  await conn.close();
});

test('runGatewayMcpStdio: stream framing, oversize line rejection, and clean EOF drain', async () => {
  const input = new PassThrough();
  const output = new PassThrough();
  let rawOut = '';
  output.setEncoding('utf8');
  output.on('data', chunk => { rawOut += chunk; });

  const server = createGatewayMcpServer();
  const runner = runGatewayMcpStdio(server, { input, output });

  input.write('x'.repeat(MAX_LINE_BYTES + 32) + '\n');
  input.write(JSON.stringify({ jsonrpc: '2.0', id: 10, method: 'ping', params: { _meta: MODERN_META } }) + '\n');
  input.end();

  await runner;
  const parsedLines = rawOut.trim().split('\n').map(line => JSON.parse(line));
  assert.equal(parsedLines.length, 2);
  assert.equal(parsedLines[0].error.code, RPC_CODES.INVALID_REQUEST);
  assert.equal(parsedLines[1].id, 10);
  assert.equal(parsedLines[1].result.resultType, 'complete');
});

test('CLI bin: executable permissions, --version, --help, stderr-only errors, and modern + legacy E2E stdio', async () => {
  const fileStat = await stat(BIN_PATH);
  assert.notEqual(fileStat.mode & 0o111, 0, 'bin/agentic-gateway-mcp.mjs must be executable (0755)');

  const ver = await runCliProcess(['--version']);
  assert.equal(ver.exitCode, 0);
  assert.equal(ver.stdout, '0.1.0\n');
  assert.equal(ver.stderr, '');

  const help = await runCliProcess(['--help']);
  assert.equal(help.exitCode, 0);
  assert.match(help.stdout, /Usage: agentic-gateway-mcp/);
  assert.equal(help.stderr, '');

  const badFlag = await runCliProcess(['--unknown-flag']);
  assert.equal(badFlag.exitCode, 2);
  assert.equal(badFlag.stdout, '');
  assert.match(badFlag.stderr, /agentic-gateway-mcp:/);

  // Modern 2026-07-28 E2E session: verify 0 non-JSON bytes on stdout and 0 stderr bytes
  const modernRun = await runCliProcess([], [
    { jsonrpc: '2.0', id: 1, method: 'server/discover', params: { _meta: MODERN_META } },
    { jsonrpc: '2.0', id: 2, method: 'tools/list', params: { _meta: MODERN_META } },
    { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'gateway.profiles.discover', arguments: {}, _meta: MODERN_META } },
    { jsonrpc: '2.0', id: 4, method: 'resources/read', params: { uri: 'gateway://references/pin', _meta: MODERN_META } },
    { jsonrpc: '2.0', id: 5, method: 'prompts/list', params: { _meta: MODERN_META } },
  ]);
  assert.equal(modernRun.exitCode, 0);
  assert.equal(modernRun.stderr, '');
  const modernMessages = modernRun.stdout.trim().split('\n').map(line => JSON.parse(line));
  assert.equal(modernMessages.length, 5);
  const modernById = new Map(modernMessages.map(m => [m.id, m]));
  assert.equal(modernById.get(1).result.resultType, 'complete');
  assert.equal(modernById.get(2).result.tools.length, 32);
  assert.equal(modernById.get(3).result.isError, false);
  assert.equal(modernById.get(3).result.structuredContent.count, 11);
  assert.equal(
    modernById.get(3).result.structuredContent.profiles.some(
      p => p.manifest.id === 'vcs/github-mcp' && p.mcpToolName === 'vcs.github-mcp',
    ),
    true,
  );
  assert.ok(modernById.get(4).result.contents[0].text.includes('indexDigest'));
  assert.equal(modernById.get(5).result.prompts.length, 4);

  // Legacy 2025-11-25 E2E session with --allow-dev-presets
  const tempDir = await mkdtemp(join(tmpdir(), 'mcp-cli-e2e-'));
  try {
    const firstEntry = refIndexJson.entries[0];
    const fakeBytes = 'unmatched-digest-check';
    await mkdir(join(tempDir, firstEntry.owner, 'guidelines'), { recursive: true });
    await writeFile(join(tempDir, firstEntry.owner, firstEntry.path), fakeBytes);

    const legacyRun = await runCliProcess(['--allow-dev-presets', `--owners=${tempDir}`], [
      {
        jsonrpc: '2.0', id: 'init', method: 'initialize',
        params: { protocolVersion: LEGACY_PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: 'e2e', version: '1.0' } },
      },
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      { jsonrpc: '2.0', id: 'p-list', method: 'prompts/list', params: {} },
      { jsonrpc: '2.0', id: 'p-get', method: 'prompts/get', params: { name: 'canvas-sketch' } },
      { jsonrpc: '2.0', id: 'r-tampered', method: 'resources/read', params: { uri: `gateway://references/entry/${encodeURIComponent(firstEntry.id)}` } },
    ]);
    assert.equal(legacyRun.exitCode, 0);
    assert.equal(legacyRun.stderr, '');
    const legacyMsgs = legacyRun.stdout.trim().split('\n').map(line => JSON.parse(line));
    assert.equal(legacyMsgs.length, 4);
    const legacyById = new Map(legacyMsgs.map(m => [m.id, m]));
    assert.equal(legacyById.get('init').result.protocolVersion, LEGACY_PROTOCOL_VERSION);
    assert.ok(catalogIndexJson.presets.length >= 22);
    assert.equal(legacyById.get('p-list').result.prompts.length, catalogIndexJson.presets.length + 4);
    assert.match(legacyById.get('p-get').result.messages[0].content.text, /\/canvas\.project/);
    assert.equal(legacyById.get('r-tampered').error.data.code, 'body_digest_mismatch');
    assert.notEqual(createHash('sha256').update(fakeBytes).digest('hex'), firstEntry.digest);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});
