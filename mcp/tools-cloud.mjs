import {
  alibabaCloudCoreTools,
  describeAlibabaCloudCoreTool,
  buildAlibabaCloudCoreCommand,
  callAlibabaCloudCoreTool,
} from '../connectors/alibaba-cloud-core.mjs';
import { TIER1_ANNOTATIONS, TIER2_READ_ANNOTATIONS } from './schemas.mjs';

const PROFILE_SCHEMA = Object.freeze({ type: 'string', minLength: 1, maxLength: 64, pattern: '^[A-Za-z0-9_-]{1,64}$' });
const ACCOUNT_ID_SCHEMA = Object.freeze({ type: 'string', minLength: 1, maxLength: 32, pattern: '^\\d{1,32}$' });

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
  ];
}