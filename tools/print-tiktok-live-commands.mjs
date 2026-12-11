import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

function parseEnvText(text) {
  const values = {};
  for (const rawLine of text.split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const match = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/u);
    if (!match) continue;
    const [, key, rawValue] = match;
    values[key] = rawValue.replace(/^['"]|['"]$/g, '');
  }
  return values;
}

const root = fileURLToPath(new URL('..', import.meta.url));
const envPath = resolve(root, '.env.tiktok.local');
let values = {};
try {
  values = parseEnvText(await readFile(envPath, 'utf8'));
} catch {
  process.stderr.write(`Missing ${envPath}\n`);
  process.exit(1);
}

const required = [
  'TIKTOK_ADS_APP_ID',
  'TIKTOK_ADS_APP_SECRET',
  'TIKTOK_ADS_ADVERTISER_ID',
  'TIKTOK_ADLIB_ACCESS_TOKEN',
  'TIKTOK_ASSET_ACCESS_TOKEN',
];
const missing = required.filter(key => !values[key]);
if (missing.length) {
  process.stderr.write(`Missing required keys in ${envPath}: ${missing.join(', ')}\n`);
  process.exit(1);
}

process.stdout.write([
  `TIKTOK_LIVE_ENV_FILE=${envPath} PORT=8765 node tools/tiktok-e2e-verify.mjs`,
  `PORT=4174 GATEWAY_URL=http://127.0.0.1:8765 npm run dev`,
].join('\n') + '\n');
