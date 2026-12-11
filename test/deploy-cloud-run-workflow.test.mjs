import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';

const ROOT_DIR = fileURLToPath(new URL('..', import.meta.url));

test('deploy-cloud-run workflow can inject WhatsApp runtime env and verify remote MCP plus webhook paths', async () => {
  const workflowText = await readFile(new URL('../.github/workflows/deploy-cloud-run.yml', import.meta.url), 'utf8');
  const workflow = yaml.load(workflowText);
  const inputs = workflow.on.workflow_dispatch.inputs;
  assert.equal(inputs.verify_whatsapp_runtime.required, true);
  assert.equal(inputs.verify_whatsapp_runtime.type, 'boolean');
  assert.equal(inputs.verify_whatsapp_runtime.default, false);

  assert.match(workflowText, /WHATSAPP_CLOUD_ACCESS_TOKEN/);
  assert.match(workflowText, /WHATSAPP_CLOUD_BUSINESS_ACCOUNT_ID/);
  assert.match(workflowText, /AGENTIC_GATEWAY_WHATSAPP_VERIFY_TOKEN/);
  assert.match(workflowText, /AGENTIC_GATEWAY_WHATSAPP_APP_SECRET/);
  assert.match(workflowText, /AGENTIC_GATEWAY_ENABLE_TIER2=1/);
  assert.match(workflowText, /verify_whatsapp_runtime requires secrets/);
  assert.match(workflowText, /Verify remote WhatsApp MCP and webhook runtime/);
  assert.match(workflowText, /gateway\.whatsapp_cloud\.call/);
  assert.match(workflowText, /\/webhooks\/whatsapp-cloud/);
  assert.match(workflowText, /MCP-Protocol-Version: 2026-07-28/);

  const deployStep = workflow.jobs.deploy.steps.find(step => step.uses?.startsWith('google-github-actions\/deploy-cloudrun@'));
  assert.ok(String(deployStep.with.env_vars).includes('AGENTIC_GATEWAY_ENABLE_TIER2=1'));
  assert.ok(String(deployStep.with.env_vars).includes('WHATSAPP_CLOUD_ACCESS_TOKEN'));

  const verifyStep = workflow.jobs.deploy.steps.find(step => step.name === 'Verify remote WhatsApp MCP and webhook runtime');
  assert.equal(verifyStep.if, '${{ inputs.verify_whatsapp_runtime == true }}');

  const lines = workflowText.split(/\r?\n/u).length;
  assert.ok(lines < 600, '.github/workflows/deploy-cloud-run.yml exceeds 600-line budget');
  const bytes = (await readFile(new URL('../.github/workflows/deploy-cloud-run.yml', import.meta.url))).byteLength;
  assert.ok(bytes < 500_000, '.github/workflows/deploy-cloud-run.yml exceeds 500 kB budget');
  assert.ok(ROOT_DIR.length > 0);
});
