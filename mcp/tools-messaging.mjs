import {
  buildWhatsAppCloudRequest,
  callWhatsAppCloudTool,
  describeWhatsAppCloudTool,
  WHATSAPP_CLOUD_HOST_ENV,
  whatsappCloudReadOnlyTools,
  whatsappCloudTools,
  whatsappCloudWriteTools,
} from '../connectors/whatsapp-cloud.mjs';
import {
  tiktokAdsTools,
  describeTiktokAdsTool,
  buildTiktokAdsRequest,
  callTiktokAdsReadonly,
} from '../connectors/tiktok-ads.mjs';
import { TIER1_ANNOTATIONS, TIER2_READ_ANNOTATIONS, createToolAnnotations } from './schemas.mjs';

// A send cannot be undone, so hosts must be told to ask first.
const TIER2_SEND_ANNOTATIONS = createToolAnnotations({
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: false,
  openWorldHint: true,
});

export function buildWhatsAppTikTokTier1Specs({ spec, obj, str, dynamicBag, refusal }) {
  return [
    spec('gateway.whatsapp_cloud.describe', 'Describe WhatsApp Cloud API Tool',
      'Inspect the bounded WhatsApp Cloud API tool catalog, scope, and read/write contract without network I/O.',
      obj({ tool: { type: 'string', enum: [...whatsappCloudTools] } }), TIER1_ANNOTATIONS, async args => args.tool
        ? describeWhatsAppCloudTool(args.tool)
        : { provider: 'whatsapp-cloud', tools: whatsappCloudTools, writeTools: whatsappCloudWriteTools }),
    spec('gateway.whatsapp_cloud.build_request', 'Build Offline WhatsApp Cloud API Request',
      'Validate arguments and build an offline WhatsApp Cloud API request with symbolic host-bound credential headers.',
      obj({
        tool: { type: 'string', enum: [...whatsappCloudTools] },
        arguments: dynamicBag,
        phoneNumberId: str(32, { pattern: '^\\d{1,32}$' }),
        businessAccountId: str(32, { pattern: '^\\d{1,32}$' }),
      }, ['tool']), TIER1_ANNOTATIONS, async args => ({
        networkDispatched: false,
        request: buildWhatsAppCloudRequest(args.tool, args.arguments ?? {}, {
          ...(args.phoneNumberId ? { phoneNumberId: args.phoneNumberId } : {}),
          ...(args.businessAccountId ? { businessAccountId: args.businessAccountId } : {}),
        }),
      })),
    spec('gateway.tiktok_ads.describe_tool', 'Describe TikTok for Business Read-Only Tool',
      'Inspect the offline TikTok Marketing API read-only tool catalog, routes, and annotations without network I/O.',
      obj({ tool: { type: 'string', enum: [...tiktokAdsTools] } }), TIER1_ANNOTATIONS, async args => args.tool
        ? { provider: 'tiktok-ads', tool: describeTiktokAdsTool(args.tool) }
        : { provider: 'tiktok-ads', tools: tiktokAdsTools.map(describeTiktokAdsTool) }),
    spec('gateway.tiktok_ads.build_request', 'Build Offline TikTok Ads Read Request',
      'Validate arguments, inject host-pinned advertiser_id, and build an offline TikTok Marketing API GET request with symbolic bearer credential headers.',
      obj({ tool: { type: 'string', enum: [...tiktokAdsTools] }, arguments: dynamicBag }, ['tool']),
      TIER1_ANNOTATIONS, async args => ({
        networkDispatched: false, request: buildTiktokAdsRequest(args.tool, args.arguments ?? {}) })),
    spec('gateway.self_hosted_mcp.build_request', 'Build Offline Self-Hosted MCP Request',
      'Validate an arbitrary HTTPS MCP server URL and tool name, then build an offline tools/call JSON-RPC request with symbolic bearer credential headers. The live path is gateway.hosted_mcp.call_readonly (self-hosted-mcp provider) under a host $0 reservation.',
      obj({
        serverUrl: str(2048),
        tool: str(128, { pattern: '^[a-zA-Z][a-zA-Z0-9_./-]*$' }),
        arguments: dynamicBag,
      }, ['serverUrl', 'tool']), TIER1_ANNOTATIONS, async args => {
        if (!/^https:\/\//.test(args.serverUrl)) throw refusal('MCP_ENDPOINT_REQUIRED', 'Self-hosted MCP server URL must be an https:// URL');
        return { networkDispatched: false, request: { method: 'POST', url: args.serverUrl,
          headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream',
            'MCP-Protocol-Version': '2026-07-28', 'Mcp-Method': 'tools/call', Authorization: 'Bearer <host-reserved-token>' },
          body: { jsonrpc: '2.0', method: 'tools/call', params: { name: args.tool, arguments: args.arguments ?? {} } } } };
      }),
  ];
}

async function callBoundWhatsAppTool(args, ctx, refusal, signal) {
  const accessToken = ctx.env?.[WHATSAPP_CLOUD_HOST_ENV.accessToken];
  if (typeof accessToken !== 'string' || !accessToken.trim()) {
    throw refusal('WHATSAPP_ACCESS_TOKEN_REQUIRED', `Configure ${WHATSAPP_CLOUD_HOST_ENV.accessToken} in the server environment`);
  }
  const phoneNumberId = ctx.env?.[WHATSAPP_CLOUD_HOST_ENV.phoneNumberId];
  const businessAccountId = ctx.env?.[WHATSAPP_CLOUD_HOST_ENV.businessAccountId];
  return callWhatsAppCloudTool({
    tool: args.tool,
    arguments: args.arguments ?? {},
    accessToken,
    ...(typeof phoneNumberId === 'string' && phoneNumberId.trim() ? { phoneNumberId } : {}),
    ...(typeof businessAccountId === 'string' && businessAccountId.trim() ? { businessAccountId } : {}),
    fetchImpl: ctx.fetchImpl,
    signal,
  });
}

export function buildWhatsAppTikTokTier2Specs({ spec, obj, dynamicBag, ctx, refusal }) {
  return [
    spec('gateway.whatsapp_cloud.read', 'Read WhatsApp Cloud API Account Data',
      'Read phone numbers or message templates for the host-bound account through the WhatsApp Cloud API (Meta Graph API). Never sends a message.',
      obj({
        tool: { type: 'string', enum: [...whatsappCloudReadOnlyTools], description: 'Account data to read.' },
        arguments: { ...dynamicBag, description: 'Optional limit and after cursor; templates/list also accepts status and category.' },
      }, ['tool']), TIER2_READ_ANNOTATIONS, async (args, signal) => callBoundWhatsAppTool(args, ctx, refusal, signal)),
    spec('gateway.whatsapp_cloud.send', 'Send WhatsApp Message',
      'Send one message from the host-bound phone number through the WhatsApp Cloud API (Meta Graph API). A sent message cannot be recalled by this tool. Requires confirmSend=true.',
      obj({
        tool: { type: 'string', enum: [...whatsappCloudWriteTools], description: 'Kind of message to send.' },
        arguments: { ...dynamicBag, description: 'Recipient and content; gateway.whatsapp_cloud.build_request validates the same fields offline.' },
        confirmSend: { type: 'boolean', description: 'Must be true to send.' },
      }, ['tool', 'arguments']), TIER2_SEND_ANNOTATIONS, async (args, signal) => {
        if (args.confirmSend !== true) {
          throw refusal('WHATSAPP_SEND_CONFIRMATION_REQUIRED', 'Set confirmSend=true before invoking a WhatsApp send tool');
        }
        return callBoundWhatsAppTool(args, ctx, refusal, signal);
      }),
    spec('gateway.tiktok_ads.call_readonly', 'Call Read-Only TikTok for Business Tool ($0 Reserved)',
      'Invoke an allowlisted read-only TikTok Marketing API tool (campaign/adgroup/ad/audience/report get) under a host $0 reservation; advertiser_id is host-pinned and mutating tools are hard-blocked.',
      obj({
        tool: { type: 'string', enum: [...tiktokAdsTools] },
        arguments: dynamicBag,
      }, ['tool']), TIER2_READ_ANNOTATIONS, async (args, signal) => {
        const appId = ctx.env?.TIKTOK_ADS_APP_ID;
        const appSecret = ctx.env?.TIKTOK_ADS_APP_SECRET;
        if (typeof appId !== 'string' || !appId.trim() || typeof appSecret !== 'string' || !appSecret.trim()) {
          throw refusal('TIKTOK_ADS_CREDENTIALS_REQUIRED', 'Configure TIKTOK_ADS_APP_ID and TIKTOK_ADS_APP_SECRET in the server environment');
        }
        const advertiserId = ctx.env?.TIKTOK_ADS_ADVERTISER_ID ?? '';
        return callTiktokAdsReadonly({
          tool: args.tool,
          arguments: args.arguments ?? {},
          advertiserId,
          appId,
          appSecret,
          fetchImpl: ctx.fetchImpl,
          signal,
        });
      }),
  ];
}
