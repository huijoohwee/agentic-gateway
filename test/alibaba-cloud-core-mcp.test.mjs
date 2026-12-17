import test from 'node:test';
import assert from 'node:assert/strict';
import { createGatewayMcpServer } from '../mcp/server.mjs';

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