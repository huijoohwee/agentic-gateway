#!/usr/bin/env node
import { parseArgs } from 'node:util';
import packageJson from '../package.json' with { type: 'json' };
import { createGatewayMcpServer } from '../mcp/server.mjs';
import { runGatewayMcpStdio } from '../mcp/stdio.mjs';

const USAGE = `Usage: agentic-gateway-mcp [options]

Zero-dependency Model Context Protocol (MCP) server for agentic-gateway.

Options:
  --stdio                Run newline-delimited JSON-RPC 2.0 over stdin/stdout (default)
  --owners=<dir>         Local workspace directory of pinned owner repositories for reference bodies
  --allow-dev-presets    Enable dev-only prompt presets (catalog/PROMPT-PRESETS.md policy gate)
  --enable-tier2         Enable env-bound $0 Tier 2 read-only tools
  -h, --help             Print this usage guide and exit
  -v, --version          Print package version and exit
`;

let parsed;
try {
  parsed = parseArgs({
    args: process.argv.slice(2),
    strict: true,
    allowPositionals: false,
    options: {
      stdio: { type: 'boolean', default: true },
      owners: { type: 'string' },
      'allow-dev-presets': { type: 'boolean' },
      'enable-tier2': { type: 'boolean' },
      help: { type: 'boolean', short: 'h', default: false },
      version: { type: 'boolean', short: 'v', default: false },
    },
  });
} catch (error) {
  process.stderr.write(`agentic-gateway-mcp: ${error.message}\n`);
  process.exit(2);
}

const { values } = parsed;

if (values.help) {
  process.stdout.write(USAGE);
  process.exit(0);
}

if (values.version) {
  process.stdout.write(`${packageJson.version}\n`);
  process.exit(0);
}

if (values.owners !== undefined && !values.owners.trim()) {
  process.stderr.write('agentic-gateway-mcp: --owners requires a non-empty directory path\n');
  process.exit(2);
}

try {
  const server = createGatewayMcpServer({
    ...(values.owners ? { ownersDir: values.owners } : {}),
    ...(values['allow-dev-presets'] !== undefined ? { allowDevPresets: values['allow-dev-presets'] } : {}),
    ...(values['enable-tier2'] !== undefined ? { enableTier2: values['enable-tier2'] } : {}),
  });
  await runGatewayMcpStdio(server);
} catch (error) {
  process.stderr.write(`agentic-gateway-mcp: ${error?.message ?? String(error)}\n`);
  process.exitCode = 1;
}
