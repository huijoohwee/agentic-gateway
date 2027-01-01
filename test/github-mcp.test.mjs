import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import {
  GITHUB_MCP_BINARY,
  GITHUB_MCP_DEFAULT_TOOLSETS,
  GITHUB_MCP_HOMEBREW_FORMULA,
  GITHUB_MCP_LICENSE,
  GITHUB_MCP_MAX_BYTES,
  GITHUB_MCP_PAID_RISK_TOOLSETS,
  GITHUB_MCP_PROTOCOL_VERSION,
  GITHUB_MCP_PROVIDER,
  GITHUB_MCP_REPOSITORY,
  GITHUB_MCP_TOKEN_ENV,
  GITHUB_MCP_TOOLSETS,
  buildGitHubMcpStdioArgs,
  buildGitHubMcpWireRequest,
  createGitHubMcpClient,
  githubMcp,
  githubMcpClientConfig,
  parseGitHubMcpWireReply,
  validateGitHubMcpOptions,
} from '../connectors/github-mcp.mjs';

function freeGrant(effect, extra = {}) {
  return {
    effect,
    freeTier: true,
    providerHardCapUsd: 0,
    reservedCalls: 1,
    expiresAt: Date.now() + 60_000,
    token: 'ghp_fixture_token_0123456789',
    ...extra,
  };
}

function createFakeSpawn(handler) {
  const launches = [];
  function spawnImpl(command, args, opts) {
    const child = new EventEmitter();
    const stdout = new EventEmitter();
    const stderr = new EventEmitter();
    const written = [];
    let killed = null;
    let stdinEnded = false;
    child.stdout = stdout;
    child.stderr = stderr;
    child.kill = signal => {
      killed = signal ?? 'SIGTERM';
      return true;
    };
    child.stdin = {
      write(chunk) {
        const text = String(chunk);
        written.push(text);
        handler({ command, args, opts, child, stdout, stderr, text, written });
        return true;
      },
      end() {
        stdinEnded = true;
      },
    };
    launches.push({
      command,
      args,
      opts,
      written,
      get killed() { return killed; },
      get stdinEnded() { return stdinEnded; },
    });
    return child;
  }
  return { spawnImpl, launches };
}

test('offline defaults enforce read-only FOSS Homebrew stdio config without raw secrets', () => {
  assert.equal(githubMcp.provider, GITHUB_MCP_PROVIDER);
  assert.equal(githubMcp.binary, GITHUB_MCP_BINARY);
  assert.equal(githubMcp.license, GITHUB_MCP_LICENSE);
  assert.equal(githubMcp.costUsd, 0);
  assert.equal(githubMcp.defaultReadOnly, true);
  assert.ok(GITHUB_MCP_TOOLSETS.includes('repos'));
  assert.ok(GITHUB_MCP_PAID_RISK_TOOLSETS.every(t => !GITHUB_MCP_DEFAULT_TOOLSETS.includes(t)));

  const args = buildGitHubMcpStdioArgs();
  assert.deepEqual(args, [
    'stdio',
    '--toolsets=context,issues,pull_requests,repos,users',
    '--read-only',
  ]);
  assert.ok(Object.isFrozen(args));

  const config = githubMcpClientConfig({
    binary: '/opt/homebrew/bin/github-mcp-server',
    toolsets: ['repos', 'pull_requests'],
    tools: ['get_file_contents', 'list_pull_requests'],
    excludeTools: ['delete_file'],
    lockdownMode: true,
    host: 'https://github.example.com/',
    contentWindowSize: 4000,
    serverName: 'github-ro',
  });
  assert.deepEqual(config.install, {
    manager: 'homebrew',
    formula: GITHUB_MCP_HOMEBREW_FORMULA,
    command: ['brew', 'install', 'github-mcp-server'],
    repository: GITHUB_MCP_REPOSITORY,
    license: 'MIT',
  });
  assert.deepEqual(config.mcpServers['github-ro'], {
    command: '/opt/homebrew/bin/github-mcp-server',
    args: [
      'stdio',
      '--toolsets=repos,pull_requests',
      '--read-only',
      '--lockdown-mode',
      '--tools=get_file_contents,list_pull_requests',
      '--exclude-tools=delete_file',
      '--gh-host=https://github.example.com',
      '--content-window-size=4000',
    ],
    env: {
      [GITHUB_MCP_TOKEN_ENV]: '${GITHUB_PERSONAL_ACCESS_TOKEN}',
      GITHUB_HOST: 'https://github.example.com',
    },
  });
});

test('option validation rejects paid-risk toolsets, unsafe binaries, invalid hosts and unexpected fields', () => {
  for (const toolset of GITHUB_MCP_PAID_RISK_TOOLSETS) {
    assert.throws(() => validateGitHubMcpOptions({ toolsets: [toolset] }), { code: 'MCP_COPILOT_TOOLSET_UNAPPROVED' });
  }
  const optedIn = validateGitHubMcpOptions({ toolsets: ['repos', 'copilot'], allowCopilotToolsets: true });
  assert.deepEqual(optedIn.toolsets, ['repos', 'copilot']);

  const invalidOptions = [
    { unknown: true },
    { binary: '../github-mcp-server' },
    { binary: '/opt/../bin/github-mcp-server' },
    { binary: 'github-mcp-server; rm -rf /' },
    { binary: '' },
    { toolsets: [] },
    { toolsets: ['all'] },
    { toolsets: ['default'] },
    { toolsets: ['repos', 'repos'] },
    { toolsets: ['nonexistent'] },
    { tools: [] },
    { tools: ['BAD-TOOL'] },
    { excludeTools: ['a', 'a'] },
    { readOnly: 'true' },
    { lockdownMode: 1 },
    { serverName: '../bad' },
    { tokenEnv: 'lower_case' },
    { host: 'http://github.example.com' },
    { host: 'https://user:pass@github.example.com' },
    { host: 'https://github.example.com/api' },
    { host: 'https://github.example.com?x=1' },
    { contentWindowSize: 0 },
    { contentWindowSize: 100_001 },
  ];
  for (const bad of invalidOptions) {
    assert.throws(() => validateGitHubMcpOptions(bad), /MCP_/);
  }
  const polluted = Object.create({ toolsets: ['repos'] });
  assert.throws(() => validateGitHubMcpOptions(polluted), /MCP_/);
});

test('wire framing and reply parsing enforce JSON-RPC 2.0, byte caps and notifications', () => {
  const line = buildGitHubMcpWireRequest({
    id: 'req-1',
    method: 'tools/call',
    params: { name: 'get_file_contents', arguments: { owner: 'huijoohwee', repo: 'agentic-os', path: 'README.md' } },
  });
  assert.ok(line.endsWith('\n'));
  assert.equal(line.indexOf('\n'), line.length - 1);
  assert.deepEqual(JSON.parse(line), {
    jsonrpc: '2.0',
    id: 'req-1',
    method: 'tools/call',
    params: { name: 'get_file_contents', arguments: { owner: 'huijoohwee', repo: 'agentic-os', path: 'README.md' } },
  });

  assert.throws(() => buildGitHubMcpWireRequest({ id: -1, method: 'tools/list' }), { code: 'MCP_INVALID_REQUEST_ID' });
  assert.throws(() => buildGitHubMcpWireRequest({ id: '1', method: 'resources/read' }), { code: 'MCP_UNSUPPORTED_METHOD' });
  assert.throws(() => buildGitHubMcpWireRequest({
    id: '1',
    method: 'tools/call',
    params: { blob: 'x'.repeat(GITHUB_MCP_MAX_BYTES) },
  }), { code: 'MCP_REQUEST_TOO_LARGE' });

  assert.equal(parseGitHubMcpWireReply(JSON.stringify({
    jsonrpc: '2.0',
    method: 'notifications/progress',
    params: { progress: 1 },
  }), 'req-1'), undefined);
  assert.deepEqual(parseGitHubMcpWireReply(JSON.stringify({
    jsonrpc: '2.0',
    id: 'req-1',
    result: { content: [{ type: 'text', text: 'ok' }] },
  }), 'req-1'), { content: [{ type: 'text', text: 'ok' }] });

  for (const bad of [
    '{not-json',
    'x'.repeat(GITHUB_MCP_MAX_BYTES + 1),
    JSON.stringify({ jsonrpc: '1.0', id: 'req-1', result: {} }),
    JSON.stringify({ jsonrpc: '2.0', id: 'other', result: {} }),
    JSON.stringify({ jsonrpc: '2.0', id: 'req-1', result: {}, error: { code: -1 } }),
    JSON.stringify({ jsonrpc: '2.0', id: 'req-1', result: 'not-object' }),
  ]) {
    assert.throws(() => parseGitHubMcpWireReply(bad, 'req-1'), /MCP_/);
  }
  assert.throws(
    () => parseGitHubMcpWireReply(JSON.stringify({ jsonrpc: '2.0', id: 'req-1', error: { code: -32602, message: 'bad' } }), 'req-1'),
    err => err.code === 'MCP_RPC_ERROR' && err.cause?.code === -32602,
  );
});

test('guarded stdio client performs initialize + tools/list + tools/call with minimal env and cleanup', async () => {
  const effects = [];
  const { spawnImpl, launches } = createFakeSpawn(({ stdout, text }) => {
    const msg = JSON.parse(text);
    if (msg.method === 'initialize') {
      queueMicrotask(() => {
        stdout.emit('data', JSON.stringify({ jsonrpc: '2.0', method: 'notifications/message', params: {} }) + '\n');
        stdout.emit('data', JSON.stringify({
          jsonrpc: '2.0',
          id: msg.id,
          result: { protocolVersion: GITHUB_MCP_PROTOCOL_VERSION, capabilities: { tools: {} } },
        }) + '\n');
      });
    } else if (msg.method === 'tools/list') {
      queueMicrotask(() => {
        stdout.emit('data', JSON.stringify({
          jsonrpc: '2.0',
          id: msg.id,
          result: { tools: [{ name: 'get_file_contents' }] },
        }) + '\n');
      });
    } else if (msg.method === 'tools/call') {
      queueMicrotask(() => {
        stdout.emit('data', JSON.stringify({
          jsonrpc: '2.0',
          id: msg.id,
          result: { content: [{ type: 'text', text: msg.params.name + ':' + msg.params.arguments.path }] },
        }) + '\n');
      });
    }
  });

  const client = createGitHubMcpClient({
    toolsets: ['repos'],
    tools: ['get_file_contents'],
    host: 'https://github.example.com',
    reserve(effect) {
      effects.push(effect);
      return freeGrant(effect);
    },
  }, { spawnImpl, pathEnv: '/opt/homebrew/bin:/usr/bin' });

  assert.equal(client.describe().readOnly, true);
  const listed = await client.listTools();
  assert.deepEqual(listed.tools, [{ name: 'get_file_contents' }]);

  const called = await client.callTool({
    tool: 'get_file_contents',
    arguments: { owner: 'huijoohwee', repo: 'agentic-os', path: 'README.md' },
  });
  assert.equal(called.content[0].text, 'get_file_contents:README.md');
  assert.equal(effects.length, 2);
  assert.equal(effects[0].method, 'tools/list');
  assert.equal(effects[1].method, 'tools/call');
  assert.equal(effects[1].tool, 'get_file_contents');

  assert.equal(launches.length, 2);
  for (const launch of launches) {
    assert.equal(launch.command, GITHUB_MCP_BINARY);
    assert.equal(launch.opts.shell, false);
    assert.deepEqual(Object.keys(launch.opts.env).sort(), ['GITHUB_HOST', GITHUB_MCP_TOKEN_ENV, 'PATH']);
    assert.equal(launch.opts.env.PATH, '/opt/homebrew/bin:/usr/bin');
    assert.equal(launch.opts.env.GITHUB_HOST, 'https://github.example.com');
    assert.equal(launch.opts.env[GITHUB_MCP_TOKEN_ENV], 'ghp_fixture_token_0123456789');
    assert.equal(launch.killed, 'SIGTERM');
    assert.equal(launch.stdinEnded, true);
  }
});

test('invalid tools, reservation violations and concurrent grant reuse fail closed before spawn', async () => {
  let reserved = 0;
  let spawned = 0;
  const noopSpawn = () => { spawned++; throw new Error('unexpected spawn'); };

  const strictClient = createGitHubMcpClient({
    toolsets: ['repos'],
    tools: ['get_file_contents'],
    excludeTools: ['create_or_update_file'],
    reserve() { reserved++; },
  }, { spawnImpl: noopSpawn });

  for (const bad of [
    { tool: 'list_issues' },
    { tool: 'create_or_update_file' },
    { tool: 'BAD-NAME' },
    { tool: 'get_file_contents', extra: 1 },
    { tool: 'get_file_contents', arguments: [] },
  ]) {
    await assert.rejects(strictClient.callTool(bad), /MCP_/);
  }
  assert.equal(reserved, 0);
  assert.equal(spawned, 0);

  for (const patch of [
    { effect: {} },
    { freeTier: false },
    { providerHardCapUsd: 0.01 },
    { providerHardCapUsd: undefined },
    { reservedCalls: 0 },
    { reservedCalls: 2 },
    { expiresAt: 0 },
    { expiresAt: Infinity },
    { token: '' },
    { token: 'bad token with spaces' },
  ]) {
    const client = createGitHubMcpClient({
      reserve: effect => freeGrant(effect, patch),
    }, { spawnImpl: noopSpawn });
    await assert.rejects(client.listTools(), /MCP_/);
  }

  // Writable mode requires explicit writeApproved: true on the host grant.
  const writeClient = createGitHubMcpClient({
    readOnly: false,
    reserve: effect => freeGrant(effect),
  }, { spawnImpl: noopSpawn });
  await assert.rejects(writeClient.listTools(), { code: 'MCP_WRITE_APPROVAL_REQUIRED' });
  assert.equal(spawned, 0);

  // Concurrent calls cannot reuse the first reservation grant or mutate arguments in flight.
  const { promise, resolve } = Promise.withResolvers();
  let firstGrant;
  const { spawnImpl, launches } = createFakeSpawn(({ stdout, text }) => {
    const msg = JSON.parse(text);
    if (msg.method === 'initialize') {
      queueMicrotask(() => stdout.emit('data', JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: {} }) + '\n'));
    } else if (msg.method === 'tools/call') {
      assert.deepEqual(msg.params.arguments, { path: 'README.md' });
      queueMicrotask(() => stdout.emit('data', JSON.stringify({
        jsonrpc: '2.0', id: msg.id, result: { content: [] },
      }) + '\n'));
    }
  });
  const concurrent = createGitHubMcpClient({
    reserve: async effect => {
      firstGrant ??= freeGrant(effect);
      await promise;
      return firstGrant;
    },
  }, { spawnImpl });
  const req = { tool: 'get_file_contents', arguments: { path: 'README.md' } };
  const first = concurrent.callTool(req);
  const second = concurrent.callTool(req);
  req.arguments.path = 'MUTATED.md';
  resolve();
  assert.deepEqual(await first, { content: [] });
  await assert.rejects(second, { code: 'MCP_ZERO_COST_RESERVATION_REQUIRED' });
  assert.equal(launches.length, 1);
});

test('cancellation, timeouts, process exit and oversized output fail cleanly with zero retries', async () => {
  const controller = new AbortController();
  let reserved = 0;
  let spawned = 0;
  const abortedClient = createGitHubMcpClient({
    reserve: effect => {
      reserved++;
      controller.abort();
      return freeGrant(effect);
    },
  }, { spawnImpl: () => { spawned++; throw new Error('unexpected spawn'); } });

  await assert.rejects(abortedClient.listTools({ signal: controller.signal }), { name: 'AbortError' });
  await assert.rejects(abortedClient.listTools({ signal: controller.signal }), { name: 'AbortError' });
  assert.equal(reserved, 1);
  assert.equal(spawned, 0);

  // Oversized stdout triggers MCP_RESPONSE_TOO_LARGE and terminates child.
  const oversized = createFakeSpawn(({ stdout, text }) => {
    const msg = JSON.parse(text);
    if (msg.method === 'initialize') {
      queueMicrotask(() => stdout.emit('data', 'x'.repeat(GITHUB_MCP_MAX_BYTES + 10)));
    }
  });
  const oversizedClient = createGitHubMcpClient({ reserve: freeGrant }, { spawnImpl: oversized.spawnImpl });
  await assert.rejects(oversizedClient.listTools(), { code: 'MCP_RESPONSE_TOO_LARGE' });
  assert.equal(oversized.launches.length, 1);
  assert.equal(oversized.launches[0].killed, 'SIGTERM');

  // Premature child exit triggers MCP_PROCESS_EXITED without retrying.
  const exited = createFakeSpawn(({ child, text }) => {
    const msg = JSON.parse(text);
    if (msg.method === 'initialize') {
      queueMicrotask(() => child.emit('exit', 1, null));
    }
  });
  const exitedClient = createGitHubMcpClient({ reserve: freeGrant }, { spawnImpl: exited.spawnImpl });
  await assert.rejects(exitedClient.listTools(), err => err.code === 'MCP_PROCESS_EXITED' && err.exitCode === 1);
  assert.equal(exited.launches.length, 1);

  // Timeout bounds stuck sessions and kills child.
  const stuck = createFakeSpawn(() => {});
  const stuckClient = createGitHubMcpClient({ reserve: freeGrant }, { spawnImpl: stuck.spawnImpl, timeoutMs: 30 });
  await assert.rejects(stuckClient.listTools(), { code: 'MCP_TIMEOUT' });
  assert.equal(stuck.launches.length, 1);
  assert.equal(stuck.launches[0].killed, 'SIGTERM');
});

const hasLocalBinary = spawnSync(GITHUB_MCP_BINARY, ['--version'], { encoding: 'utf8' }).status === 0;

test('installed github-mcp-server binary answers offline read-only tools/list over stdio', {
  skip: !hasLocalBinary,
}, async () => {
  const client = createGitHubMcpClient({
    toolsets: ['repos'],
    readOnly: true,
    reserve: effect => freeGrant(effect, { token: 'dummy_offline_probe_token' }),
  }, { timeoutMs: 5_000 });
  const result = await client.listTools();
  assert.ok(Array.isArray(result.tools) && result.tools.length > 0);
  const names = new Set(result.tools.map(t => t.name));
  assert.ok(names.has('get_file_contents'));
  assert.ok(!names.has('create_or_update_file'));
  assert.ok(!names.has('delete_file'));
});

test('gateway.github_mcp.call_readonly is a read-only $0 surface on the MCP registry', async () => {
  const { createGatewayToolRegistry } = await import('../mcp/tools.mjs');
  const noCall = () => { throw new Error('unexpected dispatch'); };
  const stubClient = Object.freeze({
    describe: () => ({ readOnly: true }),
    listTools: noCall,
    callTool(request) {
      if (request.tool === 'create_or_update_file') {
        return Promise.resolve({ isError: true, content: [{ type: 'text', text: 'blocked' }] });
      }
      return Promise.resolve({ isError: false, content: [{ type: 'text', text: '{"login":"stub-user"}' }] });
    },
  });

  // Unconfigured hosts must refuse before any dispatch.
  const unconfigured = createGatewayToolRegistry({ enableTier2: true, env: {} });
  const noBindings = await unconfigured.executeRaw('gateway.github_mcp.call_readonly', { tool: 'get_me' })
    .then(() => { throw new Error('should refuse'); })
    .catch(error => error);
  assert.equal(noBindings.code, 'GITHUB_MCP_NOT_CONFIGURED');

  // A host-injected client answers a read while write-shaped tools surface isError upstream.
  const registry = createGatewayToolRegistry({
    enableTier2: true, env: {}, githubMcpGateway: stubClient,
  });
  const ok = await registry.executeRaw('gateway.github_mcp.call_readonly', { tool: 'get_me' });
  assert.equal(ok.provider, 'github-mcp');
  assert.equal(ok.tool, 'get_me');
  assert.equal(ok.reply.content[0].text, '{"login":"stub-user"}');

  const write = await registry.executeRaw('gateway.github_mcp.call_readonly', { tool: 'create_or_update_file' })
    .then(() => { throw new Error('should surface upstream error'); })
    .catch(error => error);
  assert.equal(write.code, 'GITHUB_MCP_UPSTREAM_ERROR');
});
