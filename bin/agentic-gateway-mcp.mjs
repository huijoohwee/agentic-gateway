#!/usr/bin/env node
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import packageJson from '../package.json' with { type: 'json' };
import { createGatewayMcpHttpServer } from '../mcp/http.mjs';
import { createGatewayMcpServer, MODERN_PROTOCOL_VERSION } from '../mcp/server.mjs';
import { runGatewayMcpStdio } from '../mcp/stdio.mjs';

const USAGE = `Usage: agentic-gateway-mcp [options] [json-args]

Zero-dependency Model Context Protocol (MCP) server & CLI for agentic-gateway.

Options:
  --stdio                Run newline-delimited JSON-RPC 2.0 over stdin/stdout (default)
  --http                 Run stateless Streamable HTTP MCP server on /mcp + /healthz
  --host=<host>          Bind host for --http mode (default: 127.0.0.1)
  --port=<port>          Bind port for --http mode (default: 3000, or 0 for ephemeral)
  --profile=<id>         Filter tools: all|core|open-data|environment|economy|commerce|mobility|spatial|presets|tables
  --enable-open-data     Enable $0 read-only live open-data tools (data.gov.sg, SingStat, LTA, OneMap)
  --enable-tier2         Enable env-bound $0 Tier 2 read-only tools (includes --enable-open-data)
  --allow-dev-presets    Enable dev-only prompt presets (catalog/PROMPT-PRESETS.md policy gate)
  --owners=<dir>         Local workspace directory of pinned owner repositories for reference bodies
  --tables=<module>      Offer local tables for read-only SQL through a module that exports openTableSource
  --list-tools           Print active profile tool descriptors as JSON and exit
  --call=<tool>          Invoke one MCP tool in-process with optional [json-args] or --args=<json>
  --args=<json>          JSON object arguments for --call
  -h, --help             Print this usage guide and exit
  -v, --version          Print package version and exit

Environment:
  AGENTIC_GATEWAY_MCP_BEARER_TOKEN  Bearer token (32-512 characters) required from --http callers;
                                    --http refuses to start with --enable-tier2 without it
  AGENTIC_GATEWAY_TABLES            Same as --tables; --http then needs the bearer token too
  AGENTIC_GATEWAY_RATE_LIMIT_CLIENT Limit --http requests per client: "socket", or the header in which
                                    a trusted proxy puts the client address
`;

// The operator names this module, as with any program they run. No MCP caller can choose it.
async function loadTableSource(path) {
  const { openTableSource } = await import(pathToFileURL(resolve(path)).href);
  if (typeof openTableSource !== 'function') throw new Error('--tables needs a module that exports openTableSource');
  return openTableSource();
}

// Exit only after stdout is flushed: process.exit() cuts piped output at the pipe buffer size.
function finish(text, code = 0) {
  // A reader that stops early, such as `head`, is normal. Any other write error means the output was lost.
  const done = error => {
    if (error && error.code !== 'EPIPE') {
      process.stderr.write(`agentic-gateway-mcp: cannot write output (${error.code})\n`);
      process.exit(1);
    }
    process.exit(code);
  };
  process.stdout.on('error', done);
  return new Promise(() => process.stdout.write(text, done));
}

let parsed;
try {
  parsed = parseArgs({
    args: process.argv.slice(2),
    strict: true,
    allowPositionals: true,
    options: {
      stdio: { type: 'boolean', default: false },
      http: { type: 'boolean', default: false },
      host: { type: 'string' },
      port: { type: 'string' },
      profile: { type: 'string' },
      'enable-open-data': { type: 'boolean' },
      'enable-tier2': { type: 'boolean' },
      'allow-dev-presets': { type: 'boolean' },
      owners: { type: 'string' },
      tables: { type: 'string' },
      'list-tools': { type: 'boolean', default: false },
      call: { type: 'string' },
      args: { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false },
      version: { type: 'boolean', short: 'v', default: false },
    },
  });
} catch (error) {
  process.stderr.write(`agentic-gateway-mcp: ${error.message}\n`);
  process.exit(2);
}

const { values, positionals } = parsed;

if (values.help) {
  await finish(USAGE);
}

if (values.version) {
  await finish(`${packageJson.version}\n`);
}

if (values.stdio && values.http) {
  process.stderr.write('agentic-gateway-mcp: --stdio and --http are mutually exclusive\n');
  process.exit(2);
}

if (values.owners !== undefined && !values.owners.trim()) {
  process.stderr.write('agentic-gateway-mcp: --owners requires a non-empty directory path\n');
  process.exit(2);
}

if (values.tables !== undefined && !values.tables.trim()) {
  process.stderr.write('agentic-gateway-mcp: --tables requires a non-empty module path\n');
  process.exit(2);
}

if (!values.call && positionals.length > 0) {
  process.stderr.write(`agentic-gateway-mcp: unexpected positional argument: ${positionals[0]}\n`);
  process.exit(2);
}

try {
  const tableModule = values.tables ?? process.env.AGENTIC_GATEWAY_TABLES?.trim();
  const serverOptions = {
    ...(tableModule ? { tableSource: await loadTableSource(tableModule) } : {}),
    ...(values.owners ? { ownersDir: values.owners } : {}),
    ...(values.profile !== undefined ? { profile: values.profile } : {}),
    ...(values['allow-dev-presets'] !== undefined ? { allowDevPresets: values['allow-dev-presets'] } : {}),
    ...(values['enable-open-data'] !== undefined ? { enableOpenData: values['enable-open-data'] } : {}),
    ...(values['enable-tier2'] !== undefined ? { enableTier2: values['enable-tier2'] } : {}),
  };

  if (values['list-tools']) {
    const server = createGatewayMcpServer(serverOptions);
    const tools = server.listTools();
    await finish(`${JSON.stringify({ profile: server.toolRegistry.profile, count: tools.length, tools }, null, 2)}\n`);
  }

  if (values.call !== undefined) {
    if (positionals.length > 1 || (values.args !== undefined && positionals.length > 0)) {
      process.stderr.write('agentic-gateway-mcp: supply tool arguments once via --args=<json> or [json-args]\n');
      process.exit(2);
    }
    const rawArgs = values.args ?? positionals[0] ?? '{}';
    let parsedArgs;
    try {
      parsedArgs = JSON.parse(rawArgs);
    } catch {
      process.stderr.write('agentic-gateway-mcp: tool arguments must be valid JSON\n');
      process.exit(2);
    }
    const server = createGatewayMcpServer(serverOptions);
    const response = await server.handleRequest({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: values.call,
        arguments: parsedArgs,
        _meta: {
          'io.modelcontextprotocol/protocolVersion': MODERN_PROTOCOL_VERSION,
          'io.modelcontextprotocol/clientCapabilities': {},
          'io.modelcontextprotocol/clientInfo': { name: 'agentic-gateway-cli', version: packageJson.version },
        },
      },
    });
    if (response?.error) {
      await finish(`${JSON.stringify(response.error)}\n`, 1);
    }
    const result = response?.result ?? {};
    await finish(`${JSON.stringify(result.structuredContent ?? result, null, 2)}\n`, result.isError ? 1 : 0);
  }

  if (values.http) {
    const portStr = values.port ?? process.env.PORT ?? '3000';
    if (!/^(?:0|[1-9]\d{0,4})$/.test(portStr) || Number(portStr) > 65535) {
      process.stderr.write(`agentic-gateway-mcp: invalid --port "${portStr}"\n`);
      process.exit(2);
    }
    const handle = await createGatewayMcpHttpServer({
      ...serverOptions,
      host: values.host ?? process.env.HOST ?? '127.0.0.1',
      port: Number(portStr),
      logFailure: (event, fields) => process.stderr.write(`${JSON.stringify({ event, ...fields })}\n`),
    });
    let shuttingDown = false;
    const shutdown = () => {
      if (shuttingDown) return;
      shuttingDown = true;
      void handle.close().then(() => process.exit(0));
    };
    process.on('SIGTERM', shutdown);
    process.on('SIGINT', shutdown);
    process.stdout.write(`Gateway MCP HTTP server listening at ${handle.endpoint}\n`);
  } else {
    const server = createGatewayMcpServer(serverOptions);
    await runGatewayMcpStdio(server);
  }
} catch (error) {
  process.stderr.write(`agentic-gateway-mcp: ${error?.message ?? String(error)}\n`);
  process.exitCode = 1;
}
