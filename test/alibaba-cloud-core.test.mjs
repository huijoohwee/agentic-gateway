import test from 'node:test';
import assert from 'node:assert/strict';
import {
  alibabaCloudCoreTools,
  describeAlibabaCloudCoreTool,
  buildAlibabaCloudCoreCommand,
  resolveAlibabaCloudAccountAlias,
  callAlibabaCloudCoreTool,
} from '../connectors/alibaba-cloud-core.mjs';

const okExec = (calls, stdout) => (binary, argv, options, cb) => {
  calls.push({ binary, argv, options });
  cb(null, stdout, '');
};

test('describe projects the bounded read-only catalog and refuses unknown tools', () => {
  assert.ok(alibabaCloudCoreTools.includes('ecs/DescribeInstances'));
  assert.ok(alibabaCloudCoreTools.includes('sts/GetCallerIdentity'));
  const described = describeAlibabaCloudCoreTool('ecs/DescribeInstances');
  assert.equal(described.provider, 'alibaba-cloud-core');
  assert.equal(described.product, 'ecs');
  assert.equal(described.api, 'DescribeInstances');
  assert.equal(described.readOnly, true);
  assert.deepEqual(described.parameters.map(p => p.name), ['RegionId', 'PageSize', 'PageNumber']);
  assert.equal(described.parameters[0].required, true);
  assert.throws(() => describeAlibabaCloudCoreTool('ecs/DeleteInstance'), { code: 'ALIBABA_CLOUD_CORE_UNSUPPORTED_TOOL' });
});

test('build_command projects exact offline argv without dispatch', () => {
  const command = buildAlibabaCloudCoreCommand('ecs/DescribeInstances', { RegionId: 'cn-hangzhou', PageSize: 10 });
  assert.equal(command.binary, 'aliyun');
  assert.deepEqual(command.argv, ['ecs', 'DescribeInstances', '--RegionId', 'cn-hangzhou', '--PageSize', '10']);
  assert.equal(command.accountBinding, null);
  const withProfile = buildAlibabaCloudCoreCommand('sts/GetCallerIdentity', {}, { profile: 'prod' });
  assert.deepEqual(withProfile.argv, ['sts', 'GetCallerIdentity', '--profile', 'prod']);
});

test('build_command refuses missing, unknown, invalid, and secret-bearing arguments', () => {
  assert.throws(() => buildAlibabaCloudCoreCommand('ecs/DescribeInstances', {}), { code: 'ALIBABA_CLOUD_CORE_MISSING_PARAMETER' });
  assert.throws(() => buildAlibabaCloudCoreCommand('ecs/DescribeRegions', { Extra: 'x' }), { code: 'ALIBABA_CLOUD_CORE_INVALID_ARGUMENTS' });
  assert.throws(() => buildAlibabaCloudCoreCommand('ecs/DescribeInstances', { RegionId: 'INVALID REGION' }), { code: 'ALIBABA_CLOUD_CORE_INVALID_REGION' });
  assert.throws(() => buildAlibabaCloudCoreCommand('ecs/DescribeInstances', { RegionId: 'cn-hangzhou', PageSize: 500 }), { code: 'ALIBABA_CLOUD_CORE_INVALID_PARAMETER' });
  assert.throws(() => buildAlibabaCloudCoreCommand('sts/GetCallerIdentity', { AccessKeyId: 'LTAI-fixture' }), { code: 'ALIBABA_CLOUD_CORE_SECRET_ARGUMENT_FORBIDDEN' });
  assert.throws(() => buildAlibabaCloudCoreCommand('sts/GetCallerIdentity', { accessKeySecret: 'fixture' }), { code: 'ALIBABA_CLOUD_CORE_SECRET_ARGUMENT_FORBIDDEN' });
});

test('the assume path requires an explicit account identifier and a host profile', () => {
  assert.throws(() => buildAlibabaCloudCoreCommand('sts/GetCallerIdentity', {}, { accountId: '1234567890123456' }), { code: 'ALIBABA_CLOUD_CORE_PROFILE_REQUIRED_FOR_ACCOUNT' });
  assert.throws(() => buildAlibabaCloudCoreCommand('sts/GetCallerIdentity', {}, { accountId: 'not-numeric', profile: 'prod' }), { code: 'ALIBABA_CLOUD_CORE_INVALID_ACCOUNT_ID' });
  assert.throws(() => buildAlibabaCloudCoreCommand('sts/GetCallerIdentity', {}, { profile: 'bad profile!' }), { code: 'ALIBABA_CLOUD_CORE_INVALID_PROFILE' });
  const bound = buildAlibabaCloudCoreCommand('sts/GetCallerIdentity', {}, { accountId: '1234567890123456', profile: 'member-prod' });
  assert.deepEqual(bound.accountBinding, { accountId: '1234567890123456', profile: 'member-prod' });
  assert.deepEqual(bound.argv, ['sts', 'GetCallerIdentity', '--profile', 'member-prod']);
});

test('account-alias resolution refuses unknown aliases and malformed projections', () => {
  const accounts = [
    { AccountId: '1234567890123456', DisplayName: 'prod-member' },
    { AccountId: '6543210987654321', DisplayName: 'dev-member' },
  ];
  assert.deepEqual(resolveAlibabaCloudAccountAlias('prod-member', accounts), { accountId: '1234567890123456', displayName: 'prod-member' });
  assert.throws(() => resolveAlibabaCloudAccountAlias('missing', accounts), { code: 'ALIBABA_CLOUD_CORE_UNKNOWN_ACCOUNT_ALIAS' });
  assert.throws(() => resolveAlibabaCloudAccountAlias('prod-member', [{ AccountId: 'abc', DisplayName: 'prod-member' }]), { code: 'ALIBABA_CLOUD_CORE_INVALID_ACCOUNTS' });
  assert.throws(() => resolveAlibabaCloudAccountAlias('prod-member', 'not-an-array'), { code: 'ALIBABA_CLOUD_CORE_INVALID_ACCOUNTS' });
});

test('live call refuses before exec without confirmation or an allowlisted tool', async () => {
  const calls = [];
  await assert.rejects(callAlibabaCloudCoreTool({
    tool: 'sts/GetCallerIdentity', execFileImpl: okExec(calls, '{}'),
  }), { code: 'ALIBABA_CLOUD_CORE_CALL_CONFIRMATION_REQUIRED' });
  await assert.rejects(callAlibabaCloudCoreTool({
    tool: 'ecs/DeleteInstance', confirmCall: true, execFileImpl: okExec(calls, '{}'),
  }), { code: 'ALIBABA_CLOUD_CORE_UNSUPPORTED_TOOL' });
  assert.equal(calls.length, 0);
});

test('live call dispatches exactly once with bounded options and emits a cost log', async () => {
  const calls = [];
  const result = await callAlibabaCloudCoreTool({
    tool: 'ecs/DescribeRegions',
    confirmCall: true,
    timeoutMs: 5_000,
    execFileImpl: okExec(calls, JSON.stringify({ Regions: { Region: [{ RegionId: 'cn-hangzhou' }] } })),
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].binary, 'aliyun');
  assert.deepEqual(calls[0].argv, ['ecs', 'DescribeRegions']);
  assert.equal(calls[0].options.timeout, 5_000);
  assert.equal(calls[0].options.maxBuffer, 512_000);
  assert.equal(result.provider, 'alibaba-cloud-core');
  assert.equal(result.tool, 'ecs/DescribeRegions');
  assert.equal(result.data.Regions.Region[0].RegionId, 'cn-hangzhou');
  assert.equal(result.costLog.dispatched, true);
  assert.equal(result.costLog.exitCode, 0);
  assert.ok(Number.isSafeInteger(result.costLog.durationMs));
  assert.ok(result.costLog.stdoutBytes > 0);
});

test('live call resolves host env binary and profile without caller secrets', async () => {
  const calls = [];
  await callAlibabaCloudCoreTool({
    tool: 'sts/GetCallerIdentity',
    confirmCall: true,
    env: { AGENTIC_GATEWAY_ALIYUN_CLI: '/opt/bin/aliyun', AGENTIC_GATEWAY_ALIYUN_PROFILE: 'host-profile' },
    execFileImpl: okExec(calls, '{}'),
  });
  assert.equal(calls[0].binary, '/opt/bin/aliyun');
  assert.deepEqual(calls[0].argv, ['sts', 'GetCallerIdentity', '--profile', 'host-profile']);
});

test('live call maps CLI failures to typed refusals with a cost log', async () => {
  const enoent = (binary, argv, options, cb) => cb(Object.assign(new Error('spawn aliyun ENOENT'), { code: 'ENOENT' }));
  await assert.rejects(callAlibabaCloudCoreTool({ tool: 'sts/GetCallerIdentity', confirmCall: true, execFileImpl: enoent }), { code: 'ALIBABA_CLOUD_CORE_CLI_UNAVAILABLE' });
  const failed = (binary, argv, options, cb) => cb(new Error('exit 1'));
  await assert.rejects(callAlibabaCloudCoreTool({ tool: 'sts/GetCallerIdentity', confirmCall: true, execFileImpl: failed }), { code: 'ALIBABA_CLOUD_CORE_CLI_REQUEST_FAILED' });
  const calls = [];
  await assert.rejects(callAlibabaCloudCoreTool({ tool: 'sts/GetCallerIdentity', confirmCall: true, execFileImpl: okExec(calls, 'not-json') }), { code: 'ALIBABA_CLOUD_CORE_INVALID_JSON' });
  await assert.rejects(callAlibabaCloudCoreTool({ tool: 'sts/GetCallerIdentity', confirmCall: true, timeoutMs: 0, execFileImpl: okExec(calls, '{}') }), { code: 'ALIBABA_CLOUD_CORE_INVALID_TIMEOUT' });
});

test('an aborted signal refuses before dispatch', async () => {
  const calls = [];
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(callAlibabaCloudCoreTool({
    tool: 'sts/GetCallerIdentity', confirmCall: true, signal: controller.signal, execFileImpl: okExec(calls, '{}'),
  }), error => error.name === 'AbortError');
  assert.equal(calls.length, 0);
});