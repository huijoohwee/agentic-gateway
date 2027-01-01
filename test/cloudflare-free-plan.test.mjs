import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const observerKey = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
const signature = receipt => sign(null, Buffer.from(receipt), privateKey).toString('base64');
import test from 'node:test';
import { verifyGatewayFreePlan } from '../tools/cloudflare-free-plan.mjs';

const accountId = 'a'.repeat(32);
const revision = 'b'.repeat(40);
const origin = 'https://gateway.example', rollbackVersion = 'NO_PREVIOUS_WORKER';
const now = Date.UTC(2026, 11, 26, 1);
const allowance = { scope: 'account', accountId, cap: 'provider-deny', unit: 'requests/day',
  limit: 100000, used: 300, reserved: 10, requested: 24 };
const free = { state: 'Provisioned', price: 0, rate_plan: { id: 'free', public_name: 'Workers Free', is_contract: false, externally_managed: false } };
function fixture(overrides = {}) {
  const receipt = JSON.stringify({ origin, rollbackVersion, schema: 'agentic-gateway/cloudflare-account/v1', revision,
    workersPlan: 'Free', accountHardCapUsd: 0, paidPlanActive: false, overagesEnabled: false,
    addOnsActive: false, autoUpgradeEnabled: false, observedAt: now, expiresAt: now + 60000,
    evidence: { source: 'cloudflare', accountId, worker: 'agentic-gateway', metersComplete: true, quotaDenied: true, billableUsagePossible: false },
    allowance, ...overrides });
  return { accountId, revision, now, receipt, observerKey, signature: signature(receipt), origin, rollbackVersion, digest: createHash('sha256').update(receipt).digest('hex'),
    inventory: { success: true, result: [free], result_info: { count: 1, total_count: 1, page: 1, per_page: 25 } }, scripts: [{ id: 'other', usage_model: 'standard' }] };
}
test('standard is compatible with independently verified Free billing', () => {
  assert.deepEqual(verifyGatewayFreePlan(fixture()), allowance);
});
test('reject unrelated paid accounts, incomplete billing and unbound or stale proof', () => {
  for (const patch of [{ signature: '' }, { observerKey: undefined }, { signature: signature('other') },
    { origin: 'https://other.test' }, { rollbackVersion: 'other' }, { digest: '0'.repeat(64) }, { revision: 'f'.repeat(40) }, { now: now + 60000 },
    { inventory: { success: true, result: [] } }, { scripts: [{ id: 'x', usage_model: 'unbound' }] },
    { inventory: { success: true, result: [free, { state: 'Paid', price: 0, rate_plan: { public_name: 'R2 Paid' } }] } }]) {
    assert.throws(() => verifyGatewayFreePlan({ ...fixture(), ...patch }));
  }
  for (const patch of [{ paidPlanActive: true }, { accountHardCapUsd: null },
    { allowance: { ...allowance, reserved: 99700 } }, { allowance: { ...allowance, requested: 23 } }, { allowance: { ...allowance, scope: 'worker' } }]) {
    assert.throws(() => verifyGatewayFreePlan(fixture(patch)));
  }
});

test('unknown plan, partial inventory and a receipt for another account fail closed', () => {
  const result = [free];
  for (const inventory of [
    { success: false, result },
    { success: true, result },
    { success: true, result, result_info: { page: 1, count: 1, total_count: 2, per_page: 25 } },
    { success: true, result: [{ ...free, component_values: [{ price: 1 }] }], result_info: { page: 1, count: 1, total_count: 1, per_page: 25 } },
    { success: true, result: [{ ...free, rate_plan: { id: 'zone', public_name: 'Free Plan' } }] },
    { success: true, result: [free, { ...free, state: 'Trial' }] },
  ]) assert.throws(() => verifyGatewayFreePlan({ ...fixture(), inventory }));
  assert.throws(() => verifyGatewayFreePlan({ ...fixture(), accountId: 'c'.repeat(32) }));
});

const meter = (unit, limit, used) => ({ scope: 'account', accountId, cap: 'owner-margin', unit, limit, used, reserved: 0, requested: 0 });
const r2 = { infrequentAccessPeakBytes: 0, infrequentAccessOperations: 0, freeAllowances: [
  meter('r2-standard-peak-bytes/31-days', 10_000_000_000, 108_796_587),
  meter('r2-class-a-operations/31-days', 1_000_000, 35),
  meter('r2-class-b-operations/31-days', 10_000_000, 23),
] };
const r2Plan = { state: 'Paid', price: 0, rate_plan: { id: 'r2_paid', public_name: 'R2 Storage', is_contract: false, externally_managed: false },
  component_values: [{ name: 'r2_storage', kind: 'usage', price: 0.015 }] };
const v2 = { schema: 'agentic-gateway/cloudflare-account/v2', accountHardCapUsd: null, overagesEnabled: true, r2 };
const withPlans = (receipt, plans) => ({ ...fixture(receipt),
  inventory: { success: true, result: plans, result_info: { count: plans.length, total_count: plans.length, page: 1, per_page: 25 } } });

test('metered plans, quota-only proof and incomplete provider observations always fail closed', () => {
  for (const patch of [v2, { r2 }, { accountHardCapUsd: null }, { overagesEnabled: true },
    { autoUpgradeEnabled: true }, { addOnsActive: true }, { evidence: undefined },
    { expiresAt: now + 3_600_001 }, { observedAt: now + 1 }]) {
    assert.throws(() => verifyGatewayFreePlan(fixture(patch)));
  }
  const { evidence } = JSON.parse(fixture().receipt);
  for (const patch of [{ accountId: 'c'.repeat(32) }, { source: 'quota' }, { worker: 'other' },
    { quotaDenied: false }, { billableUsagePossible: true }, { metersComplete: false }]) {
    assert.throws(() => verifyGatewayFreePlan(fixture({ evidence: { ...evidence, ...patch } })));
  }
  for (const state of ['Provisioned', 'Paid', 'Trial']) {
    assert.throws(() => verifyGatewayFreePlan(withPlans({}, [free, { ...r2Plan, state }])), /plan r2_paid/);
  }
  assert.throws(() => verifyGatewayFreePlan(withPlans({}, [{ state: 'Paid\\n::error', price: 77, rate_plan: { id: 'x' } }])),
    error => /plan x, state unknown/.test(error.message) && !error.message.includes('77'));
});

// The two subscriptions of the real account, as Cloudflare returned them on 2026-12-27, without identifiers.
const usage = name => ({ name, kind: 'usage', default: 1, value: 1 });
const website = { state: 'Paid', price: 0, rate_plan: { id: 'free', public_name: 'Cloudflare Free Plan', is_contract: false, externally_managed: false },
  component_values: [{ name: 'page_rules', kind: 'sum', value: 3 }, { name: 'automatic_platform_optimization', kind: 'enum', value: 0 }] };
const liveR2 = { ...r2Plan, rate_plan: { ...r2Plan.rate_plan, public_name: 'R2 Paid' }, component_values: [
  ...['r2_storage', 'r2_class_a_operations', 'r2_class_b_operations', 'r2_ia_storage', 'r2_ia_class_a_operations', 'r2_ia_class_b_operations',
    'r2_ia_data_retrieval', 'r2_data_catalog_operations', 'r2_data_catalog_bytes_processed', 'r2_data_catalog_objects_processed', 'r2sql_bytes_read'].map(usage),
  { name: 'r2_ia_enabled', kind: 'enum', value: 1 }] };

test('a Free website can coexist with Workers Free but cannot offset R2', () => {
  assert.throws(() => verifyGatewayFreePlan(withPlans({}, [website, liveR2])), /plan r2_paid/);
  assert.deepEqual(verifyGatewayFreePlan(withPlans({}, [website])), allowance);
  for (const workersPlan of ['Paid', 'Standard', undefined]) {
    assert.throws(() => verifyGatewayFreePlan(withPlans({ workersPlan }, [website, liveR2])), /Free evidence/);
  }
  const paidWorkers = { state: 'Paid', price: 5, rate_plan: { id: 'workers_paid', public_name: 'Workers Paid', is_contract: false, externally_managed: false } };
  for (const price of [5, 0]) {
    assert.throws(() => verifyGatewayFreePlan(withPlans({}, [website, { ...paidWorkers, price }])), /plan workers_paid, state Paid/);
  }
});

test('the live labels do not admit a paid website plan, an add-on or an unknown component', () => {
  const { rate_plan: plan } = website;
  for (const bad of [{ price: 20 }, { price: undefined }, { state: 'Trial' }, { rate_plan: { ...plan, id: 'pro' } }, { rate_plan: { ...plan, public_name: 'Pro Plan' } },
    { rate_plan: { ...plan, is_contract: true } }, { component_values: [{ name: 'page_rules', kind: 'sum', value: 8 }] },
    { component_values: [{ name: 'automatic_platform_optimization', kind: 'enum', value: 1 }] }, { component_values: [{ name: 'page_rules', kind: 'sum', value: 3, price: 5 }] },
    { component_values: [{ name: 'page_rules', kind: 'sum' }] }, { component_values: [usage('r2_storage')] }, { component_values: [null] }]) {
    assert.throws(() => verifyGatewayFreePlan(withPlans({}, [{ ...website, ...bad }, liveR2])), /paid or unverified subscription/, JSON.stringify(bad));
  }
  for (const component of [usage('other'), { name: 'r2_seats', kind: 'sum', value: 1 }, { ...usage('r2_storage'), price: null }, null]) {
    assert.throws(() => verifyGatewayFreePlan(withPlans({}, [website, { ...liveR2, component_values: [component] }])), /plan r2_paid/, JSON.stringify(component));
  }
  // Without the live name and state, a missing component price is still refused.
  assert.throws(() => verifyGatewayFreePlan(withPlans({}, [{ ...free, component_values: website.component_values }, liveR2])), /plan free, state Provisioned/);
});
