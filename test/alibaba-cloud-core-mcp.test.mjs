import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createGatewayMcpServer } from '../mcp/server.mjs';

const sha256 = text => createHash('sha256').update(text, 'utf8').digest('hex');
const REVISION = 'c'.repeat(40);

test('shared MCP registry lists Alibaba Cloud Core describe/build tools by default', () => {
  const server = createGatewayMcpServer();
  const names = server.listTools().map(tool => tool.name);
  assert.ok(names.includes('gateway.alibaba_cloud_core.describe'));
  assert.ok(names.includes('gateway.alibaba_cloud_core.build_command'));
  assert.ok(!names.includes('gateway.alibaba_cloud_core.call'));
});

test('Tier 2 shared MCP registry lists the Alibaba Cloud Core call tool only when enabled', () => {
  const server = createGatewayMcpServer({ enableTier2: true });
  const names = server.listTools().map(tool => tool.name);
  assert.ok(names.includes('gateway.alibaba_cloud_core.call'));
});

test('shared MCP describe projects the offline catalog and a single tool contract', async () => {
  const server = createGatewayMcpServer();
  const catalog = await server.callTool('gateway.alibaba_cloud_core.describe', {});
  assert.equal(catalog.provider, 'alibaba-cloud-core');
  assert.equal(catalog.readOnly, true);
  assert.ok(catalog.tools.includes('resourcemanager/ListAccounts'));
  const tool = await server.callTool('gateway.alibaba_cloud_core.describe', { tool: 'vpc/DescribeVpcs' });
  assert.equal(tool.product, 'vpc');
  assert.equal(tool.readOnly, true);
});

test('shared MCP build_command projects exact argv without dispatch', async () => {
  const server = createGatewayMcpServer();
  const result = await server.callTool('gateway.alibaba_cloud_core.build_command', {
    tool: 'ecs/DescribeInstances',
    arguments: { RegionId: 'cn-hangzhou', PageSize: 10 },
    profile: 'prod',
  });
  assert.equal(result.networkDispatched, false);
  assert.deepEqual(result.command.argv, ['ecs', 'DescribeInstances', '--RegionId', 'cn-hangzhou', '--PageSize', '10', '--profile', 'prod']);
});

test('shared MCP build_command refuses secret-bearing arguments and unbound assume paths', async () => {
  const server = createGatewayMcpServer();
  await assert.rejects(server.callTool('gateway.alibaba_cloud_core.build_command', {
    tool: 'sts/GetCallerIdentity', arguments: { AccessKeySecret: 'fixture' },
  }), { code: 'ALIBABA_CLOUD_CORE_SECRET_ARGUMENT_FORBIDDEN' });
  await assert.rejects(server.callTool('gateway.alibaba_cloud_core.build_command', {
    tool: 'sts/GetCallerIdentity', accountId: '1234567890123456',
  }), { code: 'ALIBABA_CLOUD_CORE_PROFILE_REQUIRED_FOR_ACCOUNT' });
});

test('Tier 2 call enforces confirmation and dispatches one mocked read-only call', async () => {
  const calls = [];
  const server = createGatewayMcpServer({
    enableTier2: true,
    execFileImpl: (binary, argv, options, cb) => {
      calls.push({ binary, argv, options });
      cb(null, JSON.stringify({ AccountId: '1234567890123456', Arn: 'acs:ram::1234567890123456:root' }), '');
    },
  });
  await assert.rejects(server.callTool('gateway.alibaba_cloud_core.call', {
    tool: 'sts/GetCallerIdentity',
  }), { code: 'ALIBABA_CLOUD_CORE_CALL_CONFIRMATION_REQUIRED' });
  assert.equal(calls.length, 0);

  const result = await server.callTool('gateway.alibaba_cloud_core.call', {
    tool: 'sts/GetCallerIdentity', confirmCall: true,
  });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].argv, ['sts', 'GetCallerIdentity']);
  assert.equal(result.provider, 'alibaba-cloud-core');
  assert.equal(result.data.AccountId, '1234567890123456');
  assert.equal(result.costLog.dispatched, true);
});

test('Tier 2 call refuses non-allowlisted tools before exec', async () => {
  const calls = [];
  const server = createGatewayMcpServer({
    enableTier2: true,
    execFileImpl: (binary, argv, options, cb) => {
      calls.push({ binary, argv });
      cb(null, '{}', '');
    },
  });
  await assert.rejects(server.callTool('gateway.alibaba_cloud_core.call', {
    tool: 'ecs/DeleteInstance', confirmCall: true,
  }), error => error.code === 'ALIBABA_CLOUD_CORE_UNSUPPORTED_TOOL' || /must be one of/i.test(error.message));
  assert.equal(calls.length, 0);
});

test('shared MCP registry lists chargeable quote/record tools by default and gates call_chargeable behind Tier 2', () => {
  const names = createGatewayMcpServer().listTools().map(tool => tool.name);
  assert.ok(names.includes('gateway.alibaba_cloud_core.describe_chargeable'));
  assert.ok(names.includes('gateway.alibaba_cloud_core.build_quote_command'));
  assert.ok(names.includes('gateway.alibaba_cloud_core.record_cost_estimate'));
  assert.ok(!names.includes('gateway.alibaba_cloud_core.call_chargeable'));
  const tier2 = createGatewayMcpServer({ enableTier2: true }).listTools().map(tool => tool.name);
  assert.ok(tier2.includes('gateway.alibaba_cloud_core.call_chargeable'));
});

test('Tier 2 chargeable call refuses without a record before exec and never admits chargeable tools to the read-only call', async () => {
  const calls = [];
  const server = createGatewayMcpServer({
    enableTier2: true,
    execFileImpl: (binary, argv, options, cb) => { calls.push(argv); cb(null, '{}', ''); },
  });
  await assert.rejects(server.callTool('gateway.alibaba_cloud_core.call_chargeable', {
    tool: 'ecs/ModifyPrepayInstanceSpec', confirmCall: true, connectorRevision: REVISION,
    arguments: { RegionId: 'cn-hangzhou', InstanceId: 'i-mcpgate000001', InstanceType: 'ecs.e-c1m2.large' },
  }), { code: 'ALIBABA_CLOUD_CORE_COST_ESTIMATE_REQUIRED' });
  await assert.rejects(server.callTool('gateway.alibaba_cloud_core.call', {
    tool: 'ecs/ModifyPrepayInstanceSpec', confirmCall: true,
  }), error => error.code === 'ALIBABA_CLOUD_CORE_UNSUPPORTED_TOOL' || /must be one of/i.test(error.message));
  assert.equal(calls.length, 0);
});

test('Tier 2 chargeable flow: quote -> record -> confirm -> one mocked dispatch with OrderId, reuse refused', async () => {
  const calls = [];
  const server = createGatewayMcpServer({
    enableTier2: true,
    execFileImpl: (binary, argv, options, cb) => { calls.push(argv); cb(null, JSON.stringify({ OrderId: '202612170010' }), ''); },
  });
  const args = { RegionId: 'cn-hangzhou', InstanceId: 'i-mcpflow000001', InstanceType: 'ecs.e-c1m2.large' };
  const { quote } = await server.callTool('gateway.alibaba_cloud_core.build_quote_command', {
    tool: 'ecs/ModifyPrepayInstanceSpec', arguments: args,
  });
  assert.equal(quote.argv.at(-1), '--estimate-cost');
  const quoteJson = JSON.stringify({ pricingMode: 'delta', calculatedAmount: 28.89, requestId: 'quote-mcp-1', success: true });
  const nowMs = Date.now();
  const iso = offsetMs => new Date(nowMs + offsetMs).toISOString();
  const { record } = await server.callTool('gateway.alibaba_cloud_core.record_cost_estimate', {
    schemaVersion: '1',
    operation: { product: 'ecs', api: 'ModifyPrepayInstanceSpec', argvDigest: quote.argvDigest },
    region: 'cn-hangzhou',
    nature: 'PAY_NOW',
    amount: { value: 28.89, currency: 'CNY', pricingUnit: 'Once' },
    quoteSource: { kind: 'provider-quote', requestId: 'quote-mcp-1', pricingMode: 'delta', rawDigest: sha256(quoteJson) },
    recordedAt: iso(-60_000), expiresAt: iso(600_000), connectorRevision: REVISION,
  });
  assert.match(record.estimateDigest, /^[0-9a-f]{64}$/);
  const callArgs = {
    tool: 'ecs/ModifyPrepayInstanceSpec', arguments: args, confirmCall: true,
    estimateRecord: record,
    confirmation: { estimateDigest: record.estimateDigest, confirmedAt: iso(-30_000), expiresAt: iso(300_000) },
    connectorRevision: REVISION,
  };
  const result = await server.callTool('gateway.alibaba_cloud_core.call_chargeable', callArgs);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], [...quote.executionArgv]);
  assert.equal(result.orderId, '202612170010');
  assert.equal(result.costLog.dispatched, true);
  await assert.rejects(server.callTool('gateway.alibaba_cloud_core.call_chargeable', callArgs), { code: 'ALIBABA_CLOUD_CORE_CONFIRMATION_ESTIMATE_MISMATCH' });
  assert.equal(calls.length, 1);
});