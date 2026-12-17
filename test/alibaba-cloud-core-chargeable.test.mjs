import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  alibabaCloudCoreTools,
  alibabaCloudCoreChargeableTools,
  describeAlibabaCloudCoreTool,
  describeAlibabaCloudCoreChargeableTool,
  buildAlibabaCloudCoreQuoteCommand,
  createAlibabaCloudCoreCostEstimateRecord,
  callAlibabaCloudCoreTool,
  callAlibabaCloudCoreChargeableTool,
} from '../connectors/alibaba-cloud-core.mjs';

const sha256 = text => createHash('sha256').update(text, 'utf8').digest('hex');
const REVISION = 'a'.repeat(40);
const DRIFTED_REVISION = 'b'.repeat(40);
const NOW = Date.parse('2026-12-17T02:00:00.000Z');
const clock = () => NOW;
const CHARGEABLE_TOOL = 'ecs/ModifyPrepayInstanceSpec';
const DELTA_QUOTE_JSON = JSON.stringify({
  pricingMode: 'delta', calculatedAmount: 28.89,
  components: { baseline: { amount: 100 }, target: { amount: 128.89 } },
  requestId: 'quote-req-fixture', success: true,
});

const okExec = (calls, stdout) => (binary, argv, options, cb) => {
  calls.push({ binary, argv, options });
  cb(null, stdout, '');
};

let fixtureSeq = 0;
function fixture({
  args: argOverrides, profile, nature = 'PAY_NOW', amount, assumptions, quoteSource,
  recordedAt = '2026-12-17T01:55:00.000Z', expiresAt = '2026-12-17T02:05:00.000Z',
  connectorRevision = REVISION,
} = {}) {
  fixtureSeq += 1;
  const args = {
    RegionId: 'cn-hangzhou',
    InstanceId: `i-fixture${String(fixtureSeq).padStart(6, '0')}`,
    InstanceType: 'ecs.e-c1m2.large',
    ...argOverrides,
  };
  const quote = buildAlibabaCloudCoreQuoteCommand(CHARGEABLE_TOOL, args, profile ? { profile } : {});
  const record = createAlibabaCloudCoreCostEstimateRecord({
    schemaVersion: '1',
    operation: { product: 'ecs', api: 'ModifyPrepayInstanceSpec', argvDigest: quote.argvDigest },
    region: args.RegionId,
    profileName: profile ?? null,
    nature,
    amount: amount === undefined
      ? (nature === 'PAY_NOW' ? { value: 28.89, currency: 'CNY', pricingUnit: 'Once' } : null)
      : amount,
    assumptions,
    quoteSource: quoteSource ?? {
      kind: 'provider-quote', requestId: 'quote-req-fixture', pricingMode: 'delta', rawDigest: sha256(DELTA_QUOTE_JSON),
    },
    recordedAt, expiresAt, connectorRevision,
  });
  const confirmation = {
    estimateDigest: record.estimateDigest,
    confirmedAt: '2026-12-17T01:56:00.000Z',
    expiresAt: '2026-12-17T02:04:00.000Z',
  };
  return { args, quote, record, confirmation };
}

function chargeableOptions(extra, execFileImpl) {
  return { tool: CHARGEABLE_TOOL, confirmCall: true, connectorRevision: REVISION, now: clock, execFileImpl, ...extra };
}

test('G3 admission: the chargeable allowlist is separate, single-step, and described as chargeable', async () => {
  assert.deepEqual([...alibabaCloudCoreChargeableTools], [CHARGEABLE_TOOL]);
  assert.ok(!alibabaCloudCoreTools.includes(CHARGEABLE_TOOL));
  const described = describeAlibabaCloudCoreChargeableTool(CHARGEABLE_TOOL);
  assert.equal(described.readOnly, false);
  assert.equal(described.chargeable, true);
  assert.deepEqual(described.parameters.map(p => p.name), ['RegionId', 'InstanceId', 'InstanceType']);
  assert.throws(() => describeAlibabaCloudCoreChargeableTool('ecs/DescribeRegions'), { code: 'ALIBABA_CLOUD_CORE_CHARGEABLE_TOOL_NOT_ALLOWLISTED' });
  assert.throws(() => describeAlibabaCloudCoreTool(CHARGEABLE_TOOL), { code: 'ALIBABA_CLOUD_CORE_UNSUPPORTED_TOOL' });
  const calls = [];
  await assert.rejects(callAlibabaCloudCoreTool({
    tool: CHARGEABLE_TOOL, confirmCall: true, execFileImpl: okExec(calls, '{}'),
  }), { code: 'ALIBABA_CLOUD_CORE_UNSUPPORTED_TOOL' });
  await assert.rejects(callAlibabaCloudCoreChargeableTool(chargeableOptions({ tool: 'ecs/DescribeRegions' }, okExec(calls, '{}'))), { code: 'ALIBABA_CLOUD_CORE_CHARGEABLE_TOOL_NOT_ALLOWLISTED' });
  await assert.rejects(callAlibabaCloudCoreChargeableTool(chargeableOptions({ tool: 'ecs/DeleteInstance' }, okExec(calls, '{}'))), { code: 'ALIBABA_CLOUD_CORE_CHARGEABLE_TOOL_NOT_ALLOWLISTED' });
  assert.equal(calls.length, 0);
});

test('G3 quote command projects exact quote-only argv offline with digest-bound execution argv', () => {
  const args = { RegionId: 'cn-hangzhou', InstanceId: 'i-quote000001', InstanceType: 'ecs.e-c1m2.large' };
  const quote = buildAlibabaCloudCoreQuoteCommand(CHARGEABLE_TOOL, args, {
    profile: 'prod', estimateContext: { SomeUsageKey: '100', AnotherKey: 'state-override' },
  });
  assert.deepEqual(quote.executionArgv, ['ecs', 'ModifyPrepayInstanceSpec', '--RegionId', 'cn-hangzhou', '--InstanceId', 'i-quote000001', '--InstanceType', 'ecs.e-c1m2.large', '--profile', 'prod']);
  assert.deepEqual(quote.argv, [...quote.executionArgv, '--estimate-cost', '--estimate-cost-context', 'SomeUsageKey=100', '--estimate-cost-context', 'AnotherKey=state-override']);
  assert.equal(quote.argvDigest, sha256(JSON.stringify(quote.executionArgv)));
  const stripped = [];
  for (let i = 0; i < quote.argv.length; i += 1) {
    if (quote.argv[i] === '--estimate-cost') continue;
    if (quote.argv[i] === '--estimate-cost-context') { i += 1; continue; }
    stripped.push(quote.argv[i]);
  }
  assert.deepEqual(stripped, [...quote.executionArgv]);
  assert.throws(() => buildAlibabaCloudCoreQuoteCommand(CHARGEABLE_TOOL, { ...args, AccessKeySecret: 'fixture' }), { code: 'ALIBABA_CLOUD_CORE_SECRET_ARGUMENT_FORBIDDEN' });
  assert.throws(() => buildAlibabaCloudCoreQuoteCommand(CHARGEABLE_TOOL, { RegionId: 'cn-hangzhou' }), { code: 'ALIBABA_CLOUD_CORE_MISSING_PARAMETER' });
  assert.throws(() => buildAlibabaCloudCoreQuoteCommand(CHARGEABLE_TOOL, { ...args, InstanceId: 'not-an-instance' }), { code: 'ALIBABA_CLOUD_CORE_INVALID_PARAMETER' });
  assert.throws(() => buildAlibabaCloudCoreQuoteCommand('ecs/DescribeRegions', {}), { code: 'ALIBABA_CLOUD_CORE_CHARGEABLE_TOOL_NOT_ALLOWLISTED' });
});

test('G3-V1: chargeable dispatch without a fresh record refuses before exec with COST_ESTIMATE_REQUIRED', async () => {
  const calls = [];
  const exec = okExec(calls, '{}');
  const { args, confirmation } = fixture();
  await assert.rejects(callAlibabaCloudCoreChargeableTool(chargeableOptions({ arguments: args, confirmation }, exec)), { code: 'ALIBABA_CLOUD_CORE_COST_ESTIMATE_REQUIRED' });
  await assert.rejects(callAlibabaCloudCoreChargeableTool(chargeableOptions({ arguments: args, estimateRecord: null, confirmation }, exec)), { code: 'ALIBABA_CLOUD_CORE_COST_ESTIMATE_REQUIRED' });
  const valid = fixture();
  await assert.rejects(callAlibabaCloudCoreChargeableTool({
    tool: CHARGEABLE_TOOL, arguments: valid.args, estimateRecord: valid.record, confirmation: valid.confirmation,
    connectorRevision: REVISION, now: clock, execFileImpl: exec,
  }), { code: 'ALIBABA_CLOUD_CORE_CALL_CONFIRMATION_REQUIRED' });
  assert.equal(calls.length, 0);
});

test('G3-V2: expired records and connector-revision drift refuse with COST_ESTIMATE_STALE', async () => {
  const calls = [];
  const exec = okExec(calls, '{}');
  const expired = fixture({ expiresAt: '2026-12-17T01:59:00.000Z' });
  await assert.rejects(callAlibabaCloudCoreChargeableTool(chargeableOptions({
    arguments: expired.args, estimateRecord: expired.record, confirmation: expired.confirmation,
  }, exec)), { code: 'ALIBABA_CLOUD_CORE_COST_ESTIMATE_STALE' });
  const drifted = fixture({ connectorRevision: DRIFTED_REVISION });
  await assert.rejects(callAlibabaCloudCoreChargeableTool(chargeableOptions({
    arguments: drifted.args, estimateRecord: drifted.record, confirmation: drifted.confirmation,
  }, exec)), { code: 'ALIBABA_CLOUD_CORE_COST_ESTIMATE_STALE' });
  const future = fixture({ recordedAt: '2026-12-17T02:01:00.000Z', expiresAt: '2026-12-17T02:05:00.000Z' });
  await assert.rejects(callAlibabaCloudCoreChargeableTool(chargeableOptions({
    arguments: future.args, estimateRecord: future.record, confirmation: future.confirmation,
  }, exec)), { code: 'ALIBABA_CLOUD_CORE_COST_ESTIMATE_STALE' });
  assert.equal(calls.length, 0);
});

test('G3-V3: missing, mismatched, or expired confirmation refuses; one confirmation permits exactly one dispatch', async () => {
  const calls = [];
  const exec = okExec(calls, JSON.stringify({ OrderId: '202612170001', RequestId: 'exec-req-1' }));
  const { args, quote, record, confirmation } = fixture();
  const base = { arguments: args, estimateRecord: record };
  await assert.rejects(callAlibabaCloudCoreChargeableTool(chargeableOptions(base, exec)), { code: 'ALIBABA_CLOUD_CORE_CONFIRMATION_REQUIRED' });
  await assert.rejects(callAlibabaCloudCoreChargeableTool(chargeableOptions({
    ...base, confirmation: { ...confirmation, estimateDigest: 'f'.repeat(64) },
  }, exec)), { code: 'ALIBABA_CLOUD_CORE_CONFIRMATION_ESTIMATE_MISMATCH' });
  await assert.rejects(callAlibabaCloudCoreChargeableTool(chargeableOptions({
    ...base, confirmation: { ...confirmation, expiresAt: '2026-12-17T01:59:00.000Z' },
  }, exec)), { code: 'ALIBABA_CLOUD_CORE_CONFIRMATION_ESTIMATE_MISMATCH' });
  await assert.rejects(callAlibabaCloudCoreChargeableTool(chargeableOptions({
    ...base, confirmation: { ...confirmation, expiresAt: '2026-12-17T02:10:00.000Z' },
  }, exec)), { code: 'ALIBABA_CLOUD_CORE_CONFIRMATION_ESTIMATE_MISMATCH' });
  assert.equal(calls.length, 0);

  const result = await callAlibabaCloudCoreChargeableTool(chargeableOptions({ ...base, confirmation }, exec));
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].argv, [...quote.executionArgv]);
  assert.equal(result.orderId, '202612170001');
  assert.equal(result.estimateDigest, record.estimateDigest);
  assert.equal(result.argvDigest, quote.argvDigest);
  assert.equal(result.costLog.dispatched, true);

  await assert.rejects(callAlibabaCloudCoreChargeableTool(chargeableOptions({ ...base, confirmation }, exec)), { code: 'ALIBABA_CLOUD_CORE_CONFIRMATION_ESTIMATE_MISMATCH' });
  await assert.rejects(callAlibabaCloudCoreChargeableTool(chargeableOptions({ ...base, confirmation: { ...confirmation } }, exec)), { code: 'ALIBABA_CLOUD_CORE_CONFIRMATION_ESTIMATE_MISMATCH' });
  await assert.rejects(callAlibabaCloudCoreChargeableTool(chargeableOptions({
    ...base, confirmation: { ...confirmation, confirmedAt: '2026-12-17T01:57:00.000Z' },
  }, exec)), { code: 'ALIBABA_CLOUD_CORE_CONFIRMATION_ESTIMATE_MISMATCH' });
  assert.equal(calls.length, 1);

  const tampered = fixture();
  await assert.rejects(callAlibabaCloudCoreChargeableTool(chargeableOptions({
    arguments: tampered.args,
    estimateRecord: { ...tampered.record, amount: { value: 999, currency: 'CNY', pricingUnit: 'Once' } },
    confirmation: tampered.confirmation,
  }, exec)), { code: 'ALIBABA_CLOUD_CORE_CONFIRMATION_ESTIMATE_MISMATCH' });
  assert.equal(calls.length, 1);
});

test('G3-V4: argv drift beyond quote-flag removal refuses with ARGV_DRIFT', async () => {
  const calls = [];
  const exec = okExec(calls, JSON.stringify({ OrderId: '202612170004' }));
  const { args, record, confirmation } = fixture();
  const base = { estimateRecord: record, confirmation };
  await assert.rejects(callAlibabaCloudCoreChargeableTool(chargeableOptions({
    ...base, arguments: { ...args, InstanceType: 'ecs.e-c1m1.large' },
  }, exec)), { code: 'ALIBABA_CLOUD_CORE_ARGV_DRIFT' });
  await assert.rejects(callAlibabaCloudCoreChargeableTool(chargeableOptions({
    ...base, arguments: { ...args, RegionId: 'ap-southeast-1' },
  }, exec)), { code: 'ALIBABA_CLOUD_CORE_ARGV_DRIFT' });
  await assert.rejects(callAlibabaCloudCoreChargeableTool(chargeableOptions({
    ...base, arguments: args, profile: 'prod',
  }, exec)), { code: 'ALIBABA_CLOUD_CORE_ARGV_DRIFT' });
  assert.equal(calls.length, 0);

  const clean = fixture();
  const stripped = clean.quote.argv.filter((token, index) => token !== '--estimate-cost'
    && token !== '--estimate-cost-context' && clean.quote.argv[index - 1] !== '--estimate-cost-context');
  assert.equal(sha256(JSON.stringify(stripped)), clean.record.operation.argvDigest);
  const result = await callAlibabaCloudCoreChargeableTool(chargeableOptions({
    arguments: clean.args, estimateRecord: clean.record, confirmation: clean.confirmation,
  }, exec));
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].argv, stripped);
  assert.equal(result.costLog.exitCode, 0);
});

test('G3-V5: FUTURE amounts need operator assumptions; agent-invented assumptions are rejected', async () => {
  const calls = [];
  const exec = okExec(calls, JSON.stringify({ OrderId: '202612170005' }));
  const usageQuoteJson = JSON.stringify({ pricingMode: 'single', priceSummary: { effectiveModuleSum: 80 }, requestId: 'quote-usage-1', success: true });
  const futureFields = {
    nature: 'FUTURE',
    amount: { value: 80, currency: 'CNY', pricingUnit: null },
    quoteSource: { kind: 'provider-quote', requestId: 'quote-usage-1', pricingMode: 'single', rawDigest: sha256(usageQuoteJson) },
  };
  assert.throws(() => fixture({ ...futureFields, assumptions: [] }), { code: 'ALIBABA_CLOUD_CORE_ASSUMPTION_REQUIRED' });
  assert.throws(() => fixture({
    ...futureFields, assumptions: [{ key: 'EstimatedInternetTrafficOutGB', value: 100, source: 'agent' }],
  }), { code: 'ALIBABA_CLOUD_CORE_ASSUMPTION_REQUIRED' });
  assert.throws(() => fixture({
    ...futureFields, amount: { value: 80, currency: 'CNY', pricingUnit: '1 Month' },
    assumptions: [{ key: 'EstimatedInternetTrafficOutGB', value: 100, source: 'operator' }],
  }), { code: 'ALIBABA_CLOUD_CORE_INVALID_ESTIMATE' });

  const future = fixture({
    ...futureFields, assumptions: [{ key: 'EstimatedInternetTrafficOutGB', value: 100, source: 'operator' }],
  });
  const strippedAssumptions = { ...future.record, assumptions: [] };
  await assert.rejects(callAlibabaCloudCoreChargeableTool(chargeableOptions({
    arguments: future.args, estimateRecord: strippedAssumptions, confirmation: future.confirmation,
  }, exec)), { code: 'ALIBABA_CLOUD_CORE_ASSUMPTION_REQUIRED' });
  const invented = { ...future.record, assumptions: [{ key: 'EstimatedInternetTrafficOutGB', value: 100, source: 'agent' }] };
  await assert.rejects(callAlibabaCloudCoreChargeableTool(chargeableOptions({
    arguments: future.args, estimateRecord: invented, confirmation: future.confirmation,
  }, exec)), { code: 'ALIBABA_CLOUD_CORE_ASSUMPTION_REQUIRED' });
  assert.equal(calls.length, 0);

  const result = await callAlibabaCloudCoreChargeableTool(chargeableOptions({
    arguments: future.args, estimateRecord: future.record, confirmation: future.confirmation,
  }, exec));
  assert.equal(calls.length, 1);
  assert.equal(result.data.OrderId, '202612170005');
});

test('G3 record contract: TTL cap, nature rules, quote-source hierarchy, and canonical digests', () => {
  assert.throws(() => fixture({ recordedAt: '2026-12-17T01:44:00.000Z', expiresAt: '2026-12-17T02:00:00.000Z' }), { code: 'ALIBABA_CLOUD_CORE_INVALID_ESTIMATE' });
  const maxTtl = fixture({ recordedAt: '2026-12-17T01:45:00.000Z', expiresAt: '2026-12-17T02:00:00.000Z' });
  assert.equal(Date.parse(maxTtl.record.expiresAt) - Date.parse(maxTtl.record.recordedAt), 900_000);
  assert.throws(() => fixture({ nature: 'FREE', amount: { value: 0, currency: 'CNY', pricingUnit: null } }), { code: 'ALIBABA_CLOUD_CORE_INVALID_ESTIMATE' });
  assert.throws(() => fixture({ nature: 'PAY_NOW', amount: { value: -1, currency: 'CNY', pricingUnit: 'Once' } }), { code: 'ALIBABA_CLOUD_CORE_INVALID_ESTIMATE' });
  assert.throws(() => fixture({ nature: 'REFUND', amount: { value: 5, currency: 'CNY', pricingUnit: null } }), { code: 'ALIBABA_CLOUD_CORE_INVALID_ESTIMATE' });
  const refund = fixture({ nature: 'REFUND', amount: { value: -28.89, currency: 'CNY', pricingUnit: null } });
  assert.equal(refund.record.amount.value, -28.89);
  assert.throws(() => fixture({
    nature: 'PAY_NOW', quoteSource: { kind: 'operator-recorded', requestId: null, pricingMode: null, rawDigest: sha256('operator assertion') },
  }), { code: 'ALIBABA_CLOUD_CORE_INVALID_ESTIMATE' });
  assert.throws(() => fixture({ amount: { value: 28.89, currency: 'cny', pricingUnit: 'Once' } }), { code: 'ALIBABA_CLOUD_CORE_INVALID_ESTIMATE' });

  const a = fixture();
  const reordered = createAlibabaCloudCoreCostEstimateRecord({
    connectorRevision: REVISION, expiresAt: a.record.expiresAt, recordedAt: a.record.recordedAt,
    quoteSource: a.record.quoteSource, assumptions: [], amount: a.record.amount, nature: 'PAY_NOW',
    profileName: null, region: a.record.region, operation: a.record.operation, schemaVersion: '1',
  });
  assert.equal(reordered.estimateDigest, a.record.estimateDigest);
  assert.throws(() => createAlibabaCloudCoreCostEstimateRecord({}), { code: 'ALIBABA_CLOUD_CORE_INVALID_ESTIMATE' });
  assert.throws(() => createAlibabaCloudCoreCostEstimateRecord({
    schemaVersion: '2', operation: { product: 'ecs', api: 'ModifyPrepayInstanceSpec', argvDigest: '0'.repeat(64) },
    nature: 'FREE', quoteSource: { kind: 'provider-quote', requestId: null, pricingMode: null, rawDigest: '0'.repeat(64) },
    recordedAt: '2026-12-17T01:55:00.000Z', expiresAt: '2026-12-17T02:05:00.000Z', connectorRevision: REVISION,
  }), { code: 'ALIBABA_CLOUD_CORE_INVALID_ESTIMATE' });
  assert.throws(() => createAlibabaCloudCoreCostEstimateRecord({
    schemaVersion: '1', operation: { product: 'ecs', api: 'DescribeRegions', argvDigest: '0'.repeat(64) },
    nature: 'FREE', quoteSource: { kind: 'provider-quote', requestId: null, pricingMode: null, rawDigest: '0'.repeat(64) },
    recordedAt: '2026-12-17T01:55:00.000Z', expiresAt: '2026-12-17T02:05:00.000Z', connectorRevision: REVISION,
  }), { code: 'ALIBABA_CLOUD_CORE_CHARGEABLE_TOOL_NOT_ALLOWLISTED' });
});

test('G3 quotability: NOT_QUOTABLE needs an operator-recorded override; FREE steps are classified, not assumed', async () => {
  const calls = [];
  const exec = okExec(calls, '{}');
  const noPricingJson = JSON.stringify({ error: 'no pricing information for ecs/2014-05-26/ModifyPrepayInstanceSpec' });
  const unquotable = fixture({
    nature: 'NOT_QUOTABLE', amount: null,
    quoteSource: { kind: 'provider-quote', requestId: null, pricingMode: null, rawDigest: sha256(noPricingJson) },
  });
  await assert.rejects(callAlibabaCloudCoreChargeableTool(chargeableOptions({
    arguments: unquotable.args, estimateRecord: unquotable.record, confirmation: unquotable.confirmation,
  }, exec)), { code: 'ALIBABA_CLOUD_CORE_COST_QUOTE_UNAVAILABLE' });
  assert.equal(calls.length, 0);

  const overridden = fixture({
    nature: 'NOT_QUOTABLE', amount: null,
    quoteSource: { kind: 'operator-recorded', requestId: null, pricingMode: null, rawDigest: sha256('operator override: accept unquotable upgrade delta') },
  });
  const overriddenResult = await callAlibabaCloudCoreChargeableTool(chargeableOptions({
    arguments: overridden.args, estimateRecord: overridden.record, confirmation: overridden.confirmation,
  }, exec));
  assert.equal(calls.length, 1);
  assert.equal(overriddenResult.orderId, null);

  const free = fixture({
    nature: 'FREE', amount: null,
    quoteSource: { kind: 'provider-quote', requestId: null, pricingMode: null, rawDigest: sha256(noPricingJson) },
  });
  await callAlibabaCloudCoreChargeableTool(chargeableOptions({
    arguments: free.args, estimateRecord: free.record, confirmation: free.confirmation,
  }, exec));
  assert.equal(calls.length, 2);
});

test('G3 dispatch emits costLog, captures OrderId, and burns the confirmation even on CLI failure', async () => {
  const calls = [];
  const { args, quote, record, confirmation } = fixture();
  const result = await callAlibabaCloudCoreChargeableTool(chargeableOptions({
    arguments: args, estimateRecord: record, confirmation, timeoutMs: 5_000,
  }, okExec(calls, JSON.stringify({ OrderId: '202612170009' }))));
  assert.equal(calls[0].options.timeout, 5_000);
  assert.equal(calls[0].options.maxBuffer, 512_000);
  assert.equal(result.costLog.exitCode, 0);
  assert.ok(result.costLog.stdoutBytes > 0);
  assert.ok(Number.isSafeInteger(result.costLog.durationMs));
  assert.equal(result.orderId, '202612170009');

  const noOrder = fixture();
  const noOrderResult = await callAlibabaCloudCoreChargeableTool(chargeableOptions({
    arguments: noOrder.args, estimateRecord: noOrder.record, confirmation: noOrder.confirmation,
  }, okExec(calls, JSON.stringify({ RequestId: 'exec-no-order' }))));
  assert.equal(noOrderResult.orderId, null);

  const failing = fixture();
  const failedExec = (binary, argv, options, cb) => cb(new Error('exit 1'));
  await assert.rejects(callAlibabaCloudCoreChargeableTool(chargeableOptions({
    arguments: failing.args, estimateRecord: failing.record, confirmation: failing.confirmation,
  }, failedExec)), { code: 'ALIBABA_CLOUD_CORE_CLI_REQUEST_FAILED' });
  await assert.rejects(callAlibabaCloudCoreChargeableTool(chargeableOptions({
    arguments: failing.args, estimateRecord: failing.record, confirmation: failing.confirmation,
  }, okExec(calls, '{}'))), { code: 'ALIBABA_CLOUD_CORE_CONFIRMATION_ESTIMATE_MISMATCH' });

  const aborted = fixture();
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(callAlibabaCloudCoreChargeableTool(chargeableOptions({
    arguments: aborted.args, estimateRecord: aborted.record, confirmation: aborted.confirmation, signal: controller.signal,
  }, okExec(calls, '{}'))), error => error.name === 'AbortError');

  const hostBound = fixture({ profile: 'host-profile' });
  await callAlibabaCloudCoreChargeableTool(chargeableOptions({
    arguments: hostBound.args, estimateRecord: hostBound.record, confirmation: hostBound.confirmation,
    env: { AGENTIC_GATEWAY_ALIYUN_CLI: '/opt/bin/aliyun', AGENTIC_GATEWAY_ALIYUN_PROFILE: 'host-profile' },
  }, okExec(calls, '{}')));
  const last = calls.at(-1);
  assert.equal(last.binary, '/opt/bin/aliyun');
  assert.deepEqual(last.argv, [...hostBound.quote.executionArgv]);
  assert.ok(last.argv.includes('--profile'));
});