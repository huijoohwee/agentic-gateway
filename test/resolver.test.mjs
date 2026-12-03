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
const projectRef = 'abcdefghijklmnopqrst';
const cfEndpoint = 'https://mcp.cloudflare.com/mcp';
const sbEndpoint = 'https://mcp.supabase.com/mcp?project_ref=' + projectRef + '&read_only=true&features=database';
const secondary = {provider: 'supabase', projectRef, tool: 'list_tables'};

function freeGrant(effect) {
  return {effect, freeTier: true, providerHardCapUsd: 0, reservedCalls: 1,
    expiresAt: Date.now() + 60_000, bearerToken: 'fixture-' + effect.provider};
}

function hostedBindings(reserve = freeGrant) {
  return [{provider: 'cloudflare', accountId, reserve}, {provider: 'supabase', projectRef, reserve}];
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
  assert.deepEqual(sent.map(row => row[0]), [cfEndpoint, cfEndpoint, cfEndpoint, cfEndpoint, sbEndpoint, sbEndpoint, sbEndpoint]);
  assert.deepEqual(sent[3][2], {code: 'async () => accountId', account_id: accountId});
  assert.deepEqual(sent[4][2], {schemas: ['public'], verbose: true});
  assert.deepEqual(effects.map(effect => effect.scope), [accountId, accountId, accountId, accountId, projectRef, projectRef, projectRef]);
});

test('duplicate bindings, ambiguous selectors and out-of-scope tools refuse before reservation', async () => {
  let reserved = 0, sent = 0;
  const [cf, sb] = hostedBindings(() => { reserved++; });
  const options = {fetchImpl() { sent++; }};
  for (const duplicate of [[cf, cf], [sb, {...sb, projectRef: 'z'.repeat(20)}]]) {
    await assert.rejects(createHostedMcpGateway(duplicate, options), /MCP_DUPLICATE_PROVIDER/);
  }
  for (const invalid of [{...sb, projectRef: projectRef + '&read_only=false'}, {...cf, accountId: 'any'},
    {...sb, endpoint: cfEndpoint}, {...sb, read_only: false}, {...sb, provider: 'other'}]) {
    await assert.rejects(createHostedMcpGateway([invalid], options), /MCP_/);
  }
  const gateway = await createHostedMcpGateway([cf, sb], options);
  const invalid = [{tool: 'list_tables'}, {tool: 'whoami', provider: null}, {...secondary, provider: undefined},
    {...secondary, provider: 'cloudflare'}, {...secondary, projectRef: undefined}, {...secondary, projectRef: 'z'.repeat(20)},
    {tool: 'whoami', projectRef}, {...secondary, arguments: {project_id: projectRef}},
    {...secondary, arguments: {project_ref: projectRef}}, {...secondary, arguments: {schemas: [,]}},
    {...secondary, arguments: {verbose: 'true'}}, {...secondary, fallback: 'cloudflare'},
    {...secondary, endpoint: cfEndpoint}, {...secondary, read_only: false},
    ...['execute_sql', 'apply_migration', 'create_branch', 'execute', 'list_projects'].map(tool => ({...secondary, tool})),
    {tool: 'execute', arguments: {code: 'async () => accountId', account_id: 'b'.repeat(32)}}];
  for (const request of invalid) await assert.rejects(gateway.callTool(request), /MCP_/);
  for (const [bindings, request] of [[[sb], {tool: 'whoami'}], [[cf], secondary]]) {
    const partial = await createHostedMcpGateway(bindings, options);
    await assert.rejects(partial.callTool(request), /MCP_PROVIDER_UNAVAILABLE/);
  }
  assert.equal(reserved, 0);
  assert.equal(sent, 0);
});

test('only a current, exact, free-plan, provider-capped one-call reservation can dispatch', async () => {
  for (const changes of [{effect: {}}, {freeTier: undefined}, {freeTier: false}, {providerHardCapUsd: undefined},
    {providerHardCapUsd: '0'}, {providerHardCapUsd: 0.01}, {reservedCalls: 0}, {reservedCalls: 2},
    {expiresAt: 0}, {expiresAt: Infinity}, {bearerToken: ''}]) {
    let sent = 0;
    const gateway = await createHostedMcpGateway(hostedBindings(effect => ({...freeGrant(effect), ...changes})),
      {fetchImpl() { sent++; }});
    for (const request of [{tool: 'whoami'}, secondary]) await assert.rejects(gateway.callTool(request), /MCP_/);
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
    assert.equal(url, sbEndpoint);
    const wire = JSON.parse(options.body);
    assert.deepEqual(wire.params.arguments, {schemas: ['public']});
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
      assert.deepEqual(sent, failure === 'reserve' ? [] : [provider === 'cloudflare' ? cfEndpoint : sbEndpoint]);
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
    return fetch(origin + (url === cfEndpoint ? '/cloudflare' : '/supabase'), options);
  }});
  assert.equal((await gateway.callTool({tool: 'whoami'})).content[0].text, 'fixture');
  mode = 'sse';
  assert.equal((await gateway.callTool(secondary)).content[0].text, 'fixture');
  mode = 'redirect';
  await assert.rejects(gateway.callTool(secondary));
  assert.deepEqual(paths, ['/cloudflare', '/supabase', '/supabase']);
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
    assert.deepEqual(calls, [sbEndpoint]);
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
