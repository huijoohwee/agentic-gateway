import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('Lark CLI host env doc lists the supported variables and stays within doc budget', () => {
  const text = readFileSync(new URL('../docs/lark-cli-host-env.md', import.meta.url), 'utf8');
  const lines = text.split('\n').length;
  assert.ok(lines < 600, `docs/lark-cli-host-env.md exceeded 600 lines (${lines})`);
  for (const name of [
    'buildExampleLarkCliHostConfigFromEnv',
    'createExampleLarkCliHostFromEnv',
    'AGENTIC_GATEWAY_LARK_PROFILE',
    'AGENTIC_GATEWAY_LARK_CWD',
    'AGENTIC_GATEWAY_LARK_BASE_SOURCE_ID',
    'AGENTIC_GATEWAY_LARK_BASE_TOKEN',
    'AGENTIC_GATEWAY_LARK_BASE_TABLE_ID',
    'AGENTIC_GATEWAY_LARK_BASE_PRINCIPAL_ID',
    'AGENTIC_GATEWAY_LARK_BASE_FIELD_IDS',
    'AGENTIC_GATEWAY_LARK_DB_SOURCE_ID',
    'AGENTIC_GATEWAY_LARK_DB_SITE_TOKEN',
    'AGENTIC_GATEWAY_LARK_DB_ENVIRONMENT',
    'AGENTIC_GATEWAY_LARK_DB_IDENTITY',
    'AGENTIC_GATEWAY_LARK_DB_PRINCIPAL_ID',
    'AGENTIC_GATEWAY_LARK_DB_FUNCTIONS_JSON',
  ]) {
    assert.ok(text.includes(name), `missing ${name}`);
  }
});
