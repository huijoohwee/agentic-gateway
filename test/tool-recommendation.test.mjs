import assert from 'node:assert/strict';
import test from 'node:test';
import { recommendGatewayTools } from '../mcp/profiles.mjs';
import { createGatewayMcpServer } from '../mcp/server.mjs';

const top = query => recommendGatewayTools(query).recommendations[0]?.tool;

test('a question no rule covers reports no match and recommends nothing', async () => {
  for (const query of [
    'who owes me money',
    'can I make payroll next week',
    'write a cold email to leads',
    'find customers near Tanjong Pagar',
    'are my customers overdue on invoices',
  ]) {
    const result = recommendGatewayTools(query);
    assert.equal(result.matched, false, query);
    assert.deepEqual(result.recommendations, [], query);
    assert.deepEqual(result.workflowChecklist, [], query);
    assert.match(result.noMatchReason, /No Gateway rule/u);
  }

  const server = createGatewayMcpServer({ enableOpenData: true });
  const viaTool = await server.callTool('gateway.tools.recommend', { query: 'who owes me money' });
  assert.equal(viaTool.matched, false);
  const registered = new Set(server.listTools().map(tool => tool.name));
  assert.ok(viaTool.discoveryTools.every(name => registered.has(name)));
});

test('a keyword inside a longer word is not a match', () => {
  for (const [query, hidden] of [
    ['how is my business doing', 'bus'],
    ['staff training plan', 'train and rain'],
    ['reorder stationery', 'station'],
    ['ask a consultant', 'lta'],
    ['what is in the window display', 'wind'],
    ['am I accountable for this', 'table'],
  ]) assert.equal(recommendGatewayTools(query).matched, false, `${query} (${hidden})`);
});

test('payment questions reach the offline payment builders', () => {
  assert.equal(top('stripe payment link for a deposit'), 'gateway.stripe.build_test_payment_link');
  assert.equal(top('record a deposit payment link'), 'gateway.stripe.build_test_payment_link');
  assert.equal(top('PayNow payment request for a table booking'), 'gateway.hitpay.build_sandbox_request');
  assert.equal(top('check a payment webhook'), 'gateway.hitpay.verify_webhook');
  assert.equal(recommendGatewayTools('hitpay payment link').recommendedProfile, 'economy');
  // Paying a supplier or a loan is a different job from collecting a payment.
  assert.equal(recommendGatewayTools('schedule my supplier payments').matched, false);
  assert.equal(top('loan payment stress test'), 'gateway.open_data.finance_calculator');
});

test('Stripe questions reach only the tool that covers them', () => {
  for (const query of ['stripe directory', 'merchant directory lookup', 'how to pay this merchant']) {
    assert.equal(top(query), 'gateway.commerce.directory.inspect', query);
    assert.equal(recommendGatewayTools(query).recommendedProfile, 'commerce');
  }
  assert.equal(top('stripe checkout'), 'gateway.stripe.build_test_payment_link');
  assert.equal(top('how to pay my loan'), 'gateway.open_data.finance_calculator');
  for (const query of ['create a stripe app', 'stripe subscription billing']) assert.equal(recommendGatewayTools(query).matched, false, query);
});

test('existing questions keep their first tool, including plurals and punctuation', () => {
  for (const [query, tool] of [
    ['nearest MRT stations', 'gateway.open_data.rail_stations'],
    ['when do the buses arrive?', 'gateway.open_data.lta_query'],
    ['carparks near me', 'gateway.open_data.lta_query'],
    ['is it raining', 'gateway.open_data.realtime_environment'],
    ['PM2.5 and haze today', 'gateway.open_data.realtime_environment'],
    ['walking route to the hawker centre', 'gateway.open_data.onemap_query'],
    ['company check UEN before I buy', 'gateway.open_data.corporate_lookup'],
    ['GDP, CPI and wages', 'gateway.open_data.singstat_query'],
    ['HDB loans and interest rates', 'gateway.open_data.finance_calculator'],
    ['UCP checkout protocol', 'gateway.commerce.protocol.inspect'],
    ['which prompt presets exist', 'gateway.references.list'],
    ['export this as CSV', 'gateway.transfer.serialize_records'],
    ['write SQL against my local tables', 'gateway.tables.list'],
    ['check the data quality', 'gateway.tables.list'],
  ]) {
    assert.equal(recommendGatewayTools(query).matched, true, query);
    assert.equal(top(query), tool, query);
  }
});

test('X questions reach the offline X tool', () => {
  for (const query of ['search X posts and trends', 'write a tweet', 'Twitter account', 'x.com search']) {
    assert.equal(top(query), 'gateway.x_mcp.inspect', query);
    assert.equal(recommendGatewayTools(query).recommendedProfile, 'all');
  }
  assert.equal(recommendGatewayTools('plot y on x').matched, false);
});

test('WhatsApp questions reach the setup handoff', () => {
  for (const query of ['set up WhatsApp', 'WhatsApp Business account']) {
    assert.equal(top(query), 'gateway.whatsapp_business_tools.setup', query);
    assert.equal(recommendGatewayTools(query).recommendedProfile, 'all');
  }
});
