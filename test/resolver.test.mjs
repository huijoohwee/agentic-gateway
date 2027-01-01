import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createResolver, validateManifest } from '../resolver.mjs';

const fixture = name => JSON.parse(readFileSync(new URL('../fixtures/' + name + '.json', import.meta.url)));
const manifests = ['video','quote','workbook'].map(fixture);

test('the three owner manifests use one validator', () => {
  for (const m of manifests) assert.equal(validateManifest(m).id, m.id);
  assert.throws(() => validateManifest({...manifests[0], major: 2}));
});

test('accepted loss travels with the native result, and invalid requests never reach the adapter', async () => {
  const [m] = manifests;
  let calls = 0;
  const native = {status:'completed',receipt:'fixture-only'};
  const resolver = createResolver([{manifest:m,bindings:{browser:{
    revision:m.revision,schemaDigest:m.schemaDigest,offline:true,costUsd:0,
    invoke(input,grant) {calls++; assert.equal(input,'fixture'); assert.equal(grant,'local-grant'); return native;},
  }}}]);
  const plan={...m,route:'browser',required:['seek'],acceptedLosses:['editability']};
  assert.deepEqual(resolver.discover()[0].configuredRoutes,['browser']);
  for (const [patch, reason] of [
    [{route:'mcp'},'not_configured'], [{acceptedLosses:[]},'unapproved_loss'],
    [{revision:'0'.repeat(40)},'stale_pin'], [{required:['unknown']},'missing_feature'],
  ]) assert.deepEqual(await resolver.invoke({...plan,...patch}),{ok:false,reason});
  assert.equal(calls,0);
  const result=await resolver.invoke(plan,'fixture','local-grant');
  assert.equal(result.native,native);
  assert.deepEqual(result.losses,['editability']);
  assert.equal(calls,1);
});

test('route discovery preserves order, duplicate owners and per-route qualification', () => {
  const entries = [...manifests, manifests[0]].map(manifest => ({ manifest, bindings: {} }));
  const resolver = createResolver(entries);
  const full = resolver.discover([]);
  for (const route of new Set(manifests.flatMap(manifest => manifest.routes))) {
    assert.deepEqual(resolver.discover([], { route }), full.filter(entry => entry.manifest.routes.includes(route)));
  }
  assert.deepEqual(resolver.discover([], { route: 'unlisted' }), []);
});

test('the portable browser distribution contains the exact installed Base module and license', () => {
  const installed = new URL(import.meta.resolve('@agentic-base/views-react/record-links'));
  for (const [local, source] of [['record-links.mjs', installed], ['LICENSE', new URL('../LICENSE', installed)]]) {
    assert.deepEqual(readFileSync(new URL('../vendor/agentic-base/' + local, import.meta.url)), readFileSync(source));
  }
});

const {createHostedMcpGateway} = await import('agentic-gateway/provider-profiles');
const accountId = 'a'.repeat(32);
const legacyProjectRef = 'abcdefghijklmnopqrst';
const cfEndpoint = 'https://mcp.cloudflare.com/mcp';
const bpRegion = 'ap-southeast-1', bpWorkspace = 'ws_abc123', bpBranch = 'br_main_001';
const bpEndpoint = `https://mcp.supabase.bytepluses.com/mcp?region=${bpRegion}&workspace_id=${bpWorkspace}&branch_id=${bpBranch}&read_only=true&features=database`;
const bpSecondary = {provider: 'byteplus-supabase', tool: 'list_tables'};
const bpBinding = {provider: 'byteplus-supabase', region: bpRegion, workspace_id: bpWorkspace, branch_id: bpBranch};
const secondary = bpSecondary;
function freeGrant(effect) {
  return {effect, freeTier: true, providerHardCapUsd: 0, reservedCalls: 1, quotaDenied: true, remainingAfterReservation: 0,
    expiresAt: Date.now() + 60_000, bearerToken: 'fixture-' + effect.provider};
}

function hostedBindings(reserve = freeGrant) {
  return [{provider: 'cloudflare', accountId, reserve}, {...bpBinding, reserve}];
}
function jsonReply(id, result) {
  return Response.json({jsonrpc: '2.0', id, result});
}

test('one native tools/call per selection with exact protocol, endpoint, grant and scope', async () => {
  const effects = [], sent = [];
  const gateway = await createHostedMcpGateway(hostedBindings(effect => {
    effects.push(effect);
    return freeGrant(effect);
  }), {fetchImpl(url, options) {
    const wire = JSON.parse(options.body);
    const headers = new Headers(options.headers);
    const effect = effects.at(-1);
    assert.equal(url, effect.endpoint);
    assert.equal(options.redirect, 'error');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.method, 'POST');
    assert.equal(wire.method, 'tools/call');
    assert.equal(headers.get('mcp-method'), wire.method);
    assert.equal(headers.get('mcp-name'), wire.params.name);
    assert.equal(headers.get('mcp-protocol-version'), '2026-07-28');
    assert.equal(wire.params._meta['io.modelcontextprotocol/protocolVersion'], headers.get('mcp-protocol-version'));
    assert.equal(headers.get('authorization'), 'Bearer fixture-' + effect.provider);
    assert.equal(JSON.stringify(wire.params.arguments), effect.argumentsJson);
    sent.push([url, wire.params.name, wire.params.arguments]);
    return jsonReply(wire.id, {content: [{type: 'text', text: wire.params.name}]});
  }});

  const requests = [{tool: 'whoami'}, {provider: 'cloudflare', tool: 'docs', arguments: {query: 'Workers Free'}},
    {tool: 'search', arguments: {code: 'async () => Object.keys(spec.paths)'}},
    {tool: 'execute', arguments: {code: 'async () => accountId'}},
    {...secondary, arguments: {schemas: ['public'], verbose: true}},
    {...secondary, tool: 'list_extensions'}, {...secondary, tool: 'list_migrations'}];
  for (const request of requests) {
    const result = await gateway.callTool(request);
    assert.equal(result.content[0].text, request.tool);
  }
  assert.deepEqual(sent.map(row => row[0]), [cfEndpoint, cfEndpoint, cfEndpoint, cfEndpoint, bpEndpoint, bpEndpoint, bpEndpoint]);
  assert.deepEqual(sent[3][2], {code: 'async () => accountId', account_id: accountId});
  assert.deepEqual(sent[4][2], {region: bpRegion, workspace_id: bpWorkspace, branch_id: bpBranch,
    schemas: ['public'], verbose: true});
  const bpScope = `${bpRegion}/${bpWorkspace}/${bpBranch}`;
  assert.deepEqual(effects.map(effect => effect.scope), [accountId, accountId, accountId, accountId, bpScope, bpScope, bpScope]);
});

test('duplicate bindings, ambiguous selectors and out-of-scope tools refuse before reservation', async () => {
  let reserved = 0, sent = 0;
  const [cf, bp] = hostedBindings(() => { reserved++; });
  const options = {fetchImpl() { sent++; }};
  for (const duplicate of [[cf, cf], [bp, {...bp, branch_id: 'br_other'}]]) {
    await assert.rejects(createHostedMcpGateway(duplicate, options), /MCP_DUPLICATE_PROVIDER/);
  }
  for (const invalid of [{...bp, projectRef: legacyProjectRef}, {...cf, accountId: 'any'},
    {...bp, endpoint: cfEndpoint}, {...bp, read_only: false}, {...bp, provider: 'other'}]) {
    await assert.rejects(createHostedMcpGateway([invalid], options), /MCP_/);
  }
  await assert.rejects(createHostedMcpGateway([{provider: 'supabase', projectRef: legacyProjectRef, reserve() { reserved++; }}], options), /MCP_UNKNOWN_PROVIDER/);
  const gateway = await createHostedMcpGateway([cf, bp], options);
  const invalid = [{tool: 'list_tables'}, {tool: 'whoami', provider: null}, {...secondary, provider: undefined},
    {...secondary, provider: 'cloudflare'}, {...secondary, provider: 'supabase'},
    {...secondary, projectRef: undefined}, {...secondary, projectRef: 'z'.repeat(20)},
    {tool: 'whoami', projectRef: legacyProjectRef}, {...secondary, arguments: {project_id: legacyProjectRef}},
    {...secondary, arguments: {project_ref: legacyProjectRef}}, {...secondary, arguments: {schemas: [,]}},
    {...secondary, arguments: {verbose: 'true'}}, {...secondary, fallback: 'cloudflare'},
    {...secondary, endpoint: cfEndpoint}, {...secondary, read_only: false},
    ...['execute_sql', 'apply_migration', 'create_branch', 'execute', 'list_projects'].map(tool => ({...secondary, tool})),
    {tool: 'execute', arguments: {code: 'async () => accountId', account_id: 'b'.repeat(32)}}];
  for (const request of invalid) await assert.rejects(gateway.callTool(request), /MCP_/);
  for (const [bindings, request] of [[[bp], {tool: 'whoami'}], [[cf], secondary]]) {
    const partial = await createHostedMcpGateway(bindings, options);
    await assert.rejects(partial.callTool(request), /MCP_PROVIDER_UNAVAILABLE/);
  }
  assert.equal(reserved, 0);
  assert.equal(sent, 0);
});

test('byteplus-supabase binds region/workspace/branch, pins read_only URL, and injects scope into tool calls', async () => {
  const sent = [];
  const gateway = await createHostedMcpGateway([{...bpBinding, reserve: freeGrant}], {
    fetchImpl(url, options) {
      const wire = JSON.parse(options.body);
      sent.push([url, wire.params.name, wire.params.arguments]);
      return jsonReply(wire.id, {content: [{type: 'text', text: wire.params.name}]});
    },
  });
  await gateway.callTool({...bpSecondary, arguments: {schemas: ['public'], verbose: true}});
  await gateway.callTool({...bpSecondary, tool: 'list_extensions'});
  await gateway.callTool({...bpSecondary, tool: 'list_migrations'});
  assert.equal(sent[0][0], bpEndpoint);
  assert.deepEqual(sent[0][2], {region: bpRegion, workspace_id: bpWorkspace, branch_id: bpBranch,
    schemas: ['public'], verbose: true});
  assert.deepEqual(sent[1][2], {region: bpRegion, workspace_id: bpWorkspace, branch_id: bpBranch});
  assert.deepEqual(sent[2][2], {region: bpRegion, workspace_id: bpWorkspace, branch_id: bpBranch});
  for (const invalid of [
    {...bpBinding, region: 'bad-region'},
    {...bpBinding, workspace_id: ''},
    {...bpBinding, branch_id: 'x'.repeat(129)},
    {...bpBinding, projectRef: legacyProjectRef},
    {...bpBinding, read_only: false},
  ]) {
    await assert.rejects(createHostedMcpGateway([{...invalid, reserve: freeGrant}], {fetchImpl() {}}), /MCP_/);
  }
  for (const request of [
    {...bpSecondary, projectRef: legacyProjectRef},
    {...bpSecondary, projectId: 'x'},
    {...bpSecondary, tool: 'execute_sql'},
    {...bpSecondary, tool: 'whoami'},
    {...bpSecondary, arguments: {region: 'other'}},
  ]) {
    await assert.rejects(gateway.callTool(request), /MCP_/);
  }
});

test('self-hosted-mcp binds arbitrary HTTPS endpoint, host-pinned allowlist, and passes arguments through', async () => {
  const endpoint = 'https://mcp.example.com/functions/v1/mcp';
  const sent = [];
  const binding = {provider: 'self-hosted-mcp', endpoint, tools: ['whoami', 'list_records'], readOnly: true, reserve: freeGrant};
  const gateway = await createHostedMcpGateway([binding], {
    fetchImpl(url, options) {
      const wire = JSON.parse(options.body);
      const headers = new Headers(options.headers);
      sent.push([url, wire.params.name, wire.params.arguments, headers.get('authorization')]);
      return jsonReply(wire.id, {content: [{type: 'text', text: wire.params.name}]});
    }});
  await gateway.callTool({provider: 'self-hosted-mcp', tool: 'whoami'});
  await gateway.callTool({provider: 'self-hosted-mcp', tool: 'list_records', arguments: {limit: 10, cursor: 'abc'}});
  assert.equal(sent[0][0], endpoint);
  assert.equal(sent[0][1], 'whoami');
  assert.deepEqual(sent[0][2], {});
  assert.equal(sent[0][3], 'Bearer fixture-self-hosted-mcp');
  assert.deepEqual(sent[1][2], {limit: 10, cursor: 'abc'});
  for (const invalid of [
    {...binding, endpoint: 'http://mcp.example.com/mcp'}, {...binding, endpoint: 'not-a-url'},
    {...binding, tools: []}, {...binding, tools: ['bad name']}, {...binding, tools: ['1bad']},
    {...binding, tools: new Array(65).fill('t')}, {...binding, projectRef: 'x'},
  ]) await assert.rejects(createHostedMcpGateway([invalid], {fetchImpl() {}}), /MCP_/);
  for (const request of [
    {provider: 'self-hosted-mcp', tool: 'execute_sql'},
    {provider: 'self-hosted-mcp', tool: 'whoami', projectRef: 'x'},
    {provider: 'self-hosted-mcp', tool: 'whoami', projectId: 'y'},
  ]) await assert.rejects(gateway.callTool(request), /MCP_/);
});

test('only a current, exact, free-plan, provider-capped one-call reservation can dispatch', async () => {
  for (const changes of [{quotaDenied: false}, {remainingAfterReservation: undefined}, {remainingAfterReservation: -1}, {effect: {}}, {freeTier: undefined}, {freeTier: false}, {providerHardCapUsd: undefined},
    {providerHardCapUsd: '0'}, {providerHardCapUsd: 0.01}, {reservedCalls: 0}, {reservedCalls: 2},
    {expiresAt: 0}, {expiresAt: Infinity}, {bearerToken: ''}]) {
    let sent = 0;
    const gateway = await createHostedMcpGateway(hostedBindings(effect => ({...freeGrant(effect), ...changes})),
      {fetchImpl() { sent++; }});
    const cfOnly = 'quotaDenied' in changes || 'remainingAfterReservation' in changes;
    for (const request of [{tool: 'whoami'}, ...cfOnly ? [] : [secondary]]) await assert.rejects(gateway.callTool(request), /MCP_/);
    assert.equal(sent, 0);
  }
});

test('concurrent calls cannot reuse an earlier reservation or change the admitted request', async () => {
  const {promise, resolve} = Promise.withResolvers();
  let firstGrant, reservations = 0, sent = 0;
  const gateway = await createHostedMcpGateway(hostedBindings(async effect => {
    reservations++;
    firstGrant ??= freeGrant(effect);
    await promise;
    return firstGrant;
  }), {fetchImpl(url, options) {
    sent++;
    assert.equal(url, bpEndpoint);
    const wire = JSON.parse(options.body);
    assert.deepEqual(wire.params.arguments, {region: bpRegion, workspace_id: bpWorkspace, branch_id: bpBranch,
      schemas: ['public']});
    return jsonReply(wire.id, {content: []});
  }});
  const request = {...secondary, arguments: {schemas: ['public']}};
  const first = gateway.callTool(request), second = gateway.callTool(request);
  request.provider = 'cloudflare';
  request.arguments.schemas[0] = 'private';
  resolve();
  assert.deepEqual(await first, {content: []});
  await assert.rejects(second, /MCP_ZERO_COST_RESERVATION_REQUIRED/);
  assert.equal(reservations, 2);
  assert.equal(sent, 1);
});

test('refusals, quota, disconnects, protocol errors and tool errors never try the other provider', async () => {
  for (const request of [{tool: 'whoami'}, secondary]) {
    const provider = request.provider ?? 'cloudflare';
    for (const failure of ['reserve', 'disconnect', 'timeout', '401', '429', '503', 'mismatch', 'rpc', 'tool']) {
      const reserved = [], sent = [];
      const gateway = await createHostedMcpGateway(hostedBindings(effect => {
        reserved.push(effect.provider);
        if (failure === 'reserve') throw Error('denied');
        return freeGrant(effect);
      }), {fetchImpl(url, options) {
        sent.push(url);
        const {id} = JSON.parse(options.body);
        if (failure === 'disconnect') throw TypeError('connection lost');
        if (failure === 'timeout') throw new DOMException('deadline', 'TimeoutError');
        if (failure === 'mismatch') return jsonReply('another-request', {});
        if (failure === 'rpc') return Response.json({jsonrpc: '2.0', id, error: {code: -32602, message: 'refused'}});
        if (failure === 'tool') return jsonReply(id, {isError: true, content: []});
        return new Response(null, {status: Number(failure)});
      }});
      if (failure === 'tool') assert.deepEqual(await gateway.callTool(request), {isError: true, content: []});
      else await assert.rejects(gateway.callTool(request));
      assert.deepEqual(reserved, [provider]);
      assert.deepEqual(sent, failure === 'reserve' ? [] : [provider === 'cloudflare' ? cfEndpoint : bpEndpoint]);
    }
  }
});

test('a real Fetch transport refuses redirects and accepts request-scoped JSON and SSE on loopback', async t => {
  const {createServer} = await import('node:http');
  const {once} = await import('node:events');
  const paths = [];
  let mode = 'json';
  const server = createServer(async (req, res) => {
    paths.push(req.url);
    let body = '';
    for await (const chunk of req) body += chunk;
    if (mode === 'redirect') {
      res.writeHead(307, {location: '/wrong-provider'}).end();
      return;
    }
    const {id} = JSON.parse(body);
    const rpc = JSON.stringify({jsonrpc: '2.0', id, result: {content: [{type: 'text', text: 'fixture'}]}});
    if (mode === 'json') res.writeHead(200, {'content-type': 'application/json'}).end(rpc);
    else {
      res.writeHead(200, {'content-type': 'text/event-stream'});
      res.write(': keepalive\n\ndata: {"jsonrpc":"2.0","method":"notifications/progress"}\n\n');
      res.write('event: message\r');
      setImmediate(() => res.write('\ndata: ' + rpc + '\r\n\r\n'));
      // The client must finish and close the body as soon as the result arrives.
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); return new Promise(resolve => server.close(resolve)); });
  const origin = 'http://127.0.0.1:' + server.address().port;
  const gateway = await createHostedMcpGateway(hostedBindings(), {fetchImpl(url, options) {
    return fetch(origin + (url === cfEndpoint ? '/cloudflare' : '/byteplus'), options);
  }});
  assert.equal((await gateway.callTool({tool: 'whoami'})).content[0].text, 'fixture');
  mode = 'sse';
  assert.equal((await gateway.callTool(secondary)).content[0].text, 'fixture');
  mode = 'redirect';
  await assert.rejects(gateway.callTool(secondary));
  assert.deepEqual(paths, ['/cloudflare', '/byteplus', '/byteplus']);
});

test('malformed, oversized, and unfinished replies fail closed on the selected route', async () => {
  const rpc = (id, fields) => Response.json({jsonrpc: '2.0', id, ...fields});
  for (const reply of [
    id => rpc(id, {result: {}, error: {code: -1}}),
    id => rpc(id, {result: {}}),
    id => rpc(id, {result: {resultType: 'future', content: []}}),
    () => new Response('content', {headers: {'content-type': 'text/html'}}),
    () => new Response(' ', {headers: {'content-type': 'text/event-stream'}}),
    () => new Response('x'.repeat(480_001), {headers: {'content-type': 'application/json'}}),
  ]) {
    const calls = [];
    const gateway = await createHostedMcpGateway(hostedBindings(), {fetchImpl(url, {body}) {
      calls.push(url);
      return reply(JSON.parse(body).id);
    }});
    await assert.rejects(gateway.callTool(secondary), /MCP_/);
    assert.deepEqual(calls, [bpEndpoint]);
  }
  const input = {resultType: 'input_required', inputRequests: {approval: {method: 'elicitation/create'}}};
  let count = 0;
  const gateway = await createHostedMcpGateway(hostedBindings(), {fetchImpl(url, {body}) {
    count++;
    return rpc(JSON.parse(body).id, {result: input});
  }});
  assert.deepEqual(await gateway.callTool({tool: 'whoami'}), input);
  assert.equal(count, 1);
});

test('cancellation during reservation stops dispatch and a pre-aborted call skips reservation', async () => {
  const controller = new AbortController();
  let reserved = 0;
  const gateway = await createHostedMcpGateway(hostedBindings(effect => {
    reserved++;
    controller.abort();
    return freeGrant(effect);
  }), {fetchImpl() { assert.fail('aborted request dispatched'); }});
  for (const request of [secondary, {tool: 'whoami'}]) {
    await assert.rejects(gateway.callTool(request, {signal: controller.signal}), {name: 'AbortError'});
  }
  assert.equal(reserved, 1);
});

const mapsEndpoint = 'https://mapstools.googleapis.com/mcp';
const mapsProject = 'maps-demo-project';
const mapsScope = 'https://www.googleapis.com/auth/maps-platform.mapstools';

test('google-maps hosted MCP routes both X-Goog-Api-Key and OAuth Bearer with SKU-aware $0 reservation', async () => {
  const effects = [], wireHeaders = [];
  let useOAuth = false;
  const gateway = await createHostedMcpGateway([
    {provider: 'google-maps', projectId: mapsProject, userProject: mapsProject, reserve(effect) {
      effects.push(effect);
      const base = {effect, freeTier: true, providerHardCapUsd: 0, reservedCalls: 1, expiresAt: Date.now() + 60_000};
      return useOAuth
        ? {...base, bearerToken: 'ya29.fixture-maps-token', oauthScope: mapsScope}
        : {...base, apiKey: 'AIzaSyFixtureDemoKey12345', bearerToken: undefined, oauthScope: undefined};
    }},
  ], {fetchImpl(url, options) {
    assert.equal(url, mapsEndpoint);
    assert.equal(options.redirect, 'error');
    assert.equal(options.credentials, 'omit');
    const headers = new Headers(options.headers);
    const wire = JSON.parse(options.body);
    assert.equal(headers.get('mcp-protocol-version'), '2026-07-28');
    assert.equal(headers.get('mcp-method'), 'tools/call');
    assert.equal(headers.get('mcp-name'), wire.params.name);
    assert.equal(headers.get('x-goog-user-project'), mapsProject);
    wireHeaders.push({
      apiKey: headers.get('x-goog-api-key'),
      authorization: headers.get('authorization'),
    });
    return jsonReply(wire.id, {
      content: [{type: 'text', text: '{"results":[{"entity":{"place":"places/ChIJ123"}}]}'}],
      structuredContent: {results: [{entity: {place: 'places/ChIJ123'}, confidence: 'HIGH'}]},
    });
  }});

  const first = await gateway.callTool({
    provider: 'google-maps', projectId: mapsProject, tool: 'resolve_names',
    arguments: {queries: [{text: 'Gardens by the Bay'}], region_code: 'SG'},
  });
  assert.equal(first.structuredContent.results[0].entity.place, 'places/ChIJ123');
  useOAuth = true;
  await gateway.callTool({
    provider: 'google-maps', tool: 'search_places',
    arguments: {text_query: 'hawker centres in Singapore', page_size: 5},
  });
  assert.deepEqual(wireHeaders, [
    {apiKey: 'AIzaSyFixtureDemoKey12345', authorization: null},
    {apiKey: null, authorization: 'Bearer ya29.fixture-maps-token'},
  ]);
  assert.deepEqual(effects.map(e => [e.scope, e.tool, e.skuTier]), [
    [mapsProject, 'resolve_names', 'free_ids_only'],
    [mapsProject, 'search_places', 'essentials'],
  ]);
});

test('google-maps refuses unapproved Pro SKUs, dual/missing credentials, wrong OAuth scope and stored secrets', async () => {
  let reserved = 0, sent = 0;
  const fetchImpl = () => { sent++; throw new Error('unexpected network call'); };
  await assert.rejects(createHostedMcpGateway([
    {provider: 'google-maps', apiKey: 'secret-in-binding', reserve() {}},
  ], {fetchImpl}), /MCP_UNEXPECTED_FIELDS/);
  await assert.rejects(createHostedMcpGateway([
    {provider: 'google-maps', reserve() {}},
    {provider: 'google-maps', projectId: mapsProject, reserve() {}},
  ], {fetchImpl}), /MCP_DUPLICATE_PROVIDER/);

  const strictGateway = await createHostedMcpGateway([
    {provider: 'google-maps', reserve() { reserved++; throw new Error('should not reserve'); }},
  ], {fetchImpl});
  for (const proCall of [
    {provider: 'google-maps', tool: 'search_along_route', arguments: {text_query: 'coffee', retrieval_token: 'tok-1'}},
    {provider: 'google-maps', tool: 'search_places', arguments: {text_query: 'cafes', page_size: 6}},
    {provider: 'google-maps', tool: 'search_places', arguments: {text_query: 'cafes', include_extended_details: true}},
    {provider: 'google-maps', tool: 'compute_routes', arguments: {
      origin: {address: 'A'}, destination: {address: 'B'}, routing_preference: 'ROUTING_PREFERENCE_TRAFFIC_AWARE_OPTIMAL',
    }},
    {provider: 'google-maps', tool: 'lookup_weather', arguments: {
      location: {address: 'Tokyo'}, capabilities: ['POLLEN'],
    }},
  ]) {
    await assert.rejects(strictGateway.callTool(proCall), /MCP_PRO_SKU_UNAPPROVED/);
  }
  for (const invalidCall of [
    {provider: 'google-maps', tool: 'unknown_maps_tool', arguments: {}},
    {provider: 'google-maps', projectRef: legacyProjectRef, tool: 'resolve_names', arguments: {queries: [{text: 'A'}]}},
    {provider: 'google-maps', projectId: mapsProject, tool: 'resolve_names', arguments: {queries: [{text: 'A'}]}},
    {provider: 'google-maps', tool: 'lookup_weather', arguments: {location: {address: 'SG'}, capabilities: ['WEATHER'], hour: 9}},
  ]) {
    await assert.rejects(strictGateway.callTool(invalidCall), /MCP_/);
  }
  assert.equal(reserved, 0);

  for (const [authMode, badGrant, pattern] of [
    [undefined, {}, /MCP_CREDENTIAL_REQUIRED/],
    [undefined, {apiKey: 'AIzaSyFixtureDemoKey12345', bearerToken: 'tok'}, /MCP_AMBIGUOUS_CREDENTIALS/],
    [undefined, {apiKey: 'AIzaSyFixtureDemoKey12345', oauthScope: mapsScope}, /MCP_AMBIGUOUS_CREDENTIALS/],
    [undefined, {bearerToken: 'tok', oauthScope: 'https://www.googleapis.com/auth/cloud-platform'}, /MCP_INVALID_OAUTH_SCOPE/],
    ['api-key', {bearerToken: 'tok'}, /MCP_CREDENTIAL_MISMATCH/],
    ['oauth-bearer', {apiKey: 'AIzaSyFixtureDemoKey12345'}, /MCP_CREDENTIAL_MISMATCH/],
    [undefined, {apiKey: 'bad key with spaces'}, /MCP_API_KEY_REQUIRED/],
  ]) {
    const gw = await createHostedMcpGateway([{
      provider: 'google-maps', ...(authMode ? {authMode} : {}),
      reserve: effect => ({effect, freeTier: true, providerHardCapUsd: 0, reservedCalls: 1, expiresAt: Date.now() + 30_000, ...badGrant}),
    }], {fetchImpl});
    await assert.rejects(gw.callTool({
      provider: 'google-maps', tool: 'resolve_maps_urls', arguments: {urls: ['https://maps.app.goo.gl/abc123']},
    }), pattern);
  }
  assert.equal(sent, 0);

  let proSent = 0;
  const proGateway = await createHostedMcpGateway([{
    provider: 'google-maps', allowProSku: true,
    reserve: effect => { assert.equal(effect.skuTier, 'pro'); return {effect, freeTier: true, providerHardCapUsd: 0, reservedCalls: 1, quotaDenied: true, remainingAfterReservation: 0, expiresAt: Date.now() + 30_000, apiKey: 'AIzaSyDemoKeyCap0'}; },
  }], {fetchImpl(url, {body}) {
    proSent++;
    assert.equal(url, mapsEndpoint);
    return jsonReply(JSON.parse(body).id, {content: [{type: 'text', text: '{"summary":"ok","results":[]}'}]});
  }});
  const proReply = await proGateway.callTool({
    provider: 'google-maps', tool: 'search_along_route',
    arguments: {text_query: 'ev chargers', retrieval_token: 'route-token-1'},
  });
  assert.equal(proSent, 1);
  assert.match(proReply.content[0].text, /summary/);
});

test('google-maps enforces $0 hard-cap grants, SSE streamable HTTP, byte cap, redirects and AbortSignal', async t => {
  for (const badPatch of [
    {effect: {}}, {freeTier: false}, {providerHardCapUsd: 0.01}, {reservedCalls: 2}, {expiresAt: Date.now() - 1},
  ]) {
    let sent = 0;
    const gw = await createHostedMcpGateway([{
      provider: 'google-maps',
      reserve(effect) {
        return {
          effect, freeTier: true, providerHardCapUsd: 0, reservedCalls: 1,
          expiresAt: Date.now() + 30_000, apiKey: 'AIzaSyDemoKeyCap0', ...badPatch,
        };
      },
    }], {fetchImpl() { sent++; }});
    await assert.rejects(gw.callTool({
      provider: 'google-maps', tool: 'resolve_names', arguments: {queries: [{text: 'Merlion'}]},
    }), /MCP_/);
    assert.equal(sent, 0);
  }

  const sseGateway = await createHostedMcpGateway([{
    provider: 'google-maps',
    reserve: effect => ({effect, freeTier: true, providerHardCapUsd: 0, reservedCalls: 1, expiresAt: Date.now() + 5_000, apiKey: 'AIzaSyDemoKeyCap0'}),
  }], {fetchImpl(_url, {body, signal}) {
    assert.ok(signal instanceof AbortSignal);
    const {id} = JSON.parse(body);
    const sse = 'data: {"jsonrpc":"2.0","method":"notifications/progress"}\n\n' +
      'event: message\ndata: ' + JSON.stringify({jsonrpc: '2.0', id, result: {content: [{type: 'text', text: '{"entities":[]}'}]}} ) + '\n\n';
    return new Response(sse, {headers: {'content-type': 'text/event-stream'}});
  }});
  const sseOut = await sseGateway.callTool({
    provider: 'google-maps', tool: 'resolve_maps_urls', arguments: {urls: ['https://maps.app.goo.gl/item']},
  });
  assert.equal(sseOut.content[0].text, '{"entities":[]}');

  const oversizedGateway = await createHostedMcpGateway([{
    provider: 'google-maps',
    reserve: effect => ({effect, freeTier: true, providerHardCapUsd: 0, reservedCalls: 1, expiresAt: Date.now() + 30_000, apiKey: 'AIzaSyDemoKeyCap0'}),
  }], {fetchImpl() {
    return new Response('x'.repeat(480_001), {headers: {'content-type': 'application/json'}});
  }});
  await assert.rejects(oversizedGateway.callTool({
    provider: 'google-maps', tool: 'resolve_names', arguments: {queries: [{text: 'Merlion'}]},
  }), /MCP_RESPONSE_TOO_LARGE/);

  const aborted = new AbortController();
  aborted.abort();
  let abortReserved = 0;
  const abortGateway = await createHostedMcpGateway([{
    provider: 'google-maps', reserve() { abortReserved++; },
  }], {fetchImpl() {}});
  await assert.rejects(abortGateway.callTool({
    provider: 'google-maps', tool: 'resolve_names', arguments: {queries: [{text: 'Merlion'}]},
  }, {signal: aborted.signal}), {name: 'AbortError'});
  assert.equal(abortReserved, 0);

  const {createServer} = await import('node:http');
  const {once} = await import('node:events');
  const server = createServer((_req, res) => res.writeHead(302, {location: '/redirected'}).end());
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); return new Promise(resolve => server.close(resolve)); });
  const redirectGateway = await createHostedMcpGateway([{
    provider: 'google-maps',
    reserve: effect => ({effect, freeTier: true, providerHardCapUsd: 0, reservedCalls: 1, expiresAt: Date.now() + 30_000, apiKey: 'AIzaSyDemoKeyCap0'}),
  }], {fetchImpl(_url, options) {
    return fetch('http://127.0.0.1:' + server.address().port + '/mcp', options);
  }});
  await assert.rejects(redirectGateway.callTool({
    provider: 'google-maps', tool: 'resolve_names', arguments: {queries: [{text: 'Merlion'}]},
  }));
});

test('resolver.invoke and presets.select honor AbortSignal before and during async dispatch', async () => {
  const { openPresetCatalog, sha256Text } = await import('../presets.mjs');
  const [m] = manifests;
  let calls = 0;
  const controller = new AbortController();
  const resolver = createResolver([{ manifest: m, bindings: { browser: {
    revision: m.revision, schemaDigest: m.schemaDigest, offline: true, costUsd: 0,
    async invoke(_input, _grant, options) {
      calls++;
      assert.equal(options.signal, controller.signal);
      controller.abort();
      return { status: 'completed' };
    },
  } } }]);
  const plan = { ...m, route: 'browser', required: ['seek'], acceptedLosses: ['editability'] };
  await assert.rejects(resolver.invoke(plan, 'fixture', 'grant', { signal: controller.signal }), { name: 'AbortError' });
  await assert.rejects(resolver.invoke(plan, 'fixture', 'grant', { signal: controller.signal }), { name: 'AbortError' });
  assert.equal(calls, 1);

  const body = 'preset prompt text';
  const bodyDigest = await sha256Text(body);
  const indexText = JSON.stringify({ schema: 'gateway/preset-index/v1',
    source: { revision: 'a'.repeat(40), digest: 'b'.repeat(64) },
    presets: [{ id: 'demo', slash_command: '/demo', bodyDigest }] });
  const presets = await openPresetCatalog(indexText, {
    revision: 'a'.repeat(40), indexDigest: await sha256Text(indexText), sourceDigest: 'b'.repeat(64) });
  let reads = 0;
  await assert.rejects(presets.select('demo', () => { reads++; return body; }, { signal: controller.signal }), { name: 'AbortError' });
  assert.equal(reads, 0);
  const mid = new AbortController();
  await assert.rejects(presets.select('demo', async (_digest, opts) => {
    reads++; assert.equal(opts.signal, mid.signal); mid.abort(); return body;
  }, { signal: mid.signal }), { name: 'AbortError' });
  assert.equal(reads, 1);
});
