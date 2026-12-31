import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { CORPORATE_ENTITY_CAVEAT } from '../connectors/open-data-catalog.mjs';
import { GATEWAY_PROFILE_IDS } from '../mcp/profiles.mjs';
import { createGatewayMcpServer, MODERN_PROTOCOL_VERSION } from '../mcp/server.mjs';

const ROOT_DIR = fileURLToPath(new URL('..', import.meta.url));
const MODERN_META = Object.freeze({
  'io.modelcontextprotocol/protocolVersion': MODERN_PROTOCOL_VERSION,
  'io.modelcontextprotocol/clientCapabilities': {},
});

test('Tier-1 offline open-data tools, MRT/LRT lookup, profiles, resources, and analytical prompts work at $0', async () => {
  const server = createGatewayMcpServer();

  // Verify every --profile subsets tools cleanly while keeping readOnlyHint/idempotentHint annotations intact
  for (const profileId of GATEWAY_PROFILE_IDS) {
    const scoped = createGatewayMcpServer({ profile: profileId, enableOpenData: true });
    const tools = scoped.listTools();
    assert.ok(tools.length >= 4, `profile ${profileId} should expose >= 4 tools`);
    for (const tool of tools) {
      assert.equal(tool.annotations.readOnlyHint, true);
      assert.equal(tool.annotations.destructiveHint, false);
      assert.equal(tool.annotations.idempotentHint, true);
    }
  }

  const profileList = await server.callTool('gateway.profiles.list', {});
  assert.equal(profileList.count, 10);
  assert.equal(profileList.activeProfile, 'all');

  const rec = await server.callTool('gateway.tools.recommend', {
    query: 'Compare HDB resale prices, mortgage stress test, and nearest MRT station',
  });
  assert.equal(rec.deterministic, true);
  assert.equal(rec.llmInvoked, false);
  assert.equal(rec.networkDispatched, false);
  assert.ok(rec.recommendations.some(r => r.tool === 'gateway.open_data.finance_calculator'));

  const catalogSummary = await server.callTool('gateway.open_data.catalog', { section: 'acra_shards' });
  assert.equal(catalogSummary.count, 27);
  assert.equal(catalogSummary.caveat, CORPORATE_ENTITY_CAVEAT);

  const builtLta = await server.callTool('gateway.open_data.build_request', {
    provider: 'lta_datamall',
    operation: 'bus_arrival',
    params: { busStopCode: '83139' },
  });
  assert.equal(builtLta.networkDispatched, false);
  assert.equal(builtLta.request.credentialEnv, 'LTA_ACCOUNT_KEY');

  const projectedSingStat = await server.callTool('gateway.open_data.project_wire', {
    provider: 'singstat_tabledata',
    operation: 'tabledata',
    wire: JSON.stringify({
      Data: {
        id: 'M085851',
        uom: 'Number',
        row: [{ rowNo: '1', rowText: 'Total Business Formations', columns: [{ key: '2026-02', value: '4820' }] }],
      },
    }),
  });
  assert.equal(projectedSingStat.returnedCount, 1);
  assert.equal(projectedSingStat.provenance.sourceId, 'M085851');

  const nearestRail = await server.callTool('gateway.open_data.rail_stations', {
    action: 'nearest',
    latitude: 1.2845,
    longitude: 103.8515,
    maxMeters: 1500,
    limit: 3,
  });
  assert.ok(nearestRail.count >= 1);
  assert.equal(nearestRail.nearest[0].station.name, 'Raffles Place');

  const seriesRes = await server.callTool('gateway.open_data.series_analyze', {
    mode: 'summary',
    values: [2.4, 2.6, 2.8, 3.0],
  });
  assert.equal(seriesRes.summary.mean, 2.7);

  const finRes = await server.callTool('gateway.open_data.finance_calculator', {
    mode: 'amortisation',
    principal: 400_000,
    annualRatePct: 2.6,
    years: 25,
  });
  assert.ok(finRes.periodicPayment > 1800 && finRes.periodicPayment < 1820);

  // Read-only open-data resources & analytical prompts
  for (const uri of ['gateway://open-data/sources', 'gateway://open-data/profiles']) {
    const read = await server.handleRequest({
      jsonrpc: '2.0',
      id: uri,
      method: 'resources/read',
      params: { uri, _meta: MODERN_META },
    });
    const parsed = JSON.parse(read.result.contents[0].text);
    assert.equal(parsed.authority, false);
    assert.equal(parsed.costUsd, 0);
  }

  const promptReply = await server.handleRequest({
    jsonrpc: '2.0',
    id: 'p1',
    method: 'prompts/get',
    params: {
      name: 'open-data-entity-brief',
      arguments: { entity: '202012345A' },
      _meta: MODERN_META,
    },
  });
  assert.match(promptReply.result.messages[0].content.text, /solvency/);
});

test('Tier-2 live open-data tools enforce $0 provenance, caveats, and clean missing_credential errors', async () => {
  const sent = [];
  const fetchMock = async (url, init) => {
    sent.push(init.headers);
    const u = new URL(url);
    if (u.origin === 'https://data.gov.sg') {
      return new Response(JSON.stringify({
        success: true,
        result: {
          resource_id: u.searchParams.get('resource_id'),
          total: 1,
          records: [{ month: '2026-03', uen: '202012345A', entity_name: 'EXAMPLE PTE LTD', resale_price: '550000' }],
        },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (u.origin === 'https://api-open.data.gov.sg') {
      return new Response(JSON.stringify({
        code: 0,
        data: { items: [{ timestamp: '2026-05-01T08:00:00+08:00', readings: { psi_twenty_four_hourly: { national: 42 } } }] },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (u.origin === 'https://tablebuilder.singstat.gov.sg') {
      return new Response(JSON.stringify({
        Data: { id: 'M085851', uom: 'Number', row: [{ rowNo: '1', rowText: 'Total', columns: [{ key: '2026-01', value: '5000' }, { key: '2026-02', value: '5120' }] }] },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (u.origin === 'https://www.onemap.gov.sg') {
      return new Response(JSON.stringify({
        found: 1,
        results: [{ SEARCHVAL: 'RAFFLES PLACE MRT', LATITUDE: '1.2841', LONGITUDE: '103.8514' }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (u.origin === 'https://datamall2.mytransport.sg') {
      return new Response(JSON.stringify({
        BusStopCode: '83139',
        Services: [{ ServiceNo: '15', NextBus: { EstimatedArrival: '2026-05-01T08:05:00+08:00' } }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const unauthedServer = createGatewayMcpServer({ enableOpenData: true, env: {}, fetchImpl: fetchMock });

  const portal = await unauthedServer.callTool('gateway.open_data.portal_query', {
    mode: 'datastore_search',
    dataset: 'hdb_resale_prices',
    limit: 5,
  });
  assert.equal(portal.returnedCount, 1);
  assert.equal(portal.provenance.costUsd, 0);

  const corp = await unauthedServer.callTool('gateway.open_data.corporate_lookup', {
    action: 'uen_lookup',
    uen: '202012345A',
  });
  assert.ok(corp.provenance.caveats.includes(CORPORATE_ENTITY_CAVEAT));

  const envReading = await unauthedServer.callTool('gateway.open_data.realtime_environment', { feed: 'psi' });
  assert.equal(envReading.returnedCount, 1);

  const singstat = await unauthedServer.callTool('gateway.open_data.singstat_query', {
    table: 'business_formations',
    periods: 1,
  });
  assert.equal(singstat.records[0].columns.length, 1);

  assert.equal(sent.length, 4);
  for (const headers of sent) assert.equal(headers['User-Agent'], 'agentic-gateway/0.1.0 (+https://github.com/huijoohwee/agentic-gateway)');

  await assert.rejects(unauthedServer.callTool('gateway.open_data.onemap_query', { operation: 'search', query: 'Raffles Place' }),
    { code: 'missing_credential' });
  assert.equal(sent.length, 4);
  const { request } = await unauthedServer.callTool('gateway.open_data.build_request', {
    provider: 'onemap', operation: 'search', params: { query: 'Raffles Place' },
  });
  assert.deepEqual([request.authTier, request.credentialRequired, request.credentialEnv], ['free-api-key', true, 'ONEMAP_API_TOKEN']);
  assert.deepEqual(request.symbolicHeaders, { Authorization: { env: 'ONEMAP_API_TOKEN', required: true } });
  const { sources } = await unauthedServer.callTool('gateway.open_data.catalog', { section: 'sources' });
  assert.equal(sources.find(source => source.id === 'onemap').authTier, 'free-api-key');

  // Missing LTA_ACCOUNT_KEY and ONEMAP_API_TOKEN return structured missing_credential errors
  const missingLta = await unauthedServer.handleRequest({
    jsonrpc: '2.0',
    id: 'm-lta',
    method: 'tools/call',
    params: {
      name: 'gateway.open_data.lta_query',
      arguments: { operation: 'bus_arrival', busStopCode: '83139' },
      _meta: MODERN_META,
    },
  });
  assert.equal(missingLta.result.isError, true);
  assert.equal(missingLta.result.structuredContent.code, 'missing_credential');

  const missingOnemap = await unauthedServer.handleRequest({
    jsonrpc: '2.0',
    id: 'm-om',
    method: 'tools/call',
    params: {
      name: 'gateway.open_data.onemap_query',
      arguments: { operation: 'reverse_geocode', latitude: 1.2841, longitude: 103.8514 },
      _meta: MODERN_META,
    },
  });
  assert.equal(missingOnemap.result.isError, true);
  assert.equal(missingOnemap.result.structuredContent.code, 'missing_credential');

  // With LTA_ACCOUNT_KEY configured on server env, LTA query succeeds
  const authedServer = createGatewayMcpServer({
    enableOpenData: true,
    env: { LTA_ACCOUNT_KEY: 'test-lta-key', ONEMAP_API_TOKEN: 'test-onemap-token' },
    fetchImpl: fetchMock,
  });
  const ltaOk = await authedServer.callTool('gateway.open_data.lta_query', {
    operation: 'bus_arrival',
    busStopCode: '83139',
  });
  assert.equal(ltaOk.returnedCount, 1);
  const onemapSearch = await authedServer.callTool('gateway.open_data.onemap_query', { operation: 'search', query: 'Raffles Place' });
  assert.equal(onemapSearch.returnedCount, 1);
  assert.equal(sent.at(-1).Authorization, 'test-onemap-token');
});

test('portable SKILL.md assets and multi-host plugin/registry manifests obey strict bounds', () => {
  const skillSlugs = readdirSync(join(ROOT_DIR, 'skills'));
  assert.deepEqual(skillSlugs.sort(), ['gateway-mcp', 'open-data-research', 'table-analysis']);

  for (const slug of skillSlugs) {
    const skillDir = join(ROOT_DIR, 'skills', slug);
    const skillPath = join(skillDir, 'SKILL.md');
    const raw = readFileSync(skillPath, 'utf8');
    const bytes = statSync(skillPath).size;
    const lines = raw.replace(/\n$/, '').split('\n').length;
    assert.ok(bytes < 8_192, `${slug}/SKILL.md exceeds 8,192 B`);
    assert.ok(lines <= 120, `${slug}/SKILL.md exceeds 120 lines (${lines})`);

    const fmMatch = /^---\n([\s\S]+?)\n---\n/.exec(raw);
    assert.ok(fmMatch, `${slug}/SKILL.md missing YAML frontmatter`);
    const fm = yaml.load(fmMatch[1]);
    assert.deepEqual(Object.keys(fm).sort(), ['description', 'name']);
    assert.equal(fm.name, slug);
    assert.ok(typeof fm.description === 'string' && fm.description.length > 10 && fm.description.length <= 1024);

    for (const linkMatch of raw.matchAll(/\]\((references\/[^)]+\.md)\)/g)) {
      const refRel = linkMatch[1];
      assert.equal(refRel.includes('..'), false);
      const refPath = join(skillDir, refRel);
      assert.ok(existsSync(refPath), `missing skill reference ${refRel}`);
      assert.ok(statSync(refPath).size < 8_192, `${refRel} exceeds 8,192 B`);
    }
  }

  for (const manifestRel of [
    'server.json',
    'plugins/agentic-gateway/plugin.json',
    '.claude-plugin/plugin.json',
    '.cursor-plugin/plugin.json',
    '.mcp.json',
  ]) {
    const parsed = JSON.parse(readFileSync(join(ROOT_DIR, manifestRel), 'utf8'));
    assert.ok(parsed && typeof parsed === 'object');
  }
  // An installed plugin runs from the user's project, so its server path must start at the plugin folder. The name matches
  // .mcp.json, which a host also loads, so that this entry replaces it.
  const plugin = JSON.parse(readFileSync(join(ROOT_DIR, '.claude-plugin/plugin.json'), 'utf8')).mcpServers;
  const project = JSON.parse(readFileSync(join(ROOT_DIR, '.mcp.json'), 'utf8')).mcpServers;
  assert.deepEqual(Object.keys(plugin), Object.keys(project));
  const [script, ...flags] = plugin.agentic_gateway.args, [projectScript, ...projectFlags] = project.agentic_gateway.args;
  assert.equal(script, '${CLAUDE_PLUGIN_ROOT}/' + projectScript);
  assert.deepEqual(flags, projectFlags);
  assert.ok(existsSync(join(ROOT_DIR, projectScript)));
  const srv = JSON.parse(readFileSync(join(ROOT_DIR, 'server.json'), 'utf8'));
  // The registry lists public endpoints only. Add a remote here once one is deployed.
  for (const remote of srv.remotes ?? []) assert.match(remote.url, /^https:\/\/(?!localhost|127\.|\[)/);
  const optCreds = srv._meta['io.modelcontextprotocol.registry/publisher-provided'].optionalCredentials;
  assert.equal(optCreds.length, 3);
  assert.ok(optCreds.every(c => c.isRequired === false && c.isSecret === true));
});
