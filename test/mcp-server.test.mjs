import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  MAX_WIRE_BYTES,
  RPC_CODES,
  enforceWireCap,
  formatToolError,
  normalizeMcpToolName,
  validateJsonSchema,
} from '../mcp/schemas.mjs';
import { createGatewayResourceStore } from '../mcp/resources.mjs';
import {
  LEGACY_PROTOCOL_VERSION,
  MODERN_PROTOCOL_VERSION,
  createGatewayMcpServer,
} from '../mcp/server.mjs';
import { registerGatewayWebMcp } from '../mcp/webmcp.mjs';
import catalogIndexJson from '../catalog/index.json' with { type: 'json' };

const MODERN_META = Object.freeze({
  'io.modelcontextprotocol/protocolVersion': MODERN_PROTOCOL_VERSION,
  'io.modelcontextprotocol/clientCapabilities': {},
  'io.modelcontextprotocol/clientInfo': { name: 'gateway-test', version: '1.0.0' },
});

const modernReq = (id, method, params = {}) => ({
  jsonrpc: '2.0',
  id,
  method,
  params: { ...params, _meta: MODERN_META },
});

test('schemas: tool name normalization, strict JSON Schema validation, wire cap, and error mapping', () => {
  assert.equal(normalizeMcpToolName('media/hyperframes-import'), 'media.hyperframes-import');
  assert.throws(() => normalizeMcpToolName('INVALID/UPPER'), { code: RPC_CODES.INVALID_PARAMS });

  const schema = {
    type: 'object',
    required: ['name', 'count'],
    additionalProperties: false,
    properties: {
      name: { type: 'string', minLength: 2, maxLength: 16, pattern: '^[a-z-]+$' },
      count: { type: 'integer', minimum: 1, maximum: 10 },
      tags: { type: 'array', minItems: 1, maxItems: 3, uniqueItems: true, items: { type: 'string' } },
      mode: { enum: ['a', 'b'] },
    },
  };
  assert.deepEqual(validateJsonSchema(schema, { name: 'ok-tool', count: 3, tags: ['x'], mode: 'a' }), {
    name: 'ok-tool', count: 3, tags: ['x'], mode: 'a',
  });
  for (const bad of [
    { name: 'ok', count: 3, extra: 1 },
    { name: 'a', count: 3 },
    { name: 'ok\u0000bad', count: 3 },
    { name: 'ok', count: 11 },
    { name: 'ok', count: 2, tags: ['x', 'x'] },
    { name: 'ok', count: 2, mode: 'c' },
  ]) {
    assert.throws(() => validateJsonSchema(schema, bad), { code: RPC_CODES.INVALID_PARAMS });
  }

  assert.throws(() => enforceWireCap('x'.repeat(MAX_WIRE_BYTES + 1)), { code: 'WIRE_PAYLOAD_TOO_LARGE' });

  const resolverErr = formatToolError({ ok: false, reason: 'stale_pin' });
  assert.equal(resolverErr.isError, true);
  assert.equal(resolverErr.structuredContent.code, 'stale_pin');

  const codedErr = formatToolError(Object.assign(new Error('bad body'), { code: 'body_digest_mismatch' }));
  assert.equal(codedErr.structuredContent.code, 'body_digest_mismatch');

  const upperErr = formatToolError(new Error('UNSUPPORTED_SECURITY'));
  assert.equal(upperErr.structuredContent.code, 'UNSUPPORTED_SECURITY');

  const typeErr = formatToolError(new TypeError('Expected columns'));
  assert.equal(typeErr.structuredContent.code, 'INVALID_INPUT');

  assert.throws(() => formatToolError(new DOMException('Cancelled', 'AbortError')), { name: 'AbortError' });
});

test('server: modern 2026-07-28 stateless discovery, ping, and version/initialize rejections', async () => {
  const server = createGatewayMcpServer();
  const discovered = await server.handleRequest(modernReq(1, 'server/discover'));
  assert.equal(discovered.result.resultType, 'complete');
  assert.deepEqual(discovered.result.supportedVersions, [MODERN_PROTOCOL_VERSION, LEGACY_PROTOCOL_VERSION]);
  assert.deepEqual(discovered.result.capabilities, { tools: {}, resources: {}, prompts: {}, extensions: { 'io.modelcontextprotocol/skills': {} } });
  assert.equal(discovered.result._meta['io.modelcontextprotocol/serverInfo'].name, 'agentic-gateway');

  const pong = await server.handleRequest(modernReq(2, 'ping'));
  assert.equal(pong.result.resultType, 'complete');

  const badVersion = await server.handleRequest({
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/list',
    params: {
      _meta: {
        'io.modelcontextprotocol/protocolVersion': '2099-01-01',
        'io.modelcontextprotocol/clientCapabilities': {},
      },
    },
  });
  assert.equal(badVersion.error.code, RPC_CODES.UNSUPPORTED_PROTOCOL_VERSION);

  const initOnModern = await server.handleRequest(modernReq(4, 'initialize'), { era: 'modern' });
  assert.equal(initOnModern.error.code, RPC_CODES.METHOD_NOT_FOUND);

  const missingMeta = await server.handleRequest({ jsonrpc: '2.0', id: 5, method: 'tools/list', params: {} });
  assert.equal(missingMeta.error.code, RPC_CODES.INVALID_PARAMS);
});

test('server: legacy 2025-11-25 initialize handshake and modern-interleave rejection', async () => {
  const server = createGatewayMcpServer();
  const premature = await server.handleRequest(
    { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} },
    { era: 'legacy', allowInitialize: false, legacyReady: false },
  );
  assert.equal(premature.error.code, RPC_CODES.INVALID_REQUEST);

  const init = await server.handleRequest({
    jsonrpc: '2.0',
    id: 2,
    method: 'initialize',
    params: {
      protocolVersion: LEGACY_PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: 'legacy-client', version: '0.1.0' },
    },
  });
  assert.equal(init.result.protocolVersion, LEGACY_PROTOCOL_VERSION);
  assert.equal(init.result.serverInfo.name, 'agentic-gateway');

  const beforeNotified = await server.handleRequest({ jsonrpc: '2.0', id: 3, method: 'tools/list', params: {} });
  assert.equal(beforeNotified.error.code, RPC_CODES.INVALID_REQUEST);

  assert.equal(await server.handleRequest({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);

  const listed = await server.handleRequest({ jsonrpc: '2.0', id: 4, method: 'tools/list', params: {} });
  assert.equal(listed.result.tools.length, 42);
  assert.equal(listed.result.resultType, undefined);

  const interleaved = await server.handleRequest(modernReq(5, 'tools/list'));
  assert.equal(interleaved.error.code, RPC_CODES.INVALID_REQUEST);

  const duplicateInit = await server.handleRequest({
    jsonrpc: '2.0',
    id: 6,
    method: 'initialize',
    params: { protocolVersion: LEGACY_PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: 'c', version: '1' } },
  });
  assert.equal(duplicateInit.error.code, RPC_CODES.INVALID_REQUEST);
});

test('resources: static catalog digests, authority: false, and --owners SHA-256 text/blob verification', async () => {
  const server = createGatewayMcpServer();
  const resList = await server.handleRequest(modernReq(1, 'resources/list'));
  assert.equal(resList.result.resources.length, 12);
  const tmplList = await server.handleRequest(modernReq(2, 'resources/templates/list'));
  assert.equal(tmplList.result.resourceTemplates[0].uriTemplate, 'gateway://references/entry/{id}');

  for (const uri of ['gateway://profiles', 'gateway://references/index', 'gateway://references/browse', 'gateway://moomoo/catalog']) {
    const read = await server.handleRequest(modernReq(3, 'resources/read', { uri }));
    assert.equal(read.result.contents[0].uri, uri);
    assert.ok(read.result.contents[0].text.length > 10);
    if (uri === 'gateway://profiles') {
      const profiles = JSON.parse(read.result.contents[0].text);
      assert.equal(profiles.length, 19);
      assert.equal(profiles.some(item => item.id === 'data/lark-base-database'), true);
      assert.equal(profiles.some(item => item.id === 'vcs/github-mcp'), true);
      assert.equal(profiles.some(item => item.id === 'open-data/public-catalog'), true);
      assert.equal(profiles.some(item => item.id === 'web/app-manifest'), true);
      assert.equal(profiles.some(item => item.id === 'web/app-capabilities'), true);
    }
  }

  const metaOnly = await server.handleRequest(modernReq(4, 'resources/read', { uri: 'gateway://references/entry/prd-tad' }));
  const metaJson = JSON.parse(metaOnly.result.contents[0].text);
  assert.equal(metaJson.id, 'guideline/prd-tad-adr-mvp-gtm');
  assert.equal(metaJson.bodyIncluded, false);

  // Verify --owners SHA-256 text resolution, tampered rejection, and binary base64 blob encoding
  const tempOwners = await mkdtemp(join(tmpdir(), 'gateway-owners-'));
  try {
    const sampleBody = '# Verified Guideline Fixture\n';
    const sampleDigest = createHash('sha256').update(sampleBody).digest('hex');
    const binBytes = Uint8Array.from([0x00, 0xff, 0xfe, 0x42]);
    const binDigest = createHash('sha256').update(binBytes).digest('hex');
    const customEntries = [
      {
        id: 'guideline/test-doc', kind: 'guideline', owner: 'owner-a', path: 'docs/guide.md',
        revisionKind: 'git-commit', revision: 'a'.repeat(40), digest: sampleDigest,
        version: '1.0.0', aliases: ['test-doc'], routes: [],
      },
      {
        id: 'schema/bin-doc', kind: 'schema', owner: 'owner-a', path: 'bin/raw.bin',
        revisionKind: 'git-commit', revision: 'a'.repeat(40), digest: binDigest,
        version: '1.0.0', aliases: [], routes: [],
      },
    ];
    const customIndex = JSON.stringify({ schema: 'gateway/reference-index/v1', entries: customEntries });
    const customPin = JSON.stringify({ indexDigest: createHash('sha256').update(customIndex).digest('hex') });

    await mkdir(join(tempOwners, 'owner-a', 'docs'), { recursive: true });
    await mkdir(join(tempOwners, 'owner-a', 'bin'), { recursive: true });
    await writeFile(join(tempOwners, 'owner-a', 'docs', 'guide.md'), sampleBody);
    await writeFile(join(tempOwners, 'owner-a', 'bin', 'raw.bin'), binBytes);

    const store = createGatewayResourceStore({
      ownersDir: tempOwners,
      readPackageText: async rel => {
        if (rel === 'references/index.json') return customIndex;
        if (rel === 'references/pin.json') return customPin;
        throw new Error('not needed');
      },
    });

    const textRes = await store.readResource({ uri: 'gateway://references/entry/test-doc' });
    assert.equal(textRes.contents[0].mimeType, 'text/markdown');
    assert.equal(textRes.contents[0].text, sampleBody);

    const blobRes = await store.readResource({ uri: 'gateway://references/entry/schema%2Fbin-doc' });
    assert.equal(blobRes.contents[0].mimeType, 'application/octet-stream');
    assert.deepEqual(Uint8Array.from(Buffer.from(blobRes.contents[0].blob, 'base64')), binBytes);

    await writeFile(join(tempOwners, 'owner-a', 'docs', 'guide.md'), 'tampered');
    await assert.rejects(
      store.readResource({ uri: 'gateway://references/entry/test-doc' }),
      err => err.code === RPC_CODES.INVALID_PARAMS && err.data?.code === 'body_digest_mismatch',
    );
  } finally {
    await rm(tempOwners, { recursive: true, force: true });
  }
});

test('prompts: dev-preset publish policy gate off by default and SHA-256 verified when enabled', async () => {
  const gatedServer = createGatewayMcpServer({ allowDevPresets: false });
  const defaultList = await gatedServer.handleRequest(modernReq(1, 'prompts/list'));
  assert.equal(defaultList.result.prompts.length, 4);
  assert.ok(defaultList.result.prompts.every(p => p.name.startsWith('open-data-')));

  const gatedGet = await gatedServer.handleRequest(modernReq(2, 'prompts/get', { name: 'canvas-sketch' }));
  assert.equal(gatedGet.error.code, RPC_CODES.INVALID_PARAMS);
  assert.equal(gatedGet.error.data.code, 'PRESET_PUBLISH_POLICY_GATED');

  const enabledServer = createGatewayMcpServer({ allowDevPresets: true });
  const fullList = await enabledServer.handleRequest(modernReq(3, 'prompts/list'));
  assert.ok(catalogIndexJson.presets.length >= 22);
  assert.equal(fullList.result.prompts.length, catalogIndexJson.presets.length + 4);

  const byId = await enabledServer.handleRequest(modernReq(4, 'prompts/get', { name: 'video-agent' }));
  const bySlash = await enabledServer.handleRequest(modernReq(5, 'prompts/get', { name: '/video-prompt-preset' }));
  assert.deepEqual(byId.result.messages, bySlash.result.messages);
  assert.match(byId.result.messages[0].content.text, /^\/video-agent\b/);
});

test('tools: Tier 1 read-only guarantees, secret-free schemas, sandbox/test locks, and env-bound webhook verification', async () => {
  const secretSalt = 'webhook_endpoint_salt_fixture_12345';
  const server = createGatewayMcpServer({ env: { HITPAY_WEBHOOK_SALT: secretSalt } });
  const tools = server.listTools();
  assert.equal(tools.length, 42);

  const forbiddenArgNames = ['apiKey', 'endpointSalt', 'apiKeySalt', 'bearerToken', 'secretKey', 'baseUrl', 'endpoint', 'port', 'filePath', 'webhook', 'redirect_url', 'acc_id'];
  for (const tool of tools) {
    assert.deepEqual(tool.annotations, {
      readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false,
    });
    assert.equal(tool.inputSchema.additionalProperties, false);
    for (const forbidden of forbiddenArgNames) {
      assert.equal(Object.hasOwn(tool.inputSchema.properties ?? {}, forbidden), false, `${tool.name} leaked ${forbidden}`);
    }
  }

  const csvRes = await server.callTool('gateway.transfer.serialize_records', {
    name: 'Export', format: 'csv',
    columns: [{ name: 'Formula' }], rows: [{ cells: ['=SUM(A1:A2)'] }],
  });
  assert.match(csvRes.text, /"'=SUM\(A1:A2\)"/);

  const hitpaySpec = await server.callTool('gateway.hitpay.build_sandbox_request', { amount: '12.50', currency: 'SGD' });
  assert.equal(hitpaySpec.spec.env, 'sandbox');
  assert.equal(hitpaySpec.spec.liveMoney, false);
  assert.deepEqual(hitpaySpec.spec.headers['X-BUSINESS-API-KEY'], { env: 'HITPAY_API_KEY' });

  const rawBody = JSON.stringify({ id: 'evt_1', status: 'completed' });
  const sig = createHmac('sha256', secretSalt).update(rawBody).digest('hex');
  const verified = await server.callTool('gateway.hitpay.verify_webhook', {
    rawBody, signature: sig, eventType: 'completed', eventObject: 'payment_request',
  });
  assert.equal(verified.ok, true);
  assert.equal(verified.eventType, 'completed');

  const stripeSpec = await server.callTool('gateway.stripe.build_test_payment_link', { idempotencyKey: 'fixture-key-1',
    lineItems: [{ quantity: 1, priceData: { name: 'Starter', currency: 'usd', unitAmount: 500 } }],
  });
  assert.equal(stripeSpec.spec.mode, 'test');
  assert.equal(stripeSpec.spec.liveMoney, false);

  // Copilot toolset and Google Maps Pro SKU fail closed with isError: true on tools/call
  const copilotCall = await server.handleRequest(modernReq(10, 'tools/call', {
    name: 'gateway.github_mcp.describe',
    arguments: { toolsets: ['copilot'] },
  }));
  assert.equal(copilotCall.result.isError, true);
  assert.equal(copilotCall.result.structuredContent.code, 'MCP_COPILOT_TOOLSET_UNAPPROVED');

  const proMapsCall = await server.handleRequest(modernReq(11, 'tools/call', {
    name: 'gateway.google_maps_mcp.build_request',
    arguments: { tool: 'search_along_route', arguments: { text_query: 'coffee', encoded_polyline: '_p~iF~ps|U_ulLnnqC' } },
  }));
  assert.equal(proMapsCall.result.isError, true);
  assert.equal(proMapsCall.result.structuredContent.code, 'MCP_PRO_SKU_UNAPPROVED');

  // Moomoo coverage & market wire projection pagination
  const cov = await server.callTool('gateway.moomoo.coverage', { view: 'summary' });
  assert.equal(cov.authority, false);
  assert.equal(cov.toolCount, 107);

  const wire = JSON.stringify({
    ret_code: 0,
    data: { sectors: [{ name: 'Tech', plate_code: 'US.BK2001', plate_name: 'Software', plate_type: 'INDUSTRY' }] },
  });
  const projected = await server.callTool('gateway.moomoo.project_market_wire', {
    tool: 'quote_owner_plate', inputs: { symbol: 'US.AAPL' }, wire, limit: 1,
  });
  assert.equal(projected.returnedCount, 1);
  assert.equal(projected.result.rows[0].plate_code, 'US.BK2001');

  // Self-hosted MCP offline builder pins HTTPS URL, symbolic bearer, and tools/call wire.
  const shReq = await server.callTool('gateway.self_hosted_mcp.build_request', {
    serverUrl: 'https://mcp.example.com/functions/v1/mcp', tool: 'list_records', arguments: { limit: 10 },
  });
  assert.equal(shReq.networkDispatched, false);
  assert.equal(shReq.request.method, 'POST');
  assert.equal(shReq.request.url, 'https://mcp.example.com/functions/v1/mcp');
  assert.equal(shReq.request.headers['Mcp-Method'], 'tools/call');
  assert.match(shReq.request.headers.Authorization, /^Bearer /);
  assert.deepEqual(shReq.request.body.params, { name: 'list_records', arguments: { limit: 10 } });
  const shBad = await server.handleRequest(modernReq(12, 'tools/call', {
    name: 'gateway.self_hosted_mcp.build_request',
    arguments: { serverUrl: 'http://insecure.example.com/mcp', tool: 'list_records' },
  }));
  assert.equal(shBad.result.isError, true);
  assert.equal(shBad.result.structuredContent.code, 'MCP_ENDPOINT_REQUIRED');
});

test('tools: Tier 2 opt-in enforces hosted-mcp execute block and loopback audio $0 proof', async () => {
  let calledTools = [];
  const server = createGatewayMcpServer({
    enableTier2: true,
    env: {
      AGENTIC_GATEWAY_AUDIO_ZERO_COST: '1',
      AGENTIC_GATEWAY_AUDIO_BASE_URL: 'http://127.0.0.1:8088/v1',
      AGENTIC_GATEWAY_AUDIO_MODEL: 'whisper-tiny-local',
    },
    hostedMcpGateway: {
      async callTool(req) {
        calledTools.push(req);
        return { content: [{ type: 'text', text: 'ok' }] };
      },
    },
    audioAdapter: {
      async transcribeAudio({ baseUrl, model, file }) {
        assert.equal(baseUrl, 'http://127.0.0.1:8088/v1');
        assert.equal(model, 'whisper-tiny-local');
        return `heard:${file.size}`;
      },
      async synthesizeSpeech() {
        return new Blob([new Uint8Array(48)], { type: 'audio/wav' });
      },
    },
  });

  assert.equal(server.listTools().length, 60);

  const blockedExec = await server.handleRequest(modernReq(1, 'tools/call', {
    name: 'gateway.hosted_mcp.call_readonly',
    arguments: { provider: 'cloudflare', tool: 'execute' },
  }));
  assert.equal(blockedExec.result.isError, true);
  assert.equal(blockedExec.result.structuredContent.code, 'TIER3_TOOL_BLOCKED');

  const crossProvider = await server.handleRequest(modernReq(2, 'tools/call', {
    name: 'gateway.hosted_mcp.call_readonly',
    arguments: { provider: 'cloudflare', tool: 'list_tables' },
  }));
  assert.equal(crossProvider.result.isError, true);
  assert.equal(crossProvider.result.structuredContent.code, 'TIER3_TOOL_BLOCKED');

  const whoami = await server.callTool('gateway.hosted_mcp.call_readonly', { provider: 'cloudflare', tool: 'whoami' });
  assert.equal(whoami.tool, 'whoami');
  assert.equal(calledTools.length, 1);

  // self-hosted-mcp bypasses the static allowlist (binding.tools gates it at the gateway).
  const selfHosted = await server.callTool('gateway.hosted_mcp.call_readonly', {
    provider: 'self-hosted-mcp', tool: 'custom_read_tool', arguments: { limit: 5 },
  });
  assert.equal(selfHosted.tool, 'custom_read_tool');
  assert.equal(calledTools.length, 2);
  assert.equal(calledTools[1].provider, 'self-hosted-mcp');
  assert.equal(calledTools[1].tool, 'custom_read_tool');
  // execute is hard-blocked even for self-hosted-mcp.
  const selfHostedExec = await server.handleRequest(modernReq(3, 'tools/call', {
    name: 'gateway.hosted_mcp.call_readonly', arguments: { provider: 'self-hosted-mcp', tool: 'execute' },
  }));
  assert.equal(selfHostedExec.result.isError, true);
  assert.equal(selfHostedExec.result.structuredContent.code, 'TIER3_TOOL_BLOCKED');

  const transcript = await server.callTool('gateway.audio.transcribe_local', {
    audioBase64: Buffer.from('RIFFdata').toString('base64'), format: 'wav',
  });
  assert.equal(transcript.text, 'heard:8');

  const speech = await server.callTool('gateway.audio.speech_local', { input: 'hello', voice: 'alloy' });
  assert.equal(speech.byteLength, 48);
});

test('tools: Tier 2 hosted-mcp upstream isError surfaces at the public envelope', async () => {
  const server = createGatewayMcpServer({
    enableTier2: true,
    env: {},
    hostedMcpGateway: {
      async callTool() {
        return { isError: true, content: [{ type: 'text', text: 'AUDIT_UPSTREAM_DENIED' }] };
      },
    },
  });

  const response = await server.handleRequest(modernReq(1, 'tools/call', {
    name: 'gateway.hosted_mcp.call_readonly',
    arguments: { provider: 'byteplus-supabase', tool: 'list_tables' },
  }));

  assert.equal(response.result.isError, true);
  assert.equal(response.result.structuredContent.ok, false);
  assert.equal(response.result.structuredContent.code, 'HOSTED_MCP_UPSTREAM_ERROR');
  assert.match(response.result.structuredContent.message, /AUDIT_UPSTREAM_DENIED/);
});

test('webmcp: feature-detects document.modelContext before navigator.modelContext with Tier 1 parity and dispose()', async () => {
  const unsupported = await registerGatewayWebMcp({});
  assert.equal(unsupported.supported, false);

  const registered = new Map();
  const unregistered = [];
  let capturedSignal;
  const fakeWindow = {
    document: {
      modelContext: {
        async registerTool(tool, opts) {
          capturedSignal = opts?.signal;
          registered.set(tool.name, tool);
        },
        unregisterTool(name) {
          unregistered.push(name);
          registered.delete(name);
        },
      },
    },
    navigator: {
      modelContext: {
        registerTool() {
          assert.fail('must prefer document.modelContext over navigator.modelContext');
        },
      },
    },
  };

  const handle = await registerGatewayWebMcp(fakeWindow, { env: { AGENTIC_GATEWAY_ENABLE_TIER2: '1' } });
  assert.equal(handle.supported, true);
  assert.equal(handle.names.length, 38);
  assert.equal(registered.has('gateway.commerce.protocol.inspect'), false);
  assert.equal(registered.has('gateway.hosted_mcp.call_readonly'), false);

  const disc = await registered.get('gateway.profiles.discover').execute({
    hostFacts: ['snapshot-replay', 'github-mcp-server-binary', 'gh-auth-session', 'github-pat-env', 'zero-cost-cap'],
  });
  assert.equal(disc.count, 19);
  const ghProfile = disc.profiles.find(p => p.manifest.id === 'vcs/github-mcp');
  assert.ok(ghProfile);
  // A profile ID is not a tool. Discovery must not name one that no registry has, even with every tool on.
  const callable = new Set(createGatewayMcpServer({ enableTier2: true }).listTools().map(tool => tool.name));
  const named = disc.profiles.flatMap(profile => Object.entries(profile).filter(([key]) => /tool/iu.test(key)).map(([, value]) => value));
  assert.deepEqual(named.filter(name => !callable.has(name)), []);
  assert.equal(ghProfile.routes.find(r => r.route === 'gh-token').available, true);
  assert.equal(ghProfile.routes.find(r => r.route === 'hosted-mcp').available, true); // GitHub remote MCP confirmed; same PAT + $0 facts, still read-only

  handle.dispose();
  assert.equal(capturedSignal.aborted, true);
  assert.equal(unregistered.length, 38);

  const commerceNames = [];
  const commerceHandle = await registerGatewayWebMcp({
    document: { modelContext: { registerTool(tool) { commerceNames.push(tool.name); } } },
  }, { profile: 'commerce' });
  assert.equal(commerceHandle.names.length, 7);
  assert.ok(commerceNames.includes('gateway.commerce.protocol.inspect'));
  assert.ok(commerceNames.every(name => name.startsWith('gateway.profiles.') || name === 'gateway.tools.recommend' || name.startsWith('gateway.commerce.')));
  commerceHandle.dispose();
});

test('e2e: byteplus-supabase hosted MCP flows from public tool through connector to fetch', async () => {
  const bpRegion = 'ap-southeast-1';
  const bpWorkspace = 'ws_abc123';
  const bpBranch = 'br_main_001';
  const expectedEndpoint =
    `https://mcp.supabase.bytepluses.com/mcp?region=${bpRegion}&workspace_id=${bpWorkspace}` +
    `&branch_id=${bpBranch}&read_only=true&features=database`;

  const reserved = [];
  const sent = [];
  const bearerToken = 'host-grant-bearer-token';

  const server = createGatewayMcpServer({
    enableTier2: true,
    env: {},
    hostedMcpBindings: [{
      provider: 'byteplus-supabase',
      region: bpRegion,
      workspace_id: bpWorkspace,
      branch_id: bpBranch,
      reserve(effect) {
        reserved.push(effect);
        return {
          effect,
          freeTier: true,
          providerHardCapUsd: 0,
          reservedCalls: 1,
          expiresAt: Date.now() + 60_000,
          bearerToken,
        };
      },
    }],
    fetchImpl(url, options) {
      const wire = JSON.parse(options.body);
      const headers = new Headers(options.headers);
      sent.push({ url, tool: wire.params.name, arguments: wire.params.arguments,
        authorization: headers.get('authorization'), method: wire.method });
      return Response.json({ jsonrpc: '2.0', id: wire.id,
        result: { content: [{ type: 'text', text: JSON.stringify({ tables: [] }) }] } });
    },
  });

  // 1. Positive path: list_tables with schemas/verbose flows end-to-end.
  const result = await server.callTool('gateway.hosted_mcp.call_readonly', {
    provider: 'byteplus-supabase',
    tool: 'list_tables',
    arguments: { schemas: ['public'], verbose: true },
  });
  assert.equal(result.provider, 'byteplus-supabase');
  assert.equal(result.tool, 'list_tables');
  assert.equal(result.reply.content[0].type, 'text');

  // 2. The connector pinned read_only=true and built the exact endpoint.
  assert.equal(sent[0].url, expectedEndpoint);
  assert.ok(sent[0].url.includes('read_only=true'), 'endpoint must pin read_only=true');

  // 3. Scope fields injected into every call; caller cannot override them.
  assert.deepEqual(sent[0].arguments, {
    region: bpRegion, workspace_id: bpWorkspace, branch_id: bpBranch,
    schemas: ['public'], verbose: true,
  });

  // 4. Reservation was for the exact effect, free, $0, single call.
  assert.equal(reserved.length, 1);
  assert.equal(reserved[0].provider, 'byteplus-supabase');
  assert.equal(reserved[0].scope, `${bpRegion}/${bpWorkspace}/${bpBranch}`);
  assert.equal(reserved[0].tool, 'list_tables');
  assert.equal(sent[0].authorization, `Bearer ${bearerToken}`);
  assert.equal(sent[0].method, 'tools/call');

  // 5. list_extensions and list_migrations inject scope with no caller args.
  for (const tool of ['list_extensions', 'list_migrations']) {
    await server.callTool('gateway.hosted_mcp.call_readonly', { provider: 'byteplus-supabase', tool });
  }
  assert.deepEqual(sent[1].arguments, { region: bpRegion, workspace_id: bpWorkspace, branch_id: bpBranch });
  assert.deepEqual(sent[2].arguments, { region: bpRegion, workspace_id: bpWorkspace, branch_id: bpBranch });

  // 6. Allowlist enforced at the public tool boundary before the connector.
  //    'whoami' and 'execute_sql' match the tool-name pattern but aren't in the byteplus allowlist.
  for (const [id, tool] of [[9, 'whoami'], [11, 'execute_sql']]) {
    const blocked = await server.handleRequest(modernReq(id, 'tools/call', {
      name: 'gateway.hosted_mcp.call_readonly', arguments: { provider: 'byteplus-supabase', tool },
    }));
    assert.equal(blocked.result.isError, true);
    assert.equal(blocked.result.structuredContent.code, 'TIER3_TOOL_BLOCKED');
  }
  assert.equal(sent.length, 3, 'blocked tools must not reach fetch');

  // 7. Scope-conflict fields (projectRef/projectId) rejected by the connector.
  const conflict = await server.handleRequest(modernReq(10, 'tools/call', {
    name: 'gateway.hosted_mcp.call_readonly',
    arguments: { provider: 'byteplus-supabase', tool: 'list_tables', arguments: { projectRef: 'x' } },
  }));
  assert.equal(conflict.result.isError, true);
  assert.match(conflict.result.structuredContent.message, /MCP_/);
});
