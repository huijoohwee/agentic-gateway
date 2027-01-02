// Tier 1 (offline read-only) and Tier 2 (opt-in env-bound $0) MCP tool registry with profile subsetting.
import { cloudflareReadTools, discoverProviderProfiles, createHostedMcpGateway } from '../provider-profiles.mjs';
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
import {
  googleMapsMcp, googleMapsMcpSkus, googleMapsMcpTools, describeGoogleMapsMcpTool, buildGoogleMapsMcpRequest,
} from '../connectors/google-maps-mcp.mjs';
import { tiktokAdsTools } from '../connectors/tiktok-ads.mjs';
import { buildWhatsAppTikTokTier1Specs, buildWhatsAppTikTokTier2Specs, hostedMcpFailure } from './tools-messaging.mjs';
import { buildAlibabaCloudCoreTier1Specs, buildAlibabaCloudCoreTier2Specs } from './tools-cloud.mjs';
import { buildCommerceTier1Specs } from './tools-commerce.mjs';
import { buildLarkTier1Specs, buildLarkTier2Specs } from './lark-tools.mjs';
import { TIKTOK_ADLIB_PROVIDER, tiktokAdlibTools } from '../connectors/tiktok-adlib.mjs';
import { TIKTOK_ASSET_PROVIDER, tiktokAssetTools } from '../connectors/tiktok-asset.mjs';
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
import { describeParameters } from './parameter-descriptions.mjs';
import { buildOpenDataTier1Specs, buildOpenDataTier2Specs } from './tools-open-data.mjs';
import { buildTableSpecs, validateTableSource } from './tools-tables.mjs';
import {
  MAX_WIRE_BYTES, STRUCTURED_OUTPUT_SCHEMA, TIER1_ANNOTATIONS, TIER2_READ_ANNOTATIONS,
  deepFreeze, formatToolError, formatToolResult, invalidParams, isPlainObject,
  normalizeMcpToolName, utf8Bytes, validateJsonSchema,
} from './schemas.mjs';

const PRESET_POLICY = 'Dev-only until explicit operator approval';
const HOSTED_ALLOWLIST = Object.freeze({
  cloudflare: cloudflareReadTools,
  'byteplus-supabase': Object.freeze(['list_tables', 'list_extensions', 'list_migrations']),
  'tiktok-ads': Object.freeze(tiktokAdsTools),
  [TIKTOK_ADLIB_PROVIDER]: Object.freeze(tiktokAdlibTools),
  [TIKTOK_ASSET_PROVIDER]: Object.freeze(tiktokAssetTools),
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

const hasText = value => typeof value === 'string' && value.trim() !== '';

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
        const profiles = discoverProviderProfiles(args.hostFacts ?? [], args.route ? { route: args.route } : undefined);
        return { count: profiles.length, profiles };
      }),
    spec('gateway.profiles.list', 'List Server MCP Tool Profiles',
      'List focused Gateway MCP tool profiles (all, core, open-data, environment, economy, commerce, mobility, spatial, presets, tables) and counts.',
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
        kind: { type: 'string', enum: ['guideline', 'schema', 'route-dictionary', 'command-catalog', 'skill', 'agent'] },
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
    ...buildCommerceTier1Specs({ spec, obj, str, int, dynamicBag, refusal, ctx }),
    spec('gateway.github_mcp.describe', 'Build Read-Only GitHub MCP Client Descriptor',
      'Generate a read-only, $0 FOSS GitHub MCP client configuration using symbolic env placeholders (Copilot toolsets blocked).',
      obj({ serverName: str(64, { pattern: '^[A-Za-z0-9_-]{1,64}$' }),
        toolsets: { type: 'array', minItems: 1, maxItems: 24, uniqueItems: true, items: str(64) },
        lockdownMode: { type: 'boolean' }, contentWindowSize: int(1, 100_000) }), TIER1_ANNOTATIONS, async args => {
        const mod = await import('../connectors/github-mcp.mjs');
        return { descriptor: mod.githubMcp, clientConfig: mod.githubMcpClientConfig({ ...args, readOnly: true, allowCopilotToolsets: false }) };
      }),
    ...buildLarkTier1Specs({ spec, obj, TIER1_ANNOTATIONS }),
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
    ...buildWhatsAppTikTokTier1Specs({ spec, obj, str, dynamicBag, refusal }),
    ...buildAlibabaCloudCoreTier1Specs({ spec, obj, dynamicBag }),
  ];
}

function buildTier2Specs(ctx) {
  return [
    spec('gateway.hosted_mcp.call_readonly', 'Call Read-Only Hosted MCP Tool ($0 Reserved)',
      'Invoke allowlisted read-only Cloudflare, BytePlus Supabase, TikTok Business, TikTok Ad Library, TikTok Asset Library, or host-pinned self-hosted MCP tools under a host $0 reservation. Tier 2 requires a separate host binding per provider. No execute.',
      obj({
        provider: { type: 'string', enum: ['cloudflare', 'byteplus-supabase', 'tiktok-ads', TIKTOK_ADLIB_PROVIDER, TIKTOK_ASSET_PROVIDER, 'self-hosted-mcp'] },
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
        const reply = await Promise.resolve().then(() => gateway.callTool(request, { signal }))
          .catch(error => { throw hostedMcpFailure(error); });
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
    spec('gateway.github_mcp.call_readonly', 'Call Read-Only GitHub MCP Tool ($0 Reserved)',
      'Invoke one read-only GitHub MCP tool through the local FOSS stdio server under a host $0 reservation. The host binding supplies the binary and token; readOnly defaults on and writes stay refused. Copilot toolsets blocked.',
      obj({ tool: str(128, { pattern: '^[a-z][a-z0-9_]{0,63}$' }), arguments: dynamicBag }, ['tool']),
      TIER2_READ_ANNOTATIONS, async (args, signal) => {
        if (args.tool === 'execute') {
          throw refusal('TIER3_TOOL_BLOCKED', 'Tool "execute" is forbidden on the read-only GitHub MCP surface');
        }
        const client = await ctx.getGitHubMcpGateway();
        const reply = await client.callTool({ tool: args.tool, ...(args.arguments ? { arguments: args.arguments } : {}) }, { signal })
          .catch(error => { throw hostedMcpFailure(error); });
        if (reply && reply.isError === true) {
          const upstreamText = Array.isArray(reply.content)
            ? reply.content.filter(c => c && c.type === 'text').map(c => c.text).join('\n').slice(0, 1024)
            : '';
          throw refusal('GITHUB_MCP_UPSTREAM_ERROR',
            upstreamText || `GitHub MCP ${args.tool} returned an error result`);
        }
        return { provider: 'github-mcp', tool: args.tool, reply };
      }),
    ...buildLarkTier2Specs({ spec, obj, dynamicBag, TIER2_READ_ANNOTATIONS, ctx }),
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
    ...buildWhatsAppTikTokTier2Specs({ spec, obj, dynamicBag, ctx, refusal }),
    ...buildAlibabaCloudCoreTier2Specs({ spec, obj, dynamicBag, ctx }),
  ];
}

export function createGatewayToolRegistry(options = {}) {
  const env = options.env ?? globalThis.process?.env ?? {};
  const profile = validateGatewayProfile(options.profile ?? env?.AGENTIC_GATEWAY_PROFILE ?? 'all');
  const enableTier2 = options.enableTier2 === true || env?.AGENTIC_GATEWAY_ENABLE_TIER2 === '1';
  const enableOpenData = options.enableOpenData === true || env?.AGENTIC_GATEWAY_ENABLE_OPEN_DATA === '1' || enableTier2;
  const tableSource = validateTableSource(options.tableSource);
  const allowDevPresets = typeof options.allowDevPresets === 'boolean'
    ? options.allowDevPresets
    : env?.AGENTIC_GATEWAY_ALLOW_DEV_PRESETS === '1';

  let refPromise = null, presetPromise = null, hostedPromise = null, githubPromise = null,
    larkBasePromise = null, larkDatabasePromise = null, larkSheetsPromise = null,
    larkDocPromise = null, larkWikiPromise = null;
  let allNames = [], profileNames = [];
  const ctx = {
    env,
    profile,
    enableTier2,
    enableOpenData,
    fetchImpl: options.fetchImpl,
    execFileImpl: options.execFileImpl ?? null,
    openDataHttpClient: options.openDataHttpClient ?? null,
    resourceStore: options.resourceStore ?? null,
    audioAdapter: options.audioAdapter ?? null,
    messageChannel: options.messageChannel ?? null,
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
    async getGitHubMcpGateway() {
      if (options.githubMcpGateway) return options.githubMcpGateway;
      if (!options.githubMcpBindings?.length) {
        throw refusal('GITHUB_MCP_NOT_CONFIGURED',
          'Configure a host GitHub MCP binding (binary, token and $0 reservation) before calling GitHub MCP tools');
      }
      githubPromise ??= Promise.resolve()
        .then(async () => {
          const mod = await import('../connectors/github-mcp.mjs');
          return mod.createGitHubMcpClient(options.githubMcpBindings[0]);
        });
      return githubPromise;
    },
    async getLarkBaseClient() {
      if (options.larkBaseClient) return options.larkBaseClient;
      if (!options.larkBaseBindings?.length) {
        throw refusal('LARK_BASE_NOT_CONFIGURED',
          'Configure a host Lark Base binding (baseToken, tableId, fieldIds, principalId and $0 reservation) before calling Lark Base tools');
      }
      larkBasePromise ??= Promise.resolve()
        .then(async () => {
          const mod = await import('../connectors/lark-base.mjs');
          return mod.createLarkBaseCliClient(options.larkBaseBindings[0], {
            ...(options.larkCliOptions ?? {}),
            execFileImpl: options.execFileImpl ?? undefined,
          });
        });
      return larkBasePromise;
    },
    async getLarkDatabaseClient() {
      if (options.larkDatabaseClient) return options.larkDatabaseClient;
      if (!options.larkDatabaseBindings?.length) {
        throw refusal('LARK_DATABASE_NOT_CONFIGURED',
          'Configure a host Lark Base Database binding (siteToken, functions, principalId and $0 reservation) before calling Lark Database tools');
      }
      larkDatabasePromise ??= Promise.resolve()
        .then(async () => {
          const mod = await import('../connectors/lark-base-database.mjs');
          return mod.createLarkDatabaseCliClient(options.larkDatabaseBindings[0], {
            ...(options.larkCliOptions ?? {}),
            execFileImpl: options.execFileImpl ?? undefined,
          });
        });
      return larkDatabasePromise;
    },
    async getLarkSheetsClient() {
      if (options.larkSheetsClient) return options.larkSheetsClient;
      if (!options.larkSheetsBindings?.length) {
        throw refusal('LARK_SHEETS_NOT_CONFIGURED',
          'Configure a host Lark Sheets binding (spreadsheetToken, sheetId, range, principalId and $0 reservation) before calling Lark Sheets tools');
      }
      larkSheetsPromise ??= Promise.resolve().then(async () => {
        const mod = await import('../connectors/lark-sheets.mjs');
        return mod.createLarkSheetsCliClient(options.larkSheetsBindings[0], { ...(options.larkCliOptions ?? {}), execFileImpl: options.execFileImpl ?? undefined });
      });
      return larkSheetsPromise;
    },
    async getLarkDocClient() {
      if (options.larkDocClient) return options.larkDocClient;
      if (!options.larkDocBindings?.length) {
        throw refusal('LARK_DOC_NOT_CONFIGURED',
          'Configure a host Lark Docs binding (documentId, principalId and $0 reservation) before calling Lark Docs tools');
      }
      larkDocPromise ??= Promise.resolve()
        .then(async () => {
          const mod = await import('../connectors/lark-doc.mjs');
          return mod.createLarkDocCliClient(options.larkDocBindings[0], {
            ...(options.larkCliOptions ?? {}),
            execFileImpl: options.execFileImpl ?? undefined,
          });
        });
      return larkDocPromise;
    },
    async getLarkWikiClient() {
      if (options.larkWikiClient) return options.larkWikiClient;
      if (!options.larkWikiBindings?.length) {
        throw refusal('LARK_WIKI_NOT_CONFIGURED',
          'Configure a host Lark Wiki binding (spaceId, nodeToken, principalId and $0 reservation) before calling Lark Wiki tools');
      }
      larkWikiPromise ??= Promise.resolve()
        .then(async () => {
          const mod = await import('../connectors/lark-wiki.mjs');
          return mod.createLarkWikiCliClient(options.larkWikiBindings[0], {
            ...(options.larkCliOptions ?? {}),
            execFileImpl: options.execFileImpl ?? undefined,
          });
        });
      return larkWikiPromise;
    },
  };

  const rawSpecs = [
    ...buildTier1Specs(ctx),
    ...buildOpenDataTier1Specs(),
    ...buildTableSpecs({ spec, obj, str, int, tableSource }),
    ...(enableTier2 ? buildTier2Specs(ctx) : []),
    ...(enableOpenData ? buildOpenDataTier2Specs(ctx) : []),
  ].filter(item => !(options.omitUnavailableTools === true && item.requiredEnv && !hasText(env?.[item.requiredEnv])));
  allNames = Object.freeze(rawSpecs.map(item => normalizeMcpToolName(item.name)));

  const byName = new Map();
  const frozenList = deepFreeze(rawSpecs
    .filter(item => toolMatchesProfile(normalizeMcpToolName(item.name), profile))
    .map(item => {
      const descriptor = deepFreeze({
        name: normalizeMcpToolName(item.name), title: item.title, description: item.description,
        inputSchema: describeParameters(item.name, item.inputSchema), outputSchema: STRUCTURED_OUTPUT_SCHEMA, annotations: item.annotations,
      });
      byName.set(descriptor.name, { descriptor, handler: item.handler });
      return descriptor;
    }));
  profileNames = Object.freeze(frozenList.map(item => item.name));

  return Object.freeze({
    profile,
    enableTier2,
    enableOpenData,
    servesTables: tableSource !== null,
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
