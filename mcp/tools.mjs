// Tier 1 (offline read-only) and Tier 2 (opt-in env-bound $0) MCP tool registry with profile subsetting.
import { discoverProviderProfiles, createHostedMcpGateway } from '../provider-profiles.mjs';
import { openPresetCatalog, sha256Text } from '../presets.mjs';
import { openReferenceIndex } from '../references.mjs';
import { recordFormats, serializeRecordView } from '../transfer/record-export.mjs';
import { publicRoutes, namingDictionaries, httpFieldInventory } from '../connectors/moomoo-coverage.mjs';
import {
  marketRestRoutes, buildMoomooMarketRequest, projectMoomooMarketResponse,
  describeMoomooArk, describeMoomooIpo, describeMoomooRanking, describeMoomooResearch,
  describeMoomooCapitalFlow, describeMoomooAnalystConsensus, describeMoomooCorporateActions,
  describeMoomooCalendar, describeMoomooValuation, describeMoomooFinancials,
  describeMoomooIndicators, describeMoomooRtData, describeMoomooMarketSnapshot,
  describeMoomooCompany, describeMoomooOwnerPlate, describeMoomooHistory,
} from '../connectors/moomoo-market-rest.mjs';
import { replayMoomooPush, replayMoomooSnapshot } from '../connectors/moomoo.mjs';
import { buildHitpayPaymentRequest, readHitpayWebhook, verifyHitpaySignature } from '../connectors/hitpay.mjs';
import { buildStripePaymentLink } from '../connectors/stripe-payment-link.mjs';
import {
  googleMapsMcp, googleMapsMcpSkus, googleMapsMcpTools, describeGoogleMapsMcpTool, buildGoogleMapsMcpRequest,
} from '../connectors/google-maps-mcp.mjs';
import {
  buildWhatsAppCloudRequest,
  callWhatsAppCloudTool,
  describeWhatsAppCloudTool,
  WHATSAPP_CLOUD_HOST_ENV,
  whatsappCloudTools,
  whatsappCloudWriteTools,
} from '../connectors/whatsapp-cloud.mjs';
import {
  tiktokAdsTools, describeTiktokAdsTool, buildTiktokAdsRequest, callTiktokAdsReadonly,
} from '../connectors/tiktok-ads.mjs';
import { transcribeAudio, synthesizeSpeech } from '../connectors/openai-audio.mjs';
import catalogIndexJson from '../catalog/index.json' with { type: 'json' };
import catalogPinJson from '../catalog/pin.json' with { type: 'json' };
import refIndexJson from '../references/index.json' with { type: 'json' };
import refPinJson from '../references/pin.json' with { type: 'json' };
import moomooCatalogJson from '../connectors/moomoo-catalog.json' with { type: 'json' };
import moomooFieldsJson from '../connectors/moomoo-fields.json' with { type: 'json' };
import {
  GATEWAY_TOOL_PROFILES,
  recommendGatewayTools,
  toolMatchesProfile,
  validateGatewayProfile,
} from './profiles.mjs';
import { buildOpenDataTier1Specs, buildOpenDataTier2Specs } from './tools-open-data.mjs';
import {
  MAX_WIRE_BYTES, STRUCTURED_OUTPUT_SCHEMA, TIER1_ANNOTATIONS, TIER2_READ_ANNOTATIONS, createToolAnnotations,
  deepFreeze, formatToolError, formatToolResult, invalidParams, isPlainObject,
  normalizeMcpToolName, utf8Bytes, validateJsonSchema,
} from './schemas.mjs';

const PRESET_POLICY = 'Dev-only until explicit operator approval';
const HOSTED_ALLOWLIST = Object.freeze({
  cloudflare: Object.freeze(['whoami', 'docs', 'search']),
  'byteplus-supabase': Object.freeze(['list_tables', 'list_extensions', 'list_migrations']),
  'tiktok-ads': Object.freeze(tiktokAdsTools),
});
const TIER2_WRITE_ANNOTATIONS = createToolAnnotations({
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: true,
});
const AUDIO_FORMATS = Object.freeze(['wav', 'mp3', 'mp4', 'mpeg', 'mpga', 'm4a', 'ogg', 'flac', 'webm']);
const MAX_AUDIO_BYTES = 180_000;
const ROUTE_IDENT = '^[a-z][a-z0-9_]*$';

const obj = (properties, required = []) => ({
  type: 'object', properties, ...(required.length ? { required } : {}), additionalProperties: false,
});
const str = (maxLength, extra = {}) => ({ type: 'string', minLength: 1, maxLength, ...extra });
const int = (minimum, maximum) => ({ type: 'integer', minimum, maximum });
const dynamicBag = { type: 'object', maxProperties: 32 };
const refusal = (code, message = code) => Object.assign(new Error(message), { code });
const spec = (name, title, description, inputSchema, annotations, handler) =>
  ({ name, title, description, inputSchema, annotations, handler });

function decodeBase64(text) {
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(text)) {
    throw refusal('INVALID_BASE64', 'Audio payload must be valid standard base64');
  }
  return Uint8Array.from(atob(text), ch => ch.charCodeAt(0));
}

function encodeBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function describeMarketTool(tool) {
  if (!Object.hasOwn(marketRestRoutes, tool)) throw refusal('UNSUPPORTED', `Unknown market route: ${tool}`);
  if (tool === 'quote_owner_plate') return describeMoomooOwnerPlate();
  if (tool === 'quote_history_kline') return describeMoomooHistory();
  if (tool === 'quote_rt_data') return describeMoomooRtData();
  if (tool === 'quote_market_snapshot') return describeMoomooMarketSnapshot();
  for (const fn of [
    describeMoomooArk, describeMoomooIpo, describeMoomooRanking, describeMoomooResearch,
    describeMoomooCapitalFlow, describeMoomooAnalystConsensus, describeMoomooCorporateActions,
    describeMoomooCalendar, describeMoomooValuation, describeMoomooFinancials,
    describeMoomooIndicators, describeMoomooCompany,
  ]) {
    try { return fn(tool); } catch { /* try next family */ }
  }
  return { tool, route: marketRestRoutes[tool] };
}

function boundSlice(collection, offset, limit, wrap) {
  const totalCount = collection.length, sliced = collection.slice(offset, offset + limit);
  let end = sliced.length, candidate = wrap(sliced, totalCount, offset);
  while (end > 0 && utf8Bytes(JSON.stringify(candidate)) > MAX_WIRE_BYTES - 4096) {
    if (end === 1) throw refusal('WIRE_PAYLOAD_TOO_LARGE', 'Single projected item exceeds 256 KiB wire cap');
    end = Math.max(1, Math.floor(end / 2));
    candidate = wrap(sliced.slice(0, end), totalCount, offset);
  }
  return candidate;
}

function verifiedLoopbackAudioUrl(env) {
  if (env?.AGENTIC_GATEWAY_AUDIO_ZERO_COST !== '1') {
    throw refusal('AUDIO_ZERO_COST_PROOF_REQUIRED', 'Set AGENTIC_GATEWAY_AUDIO_ZERO_COST=1 after verifying a local $0 FOSS model');
  }
  const raw = env?.AGENTIC_GATEWAY_AUDIO_BASE_URL;
  if (typeof raw !== 'string' || !raw.trim()) throw refusal('AUDIO_BASE_URL_REQUIRED', 'Set AGENTIC_GATEWAY_AUDIO_BASE_URL');
  let parsed;
  try { parsed = new URL(raw); } catch { throw refusal('INVALID_AUDIO_BASE_URL', 'Invalid AGENTIC_GATEWAY_AUDIO_BASE_URL'); }
  if (!['http:', 'https:'].includes(parsed.protocol) || !['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname) ||
      !parsed.port || parsed.username || parsed.password || parsed.search || parsed.hash || !/^\/v1\/?$/.test(parsed.pathname)) {
    throw refusal('INVALID_AUDIO_BASE_URL', 'AGENTIC_GATEWAY_AUDIO_BASE_URL must bind loopback host and explicit port with /v1');
  }
  return parsed.href;
}

function buildTier1Specs(ctx) {
  return [
    spec('gateway.profiles.discover', 'Discover Local Capability Profiles',
      'Inspect pinned local capability manifests, losses, and route availability against host facts.',
      obj({ hostFacts: { type: 'array', maxItems: 64, uniqueItems: true, items: str(128) }, route: str(64) }),
      TIER1_ANNOTATIONS, async args => {
        const profiles = discoverProviderProfiles(args.hostFacts ?? [], args.route ? { route: args.route } : undefined)
          .map(entry => ({ ...entry, mcpToolName: normalizeMcpToolName(entry.manifest.id) }));
        return { count: profiles.length, profiles };
      }),
    spec('gateway.profiles.list', 'List Server MCP Tool Profiles',
      'List focused Gateway MCP tool profiles (all, core, open-data, environment, economy, commerce, mobility, spatial, presets) and counts.',
      obj({}), TIER1_ANNOTATIONS, async () => {
        const allNames = ctx.getAllToolNames();
        const profiles = GATEWAY_TOOL_PROFILES.map(p => ({
          ...p,
          active: p.id === ctx.profile,
          toolCount: allNames.filter(name => toolMatchesProfile(name, p.id)).length,
        }));
        return {
          authority: false,
          activeProfile: ctx.profile,
          enableOpenData: ctx.enableOpenData,
          enableTier2: ctx.enableTier2,
          count: profiles.length,
          profiles,
        };
      }),
    spec('gateway.tools.recommend', 'Recommend Gateway MCP Tools Deterministically',
      'Deterministically rank Gateway MCP tools and domain profiles for a research or integration question (zero LLM, zero network).',
      obj({ query: str(512), maxResults: int(1, 16) }, ['query']), TIER1_ANNOTATIONS, async args =>
        recommendGatewayTools(args.query, {
          availableTools: ctx.getProfileToolNames(),
          maxResults: args.maxResults ?? 6,
        })),
    spec('gateway.references.list', 'List Pinned Workspace References',
      'List SHA-256-pinned guidelines, schemas, route dictionaries, command catalogs, and skills.',
      obj({
        kind: { type: 'string', enum: ['guideline', 'schema', 'route-dictionary', 'command-catalog', 'skill'] },
        owner: str(128), query: str(128),
      }), TIER1_ANNOTATIONS, async (args, signal) => {
        const entries = await ctx.getReferences(signal), q = args.query?.toLowerCase() ?? '';
        const filtered = entries.filter(item =>
          (!args.kind || item.kind === args.kind) && (!args.owner || item.owner === args.owner) &&
          (!q || item.id.toLowerCase().includes(q) || item.path.toLowerCase().includes(q) ||
            item.aliases.some(a => a.toLowerCase().includes(q))));
        return { count: filtered.length, authority: false, entries: filtered };
      }),
    spec('gateway.references.get', 'Inspect or Verify a Pinned Reference',
      'Lookup a pinned reference by ID or alias, verify optional text against its SHA-256, or read body when --owners is configured.',
      obj({ id: str(128), includeBody: { type: 'boolean' }, verifyText: { type: 'string', maxLength: 200_000 } }, ['id']),
      TIER1_ANNOTATIONS, async (args, signal) => {
        const entries = await ctx.getReferences(signal);
        const entry = entries.find(item => item.id === args.id || item.aliases.includes(args.id));
        if (!entry) throw refusal('unknown_reference', `Unknown reference: ${args.id}`);
        const out = { metadata: entry, authority: false, bodyIncluded: false };
        if (typeof args.verifyText === 'string') {
          const digest = await sha256Text(args.verifyText);
          out.verified = digest === entry.digest;
          out.computedDigest = digest;
          if (!out.verified) throw refusal('body_digest_mismatch', 'Supplied text does not match pinned SHA-256');
        }
        if (args.includeBody === true) {
          if (!ctx.resourceStore?.ownersDir) {
            throw refusal('OWNERS_DIR_REQUIRED', 'Server must be started with --owners=<dir> to read reference bodies');
          }
          const item = (await ctx.resourceStore.resolveEntryBody(entry.id, signal)).contents[0];
          Object.assign(out, { bodyIncluded: true, mimeType: item.mimeType },
            item.text !== undefined ? { encoding: 'utf8', content: item.text } : { encoding: 'base64', content: item.blob });
        }
        return out;
      }),
    spec('gateway.presets.list', 'List Prompt Presets',
      'List prompt preset metadata when operator dev-preset policy gate is enabled.',
      obj({ query: str(128) }), TIER1_ANNOTATIONS, async (args, signal) => {
        const base = await ctx.listPresets(signal);
        if (!base.allowDevPresets || !args.query) return base;
        const q = args.query.toLowerCase();
        const presets = base.presets.filter(p =>
          p.id.toLowerCase().includes(q) || (p.label ?? '').toLowerCase().includes(q) ||
          (p.description ?? '').toLowerCase().includes(q) || p.slash_command.toLowerCase().includes(q));
        return { ...base, count: presets.length, presets };
      }),
    spec('gateway.transfer.serialize_records', 'Serialize Tabular Records',
      'Deterministically serialize rows and columns as formula-safe CSV, JSON, or Markdown.',
      obj({
        name: str(128), format: { type: 'string', enum: ['csv', 'json', 'markdown'] },
        orientation: { type: 'string', enum: ['rows', 'columns'] },
        columns: { type: 'array', minItems: 1, maxItems: 128, items: obj({ name: { type: 'string', maxLength: 256 } }, ['name']) },
        rows: {
          type: 'array', minItems: 0, maxItems: 2000,
          items: obj({ cells: { type: 'array', minItems: 1, maxItems: 128, items: { type: ['string', 'number', 'boolean', 'null'] } } }, ['cells']),
        },
      }, ['name', 'format', 'columns', 'rows']), TIER1_ANNOTATIONS, async args => {
        const text = serializeRecordView(args, args.format), meta = recordFormats[args.format];
        return { format: args.format, mimeType: meta.mime, extension: meta.extension, text };
      }),
    spec('gateway.moomoo.coverage', 'Inspect Moomoo Documentation Coverage',
      'Query offline Moomoo REST/MCP/Push documentation routes, dictionaries, and field records (authority: false).',
      obj({
        view: { type: 'string', enum: ['summary', 'routes', 'dictionaries', 'fields'] },
        transport: { type: 'string', enum: ['REST', 'MCP', 'Push'] },
        tool: str(128, { pattern: ROUTE_IDENT }), query: str(128), offset: int(0, 50_000), limit: int(1, 200),
      }), TIER1_ANNOTATIONS, async args => {
        const view = args.view ?? 'summary', offset = args.offset ?? 0, limit = args.limit ?? 100;
        const q = args.query?.toLowerCase() ?? '', routes = publicRoutes(moomooCatalogJson);
        const dicts = namingDictionaries(moomooCatalogJson);
        if (view === 'summary') {
          return { authority: false, directoryObserved: moomooCatalogJson.directory_observed,
            sourceCount: moomooCatalogJson.sources.length, toolCount: moomooCatalogJson.tools.length,
            routeCount: routes.length, dictionaries: dicts };
        }
        if (view === 'dictionaries') return { authority: false, count: dicts.length, dictionaries: dicts };
        if (view === 'routes') {
          const matched = routes.filter(r => (!args.transport || r.transport === args.transport) && (!q || r.label.toLowerCase().includes(q)));
          return boundSlice(matched, offset, limit, (items, totalCount, start) => ({
            authority: false, totalCount, offset: start, returnedCount: items.length, hasMore: start + items.length < totalCount, routes: items }));
        }
        const fields = httpFieldInventory(moomooFieldsJson, moomooCatalogJson).filter(row =>
          (!args.tool || row.tool === args.tool) && (!q || row.label.toLowerCase().includes(q) || row.tool.toLowerCase().includes(q)));
        return boundSlice(fields, offset, limit, (items, totalCount, start) => ({
          authority: false, totalCount, offset: start, returnedCount: items.length, hasMore: start + items.length < totalCount, fields: items }));
      }),
    spec('gateway.moomoo.describe_market_route', 'Describe Moomoo Market Read Route',
      'Inspect documented Moomoo read-only market route shapes and input constraints without network I/O.',
      obj({ tool: str(128, { pattern: ROUTE_IDENT }) }), TIER1_ANNOTATIONS, async args => args.tool
        ? { authority: false, ...describeMarketTool(args.tool) }
        : { authority: false, count: Object.keys(marketRestRoutes).length, routes: marketRestRoutes }),
    spec('gateway.moomoo.build_market_request', 'Build Offline Moomoo Market Request',
      'Validate selectors and build a read-only Moomoo market HTTP request specification without sending it.',
      obj({ tool: str(128, { pattern: ROUTE_IDENT }), inputs: dynamicBag }, ['tool', 'inputs']),
      TIER1_ANNOTATIONS, async args => ({
        authority: false, networkDispatched: false, tool: args.tool, request: buildMoomooMarketRequest(args.tool, args.inputs) })),
    spec('gateway.moomoo.project_market_wire', 'Project Saved Moomoo Market Wire JSON',
      'Validate and project saved Moomoo market response wire text with <=256 KiB pagination.',
      obj({ tool: str(128, { pattern: ROUTE_IDENT }), inputs: dynamicBag, wire: str(240_000), offset: int(0, 50_000), limit: int(1, 500) },
        ['tool', 'inputs', 'wire']), TIER1_ANNOTATIONS, async args => {
        const projected = projectMoomooMarketResponse(args.tool, args.inputs, args.wire);
        const offset = args.offset ?? 0, limit = args.limit ?? 200;
        const listKey = ['rows', 'points', 'items', 'list'].find(k => Array.isArray(projected?.[k]));
        if (!listKey) return { tool: args.tool, offset: 0, totalCount: 1, returnedCount: 1, hasMore: false, result: projected };
        return boundSlice(projected[listKey], offset, limit, (slice, totalCount, start) => ({
          tool: args.tool, totalCount, offset: start, returnedCount: slice.length, hasMore: start + slice.length < totalCount,
          nextOffset: start + slice.length < totalCount ? start + slice.length : null, result: { ...projected, [listKey]: slice } }));
      }),
    spec('gateway.moomoo.replay_frame', 'Replay Local Moomoo Quote or Snapshot Frame',
      'Project a saved Moomoo OpenD snapshot or quote push frame locally as replay evidence.',
      obj({ kind: { type: 'string', enum: ['snapshot', 'push'] }, target: str(64), frame: dynamicBag }, ['kind', 'target', 'frame']),
      TIER1_ANNOTATIONS, async args => ({
        kind: args.kind, evidence: 'replay',
        projection: args.kind === 'snapshot' ? replayMoomooSnapshot(args.target, args.frame) : replayMoomooPush(args.target, args.frame) })),
    spec('gateway.hitpay.build_sandbox_request', 'Build Offline HitPay Sandbox Payment Request',
      'Construct an offline HitPay sandbox payment-request specification with symbolic env headers (never live, never sent).',
      obj({
        amount: str(16, { pattern: '^(?:0|[1-9]\\d{0,8})(?:\\.\\d{1,2})?$' }), currency: str(3, { pattern: '^[A-Z]{3}$' }),
        payment_methods: { type: 'array', minItems: 1, maxItems: 6, uniqueItems: true, items: str(32) },
        purpose: str(255), reference_number: str(255), generate_qr: { type: 'boolean' },
        expires_after: str(32), encoding: { type: 'string', enum: ['json', 'form'] },
      }, ['amount', 'currency']), TIER1_ANNOTATIONS, async args => ({
        networkDispatched: false, spec: buildHitpayPaymentRequest({ ...args, credential: 'api-key', env: 'sandbox' }) })),
    spec('gateway.hitpay.verify_webhook', 'Verify HitPay Webhook Signature Using Server Env Salt',
      'Verify HitPay-Signature over raw body using server-side HITPAY_WEBHOOK_SALT / HITPAY_SALT (zero secrets in arguments).',
      obj({ rawBody: { type: 'string', minLength: 2, maxLength: 200_000 }, signature: str(64, { pattern: '^[a-fA-F0-9]{64}$' }),
        eventType: str(32), eventObject: str(32) }, ['rawBody', 'signature']), TIER1_ANNOTATIONS, async args => {
        const salt = ctx.env?.HITPAY_WEBHOOK_SALT || ctx.env?.HITPAY_SALT;
        if (typeof salt !== 'string' || salt.length < 8) {
          throw refusal('HITPAY_WEBHOOK_SALT_REQUIRED', 'Configure HITPAY_WEBHOOK_SALT or HITPAY_SALT in the server environment');
        }
        const body = new TextEncoder().encode(args.rawBody);
        if (!args.eventType && !args.eventObject) return verifyHitpaySignature({ body, signature: args.signature, endpointSalt: salt });
        return readHitpayWebhook({ body, signature: args.signature, endpointSalt: salt, headers: {
          ...(args.eventType ? { 'hitpay-event-type': args.eventType } : {}),
          ...(args.eventObject ? { 'hitpay-event-object': args.eventObject } : {}) } });
      }),
    spec('gateway.stripe.build_test_payment_link', 'Build Offline Stripe Test Payment Link',
      'Construct an offline Stripe test-mode Payment Link specification with symbolic STRIPE_SECRET_KEY header.',
      obj({
        lineItems: { type: 'array', minItems: 1, maxItems: 20, items: obj({
          price: str(80), quantity: int(1, 999_999),
          priceData: obj({ name: str(250), description: str(500), currency: str(3, { pattern: '^[a-z]{3}$' }),
            unitAmount: int(0, 99_999_999), recurring: obj({ interval: { type: 'string', enum: ['day', 'week', 'month', 'year'] } }, ['interval']),
          }, ['name', 'currency', 'unitAmount']),
        }, ['quantity']) },
        customerChoosesAmount: { type: 'boolean' }, allowPromotionCodes: { type: 'boolean' },
        completedSessionLimit: int(1, 999_999), submitType: { type: 'string', enum: ['auto', 'book', 'donate', 'pay', 'subscribe'] },
      }, ['lineItems']), TIER1_ANNOTATIONS, async args => ({
        networkDispatched: false, spec: buildStripePaymentLink({ ...args, mode: 'test' }) })),
    spec('gateway.github_mcp.describe', 'Build Read-Only GitHub MCP Client Descriptor',
      'Generate a read-only, $0 FOSS GitHub MCP client configuration using symbolic env placeholders (Copilot toolsets blocked).',
      obj({ serverName: str(64, { pattern: '^[A-Za-z0-9_-]{1,64}$' }),
        toolsets: { type: 'array', minItems: 1, maxItems: 24, uniqueItems: true, items: str(64) },
        lockdownMode: { type: 'boolean' }, contentWindowSize: int(1, 100_000) }), TIER1_ANNOTATIONS, async args => {
        const mod = await import('../connectors/github-mcp.mjs');
        return { descriptor: mod.githubMcp, clientConfig: mod.githubMcpClientConfig({ ...args, readOnly: true, allowCopilotToolsets: false }) };
      }),
    spec('gateway.google_maps_mcp.describe', 'Describe Google Maps MCP Tools and SKUs',
      'Inspect offline Google Maps MCP tool contracts, SKU tiers, and attribution rules.',
      obj({ tool: { type: 'string', enum: [...googleMapsMcpTools] } }), TIER1_ANNOTATIONS, async args => args.tool
        ? { provider: googleMapsMcp, tool: describeGoogleMapsMcpTool(args.tool), skus: googleMapsMcpSkus }
        : { provider: googleMapsMcp, tools: googleMapsMcpTools, skus: googleMapsMcpSkus }),
    spec('gateway.google_maps_mcp.build_request', 'Build Non-Pro Google Maps MCP Wire Request',
      'Validate and build an offline Google Maps MCP JSON-RPC request with symbolic credential headers and Pro SKU blocked.',
      obj({ tool: { type: 'string', enum: [...googleMapsMcpTools] }, arguments: dynamicBag,
        credential: { type: 'string', enum: ['api-key', 'oauth-bearer'] } }, ['tool']), TIER1_ANNOTATIONS, async args => ({
        networkDispatched: false, request: buildGoogleMapsMcpRequest({
          tool: args.tool, arguments: args.arguments ?? {}, credential: args.credential ?? 'api-key', allowProSku: false }) })),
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
    spec('gateway.commerce.protocol.inspect', 'Inspect a Commerce Protocol Contract',
      'Inspect bounded UCP profile JSON or an explicitly configured ACP endpoint offline; no discovery request is sent.',
      obj({ protocol: { type: 'string', enum: ['ucp', 'acp'] }, profileJson: str(128_000), merchantServiceUrl: str(2048), apiVersion: str(32) }, ['protocol']),
      TIER1_ANNOTATIONS, async args => {
        if (args.protocol === 'ucp') {
          const adapter = await import('../connectors/ucp-commerce.mjs');
          return adapter.inspectUcpProfile(args.profileJson);
        }
        const adapter = await import('../connectors/acp-commerce.mjs');
        return adapter.inspectAcpEndpoint({ endpoint: args.merchantServiceUrl, apiVersion: args.apiVersion });
      }),
    spec('gateway.commerce.checkout.build_request', 'Build Offline Commerce Checkout Request',
      'Build a version-pinned UCP or ACP create, read, or update descriptor without credentials or network dispatch.',
      obj({
        protocol: { type: 'string', enum: ['ucp', 'acp'] }, operation: { type: 'string', enum: ['create', 'get', 'update'] },
        profileJson: str(128_000), merchantServiceUrl: str(2048), apiVersion: str(32), sessionId: str(256),
        agentProfileUrl: str(2048), idempotencyKey: str(255), body: dynamicBag,
      }, ['protocol', 'operation']), TIER1_ANNOTATIONS, async args => {
        const input = { ...args, endpoint: args.merchantServiceUrl };
        delete input.merchantServiceUrl;
        if (args.protocol === 'ucp') {
          const adapter = await import('../connectors/ucp-commerce.mjs');
          return adapter.buildUcpCheckoutRequest({ ...input, profile: args.profileJson });
        }
        const adapter = await import('../connectors/acp-commerce.mjs');
        return adapter.buildAcpCheckoutRequest(input);
      }),
    spec('gateway.commerce.checkout.project_handoff', 'Project a Commerce Checkout Handoff',
      'Project only native status, a response digest, and an allowlisted HTTPS continue URL; the host must require a human click.',
      obj({
        protocol: { type: 'string', enum: ['ucp', 'acp'] }, responseJson: str(240_000),
        allowedOrigins: { type: 'array', maxItems: 8, uniqueItems: true, items: str(512) },
      }, ['protocol', 'responseJson']), TIER1_ANNOTATIONS, async args => {
        const adapter = await import(`../connectors/${args.protocol}-commerce.mjs`);
        const project = args.protocol === 'ucp' ? adapter.projectUcpCheckoutResponse : adapter.projectAcpCheckoutResponse;
        return project({ response: args.responseJson, allowedOrigins: args.allowedOrigins ?? [] });
      }),
  ];
}

function buildTier2Specs(ctx) {
  return [
    spec('gateway.hosted_mcp.call_readonly', 'Call Read-Only Hosted MCP Tool ($0 Reserved)',
      'Invoke an allowlisted read-only Cloudflare (whoami/docs/search), BytePlus Supabase (list_*), TikTok for Business (campaign/adgroup/ad/audience/report get), or self-hosted MCP tool under a host $0 reservation; execute is hard-blocked.',
      obj({
        provider: { type: 'string', enum: ['cloudflare', 'byteplus-supabase', 'tiktok-ads', 'self-hosted-mcp'] },
        tool: str(128, { pattern: '^[a-zA-Z][a-zA-Z0-9_./-]*$' }),
        arguments: dynamicBag,
      }, ['provider', 'tool']), TIER2_READ_ANNOTATIONS, async (args, signal) => {
        // Known providers are gated by the static HOSTED_ALLOWLIST. Self-hosted MCP
        // providers carry their own host-pinned tool allowlist in the binding, which
        // the gateway enforces via binding.tools.includes(tool). execute is blocked
        // universally because this surface is read-only by design.
        if (args.tool === 'execute') {
          throw refusal('TIER3_TOOL_BLOCKED', `Tool "execute" is forbidden on the read-only MCP surface`);
        }
        const allowlist = HOSTED_ALLOWLIST[args.provider];
        if (allowlist !== undefined && !allowlist.includes(args.tool)) {
          throw refusal('TIER3_TOOL_BLOCKED', `Tool "${args.tool}" is forbidden on ${args.provider} read-only MCP surface`);
        }
        const gateway = await ctx.getHostedGateway();
        const request = {
          provider: args.provider, tool: args.tool,
          ...(args.arguments ? { arguments: args.arguments } : {}),
        };
        const reply = await gateway.callTool(request, { signal });
        // Upstream MCP tool results may carry isError without throwing (rpcReply preserves them).
        // Surface that failure at the public envelope instead of masking it as a success.
        if (reply && reply.isError === true) {
          const upstreamText = Array.isArray(reply.content)
            ? reply.content.filter(c => c && c.type === 'text').map(c => c.text).join('\n').slice(0, 1024)
            : '';
          throw refusal('HOSTED_MCP_UPSTREAM_ERROR',
            upstreamText || `Hosted MCP ${args.provider}/${args.tool} returned an error result`);
        }
        return { provider: args.provider, tool: args.tool, reply };
      }),
    spec('gateway.audio.transcribe_local', 'Transcribe Audio via Server-Pinned Loopback Endpoint',
      'Transcribe bounded base64 audio on a verified $0 loopback /v1 server configured via AGENTIC_GATEWAY_AUDIO_BASE_URL.',
      obj({ audioBase64: str(240_000), format: { type: 'string', enum: [...AUDIO_FORMATS] }, model: str(160) },
        ['audioBase64', 'format']), TIER2_READ_ANNOTATIONS, async (args, signal) => {
        const baseUrl = verifiedLoopbackAudioUrl(ctx.env), model = args.model ?? ctx.env?.AGENTIC_GATEWAY_AUDIO_MODEL;
        if (!model) throw refusal('AUDIO_MODEL_REQUIRED', 'Provide model or set AGENTIC_GATEWAY_AUDIO_MODEL');
        const bytes = decodeBase64(args.audioBase64);
        if (!bytes.byteLength || bytes.byteLength > MAX_AUDIO_BYTES) {
          throw refusal('AUDIO_PAYLOAD_OUT_OF_RANGE', `Decoded audio must be 1..${MAX_AUDIO_BYTES} bytes`);
        }
        const file = new File([bytes], `clip.${args.format}`, { type: `audio/${args.format}` });
        const run = ctx.audioAdapter?.transcribeAudio ?? transcribeAudio;
        return { text: await run({ baseUrl, model, file, signal }), format: args.format, byteLength: bytes.byteLength };
      }),
    spec('gateway.audio.speech_local', 'Synthesize WAV Speech via Server-Pinned Loopback Endpoint',
      'Synthesize bounded WAV speech on a verified $0 loopback /v1 server configured via AGENTIC_GATEWAY_AUDIO_BASE_URL.',
      obj({ input: str(4096), voice: str(80, { pattern: '^[A-Za-z0-9_-]{1,80}$' }), model: str(160) },
        ['input', 'voice']), TIER2_READ_ANNOTATIONS, async (args, signal) => {
        const baseUrl = verifiedLoopbackAudioUrl(ctx.env), model = args.model ?? ctx.env?.AGENTIC_GATEWAY_AUDIO_MODEL;
        if (!model) throw refusal('AUDIO_MODEL_REQUIRED', 'Provide model or set AGENTIC_GATEWAY_AUDIO_MODEL');
        const run = ctx.audioAdapter?.synthesizeSpeech ?? synthesizeSpeech;
        const wavBlob = await run({ baseUrl, model, input: args.input, voice: args.voice, signal });
        if (wavBlob.size > MAX_AUDIO_BYTES) {
          throw refusal('WIRE_PAYLOAD_TOO_LARGE', `Synthesized WAV (${wavBlob.size} B) exceeds ${MAX_AUDIO_BYTES} B MCP cap`);
        }
        const wavBytes = new Uint8Array(await wavBlob.arrayBuffer());
        return { mimeType: 'audio/wav', byteLength: wavBytes.byteLength, audioBase64: encodeBase64(wavBytes) };
      }),
    spec('gateway.whatsapp_cloud.call', 'Call WhatsApp Cloud API Tool',
      'Invoke a host-bound WhatsApp Cloud API tool. Read tools require only env bindings; send tools additionally require explicit confirmation.',
      obj({
        tool: { type: 'string', enum: [...whatsappCloudTools] },
        arguments: dynamicBag,
        confirmSend: { type: 'boolean' },
      }, ['tool']), TIER2_WRITE_ANNOTATIONS, async (args, signal) => {
        const accessToken = ctx.env?.[WHATSAPP_CLOUD_HOST_ENV.accessToken];
        if (typeof accessToken !== 'string' || !accessToken.trim()) {
          throw refusal('WHATSAPP_ACCESS_TOKEN_REQUIRED', `Configure ${WHATSAPP_CLOUD_HOST_ENV.accessToken} in the server environment`);
        }
        const phoneNumberId = ctx.env?.[WHATSAPP_CLOUD_HOST_ENV.phoneNumberId];
        const businessAccountId = ctx.env?.[WHATSAPP_CLOUD_HOST_ENV.businessAccountId];
        if (whatsappCloudWriteTools.includes(args.tool) && args.confirmSend !== true) {
          throw refusal('WHATSAPP_SEND_CONFIRMATION_REQUIRED', 'Set confirmSend=true before invoking a WhatsApp send tool');
        }
        return callWhatsAppCloudTool({
          tool: args.tool,
          arguments: args.arguments ?? {},
          accessToken,
          ...(typeof phoneNumberId === 'string' && phoneNumberId.trim() ? { phoneNumberId } : {}),
          ...(typeof businessAccountId === 'string' && businessAccountId.trim() ? { businessAccountId } : {}),
          fetchImpl: ctx.fetchImpl,
          signal,
        });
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

export function createGatewayToolRegistry(options = {}) {
  const env = options.env ?? globalThis.process?.env ?? {};
  const profile = validateGatewayProfile(options.profile ?? env?.AGENTIC_GATEWAY_PROFILE ?? 'all');
  const enableTier2 = options.enableTier2 === true || env?.AGENTIC_GATEWAY_ENABLE_TIER2 === '1';
  const enableOpenData = options.enableOpenData === true || env?.AGENTIC_GATEWAY_ENABLE_OPEN_DATA === '1' || enableTier2;
  const allowDevPresets = typeof options.allowDevPresets === 'boolean'
    ? options.allowDevPresets
    : env?.AGENTIC_GATEWAY_ALLOW_DEV_PRESETS === '1';

  let refPromise = null, presetPromise = null, hostedPromise = null;
  let allNames = [], profileNames = [];
  const ctx = {
    env,
    profile,
    enableTier2,
    enableOpenData,
    fetchImpl: options.fetchImpl,
    openDataHttpClient: options.openDataHttpClient ?? null,
    resourceStore: options.resourceStore ?? null,
    audioAdapter: options.audioAdapter ?? null,
    getAllToolNames: () => allNames,
    getProfileToolNames: () => profileNames,
    getReferences(signal) {
      signal?.throwIfAborted?.();
      refPromise ??= openReferenceIndex(JSON.stringify(refIndexJson), { indexDigest: refPinJson.indexDigest })
        .catch(async () => options.resourceStore
          ? (await options.resourceStore.loadVerifiedReferences(signal)).catalog
          : { list: () => structuredClone(refIndexJson.entries) })
        .then(cat => cat.list());
      return refPromise;
    },
    async listPresets(signal) {
      if (options.promptStore) return options.promptStore.listPresetMetadata({ signal });
      signal?.throwIfAborted?.();
      if (!allowDevPresets) return { allowDevPresets: false, publishPolicy: PRESET_POLICY, count: 0, presets: [] };
      presetPromise ??= openPresetCatalog(JSON.stringify(catalogIndexJson), catalogPinJson)
        .catch(() => ({ list: () => structuredClone(catalogIndexJson.presets) }));
      const presets = (await presetPromise).list();
      return { allowDevPresets: true, publishPolicy: PRESET_POLICY, count: presets.length, presets };
    },
    async getHostedGateway() {
      if (options.hostedMcpGateway) return options.hostedMcpGateway;
      if (!options.hostedMcpBindings?.length) {
        throw refusal('HOSTED_MCP_NOT_CONFIGURED', 'Configure host $0 reservation bindings before calling hosted MCP tools');
      }
      hostedPromise ??= createHostedMcpGateway(options.hostedMcpBindings, options.fetchImpl ? { fetchImpl: options.fetchImpl } : {});
      return hostedPromise;
    },
  };

  const rawSpecs = [
    ...buildTier1Specs(ctx),
    ...buildOpenDataTier1Specs(),
    ...(enableTier2 ? buildTier2Specs(ctx) : []),
    ...(enableOpenData ? buildOpenDataTier2Specs(ctx) : []),
  ];
  allNames = Object.freeze(rawSpecs.map(item => normalizeMcpToolName(item.name)));

  const byName = new Map();
  const frozenList = deepFreeze(rawSpecs
    .filter(item => toolMatchesProfile(normalizeMcpToolName(item.name), profile))
    .map(item => {
      const descriptor = deepFreeze({
        name: normalizeMcpToolName(item.name), title: item.title, description: item.description,
        inputSchema: item.inputSchema, outputSchema: STRUCTURED_OUTPUT_SCHEMA, annotations: item.annotations,
      });
      byName.set(descriptor.name, { descriptor, handler: item.handler });
      return descriptor;
    }));
  profileNames = Object.freeze(frozenList.map(item => item.name));

  return Object.freeze({
    profile,
    enableTier2,
    enableOpenData,
    listTools: () => frozenList,
    hasTool: name => byName.has(name),
    async executeRaw(name, rawArgs = {}, { signal } = {}) {
      const entry = byName.get(name);
      if (!entry) throw invalidParams(`Unknown MCP tool: "${String(name)}"`, { tool: name });
      const args = rawArgs === undefined ? {} : rawArgs;
      if (!isPlainObject(args)) throw invalidParams('Tool arguments must be a JSON object');
      validateJsonSchema(entry.descriptor.inputSchema, args);
      signal?.throwIfAborted?.();
      const result = await entry.handler(args, signal);
      signal?.throwIfAborted?.();
      return result;
    },
    async callTool(params, { signal, modern = false, serverMeta } = {}) {
      if (!isPlainObject(params) || typeof params.name !== 'string' || !params.name.trim()) {
        throw invalidParams('tools/call requires a non-empty tool name');
      }
      for (const k of Object.keys(params)) {
        if (!['name', 'arguments', '_meta'].includes(k)) throw invalidParams(`Unexpected tools/call field: ${k}`);
      }
      const entry = byName.get(params.name);
      if (!entry) throw invalidParams(`Unknown MCP tool: "${params.name}"`, { tool: params.name });
      const rawArgs = Object.hasOwn(params, 'arguments') && params.arguments !== undefined ? params.arguments : {};
      if (!isPlainObject(rawArgs)) throw invalidParams('tools/call arguments must be a JSON object');
      validateJsonSchema(entry.descriptor.inputSchema, rawArgs);
      try {
        return formatToolResult(await this.executeRaw(params.name, rawArgs, { signal }), { modern, serverMeta });
      } catch (err) {
        return formatToolError(err, { modern, serverMeta });
      }
    },
  });
}
