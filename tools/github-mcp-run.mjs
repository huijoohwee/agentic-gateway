#!/usr/bin/env node
// Runnable CLI and MCP stdio launcher wired directly to connectors/github-mcp.mjs.
// Stores no credentials and delegates all option, flag, wire, and $0 reservation rules
// to the owning connector module.
import { execFileSync, spawn } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import {
  buildGitHubMcpStdioArgs,
  createGitHubMcpClient,
  githubMcpClientConfig,
  validateGitHubMcpOptions,
} from '../connectors/github-mcp.mjs';

const SUBCOMMANDS = new Set(['config', 'serve', 'list-tools', 'call', 'e2e', 'help']);
const TOKEN_VALUE = /^[!-~]{1,4096}$/;
const BARE_BINARY = /^[A-Za-z0-9._-]{1,128}$/;
const ABS_BINARY = /^\/(?:[A-Za-z0-9._-]+\/)*[A-Za-z0-9._-]+$/;
const REPO_SLUG = /^([A-Za-z0-9_.-]{1,100})\/([A-Za-z0-9_.-]{1,100})$/;
const WRITE_TOOL_PREFIX = /^(?:create|update|delete|merge|push|fork|add|remove|assign|close)_/;

function cliError(code, message) {
  return Object.assign(new Error(message), { code });
}

function validateGhBinary(binary) {
  if (typeof binary !== 'string' || binary.length === 0 || binary.length > 512) {
    throw cliError('MCP_CLI_INVALID_ARGS', 'invalid --gh-binary');
  }
  if (BARE_BINARY.test(binary) && binary !== '.' && binary !== '..') return binary;
  if (ABS_BINARY.test(binary) && !binary.split('/').includes('..') && !binary.split('/').includes('.')) {
    return binary;
  }
  throw cliError('MCP_CLI_INVALID_ARGS', 'invalid --gh-binary');
}

function splitCsv(value, flagName) {
  if (typeof value !== 'string' || !value.trim()) {
    throw cliError('MCP_CLI_INVALID_ARGS', `${flagName} requires a non-empty comma-separated value`);
  }
  return value.split(',').map(part => part.trim());
}

function parsePositiveInt(value, flagName) {
  if (!/^[1-9][0-9]*$/.test(value)) {
    throw cliError('MCP_CLI_INVALID_ARGS', `${flagName} requires a positive integer`);
  }
  return Number.parseInt(value, 10);
}

export function parseGitHubMcpCli(argv) {
  if (!Array.isArray(argv)) throw cliError('MCP_CLI_INVALID_ARGS', 'argv must be an array');
  if (argv.length === 0 || argv[0] === '--help' || argv[0] === '-h' || argv[0] === 'help') {
    return Object.freeze({ command: 'help' });
  }
  const command = argv[0];
  if (!SUBCOMMANDS.has(command)) {
    throw cliError('MCP_CLI_INVALID_ARGS', `unknown subcommand: ${command}`);
  }
  const connectorOptions = {};
  const runnerOptions = {
    useGhToken: false,
    ghBinary: 'gh',
    timeoutMs: 30_000,
    offlineProbe: false,
    repo: null,
    path: null,
    ref: null,
  };
  const positionals = [];

  for (let i = 1; i < argv.length; i++) {
    const arg = argv[i];
    if (typeof arg !== 'string') throw cliError('MCP_CLI_INVALID_ARGS', 'invalid argument');
    if (arg === '--help' || arg === '-h') return Object.freeze({ command: 'help' });
    if (arg === '--read-only') {
      connectorOptions.readOnly = true;
    } else if (arg === '--allow-write') {
      connectorOptions.readOnly = false;
    } else if (arg === '--lockdown-mode') {
      connectorOptions.lockdownMode = true;
    } else if (arg === '--allow-copilot-toolsets') {
      connectorOptions.allowCopilotToolsets = true;
    } else if (arg === '--use-gh-token') {
      runnerOptions.useGhToken = true;
    } else if (arg === '--offline-probe') {
      runnerOptions.offlineProbe = true;
    } else if (arg.startsWith('--binary=')) {
      connectorOptions.binary = arg.slice('--binary='.length);
    } else if (arg.startsWith('--toolsets=')) {
      connectorOptions.toolsets = splitCsv(arg.slice('--toolsets='.length), '--toolsets');
    } else if (arg.startsWith('--tools=')) {
      connectorOptions.tools = splitCsv(arg.slice('--tools='.length), '--tools');
    } else if (arg.startsWith('--exclude-tools=')) {
      connectorOptions.excludeTools = splitCsv(arg.slice('--exclude-tools='.length), '--exclude-tools');
    } else if (arg.startsWith('--host=')) {
      connectorOptions.host = arg.slice('--host='.length);
    } else if (arg.startsWith('--server-name=')) {
      connectorOptions.serverName = arg.slice('--server-name='.length);
    } else if (arg.startsWith('--token-env=')) {
      connectorOptions.tokenEnv = arg.slice('--token-env='.length);
    } else if (arg.startsWith('--content-window-size=')) {
      connectorOptions.contentWindowSize = parsePositiveInt(
        arg.slice('--content-window-size='.length),
        '--content-window-size',
      );
    } else if (arg.startsWith('--gh-binary=')) {
      runnerOptions.ghBinary = validateGhBinary(arg.slice('--gh-binary='.length));
    } else if (arg.startsWith('--timeout-ms=')) {
      const timeoutMs = parsePositiveInt(arg.slice('--timeout-ms='.length), '--timeout-ms');
      if (timeoutMs > 60_000) throw cliError('MCP_CLI_INVALID_ARGS', '--timeout-ms exceeds 60000');
      runnerOptions.timeoutMs = timeoutMs;
    } else if (arg.startsWith('--repo=')) {
      const slug = arg.slice('--repo='.length);
      if (!REPO_SLUG.test(slug)) throw cliError('MCP_CLI_INVALID_ARGS', '--repo must be owner/repo');
      runnerOptions.repo = slug;
    } else if (arg.startsWith('--path=')) {
      const p = arg.slice('--path='.length);
      if (!p || /[\u0000-\u001f\u007f]/.test(p)) throw cliError('MCP_CLI_INVALID_ARGS', 'invalid --path');
      runnerOptions.path = p;
    } else if (arg.startsWith('--ref=')) {
      const r = arg.slice('--ref='.length);
      if (!r || /[\u0000-\u001f\u007f\s]/.test(r)) throw cliError('MCP_CLI_INVALID_ARGS', 'invalid --ref');
      runnerOptions.ref = r;
    } else if (arg.startsWith('--')) {
      throw cliError('MCP_CLI_INVALID_ARGS', `unknown option: ${arg}`);
    } else {
      positionals.push(arg);
    }
  }

  // Validate connector options up front via the single owner contract.
  const validated = validateGitHubMcpOptions(connectorOptions);

  if (runnerOptions.offlineProbe && command !== 'list-tools') {
    throw cliError('MCP_CLI_INVALID_ARGS', '--offline-probe is only supported for list-tools');
  }
  if ((runnerOptions.repo || runnerOptions.path || runnerOptions.ref) && command !== 'e2e') {
    throw cliError('MCP_CLI_INVALID_ARGS', '--repo/--path/--ref are only supported for e2e');
  }
  if ((runnerOptions.repo && !runnerOptions.path) || (!runnerOptions.repo && runnerOptions.path)) {
    throw cliError('MCP_CLI_INVALID_ARGS', 'e2e requires both --repo and --path when checking a file');
  }

  let tool = null;
  let toolArgs = {};
  if (command === 'call') {
    if (positionals.length < 1 || positionals.length > 2) {
      throw cliError('MCP_CLI_INVALID_ARGS', 'call requires <tool> [json-args]');
    }
    tool = positionals[0];
    if (positionals.length === 2) {
      try {
        toolArgs = JSON.parse(positionals[1]);
      } catch {
        throw cliError('MCP_CLI_INVALID_ARGS', 'call [json-args] must be valid JSON');
      }
    }
  } else if (positionals.length > 0) {
    throw cliError('MCP_CLI_INVALID_ARGS', `unexpected positional argument: ${positionals[0]}`);
  }

  return Object.freeze({
    command,
    connectorOptions: Object.freeze(connectorOptions),
    validated,
    runnerOptions: Object.freeze(runnerOptions),
    tool,
    toolArgs,
  });
}

export function resolveGitHubMcpToken({
  tokenEnv,
  useGhToken = false,
  ghBinary = 'gh',
  host = null,
  env = process.env,
  execFileImpl = execFileSync,
}) {
  const fromEnv = typeof env?.[tokenEnv] === 'string' ? env[tokenEnv].trim() : '';
  if (fromEnv) {
    if (!TOKEN_VALUE.test(fromEnv)) throw cliError('MCP_TOKEN_REQUIRED', `invalid token in ${tokenEnv}`);
    return fromEnv;
  }
  if (!useGhToken) {
    throw cliError(
      'MCP_TOKEN_REQUIRED',
      `set ${tokenEnv} or pass --use-gh-token to read the active gh auth session`,
    );
  }
  const ghArgs = ['auth', 'token'];
  if (host) ghArgs.push('--hostname', new URL(host).hostname);
  let output;
  try {
    output = execFileImpl(ghBinary, ghArgs, {
      shell: false,
      encoding: 'utf8',
      timeout: 5_000,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        PATH: env?.PATH ?? '',
        ...(env?.HOME ? { HOME: env.HOME } : {}),
        ...(env?.GH_CONFIG_DIR ? { GH_CONFIG_DIR: env.GH_CONFIG_DIR } : {}),
      },
    });
  } catch {
    throw cliError('MCP_TOKEN_REQUIRED', 'unable to read GitHub token from gh auth token');
  }
  const token = String(output ?? '').trim();
  if (!TOKEN_VALUE.test(token)) {
    throw cliError('MCP_TOKEN_REQUIRED', 'gh auth token returned an empty or invalid token');
  }
  return token;
}

function makeReserve(token, readOnly) {
  return effect => ({
    effect,
    freeTier: true,
    providerHardCapUsd: 0,
    reservedCalls: 1,
    expiresAt: Date.now() + 30_000,
    token,
    ...(!readOnly ? { writeApproved: true } : {}),
  });
}

const HELP_TEXT = [
  'Usage: node tools/github-mcp-run.mjs <command> [options]',
  '',
  'Commands:',
  '  config                 Print portable host mcp_config.json snippet from connectors/github-mcp.mjs',
  '  serve                  Launch github-mcp-server over stdio (for Antigravity / MCP hosts)',
  '  list-tools             Run initialize + tools/list via createGitHubMcpClient',
  '  call <tool> [json]     Run one tools/call via createGitHubMcpClient',
  '  e2e                    Verify read-only tools/list, get_me, and optional --repo/--path read',
  '',
  'Options:',
  '  --binary=<path>        github-mcp-server binary (default: github-mcp-server)',
  '  --toolsets=<csv>       Toolsets (default: context,issues,pull_requests,repos,users)',
  '  --tools=<csv>          Restrict to specific tools',
  '  --exclude-tools=<csv>  Exclude specific tools',
  '  --host=<https://...>   Optional GitHub Enterprise HTTPS origin',
  '  --read-only            Enforce read-only mode (default)',
  '  --allow-write          Opt into writable mode (explicitly sets writeApproved)',
  '  --lockdown-mode        Enable github-mcp-server lockdown mode',
  '  --use-gh-token         Read token in-memory via `gh auth token` when env var is unset',
  '  --offline-probe        Allow dummy offline token for `list-tools` binary verification only',
  '  --timeout-ms=<ms>      Bounded call timeout (default: 30000, max: 60000)',
  '  --repo=<owner/repo>    Optional e2e file check repository',
  '  --path=<file>          Optional e2e file check path',
  '  --ref=<ref>            Optional e2e file check git ref',
].join('\n');

export async function runGitHubMcpCli(argv, deps = {}) {
  const {
    env = process.env,
    spawnImpl = spawn,
    execFileImpl = execFileSync,
    stdout = process.stdout,
    stderr = process.stderr,
    signalSource = process,
  } = deps;

  const parsed = parseGitHubMcpCli(argv);
  if (parsed.command === 'help') {
    stdout.write(HELP_TEXT + '\n');
    return 0;
  }

  const { connectorOptions, validated, runnerOptions } = parsed;
  if (parsed.command === 'config') {
    stdout.write(JSON.stringify(githubMcpClientConfig(connectorOptions), null, 2) + '\n');
    return 0;
  }

  const token = runnerOptions.offlineProbe
    ? 'offline_probe_token'
    : resolveGitHubMcpToken({
      tokenEnv: validated.tokenEnv,
      useGhToken: runnerOptions.useGhToken,
      ghBinary: runnerOptions.ghBinary,
      host: validated.host,
      env,
      execFileImpl,
    });

  if (parsed.command === 'serve') {
    const args = buildGitHubMcpStdioArgs(connectorOptions);
    const childEnv = {
      PATH: env?.PATH ?? '',
      [validated.tokenEnv]: token,
      ...(validated.host ? { GITHUB_HOST: validated.host } : {}),
    };
    return await new Promise((resolve, rejectPromise) => {
      const child = spawnImpl(validated.binary, args, {
        shell: false,
        stdio: 'inherit',
        env: childEnv,
      });
      const forwardSigint = () => { try { child.kill?.('SIGINT'); } catch {} };
      const forwardSigterm = () => { try { child.kill?.('SIGTERM'); } catch {} };
      signalSource?.on?.('SIGINT', forwardSigint);
      signalSource?.on?.('SIGTERM', forwardSigterm);
      const cleanup = () => {
        signalSource?.off?.('SIGINT', forwardSigint);
        signalSource?.off?.('SIGTERM', forwardSigterm);
      };
      child.on?.('error', err => {
        cleanup();
        rejectPromise(Object.assign(new Error('MCP_SPAWN_ERROR'), { code: 'MCP_SPAWN_ERROR', cause: err }));
      });
      child.on?.('exit', (code, sig) => {
        cleanup();
        if (code !== null && code !== undefined) resolve(code);
        else resolve(sig ? 1 : 0);
      });
    });
  }

  const client = createGitHubMcpClient(
    { ...connectorOptions, reserve: makeReserve(token, validated.readOnly) },
    { spawnImpl, pathEnv: env?.PATH ?? '', timeoutMs: runnerOptions.timeoutMs },
  );

  if (parsed.command === 'list-tools') {
    const result = await client.listTools();
    const names = result.tools.map(t => t.name).sort();
    const writeTools = names.filter(name => WRITE_TOOL_PREFIX.test(name));
    stdout.write(JSON.stringify({
      ok: true,
      binary: validated.binary,
      readOnly: validated.readOnly,
      toolsets: validated.toolsets,
      toolCount: names.length,
      writeToolCount: writeTools.length,
      tools: names,
    }, null, 2) + '\n');
    return 0;
  }

  if (parsed.command === 'call') {
    const result = await client.callTool({ tool: parsed.tool, arguments: parsed.toolArgs });
    stdout.write(JSON.stringify(result, null, 2) + '\n');
    return result.isError ? 1 : 0;
  }

  // e2e: read-only runtime readiness verification
  const startedAt = Date.now();
  const listed = await client.listTools();
  const names = listed.tools.map(t => t.name).sort();
  const writeTools = names.filter(name => WRITE_TOOL_PREFIX.test(name));
  if (validated.readOnly && writeTools.length > 0) {
    stderr.write(`unexpected write tools exposed in read-only mode: ${writeTools.join(', ')}\n`);
    return 1;
  }
  const me = names.includes('get_me') ? await client.callTool({ tool: 'get_me', arguments: {} }) : null;
  if (me && me.isError) {
    stderr.write('get_me failed\n');
    return 1;
  }
  let login = null;
  try {
    const firstText = me?.content.find(item => item?.type === 'text')?.text;
    login = firstText ? JSON.parse(firstText).login ?? null : null;
  } catch {}
  // get_me is served by the 'context' toolset. When the caller narrows toolsets,
  // omit the identity probe instead of failing the whole readiness check.
  if (!me && !names.includes('get_me')) {
    stderr.write('get_me unavailable (context toolset not enabled); identity probe skipped\n');
  }

  let fileChunks = null;
  if (runnerOptions.repo && runnerOptions.path) {
    const [, owner, repo] = REPO_SLUG.exec(runnerOptions.repo);
    const args = { owner, repo, path: runnerOptions.path };
    if (runnerOptions.ref) args.ref = runnerOptions.ref;
    const file = await client.callTool({ tool: 'get_file_contents', arguments: args });
    if (file.isError) {
      stderr.write('get_file_contents failed\n');
      return 1;
    }
    fileChunks = file.content.length;
  }

  stdout.write(JSON.stringify({
    ok: true,
    binary: validated.binary,
    readOnly: validated.readOnly,
    toolCount: names.length,
    writeToolCount: writeTools.length,
    login,
    fileChunks,
    latencyMs: Date.now() - startedAt,
  }, null, 2) + '\n');
  return 0;
}

const isEntrypoint =
  process.argv[1] &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;

if (isEntrypoint) {
  runGitHubMcpCli(process.argv.slice(2))
    .then(code => { process.exitCode = code; })
    .catch(err => {
      process.stderr.write(`github-mcp-run: ${err?.code ?? 'ERROR'}: ${err?.message ?? String(err)}\n`);
      process.exitCode = 1;
    });
}
