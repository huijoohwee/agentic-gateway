#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { applyGatewayMcpPackageManifest } from '../mcp/package-manifest.mjs';

const USAGE = `Usage: agentic-gateway-manifest [--stdout | --check | --write] [--file=<package.json>]
`;

let parsed;
try {
  parsed = parseArgs({
    args: process.argv.slice(2),
    strict: true,
    allowPositionals: false,
    options: {
      stdout: { type: 'boolean', default: false },
      check: { type: 'boolean', default: false },
      write: { type: 'boolean', default: false },
      file: { type: 'string', default: 'package.json' },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
} catch (error) {
  process.stderr.write(`agentic-gateway-manifest: ${error.message}\n`);
  process.exit(2);
}

const { values } = parsed;
if (values.help) {
  process.stdout.write(USAGE);
  process.exit(0);
}

const targetPath = resolve(process.cwd(), values.file);
const currentRaw = readFileSync(targetPath, 'utf8');
const currentJson = JSON.parse(currentRaw);
const nextJson = applyGatewayMcpPackageManifest(currentJson);
const nextRaw = `${JSON.stringify(nextJson, null, 2)}\n`;

if (values.check) {
  if (JSON.stringify(currentJson) !== JSON.stringify(nextJson)) {
    process.stderr.write(`agentic-gateway-manifest: ${values.file} needs Wave 2 manifest upgrade\n`);
    process.exit(1);
  }
  process.exit(0);
}

if (values.write) {
  writeFileSync(targetPath, nextRaw, 'utf8');
  process.exit(0);
}

process.stdout.write(nextRaw);
