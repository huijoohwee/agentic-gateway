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

const X_MCP_ACTIONS = Object.freeze({
  describe: [],
  build_request: ['tool', 'arguments'],
  post_intent: ['text', 'url', 'hashtags'],
});

async function inspectXMcp({ action, ...input }, refusal) {
  const extra = Object.keys(input).find(key => !X_MCP_ACTIONS[action].includes(key));
  if (extra) throw refusal('X_MCP_INVALID_ARGUMENTS', `${extra} is not used by ${action}`);
  const x = await import('../connectors/x-mcp.mjs');
  if (action === 'describe') return { networkDispatched: false, descriptor: x.xMcp, clientConfig: x.xMcpClientConfig() };
  return action === 'build_request' ? x.buildXMcpRequest(input) : x.xPostIntent(input);
}

const HOSTED_FAILURES = Object.freeze({ 401: 'HOSTED_MCP_UNAUTHORIZED', 403: 'HOSTED_MCP_FORBIDDEN', 429: 'HOSTED_MCP_RATE_LIMITED' });

/** Names the class of an upstream HTTP failure without its body. Other errors pass through. */
export function hostedMcpFailure(error) {
  if (error?.message !== 'MCP_HTTP_ERROR' || !Number.isInteger(error.status)) return error;
  const { status, retryAt } = error;
  const code = HOSTED_FAILURES[status] ?? (status >= 500 && status <= 599 ? 'HOSTED_MCP_UNAVAILABLE' : null);
  if (!code) return error;
  const when = status === 429 && Number.isSafeInteger(retryAt) && retryAt > 0 && retryAt < 8.64e12
    ? `; try again after ${new Date(retryAt * 1000).toISOString()}` : '';
  return Object.assign(new Error(`Hosted MCP answered ${status}${when}`), { code });
}

export function buildWhatsAppTikTokTier1Specs({ spec, obj, str, dynamicBag, refusal }) {
  return [
    spec('gateway.x_mcp.inspect', 'Inspect X MCP Reads and Prepare X Posts',
      'Offline only: describe the bounded read-only X MCP contract, preview one read with its estimated X price, or build a post link that a person reviews and posts.',
      obj({
        action: { type: 'string', enum: Object.keys(X_MCP_ACTIONS), description: 'describe, build_request or post_intent.' },
        tool: str(64, { description: 'X read tool for build_request, from describe.' }),
        arguments: { ...dynamicBag, description: 'Arguments of that X tool, for build_request.' },
        text: str(560, { description: 'Post text for post_intent, up to 280 characters.' }),
        url: str(2048, { description: 'Optional https link for post_intent.' }),
        hashtags: { type: 'array', maxItems: 4, items: str(100), description: 'Optional hashtags for post_intent.' },
      }, ['action']), TIER1_ANNOTATIONS, args => inspectXMcp(args, refusal)),
    spec('gateway.whatsapp_business_tools.setup', 'Describe WhatsApp Business Setup',
      'Offline only: describe how to set up a WhatsApp Business account with Meta\'s WhatsApp Business Tools MCP in a supported client, and what a Gateway host then needs.',
      obj({ origin: str(255, { description: 'Optional https origin of the Gateway host, used for the webhook address.' }) }),
      TIER1_ANNOTATIONS, async args => {
        const setup = await import('../connectors/whatsapp-business-tools-mcp.mjs');
        return { ...setup.whatsappSetupHandoff(args), descriptor: setup.whatsappBusinessToolsMcp };
      }),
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
        const { isDedicatedMcpHost } = await import('../connectors/hosted-mcp.mjs');
        if (isDedicatedMcpHost(args.serverUrl)) throw refusal('MCP_DEDICATED_PROVIDER_REQUIRED', 'This provider has its own reviewed contract');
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

/** Stop waiting at the caller's limit. The channel still finishes the turn. */
function untilAborted(work, signal) {
  if (!signal) return work;
  return new Promise((resolve, reject) => {
    const stop = () => reject(signal.reason);
    signal.addEventListener('abort', stop, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
}

export function buildWhatsAppTikTokTier2Specs({ spec, obj, dynamicBag, ctx, refusal }) {
  return [
    spec('gateway.whatsapp_cloud.read', 'Read WhatsApp Cloud API Account Data',
      'Read phone numbers or message templates for the host-bound account through the WhatsApp Cloud API (Meta Graph API). Never sends a message.',
      obj({
        tool: { type: 'string', enum: [...whatsappCloudReadOnlyTools], description: 'Account data to read.' },
        arguments: { ...dynamicBag, description: 'Optional limit and after cursor; templates/list also accepts status, category and name.' },
      }, ['tool']), TIER2_READ_ANNOTATIONS, async (args, signal) => callBoundWhatsAppTool(args, ctx, refusal, signal)),
    spec('gateway.whatsapp_cloud.send', 'Send WhatsApp Message',
      'Answer one handed-off WhatsApp turn through the host message channel, inside the 24-hour window and the monthly cap. A sent message cannot be recalled. Requires confirmSend=true.',
      obj({
        turnId: { type: 'string', pattern: '^turn_[0-9a-f]{32}$', description: 'Turn to answer. The host receives it with the waiting message in onHeld.' },
        draft: { ...dynamicBag, description: 'Reply, for example { kind: "text", text: "Yes, we are open." }. Other kinds: buttons (text, buttons: [{ id, title }]), list (text, button, rows: [{ id, title, description }]) and location-request (text).' },
        confirmSend: { type: 'boolean', description: 'Must be true to send.' },
      }, ['turnId', 'draft']), TIER2_SEND_ANNOTATIONS, async (args, signal) => {
        if (args.confirmSend !== true) {
          throw refusal('WHATSAPP_SEND_CONFIRMATION_REQUIRED', 'Set confirmSend=true before invoking a WhatsApp send tool');
        }
        if (typeof ctx.messageChannel?.answer !== 'function') {
          throw refusal('WHATSAPP_CHANNEL_REQUIRED', 'Give the Gateway host a messageChannel before sending a WhatsApp reply');
        }
        const { state, reason, detail } = await untilAborted(ctx.messageChannel.answer(args.turnId, args.draft), signal);
        return { state, reason, detail };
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
