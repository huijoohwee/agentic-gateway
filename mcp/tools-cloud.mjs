import {
  alibabaCloudCoreTools,
  alibabaCloudCoreChargeableTools,
  describeAlibabaCloudCoreTool,
  describeAlibabaCloudCoreChargeableTool,
  buildAlibabaCloudCoreCommand,
  buildAlibabaCloudCoreQuoteCommand,
  createAlibabaCloudCoreCostEstimateRecord,
  callAlibabaCloudCoreTool,
  callAlibabaCloudCoreChargeableTool,
} from '../connectors/alibaba-cloud-core.mjs';
import { TIER1_ANNOTATIONS, TIER2_READ_ANNOTATIONS, createToolAnnotations } from './schemas.mjs';

const PROFILE_SCHEMA = Object.freeze({ type: 'string', minLength: 1, maxLength: 64, pattern: '^[A-Za-z0-9_-]{1,64}$' });
const ACCOUNT_ID_SCHEMA = Object.freeze({ type: 'string', minLength: 1, maxLength: 32, pattern: '^\\d{1,32}$' });
const SHA256_SCHEMA = Object.freeze({ type: 'string', pattern: '^[0-9a-f]{64}$' });
const REVISION_SCHEMA = Object.freeze({ type: 'string', pattern: '^[0-9a-f]{40}$' });
const ISO_SCHEMA = Object.freeze({ type: 'string', minLength: 1, maxLength: 64 });
const CHARGEABLE_ANNOTATIONS = createToolAnnotations({
  readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true,
});

export function buildAlibabaCloudCoreTier1Specs({ spec, obj, dynamicBag }) {
  return [
    spec('gateway.alibaba_cloud_core.describe', 'Describe Alibaba Cloud Core CLI Tool',
      'Inspect the bounded read-only Alibaba Cloud CLI tool catalog and parameter contracts without network I/O or credential reads.',
      obj({ tool: { type: 'string', enum: [...alibabaCloudCoreTools] } }), TIER1_ANNOTATIONS, async args => args.tool
        ? describeAlibabaCloudCoreTool(args.tool)
        : { provider: 'alibaba-cloud-core', tools: alibabaCloudCoreTools, readOnly: true }),
    spec('gateway.alibaba_cloud_core.build_command', 'Build Offline Alibaba Cloud CLI Command',
      'Validate typed arguments and build the exact offline aliyun CLI argv. Credentials stay in host-owned profiles; secret-bearing arguments are refused.',
      obj({
        tool: { type: 'string', enum: [...alibabaCloudCoreTools] },
        arguments: dynamicBag,
        profile: PROFILE_SCHEMA,
        accountId: ACCOUNT_ID_SCHEMA,
      }, ['tool']), TIER1_ANNOTATIONS, async args => ({
        networkDispatched: false,
        command: buildAlibabaCloudCoreCommand(args.tool, args.arguments ?? {}, {
          ...(args.profile ? { profile: args.profile } : {}),
          ...(args.accountId ? { accountId: args.accountId } : {}),
        }),
      })),
    spec('gateway.alibaba_cloud_core.describe_chargeable', 'Describe Chargeable Alibaba Cloud CLI Tool',
      'Inspect the separately allowlisted chargeable tool catalog and its fail-closed gate contract without network I/O or credential reads.',
      obj({ tool: { type: 'string', enum: [...alibabaCloudCoreChargeableTools] } }), TIER1_ANNOTATIONS, async args => args.tool
        ? describeAlibabaCloudCoreChargeableTool(args.tool)
        : { provider: 'alibaba-cloud-core', tools: alibabaCloudCoreChargeableTools, readOnly: false, chargeable: true }),
    spec('gateway.alibaba_cloud_core.build_quote_command', 'Build Offline Alibaba Cloud Quote Command',
      'Build the exact offline --estimate-cost quote argv for an allowlisted chargeable tool, plus the execution argv and its SHA-256 digest. Quote-only: never executes, changes nothing in the account.',
      obj({
        tool: { type: 'string', enum: [...alibabaCloudCoreChargeableTools] },
        arguments: dynamicBag,
        profile: PROFILE_SCHEMA,
        accountId: ACCOUNT_ID_SCHEMA,
        estimateContext: dynamicBag,
      }, ['tool']), TIER1_ANNOTATIONS, async args => ({
        networkDispatched: false,
        quote: buildAlibabaCloudCoreQuoteCommand(args.tool, args.arguments ?? {}, {
          ...(args.profile ? { profile: args.profile } : {}),
          ...(args.accountId ? { accountId: args.accountId } : {}),
          ...(args.estimateContext ? { estimateContext: args.estimateContext } : {}),
        }),
      })),
    spec('gateway.alibaba_cloud_core.record_cost_estimate', 'Record Alibaba Cloud Cost Estimate',
      'Validate and digest-bind one CostEstimateRecord (design D2) from a provider quote or an operator-recorded NOT_QUOTABLE override. Offline only; the host persists the record and owns any credentials.',
      obj({
        schemaVersion: { type: 'string', enum: ['1'] },
        operation: obj({
          product: { type: 'string', minLength: 1, maxLength: 64 },
          api: { type: 'string', minLength: 1, maxLength: 128 },
          argvDigest: SHA256_SCHEMA,
        }, ['product', 'api', 'argvDigest']),
        region: { type: 'string', minLength: 1, maxLength: 64 },
        profileName: PROFILE_SCHEMA,
        nature: { type: 'string', enum: ['PAY_NOW', 'FUTURE', 'REFUND', 'FREE', 'NOT_QUOTABLE'] },
        amount: dynamicBag,
        assumptions: { type: 'array', maxItems: 32, items: dynamicBag },
        quoteSource: dynamicBag,
        recordedAt: ISO_SCHEMA,
        expiresAt: ISO_SCHEMA,
        connectorRevision: REVISION_SCHEMA,
      }, ['schemaVersion', 'operation', 'nature', 'quoteSource', 'recordedAt', 'expiresAt', 'connectorRevision']), TIER1_ANNOTATIONS, async args => ({
        networkDispatched: false,
        record: createAlibabaCloudCoreCostEstimateRecord(args),
      })),
  ];
}

export function buildAlibabaCloudCoreTier2Specs({ spec, obj, dynamicBag, ctx }) {
  return [
    spec('gateway.alibaba_cloud_core.call', 'Call Read-Only Alibaba Cloud CLI Tool',
      'Invoke one allowlisted read-only aliyun CLI tool on the host. Requires explicit confirmCall=true; write and chargeable operations are not allowlisted and refuse before exec.',
      obj({
        tool: { type: 'string', enum: [...alibabaCloudCoreTools] },
        arguments: dynamicBag,
        profile: PROFILE_SCHEMA,
        accountId: ACCOUNT_ID_SCHEMA,
        confirmCall: { type: 'boolean' },
      }, ['tool']), TIER2_READ_ANNOTATIONS, async (args, signal) => {
        return callAlibabaCloudCoreTool({
          tool: args.tool,
          arguments: args.arguments ?? {},
          ...(args.profile ? { profile: args.profile } : {}),
          ...(args.accountId ? { accountId: args.accountId } : {}),
          confirmCall: args.confirmCall,
          env: ctx.env,
          ...(ctx.execFileImpl ? { execFileImpl: ctx.execFileImpl } : {}),
          signal,
        });
      }),
    spec('gateway.alibaba_cloud_core.call_chargeable', 'Call Chargeable Alibaba Cloud CLI Tool (Gated)',
      'Dispatch one allowlisted chargeable aliyun CLI tool through the fail-closed G3 gate: confirmCall=true, a fresh digest-bound CostEstimateRecord for the exact argv, and an explicit unexpired confirmation. One confirmation authorizes exactly one dispatch; quotes are estimates, never billing caps.',
      obj({
        tool: { type: 'string', enum: [...alibabaCloudCoreChargeableTools] },
        arguments: dynamicBag,
        profile: PROFILE_SCHEMA,
        accountId: ACCOUNT_ID_SCHEMA,
        confirmCall: { type: 'boolean' },
        estimateRecord: dynamicBag,
        confirmation: obj({
          estimateDigest: SHA256_SCHEMA,
          confirmedAt: ISO_SCHEMA,
          expiresAt: ISO_SCHEMA,
        }, ['estimateDigest', 'confirmedAt', 'expiresAt']),
        connectorRevision: REVISION_SCHEMA,
      }, ['tool']), CHARGEABLE_ANNOTATIONS, async (args, signal) => {
        return callAlibabaCloudCoreChargeableTool({
          tool: args.tool,
          arguments: args.arguments ?? {},
          ...(args.profile ? { profile: args.profile } : {}),
          ...(args.accountId ? { accountId: args.accountId } : {}),
          confirmCall: args.confirmCall,
          estimateRecord: args.estimateRecord,
          confirmation: args.confirmation,
          connectorRevision: args.connectorRevision,
          env: ctx.env,
          ...(ctx.execFileImpl ? { execFileImpl: ctx.execFileImpl } : {}),
          signal,
        });
      }),
  ];
}