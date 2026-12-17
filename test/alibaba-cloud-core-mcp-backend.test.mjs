import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  ALIBABA_CLOUD_CORE_MCP_BACKEND,
  ALIBABA_CLOUD_CORE_MCP_ENABLE_ENV,
  ALIBABA_CLOUD_CORE_MCP_WIRE_PREFIX,
  alibabaCloudCoreMcpTools,
  alibabaCloudCoreMcpChargeableTools,
  MCP_NEXT_ACTIONS,
  MCP_TERMINAL_TASK_STATES,
  describeAlibabaCloudCoreMcpTool,
  describeAlibabaCloudCoreMcpChargeableTool,
  callAlibabaCloudCoreMcpTool,
  callAlibabaCloudCoreMcpChargeableTool,
  createAlibabaCloudCoreMcpCostEstimateRecord,
  interpretAlibabaCloudCoreMcpTask,
  pollAlibabaCloudCoreMcpTask,
} from '../connectors/alibaba-cloud-core-mcp.mjs';
import {
  ALIBABA_CLOUD_CORE_BACKENDS,
  selectAlibabaCloudCoreBackend,
  describeAlibabaCloudCoreBackends,
} from '../connectors/alibaba-cloud-core-backend.mjs';
import { createGatewayToolRegistry } from '../mcp/tools.mjs';

const sha256 = text => createHash('sha256').update(text, 'utf8').digest('hex');
const REVISION = 'a'.repeat(40);
const DRIFTED_REVISION = 'b'.repeat(40);
const NOW = Date.parse('2026-12-17T02:00:00.000Z');
const clock = () => NOW;
const ENABLED = { enableMcpCore: true, env: {} };

const okMcp = (calls, data) => async (wireTool, payload, opts) => {
  calls.push({ wireTool, payload, opts });
  return data;
};

let fixtureSeq = 0;
function iacFixture({
  action = 'apply', previousProcessId = 'plan-000001', nature = 'PAY_NOW',
  amount = { value: 12.5, currency: 'CNY', pricingUnit: 'Once' },
  recordedAt = '2026-12-17T01:55:00.000Z', expiresAt = '2026-12-17T02:05:00.000Z',
  connectorRevision = REVISION, quoteSource,
} = {}) {
  fixtureSeq += 1;
  const code = `resource "alicloud_vpc" "v${String(fixtureSeq).padStart(6, '0')}" {}`;
  const args = { action, code, previousProcessId };
  const payload = { action, code, previousProcessId };
  const payloadDigest = sha256(JSON.stringify(payload));
  const record = createAlibabaCloudCoreMcpCostEstimateRecord({
    schemaVersion: '1',
    operation: { product: 'iac', api: 'RunIaC', payloadDigest },
    region: 'cn-hangzhou', profileName: null, nature,
    amount: nature === 'FREE' || nature === 'NOT_QUOTABLE' ? null : amount,
    assumptions: nature === 'FUTURE' ? [{ key: 'EstimatedUsage', value: 100, source: 'operator' }] : [],
    quoteSource: quoteSource ?? { kind: 'provider-quote', rawDigest: sha256('{"quote":"fixture"}') },
    recordedAt, expiresAt, connectorRevision,
  });
  const confirmation = {
    estimateDigest: record.estimateDigest,
    confirmedAt: '2026-12-17T01:56:00.000Z',
    expiresAt: '2026-12-17T02:04:00.000Z',
  };
  const approval = { approved: true, approvalReqId: 'appr-000001', status: 'approved' };
  return { args, payload, payloadDigest, record, confirmation, approval };
}

function applyOptions(extra, mcpCallImpl) {
  const fixture = iacFixture();
  return {
    tool: 'RunIaC', arguments: fixture.args, confirmCall: true, ...ENABLED,
    estimateRecord: fixture.record, confirmation: fixture.confirmation, approval: fixture.approval,
    connectorRevision: REVISION, now: clock, mcpCallImpl, ...extra,
  };
}

test('MCP-V1: backend abstraction selects host-cli vs mcp-core per route; registry/tier contract unchanged', async () => {
  assert.equal(selectAlibabaCloudCoreBackend('gateway.alibaba_cloud_core.call'), ALIBABA_CLOUD_CORE_BACKENDS.HOST_CLI);
  assert.equal(selectAlibabaCloudCoreBackend('gateway.alibaba_cloud_core.call_chargeable'), ALIBABA_CLOUD_CORE_BACKENDS.HOST_CLI);
  assert.equal(selectAlibabaCloudCoreBackend('gateway.alibaba_cloud_core.build_command'), ALIBABA_CLOUD_CORE_BACKENDS.HOST_CLI);
  assert.equal(selectAlibabaCloudCoreBackend('gateway.alibaba_cloud_core_mcp.call'), ALIBABA_CLOUD_CORE_BACKENDS.MCP_CORE);
  assert.equal(selectAlibabaCloudCoreBackend('gateway.alibaba_cloud_core_mcp.call_chargeable'), ALIBABA_CLOUD_CORE_BACKENDS.MCP_CORE);
  assert.equal(selectAlibabaCloudCoreBackend('gateway.commerce.protocol.inspect'), null);
  assert.equal(selectAlibabaCloudCoreBackend('gateway.profiles.discover'), null);
  assert.equal(selectAlibabaCloudCoreBackend(null), null);
  assert.equal(selectAlibabaCloudCoreBackend(42), null);

  const backends = describeAlibabaCloudCoreBackends();
  assert.equal(backends.provider, 'alibaba-cloud-core');
  assert.equal(backends.backends.length, 2);
  const hostCli = backends.backends.find(b => b.id === ALIBABA_CLOUD_CORE_BACKENDS.HOST_CLI);
  const mcpCore = backends.backends.find(b => b.id === ALIBABA_CLOUD_CORE_BACKENDS.MCP_CORE);
  assert.equal(hostCli.offlineTier1, true);
  assert.equal(mcpCore.offlineTier1, false);
  assert.match(mcpCore.credentialBoundary, /remote/i);
  assert.equal(ALIBABA_CLOUD_CORE_MCP_BACKEND, ALIBABA_CLOUD_CORE_BACKENDS.MCP_CORE);

  // The MCP Core tools ride Tier 2 only; the offline Tier 1 surface is unchanged.
  const tier2 = createGatewayToolRegistry({ enableTier2: true, env: {} });
  assert.ok(tier2.hasTool('gateway.alibaba_cloud_core_mcp.call'));
  assert.ok(tier2.hasTool('gateway.alibaba_cloud_core_mcp.call_chargeable'));
  const tier1Only = createGatewayToolRegistry({ enableTier2: false, env: {} });
  assert.equal(tier1Only.hasTool('gateway.alibaba_cloud_core_mcp.call'), false);
  assert.equal(tier1Only.hasTool('gateway.alibaba_cloud_core_mcp.call_chargeable'), false);

  const descriptors = tier2.listTools();
  const readOnly = descriptors.find(t => t.name === 'gateway.alibaba_cloud_core_mcp.call');
  const chargeable = descriptors.find(t => t.name === 'gateway.alibaba_cloud_core_mcp.call_chargeable');
  assert.equal(readOnly.annotations.readOnlyHint, true);
  assert.equal(readOnly.annotations.openWorldHint, true);
  assert.equal(chargeable.annotations.destructiveHint, true);
  assert.equal(chargeable.annotations.idempotentHint, false);
  assert.equal(chargeable.annotations.openWorldHint, true);

  // Separate allowlists: RunIaC is chargeable-only; RunScript is not admitted yet.
  assert.deepEqual([...alibabaCloudCoreMcpChargeableTools], ['RunIaC']);
  assert.ok(alibabaCloudCoreMcpTools.includes('CallCLI'));
  assert.ok(alibabaCloudCoreMcpTools.includes('GetTask'));
  assert.ok(!alibabaCloudCoreMcpTools.includes('RunIaC'));
  assert.ok(!alibabaCloudCoreMcpTools.includes('RunScript'));
  assert.throws(() => describeAlibabaCloudCoreMcpTool('RunIaC'), { code: 'ALIBABA_CLOUD_CORE_MCP_TOOL_NOT_ALLOWLISTED' });
  assert.throws(() => describeAlibabaCloudCoreMcpChargeableTool('CallCLI'), { code: 'ALIBABA_CLOUD_CORE_MCP_TOOL_NOT_ALLOWLISTED' });
  assert.equal(describeAlibabaCloudCoreMcpTool('ListProducts').offline, false);
  assert.equal(describeAlibabaCloudCoreMcpTool('ListProducts').remote, true);
  assert.equal(describeAlibabaCloudCoreMcpChargeableTool('RunIaC').chargeable, true);
});

test('MCP-V2: read-only dispatch refuses fail-closed before any remote call; one confirmCall permits one dispatch', async () => {
  const calls = [];
  const exec = okMcp(calls, { products: [] });
  await assert.rejects(callAlibabaCloudCoreMcpTool({
    tool: 'ListProducts', confirmCall: true, enableMcpCore: false, env: {}, mcpCallImpl: exec,
  }), { code: 'ALIBABA_CLOUD_CORE_MCP_BACKEND_NOT_ENABLED' });
  await assert.rejects(callAlibabaCloudCoreMcpTool({
    tool: 'ListProducts', confirmCall: true, env: {}, mcpCallImpl: exec,
  }), { code: 'ALIBABA_CLOUD_CORE_MCP_BACKEND_NOT_ENABLED' });
  await assert.rejects(callAlibabaCloudCoreMcpTool({
    tool: 'ListProducts', ...ENABLED, mcpCallImpl: exec,
  }), { code: 'ALIBABA_CLOUD_CORE_MCP_CONFIRMATION_REQUIRED' });
  await assert.rejects(callAlibabaCloudCoreMcpTool({
    tool: 'RunIaC', confirmCall: true, ...ENABLED, mcpCallImpl: exec,
  }), { code: 'ALIBABA_CLOUD_CORE_MCP_TOOL_NOT_ALLOWLISTED' });
  await assert.rejects(callAlibabaCloudCoreMcpTool({
    tool: 'RunScript', confirmCall: true, ...ENABLED, mcpCallImpl: exec,
  }), { code: 'ALIBABA_CLOUD_CORE_MCP_TOOL_NOT_ALLOWLISTED' });
  assert.equal(calls.length, 0);

  // Env enablement is equivalent to the explicit flag.
  const envCalls = [];
  const envResult = await callAlibabaCloudCoreMcpTool({
    tool: 'ListProducts', confirmCall: true, env: { [ALIBABA_CLOUD_CORE_MCP_ENABLE_ENV]: '1' }, mcpCallImpl: okMcp(envCalls, { products: ['ecs'] }),
  });
  assert.equal(envResult.backend, ALIBABA_CLOUD_CORE_BACKENDS.MCP_CORE);
  assert.equal(envResult.costLog.dispatched, true);
  assert.equal(envResult.costLog.exitCode, 0);
  assert.equal(envCalls.length, 1);
  assert.equal(envCalls[0].wireTool, `${ALIBABA_CLOUD_CORE_MCP_WIRE_PREFIX}ListProducts`);
  assert.deepEqual(envCalls[0].payload, {});

  // CallCLI is admitted only for read-only commands without shell metacharacters.
  const cliCalls = [];
  const cli = okMcp(cliCalls, { ok: true });
  const ok = await callAlibabaCloudCoreMcpTool({
    tool: 'CallCLI', arguments: { command: 'aliyun ecs DescribeRegions' }, confirmCall: true, ...ENABLED, mcpCallImpl: cli,
  });
  assert.equal(ok.tool, 'CallCLI');
  assert.equal(cliCalls.length, 1);
  assert.deepEqual(cliCalls[0].payload, { command: 'aliyun ecs DescribeRegions' });
  await assert.rejects(callAlibabaCloudCoreMcpTool({
    tool: 'CallCLI', arguments: { command: 'aliyun ecs DeleteInstance --InstanceId i-x' }, confirmCall: true, ...ENABLED, mcpCallImpl: cli,
  }), { code: 'ALIBABA_CLOUD_CORE_MCP_TOOL_NOT_ALLOWLISTED' });
  await assert.rejects(callAlibabaCloudCoreMcpTool({
    tool: 'CallCLI', arguments: { command: 'aliyun ecs DescribeRegions; rm -rf /' }, confirmCall: true, ...ENABLED, mcpCallImpl: cli,
  }), { code: 'ALIBABA_CLOUD_CORE_MCP_SECRET_ARGUMENT_FORBIDDEN' });
  await assert.rejects(callAlibabaCloudCoreMcpTool({
    tool: 'CallCLI', arguments: { command: 'ecs DescribeRegions' }, confirmCall: true, ...ENABLED, mcpCallImpl: cli,
  }), { code: 'ALIBABA_CLOUD_CORE_MCP_INVALID_ARGUMENTS' });
  assert.equal(cliCalls.length, 1);
});

test('MCP-V3: secret-bearing payloads refuse before dispatch; the adapter passes payloads only, never credentials', async () => {
  const calls = [];
  const exec = okMcp(calls, {});
  await assert.rejects(callAlibabaCloudCoreMcpTool({
    tool: 'SearchApis', arguments: { query: 'ecs', AccessKeySecret: 'fixture-secret' }, confirmCall: true, ...ENABLED, mcpCallImpl: exec,
  }), { code: 'ALIBABA_CLOUD_CORE_MCP_SECRET_ARGUMENT_FORBIDDEN' });
  await assert.rejects(callAlibabaCloudCoreMcpTool({
    tool: 'CallCLI', arguments: { command: 'aliyun ecs DescribeRegions --AccessKeySecret fixture' }, confirmCall: true, ...ENABLED, mcpCallImpl: exec,
  }), { code: 'ALIBABA_CLOUD_CORE_MCP_SECRET_ARGUMENT_FORBIDDEN' });
  await assert.rejects(callAlibabaCloudCoreMcpChargeableTool({
    tool: 'RunIaC', arguments: { action: 'plan', code: 'x', AccessKeySecret: 'fixture' }, confirmCall: true, ...ENABLED, mcpCallImpl: exec,
  }), { code: 'ALIBABA_CLOUD_CORE_MCP_SECRET_ARGUMENT_FORBIDDEN' });
  assert.equal(calls.length, 0);

  // Even with credential-bearing env present, the dispatch payload carries no secret material.
  const boundaryCalls = [];
  await callAlibabaCloudCoreMcpTool({
    tool: 'GetApiDefinition', arguments: { product: 'ecs', api: 'DescribeRegions' }, confirmCall: true,
    enableMcpCore: true, env: { AccessKeySecret: 'host-secret', ALIBABA_CLOUD_ACCESS_KEY_ID: 'host-id' },
    mcpCallImpl: okMcp(boundaryCalls, { definition: {} }),
  });
  assert.equal(boundaryCalls.length, 1);
  assert.deepEqual(boundaryCalls[0].payload, { product: 'ecs', api: 'DescribeRegions' });
  assert.equal(Object.keys(boundaryCalls[0].payload).some(k => /key|secret|token|password|credential/i.test(k)), false);
});

test('MCP-V4: RunIaC plan is preview-only; apply/destroy require plan + record + confirmation + operator approval, never auto-approved', async () => {
  const calls = [];
  const exec = okMcp(calls, { processId: 'iac-000001', status: 'Succeeded', nextAction: 'None' });

  // plan needs no estimate/approval and creates nothing.
  const plan = await callAlibabaCloudCoreMcpChargeableTool({
    tool: 'RunIaC', arguments: { action: 'plan', code: 'resource "alicloud_vpc" "v" {}' }, confirmCall: true, ...ENABLED, mcpCallImpl: exec,
  });
  assert.equal(plan.action, 'plan');
  assert.equal(plan.costLog.dispatched, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].payload.action, 'plan');

  // presignToken is a documented RunIaC field, not credential material.
  const presignCalls = [];
  const presign = await callAlibabaCloudCoreMcpChargeableTool({
    tool: 'RunIaC', arguments: { action: 'plan', presignToken: 'https://presign.example/stack' }, confirmCall: true, ...ENABLED,
    mcpCallImpl: okMcp(presignCalls, { processId: 'iac-presign' }),
  });
  assert.equal(presign.action, 'plan');
  assert.equal(presignCalls[0].payload.presignToken, 'https://presign.example/stack');

  // apply without a reviewed plan refuses (plan-before-apply).
  const noPlan = iacFixture({ previousProcessId: undefined });
  await assert.rejects(callAlibabaCloudCoreMcpChargeableTool(applyOptions({
    arguments: { action: 'apply', code: noPlan.payload.code }, mcpCallImpl: exec,
  })), { code: 'ALIBABA_CLOUD_CORE_MCP_PLAN_REQUIRED' });

  // apply without a recorded estimate refuses.
  const missingRecord = iacFixture();
  await assert.rejects(callAlibabaCloudCoreMcpChargeableTool(applyOptions({
    arguments: missingRecord.args, estimateRecord: null, mcpCallImpl: exec,
  })), { code: 'ALIBABA_CLOUD_CORE_MCP_COST_ESTIMATE_REQUIRED' });

  // apply without an explicit operator approval refuses; the adapter never self-approves.
  const noApproval = iacFixture();
  await assert.rejects(callAlibabaCloudCoreMcpChargeableTool(applyOptions({
    arguments: noApproval.args, estimateRecord: noApproval.record, confirmation: noApproval.confirmation, approval: null, mcpCallImpl: exec,
  })), { code: 'ALIBABA_CLOUD_CORE_MCP_APPROVAL_REQUIRED' });
  const notApproved = iacFixture();
  await assert.rejects(callAlibabaCloudCoreMcpChargeableTool(applyOptions({
    arguments: notApproved.args, estimateRecord: notApproved.record, confirmation: notApproved.confirmation,
    approval: { approved: false, approvalReqId: 'appr-000002', status: 'approved' }, mcpCallImpl: exec,
  })), { code: 'ALIBABA_CLOUD_CORE_MCP_APPROVAL_REQUIRED' });
  const rejected = iacFixture();
  await assert.rejects(callAlibabaCloudCoreMcpChargeableTool(applyOptions({
    arguments: rejected.args, estimateRecord: rejected.record, confirmation: rejected.confirmation,
    approval: { approved: true, approvalReqId: 'appr-000003', status: 'rejected' }, mcpCallImpl: exec,
  })), { code: 'ALIBABA_CLOUD_CORE_MCP_APPROVAL_REJECTED' });
  assert.equal(calls.length, 1); // only the first plan preview dispatched into `calls` (presign used its own array)

  // A fully gated apply dispatches exactly once and binds the payload digest.
  const good = iacFixture();
  const applied = await callAlibabaCloudCoreMcpChargeableTool(applyOptions({
    arguments: good.args, estimateRecord: good.record, confirmation: good.confirmation, approval: good.approval, mcpCallImpl: exec,
  }));
  assert.equal(applied.action, 'apply');
  assert.equal(applied.payloadDigest, good.payloadDigest);
  assert.equal(applied.estimateDigest, good.record.estimateDigest);
  assert.equal(applied.processId, 'iac-000001');
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1].payload, good.payload);

  // One confirmation authorizes exactly one dispatch: replaying the same estimate refuses.
  await assert.rejects(callAlibabaCloudCoreMcpChargeableTool(applyOptions({
    arguments: good.args, estimateRecord: good.record, confirmation: good.confirmation, approval: good.approval, mcpCallImpl: exec,
  })), { code: 'ALIBABA_CLOUD_CORE_MCP_CONFIRMATION_ESTIMATE_MISMATCH' });
  assert.equal(calls.length, 2);
});

test('MCP-V4: stale estimates, revision drift, and payload/confirmation mismatches refuse before dispatch', async () => {
  const calls = [];
  const exec = okMcp(calls, { processId: 'iac-x' });
  const expired = iacFixture({ expiresAt: '2026-12-17T01:59:00.000Z' });
  await assert.rejects(callAlibabaCloudCoreMcpChargeableTool(applyOptions({
    arguments: expired.args, estimateRecord: expired.record, confirmation: expired.confirmation, approval: expired.approval, mcpCallImpl: exec,
  })), { code: 'ALIBABA_CLOUD_CORE_MCP_COST_ESTIMATE_STALE' });
  const drifted = iacFixture({ connectorRevision: DRIFTED_REVISION });
  await assert.rejects(callAlibabaCloudCoreMcpChargeableTool(applyOptions({
    arguments: drifted.args, estimateRecord: drifted.record, confirmation: drifted.confirmation, approval: drifted.approval, mcpCallImpl: exec,
  })), { code: 'ALIBABA_CLOUD_CORE_MCP_COST_ESTIMATE_STALE' });
  const mismatchedPayload = iacFixture();
  await assert.rejects(callAlibabaCloudCoreMcpChargeableTool(applyOptions({
    arguments: { ...mismatchedPayload.args, code: 'resource "alicloud_vpc" "tampered" {}' },
    estimateRecord: mismatchedPayload.record, confirmation: mismatchedPayload.confirmation, approval: mismatchedPayload.approval, mcpCallImpl: exec,
  })), { code: 'ALIBABA_CLOUD_CORE_MCP_COST_ESTIMATE_REQUIRED' });
  const mismatchedConfirmation = iacFixture();
  await assert.rejects(callAlibabaCloudCoreMcpChargeableTool(applyOptions({
    arguments: mismatchedConfirmation.args, estimateRecord: mismatchedConfirmation.record,
    confirmation: { ...mismatchedConfirmation.confirmation, estimateDigest: 'f'.repeat(64) },
    approval: mismatchedConfirmation.approval, mcpCallImpl: exec,
  })), { code: 'ALIBABA_CLOUD_CORE_MCP_CONFIRMATION_ESTIMATE_MISMATCH' });
  assert.equal(calls.length, 0);

  // The record builder is bound to the MCP chargeable allowlist and a payload digest.
  assert.throws(() => createAlibabaCloudCoreMcpCostEstimateRecord({
    schemaVersion: '1', operation: { product: 'ecs', api: 'ModifyPrepayInstanceSpec', payloadDigest: 'a'.repeat(64) },
    nature: 'PAY_NOW', amount: { value: 1, currency: 'CNY' }, quoteSource: { kind: 'provider-quote', rawDigest: 'a'.repeat(64) },
    recordedAt: '2026-12-17T01:55:00.000Z', expiresAt: '2026-12-17T02:05:00.000Z', connectorRevision: REVISION,
  }), { code: 'ALIBABA_CLOUD_CORE_MCP_TOOL_NOT_ALLOWLISTED' });
  assert.throws(() => createAlibabaCloudCoreMcpCostEstimateRecord({
    schemaVersion: '1', operation: { product: 'iac', api: 'RunIaC', payloadDigest: 'not-a-digest' },
    nature: 'PAY_NOW', amount: { value: 1, currency: 'CNY' }, quoteSource: { kind: 'provider-quote', rawDigest: 'a'.repeat(64) },
    recordedAt: '2026-12-17T01:55:00.000Z', expiresAt: '2026-12-17T02:05:00.000Z', connectorRevision: REVISION,
  }), { code: 'ALIBABA_CLOUD_CORE_MCP_INVALID_ESTIMATE' });
});

test('MCP-V5: task interpretation never auto-approves; ApprovalPending is operator-owned, rejected/expired are terminal', () => {
  const pending = interpretAlibabaCloudCoreMcpTask({ status: 'ApprovalPending', processId: 'p1', approvalReqId: 'a1', nextAction: 'CallGetTask' });
  assert.equal(pending.terminal, false);
  assert.equal(pending.approval, 'pending-operator');
  assert.equal(pending.nextAction, MCP_NEXT_ACTIONS.CALL_GET_TASK_AGAIN);
  assert.equal(pending.approvalReqId, 'a1');

  const rejected = interpretAlibabaCloudCoreMcpTask({ status: 'ApprovalRejected', processId: 'p2' });
  assert.equal(rejected.terminal, true);
  assert.equal(rejected.approval, 'rejected');
  assert.equal(rejected.nextAction, MCP_NEXT_ACTIONS.STOP);

  const expired = interpretAlibabaCloudCoreMcpTask({ status: 'ApprovalExpired', processId: 'p3' });
  assert.equal(expired.terminal, true);
  assert.equal(expired.approval, 'expired');
  assert.equal(expired.nextAction, MCP_NEXT_ACTIONS.STOP);

  const succeeded = interpretAlibabaCloudCoreMcpTask({ status: 'Succeeded', processId: 'p4', nextAction: 'None' });
  assert.equal(succeeded.terminal, true);
  assert.equal(succeeded.approval, null);
  assert.equal(succeeded.nextAction, MCP_NEXT_ACTIONS.NONE);

  const running = interpretAlibabaCloudCoreMcpTask({ status: 'Running', processId: 'p5', nextAction: 'CallGetTaskAgain' });
  assert.equal(running.terminal, false);
  assert.equal(running.nextAction, MCP_NEXT_ACTIONS.CALL_GET_TASK_AGAIN);
  assert.ok(MCP_TERMINAL_TASK_STATES.includes('ApprovalRejected'));
  assert.ok(MCP_TERMINAL_TASK_STATES.includes('ApprovalExpired'));
});

test('MCP-V5: GetTask polling is bounded, never re-submits the task, and stops on terminal/pending states', async () => {
  // Bounded budget exhausted while the task keeps running: only GetTask is called.
  const runningCalls = [];
  const running = await pollAlibabaCloudCoreMcpTask({
    processID: 'proc-running', confirmCall: true, ...ENABLED, maxPolls: 3,
    mcpCallImpl: okMcp(runningCalls, { status: 'Running', nextAction: 'CallGetTaskAgain', processId: 'proc-running' }),
  });
  assert.equal(running.polls, 3);
  assert.equal(running.exhausted, true);
  assert.equal(running.terminal, false);
  assert.equal(runningCalls.length, 3);
  assert.ok(runningCalls.every(c => c.wireTool === `${ALIBABA_CLOUD_CORE_MCP_WIRE_PREFIX}GetTask`));
  assert.ok(runningCalls.every(c => c.payload.processID === 'proc-running'));

  // ApprovalPending stops polling immediately and never auto-approves.
  const pendingCalls = [];
  const pending = await pollAlibabaCloudCoreMcpTask({
    processID: 'proc-pending', confirmCall: true, ...ENABLED, maxPolls: 5,
    mcpCallImpl: okMcp(pendingCalls, { status: 'ApprovalPending', approvalReqId: 'a9', processId: 'proc-pending' }),
  });
  assert.equal(pending.polls, 1);
  assert.equal(pending.exhausted, false);
  assert.equal(pending.approval, 'pending-operator');
  assert.equal(pendingCalls.length, 1);

  // A terminal state stops polling.
  const doneCalls = [];
  const done = await pollAlibabaCloudCoreMcpTask({
    processID: 'proc-done', confirmCall: true, ...ENABLED, maxPolls: 5,
    mcpCallImpl: okMcp(doneCalls, { status: 'Succeeded', nextAction: 'None', processId: 'proc-done' }),
  });
  assert.equal(done.polls, 1);
  assert.equal(done.terminal, true);
  assert.equal(doneCalls.length, 1);

  // Budget and gate validation.
  const noop = okMcp([], {});
  await assert.rejects(pollAlibabaCloudCoreMcpTask({ processID: 'p', confirmCall: true, ...ENABLED, maxPolls: 0, mcpCallImpl: noop }), { code: 'ALIBABA_CLOUD_CORE_MCP_INVALID_ARGUMENTS' });
  await assert.rejects(pollAlibabaCloudCoreMcpTask({ processID: 'p', confirmCall: true, ...ENABLED, maxPolls: 21, mcpCallImpl: noop }), { code: 'ALIBABA_CLOUD_CORE_MCP_INVALID_ARGUMENTS' });
  await assert.rejects(pollAlibabaCloudCoreMcpTask({ processID: 'p', confirmCall: true, enableMcpCore: false, env: {}, mcpCallImpl: noop }), { code: 'ALIBABA_CLOUD_CORE_MCP_BACKEND_NOT_ENABLED' });
  await assert.rejects(pollAlibabaCloudCoreMcpTask({ processID: 'p', ...ENABLED, mcpCallImpl: noop }), { code: 'ALIBABA_CLOUD_CORE_MCP_CONFIRMATION_REQUIRED' });
});