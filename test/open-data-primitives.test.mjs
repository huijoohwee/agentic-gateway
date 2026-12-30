import assert from 'node:assert/strict';
import test from 'node:test';
import {
  alignNumericSeries,
  calculateAmortisation,
  calculateRepaymentHeadroom,
  deriveCategoryShares,
  deriveSeriesChanges,
  NON_ADVICE_FINANCE_CAVEAT,
  NON_CAUSATION_CAVEAT,
  normalizeCalendarPeriod,
  pearsonCorrelation,
  renderSparkline,
  stressTestRates,
  summarizeNumericSeries,
} from '../connectors/open-data-analytics.mjs';
import {
  buildProvenanceEnvelope,
  classifyOpenDataFreshness,
  createOpenDataCache,
  createOpenDataHttpClient,
  createSpacingGate,
  detectEnvelopeError,
  hashCacheScope,
} from '../connectors/open-data-http.mjs';

test('open-data-http enforces allowlisted origins, HTTP-200 error detection, byte caps, retry, and credential-isolated cache', async () => {
  let clock = 1_700_000_000_000;
  const cache = createOpenDataCache({ maxEntries: 4, maxBytes: 8192, now: () => clock });
  const calls = [];

  const client = createOpenDataHttpClient({
    allowedOrigins: ['https://api-open.data.gov.sg', 'https://datamall2.mytransport.sg'],
    cache,
    spacingMs: 0,
    maxBytes: 1024,
    maxRetries: 2,
    baseBackoffMs: 1,
    now: () => clock,
    sleep: async () => {},
    fetchImpl: async (url, init) => {
      calls.push({ url, headers: init.headers, redirect: init.redirect, credentials: init.credentials });
      if (url.includes('retry-once') && calls.length === 1) {
        return new Response('rate limit', { status: 429 });
      }
      if (url.includes('envelope-fail')) {
        return new Response(JSON.stringify({ code: 4001, errorMsg: 'Invalid date parameter' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('huge')) {
        return new Response(JSON.stringify({ blob: 'x'.repeat(2048) }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ code: 0, data: { ok: true, seq: calls.length } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    },
  });

  // SSRF / non-allowlisted origin and path traversal fail closed before fetch
  await assert.rejects(
    client.getJson({ origin: 'https://evil.example', path: '/v2/data' }),
    { code: 'OPEN_DATA_ORIGIN_FORBIDDEN' },
  );
  await assert.rejects(
    client.getJson({ origin: 'https://api-open.data.gov.sg', path: '/../secret' }),
    { code: 'OPEN_DATA_INVALID_PATH' },
  );
  assert.equal(calls.length, 0);

  // Bounded 429 retry succeeds on second attempt, then serves from TTL cache
  const first = await client.getJson({
    origin: 'https://api-open.data.gov.sg',
    path: '/v2/real-time/api/psi',
    query: { mode: 'retry-once' },
    ttlMs: 30_000,
  });
  assert.equal(first.cached, false);
  assert.equal(first.data.data.ok, true);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].redirect, 'manual');
  assert.equal(calls[0].credentials, 'omit');

  const second = await client.getJson({
    origin: 'https://api-open.data.gov.sg',
    path: '/v2/real-time/api/psi',
    query: { mode: 'retry-once' },
    ttlMs: 30_000,
  });
  assert.equal(second.cached, true);
  assert.equal(calls.length, 2);

  // Credential scope isolation prevents cross-key cache hits without storing raw keys
  const hashA = await hashCacheScope('lta:key-alpha');
  const hashB = await hashCacheScope('lta:key-beta');
  assert.notEqual(hashA, hashB);
  assert.equal(hashA.includes('key-alpha'), false);

  const authedA = await client.getJson({
    origin: 'https://datamall2.mytransport.sg',
    path: '/ltaodataservice/BusStops',
    headers: { AccountKey: 'key-alpha' },
    authScopeSecret: 'lta:key-alpha',
  });
  const authedB = await client.getJson({
    origin: 'https://datamall2.mytransport.sg',
    path: '/ltaodataservice/BusStops',
    headers: { AccountKey: 'key-beta' },
    authScopeSecret: 'lta:key-beta',
  });
  assert.equal(authedA.cached, false);
  assert.equal(authedB.cached, false);

  // HTTP 200 application error envelope and oversize response fail closed
  await assert.rejects(
    client.getJson({ origin: 'https://api-open.data.gov.sg', path: '/envelope-fail' }),
    { code: 'OPEN_DATA_UPSTREAM_ERROR' },
  );
  await assert.rejects(
    client.getJson({ origin: 'https://api-open.data.gov.sg', path: '/huge' }),
    { code: 'OPEN_DATA_RESPONSE_TOO_LARGE' },
  );
  assert.throws(() => detectEnvelopeError({ success: false, error: { message: 'bad query' } }), {
    code: 'OPEN_DATA_UPSTREAM_ERROR',
  });

  // Freshness thresholds & URL query stripping in provenance
  const refNow = Date.parse('2026-06-01T00:00:00Z');
  assert.equal(classifyOpenDataFreshness('2026-05-15', { nowMs: refNow }), 'fresh');
  assert.equal(classifyOpenDataFreshness('2025-11', { nowMs: refNow }), 'stale');
  assert.equal(classifyOpenDataFreshness('2023', { nowMs: refNow }), 'frozen');
  assert.equal(classifyOpenDataFreshness(null, { nowMs: refNow }), 'unknown');

  const prov = buildProvenanceEnvelope({
    publisher: 'SingStat',
    sourceId: 'M085851',
    sourceUrl: 'https://tablebuilder.singstat.gov.sg/api/table/tabledata/M085851?secret=1',
    freshness: 'fresh',
  });
  assert.equal(prov.costUsd, 0);
  assert.equal(prov.authority, false);
  assert.equal(prov.sourceUrl, 'https://tablebuilder.singstat.gov.sg/api/table/tabledata/M085851');
});

test('open-data-analytics computes stats, sparklines, period alignment, Pearson correlation, and finance scenarios', () => {
  const stats = summarizeNumericSeries([10, 20, 30, 40, 50]);
  assert.equal(stats.count, 5);
  assert.equal(stats.min, 10);
  assert.equal(stats.max, 50);
  assert.equal(stats.mean, 30);
  assert.equal(stats.median, 30);
  assert.equal(renderSparkline([10, 20, 30, 40]).length, 4);

  assert.equal(normalizeCalendarPeriod('2025 Mar', 'monthly'), '2025-03');
  assert.equal(normalizeCalendarPeriod('2025-03', 'quarterly'), '2025-Q1');
  assert.equal(normalizeCalendarPeriod('2025 2Q', 'quarterly'), '2025-Q2');
  assert.equal(normalizeCalendarPeriod('2025-Q4', 'annual'), '2025');
  assert.throws(() => normalizeCalendarPeriod('2025', 'monthly'), { code: 'ANALYTICS_PERIOD_TOO_COARSE' });

  const monthlyCpi = [
    { period: '2025-01', value: 100 },
    { period: '2025-02', value: 101 },
    { period: '2025-03', value: 102 },
    { period: '2025-04', value: 104 },
    { period: '2025-05', value: 105 },
    { period: '2025-06', value: 106 },
  ];
  const quarterlyGdp = [
    { period: '2025-Q1', value: 200 },
    { period: '2025-Q2', value: 210 },
    { period: '2025-Q3', value: 220 },
  ];
  const aligned = alignNumericSeries(monthlyCpi, quarterlyGdp, { frequency: 'quarterly', aggregation: 'mean' });
  assert.equal(aligned.count, 2);
  assert.equal(aligned.droppedCount, 1);
  assert.deepEqual(aligned.aligned, [
    { period: '2025-Q1', a: 101, b: 200 },
    { period: '2025-Q2', a: 105, b: 210 },
  ]);

  const corr = pearsonCorrelation([1, 2, 3, 4], [2, 4, 6, 8]);
  assert.equal(corr.r, 1);
  assert.equal(corr.caveat, NON_CAUSATION_CAVEAT);

  const changes = deriveSeriesChanges([
    { period: '2024', value: 100 },
    { period: '2025', value: 115 },
  ], { frequency: 'annual' });
  assert.equal(changes.latest.yoyDelta, 15);
  assert.equal(changes.latest.yoyPct, 15);

  const shares = deriveCategoryShares([{ label: 'F&B', value: 30 }, { label: 'Retail', value: 70 }]);
  assert.equal(shares.shares[0].sharePct, 30);
  assert.equal(shares.shares[1].sharePct, 70);

  const zeroRate = calculateAmortisation({ principal: 120_000, annualRatePct: 0, years: 10 });
  assert.equal(zeroRate.periodicPayment, 1000);
  assert.equal(zeroRate.totalInterest, 0);
  assert.equal(zeroRate.caveat, NON_ADVICE_FINANCE_CAVEAT);

  const stressed = stressTestRates({ principal: 500_000, years: 25, ratesPct: [2.6, 3.6, 4.5] });
  assert.equal(stressed.scenarios.length, 3);
  assert.ok(stressed.scenarios[2].periodicPayment > stressed.scenarios[0].periodicPayment);
  assert.equal(stressed.caveat, NON_ADVICE_FINANCE_CAVEAT);

  const headroom = calculateRepaymentHeadroom({
    grossMonthlyIncome: 10_000,
    existingMonthlyDebt: 1_000,
    proposedMonthlyPayment: 2_800,
  });
  assert.equal(headroom.withinMsr, true);
  assert.equal(headroom.withinTdsr, true);
  assert.equal(headroom.remainingMonthlyHeadroom, 1_700);
  assert.equal(headroom.caveat, NON_ADVICE_FINANCE_CAVEAT);
});

test('open-data-http refuses redirects and sends a user agent only when configured', async () => {
  const origin = 'https://tablebuilder.singstat.gov.sg';
  const seen = [];
  let cancelled = false;
  const client = createOpenDataHttpClient({ allowedOrigins: [origin], spacingMs: 0, cache: null, userAgent: 'gateway-test/1',
    fetchImpl: async (url, init) => {
      seen.push(init.headers);
      if (url.endsWith('/moved')) {
        const body = new ReadableStream({ cancel() { cancelled = true; } });
        return new Response(body, { status: 302, headers: { Location: 'https://elsewhere.example/' } });
      }
      return Response.json({ ok: true });
    } });
  await assert.rejects(client.getJson({ origin, path: '/moved' }), { code: 'OPEN_DATA_REDIRECT_REFUSED', status: 302 });
  assert.equal(seen.length, 1);
  assert.equal(cancelled, true);
  assert.equal(seen[0]['User-Agent'], 'gateway-test/1');
  await client.getJson({ origin, path: '/ok', headers: { 'user-agent': 'caller/2' } });
  assert.equal(seen[1]['user-agent'], 'caller/2');
  assert.equal('User-Agent' in seen[1], false);
  assert.throws(() => createOpenDataHttpClient({ allowedOrigins: [origin], userAgent: 'bad\nvalue' }), { code: 'OPEN_DATA_INVALID_USER_AGENT' });

  let plain;
  await createOpenDataHttpClient({ allowedOrigins: [origin], spacingMs: 0, cache: null,
    fetchImpl: async (_url, init) => { plain = init.headers; return Response.json({}); } }).getJson({ origin, path: '/ok' });
  assert.deepEqual(plain, { Accept: 'application/json' });
});

test('createSpacingGate gives each call its own slot and timer', async () => {
  const waits = [];
  let release;
  const gate = createSpacingGate({ minIntervalMs: 100, now: () => 1_000,
    sleep: ms => { waits.push(ms); return waits.length === 1 ? new Promise(resolve => { release = resolve; }) : Promise.resolve(); } });
  await gate.schedule();
  const stalled = gate.schedule();
  await gate.schedule();
  assert.deepEqual(waits, [100, 200]);
  release();
  await stalled;
  await assert.rejects(gate.schedule(AbortSignal.abort()), { name: 'AbortError' });
});

test('open-data-http paces requests inside a source quota and waits out a reported limit', async () => {
  const origin = 'https://api-open.data.gov.sg';
  let clock = 0;
  const sent = [];
  let limited = false;
  const client = createOpenDataHttpClient({ allowedOrigins: [origin], spacingMs: 0, cache: null,
    quotas: { [origin]: { limit: 2, windowMs: 1_000, maxWaitMs: 1_500 } },
    now: () => clock, sleep: async ms => { clock += ms; },
    fetchImpl: async () => {
      sent.push(clock);
      if (limited) { limited = false; return new Response('', { status: 429 }); }
      return Response.json({ ok: true });
    } });
  for (let i = 0; i < 3; i += 1) await client.getJson({ origin, path: '/a' });
  assert.deepEqual(sent, [0, 0, 1_000]);
  limited = true;
  await client.getJson({ origin, path: '/b' });
  assert.deepEqual(sent.slice(3), [1_000, 2_000]);

  const gate = createSpacingGate({ minIntervalMs: 0, quota: { limit: 1, windowMs: 1_000, maxWaitMs: 1_000 }, now: () => 0, sleep: async () => {} });
  await gate.schedule();
  await gate.schedule();
  await assert.rejects(gate.schedule(), { code: 'OPEN_DATA_RATE_LIMITED' });
  assert.throws(() => createOpenDataHttpClient({ allowedOrigins: [origin], quotas: { [origin]: { limit: 0, windowMs: 1 } } }), { code: 'OPEN_DATA_INVALID_QUOTA' });
  assert.throws(() => createOpenDataHttpClient({ allowedOrigins: [origin], quotas: { 'https://other.example': { limit: 1, windowMs: 1 } } }), { code: 'OPEN_DATA_ORIGIN_FORBIDDEN' });
});
