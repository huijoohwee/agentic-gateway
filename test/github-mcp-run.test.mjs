import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import {
  GITHUB_MCP_BINARY,
  GITHUB_MCP_PROTOCOL_VERSION,
  GITHUB_MCP_TOKEN_ENV,
} from '../connectors/github-mcp.mjs';
import {
  parseGitHubMcpCli,
  resolveGitHubMcpToken,
  runGitHubMcpCli,
} from '../tools/github-mcp-run.mjs';

function makeStream() {
  let text = '';
  return {
    write(chunk) { text += String(chunk); return true; },
    get text() { return text; },
  };
}

function createFakeStdioSpawn(responder) {
  const launches = [];
  function spawnImpl(command, args, opts) {
    const child = new EventEmitter();
    const stdout = new EventEmitter();
    const stderr = new EventEmitter();
    child.stdout = stdout;
    child.stderr = stderr;
    let killed = null;
    child.kill = sig => { killed = sig ?? 'SIGTERM'; return true; };
    child.stdin = {
      write(chunk) {
        const msg = JSON.parse(String(chunk));
        responder({ command, args, opts, child, stdout, stderr, msg });
        return true;
      },
      end() {},
    };
    launches.push({ command, args, opts, get killed() { return killed; } });
    return child;
  }
  return { spawnImpl, launches };
}

test('CLI parser validates flags through connectors/github-mcp.mjs and fails closed on bad inputs', () => {
  assert.equal(parseGitHubMcpCli([]).command, 'help');
  assert.equal(parseGitHubMcpCli(['--help']).command, 'help');

  const serve = parseGitHubMcpCli([
    'serve',
    '--binary=/opt/homebrew/bin/github-mcp-server',
    '--toolsets=context,repos',
    '--lockdown-mode',
    '--use-gh-token',
    '--host=https://github.example.com',
  ]);
  assert.equal(serve.command, 'serve');
  assert.equal(serve.validated.binary, '/opt/homebrew/bin/github-mcp-server');
  assert.deepEqual(serve.validated.toolsets, ['context', 'repos']);
  assert.equal(serve.validated.readOnly, true);
  assert.equal(serve.validated.lockdownMode, true);
  assert.equal(serve.runnerOptions.useGhToken, true);

  const call = parseGitHubMcpCli(['call', 'get_me', '{"minimal_output":true}']);
  assert.equal(call.tool, 'get_me');
  assert.deepEqual(call.toolArgs, { minimal_output: true });

  for (const bad of [
    ['unknown-cmd'],
    ['serve', '--unknown-flag'],
    ['serve', '--toolsets=copilot'],
    ['serve', '--offline-probe'],
    ['serve', '--repo=a/b', '--path=README.md'],
    ['e2e', '--repo=a/b'],
    ['e2e', '--repo=not-a-slug', '--path=README.md'],
    ['e2e', '--timeout-ms=99999'],
    ['serve', '--gh-binary=../gh'],
    ['call'],
    ['call', 'get_me', '{bad-json'],
    ['config', 'extra-positional'],
  ]) {
    assert.throws(() => parseGitHubMcpCli(bad), err => /^MCP_/.test(err?.code ?? ''));
  }
});

test('token resolution prefers env var, supports --use-gh-token with minimal env, and never leaks secrets', () => {
  assert.equal(resolveGitHubMcpToken({
    tokenEnv: GITHUB_MCP_TOKEN_ENV,
    env: { [GITHUB_MCP_TOKEN_ENV]: 'ghp_from_env_123' },
  }), 'ghp_from_env_123');

  assert.throws(() => resolveGitHubMcpToken({
    tokenEnv: GITHUB_MCP_TOKEN_ENV,
    env: {},
  }), { code: 'MCP_TOKEN_REQUIRED' });

  const calls = [];
  const token = resolveGitHubMcpToken({
    tokenEnv: GITHUB_MCP_TOKEN_ENV,
    useGhToken: true,
    ghBinary: '/opt/homebrew/bin/gh',
    host: 'https://ghe.example.com',
    env: { PATH: '/opt/homebrew/bin', HOME: '/Users/example', SECRET_OTHER: 'should-not-pass' },
    execFileImpl(bin, args, opts) {
      calls.push({ bin, args, opts });
      return 'gho_live_session_token\n';
    },
  });
  assert.equal(token, 'gho_live_session_token');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].bin, '/opt/homebrew/bin/gh');
  assert.deepEqual(calls[0].args, ['auth', 'token', '--hostname', 'ghe.example.com']);
  assert.equal(calls[0].opts.shell, false);
  assert.ok(!Object.hasOwn(calls[0].opts.env, 'SECRET_OTHER'));

  assert.throws(() => resolveGitHubMcpToken({
    tokenEnv: GITHUB_MCP_TOKEN_ENV,
    useGhToken: true,
    env: {},
    execFileImpl() { throw new Error('gh failed'); },
  }), { code: 'MCP_TOKEN_REQUIRED' });
});

test('config and serve subcommands reuse connectors/github-mcp.mjs with minimal env and signal forwarding', async () => {
  const out = makeStream();
  const code = await runGitHubMcpCli([
    'config',
    '--binary=/opt/homebrew/bin/github-mcp-server',
    '--toolsets=context,repos',
  ], { stdout: out });
  assert.equal(code, 0);
  const cfg = JSON.parse(out.text);
  assert.deepEqual(cfg.mcpServers.github.args, ['stdio', '--toolsets=context,repos', '--read-only']);

  const launches = [];
  const signals = new EventEmitter();
  const servePromise = runGitHubMcpCli([
    'serve',
    '--binary=/opt/homebrew/bin/github-mcp-server',
    '--toolsets=context,repos',
    '--use-gh-token',
  ], {
    env: { PATH: '/opt/homebrew/bin:/usr/bin', UNRELATED_SECRET: 'nope' },
    execFileImpl: () => 'gho_serve_token\n',
    signalSource: signals,
    spawnImpl(command, args, opts) {
      const child = new EventEmitter();
      const killed = [];
      child.kill = sig => { killed.push(sig); return true; };
      launches.push({ command, args, opts, child, killed });
      return child;
    },
  });

  assert.equal(launches.length, 1);
  assert.equal(launches[0].command, '/opt/homebrew/bin/github-mcp-server');
  assert.deepEqual(launches[0].args, ['stdio', '--toolsets=context,repos', '--read-only']);
  assert.equal(launches[0].opts.shell, false);
  assert.equal(launches[0].opts.stdio, 'inherit');
  assert.deepEqual(launches[0].opts.env, {
    PATH: '/opt/homebrew/bin:/usr/bin',
    [GITHUB_MCP_TOKEN_ENV]: 'gho_serve_token',
  });
  signals.emit('SIGTERM');
  assert.deepEqual(launches[0].killed, ['SIGTERM']);
  launches[0].child.emit('exit', 0, null);
  assert.equal(await servePromise, 0);
  assert.equal(signals.listenerCount('SIGTERM'), 0);
});

test('list-tools, call, and e2e dispatch through createGitHubMcpClient and enforce read-only checks', async () => {
  const { spawnImpl } = createFakeStdioSpawn(({ stdout, msg }) => {
    if (msg.method === 'initialize') {
      queueMicrotask(() => stdout.emit('data', JSON.stringify({
        jsonrpc: '2.0', id: msg.id, result: { protocolVersion: GITHUB_MCP_PROTOCOL_VERSION, capabilities: { tools: {} } },
      }) + '\n'));
    } else if (msg.method === 'tools/list') {
      queueMicrotask(() => stdout.emit('data', JSON.stringify({
        jsonrpc: '2.0', id: msg.id, result: { tools: [{ name: 'get_me' }, { name: 'get_file_contents' }] },
      }) + '\n'));
    } else if (msg.method === 'tools/call') {
      const text = msg.params.name === 'get_me'
        ? JSON.stringify({ login: 'huijoohwee' })
        : 'file-contents:' + msg.params.arguments.path;
      queueMicrotask(() => stdout.emit('data', JSON.stringify({
        jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text }] },
      }) + '\n'));
    }
  });

  const env = { PATH: '/opt/homebrew/bin', [GITHUB_MCP_TOKEN_ENV]: 'ghp_test_token' };

  const listOut = makeStream();
  assert.equal(await runGitHubMcpCli(['list-tools', '--toolsets=context,repos'], { env, spawnImpl, stdout: listOut }), 0);
  const listed = JSON.parse(listOut.text);
  assert.equal(listed.ok, true);
  assert.equal(listed.toolCount, 2);
  assert.equal(listed.writeToolCount, 0);

  const callOut = makeStream();
  assert.equal(await runGitHubMcpCli(['call', 'get_me', '{}'], { env, spawnImpl, stdout: callOut }), 0);
  assert.equal(JSON.parse(JSON.parse(callOut.text).content[0].text).login, 'huijoohwee');

  const e2eOut = makeStream();
  assert.equal(await runGitHubMcpCli([
    'e2e',
    '--toolsets=context,repos',
    '--repo=huijoohwee/agentic-gateway',
    '--path=connectors/github-mcp.mjs',
    '--ref=59ddb618da87f184e0343c1d09d0a125f1ad3df6',
  ], { env, spawnImpl, stdout: e2eOut }), 0);
  const e2e = JSON.parse(e2eOut.text);
  assert.equal(e2e.ok, true);
  assert.equal(e2e.login, 'huijoohwee');
  assert.equal(e2e.fileChunks, 1);
  assert.equal(e2e.writeToolCount, 0);

  // e2e refuses unexpected write tools when readOnly is active.
  const leaky = createFakeStdioSpawn(({ stdout, msg }) => {
    if (msg.method === 'initialize') {
      queueMicrotask(() => stdout.emit('data', JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: {} }) + '\n'));
    } else if (msg.method === 'tools/list') {
      queueMicrotask(() => stdout.emit('data', JSON.stringify({
        jsonrpc: '2.0', id: msg.id, result: { tools: [{ name: 'delete_file' }] },
      }) + '\n'));
    }
  });
  const errOut = makeStream();
  assert.equal(await runGitHubMcpCli(['e2e'], { env, spawnImpl: leaky.spawnImpl, stdout: makeStream(), stderr: errOut }), 1);
  assert.match(errOut.text, /unexpected write tools/);
});

const hasLocalBinary = spawnSync(GITHUB_MCP_BINARY, ['--version'], { encoding: 'utf8' }).status === 0;

test('runner list-tools --offline-probe succeeds against installed github-mcp-server binary', {
  skip: !hasLocalBinary,
}, async () => {
  const out = makeStream();
  const code = await runGitHubMcpCli(['list-tools', '--offline-probe', '--toolsets=context,repos'], {
    stdout: out,
    stderr: makeStream(),
  });
  assert.equal(code, 0);
  const report = JSON.parse(out.text);
  assert.equal(report.ok, true);
  assert.equal(report.writeToolCount, 0);
  assert.ok(report.tools.includes('get_me'));
  assert.ok(report.tools.includes('get_file_contents'));
});
