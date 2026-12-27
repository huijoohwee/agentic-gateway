import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { verifyGatewayFreePlan } from '../tools/cloudflare-free-plan.mjs';

const accountId = 'a'.repeat(32);
const revision = 'b'.repeat(40);
const now = Date.UTC(2026, 11, 26, 1);
const allowance = { scope: 'account', accountId, cap: 'provider-deny', unit: 'requests/day',
  limit: 100000, used: 300, reserved: 10, requested: 24 };
const free = { state: 'Provisioned', price: 0, rate_plan: { id: 'free', public_name: 'Workers Free', is_contract: false, externally_managed: false } };
function fixture(overrides = {}) {
  const receipt = JSON.stringify({ schema: 'agentic-gateway/cloudflare-account/v1', revision,
    workersPlan: 'Free', accountHardCapUsd: 0, paidPlanActive: false, overagesEnabled: false,
    addOnsActive: false, autoUpgradeEnabled: false, observedAt: now, expiresAt: now + 60000,
    allowance, ...overrides });
  return { accountId, revision, now, receipt, digest: createHash('sha256').update(receipt).digest('hex'),
    inventory: { success: true, result: [free], result_info: { count: 1, total_count: 1, page: 1, per_page: 25 } }, scripts: [{ id: 'other', usage_model: 'standard' }] };
}
test('standard is compatible with independently verified Free billing', () => {
  assert.deepEqual(verifyGatewayFreePlan(fixture()), allowance);
});
test('reject unrelated paid accounts, incomplete billing and unbound or stale proof', () => {
  for (const patch of [{ digest: '0'.repeat(64) }, { revision: 'f'.repeat(40) }, { now: now + 60000 },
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

test('an R2 plan inside half its free tier is accepted, with a receipt that says it can bill', () => {
  assert.deepEqual(verifyGatewayFreePlan(withPlans(v2, [free, r2Plan])), allowance);
  assert.deepEqual(verifyGatewayFreePlan(withPlans(v2, [{ ...r2Plan, state: 'Provisioned', component_values: undefined }, free])), allowance);
  for (const receipt of [{}, { r2 }, { ...v2, overagesEnabled: false }, { ...v2, accountHardCapUsd: 0 }, { ...v2, paidPlanActive: true },
    { ...v2, schema: 'agentic-gateway/cloudflare-account/v3' }, { ...v2, expiresAt: now + 3_600_001 }]) {
    assert.throws(() => verifyGatewayFreePlan(withPlans(receipt, [free, r2Plan])), JSON.stringify(receipt).slice(0, 60));
  }
  assert.throws(() => verifyGatewayFreePlan(withPlans(v2, [free])), /exactly one R2 plan/);
  assert.throws(() => verifyGatewayFreePlan(withPlans({}, [free, r2Plan])), /receipt must cover R2/);
});

test('R2 usage must be complete, measured for this account and at most half of the real limits', () => {
  const [bytes, classA, classB] = r2.freeAllowances;
  const run = patch => verifyGatewayFreePlan(withPlans({ ...v2, r2: { ...r2, ...patch } }, [free, r2Plan]));
  run({ freeAllowances: [{ ...bytes, used: 5_000_000_000 }, classA, classB] });
  for (const patch of [{ infrequentAccessPeakBytes: 1 }, { infrequentAccessPeakBytes: undefined }, { infrequentAccessOperations: 1 }, { note: 'x' }, { freeAllowances: undefined },
    { freeAllowances: [bytes, classA] }, { freeAllowances: [{ ...bytes, used: 5_000_000_001 }, classA, classB] },
    { freeAllowances: [bytes, { ...classA, used: 500_001 }, classB] }, { freeAllowances: [bytes, classA, { ...classB, used: null }] },
    { freeAllowances: [{ ...bytes, limit: 100_000_000_000 }, classA, classB] }, { freeAllowances: [bytes, classA, { ...classB, unit: 'other' }] },
    { freeAllowances: r2.freeAllowances.map(item => ({ ...item, accountId: 'c'.repeat(32) })) }]) {
    assert.throws(() => run(patch), JSON.stringify(patch)?.slice(0, 80));
  }
  assert.throws(() => verifyGatewayFreePlan(withPlans({ ...v2, r2: undefined }, [free, r2Plan])));
});

test('R2 stays the only metered plan, and a refused plan is named without its price', () => {
  const { rate_plan: plan } = r2Plan;
  for (const bad of [{ price: 5 }, { state: 'Trial' }, { state: 'AwaitingPayment' }, { rate_plan: { ...plan, is_contract: true } },
    { rate_plan: { ...plan, externally_managed: undefined } }, { rate_plan: { ...plan, id: 'workers_paid' } },
    { component_values: [{ kind: 'sum', price: 1 }] }, { component_values: [{ kind: 'usage', price: -1 }] },
    { component_values: [{ kind: 'usage' }] }, { component_values: {} }]) {
    assert.throws(() => verifyGatewayFreePlan(withPlans(v2, [free, { ...r2Plan, ...bad }])), /paid or unverified subscription/);
  }
  assert.throws(() => verifyGatewayFreePlan(withPlans(v2, [free, r2Plan, { ...free, component_values: [{ kind: 'usage', price: 1 }] }])), /plan free, state Provisioned/);
  assert.throws(() => verifyGatewayFreePlan(withPlans(v2, [free, r2Plan, { state: 'Paid\n::error', price: 77, rate_plan: { id: 'x' } }])),
    error => /plan x, state unknown/.test(error.message) && !error.message.includes('77'));
  assert.throws(() => verifyGatewayFreePlan(withPlans(v2, [free, r2Plan, r2Plan])), /exactly one R2 plan/);
  assert.throws(() => verifyGatewayFreePlan(withPlans({ r2 }, [free])), /version 2 receipt/);
  assert.throws(() => verifyGatewayFreePlan(withPlans({}, [{ ...free, state: 'Trial' }])), /plan free, state Trial/);
  for (const flag of ['addOnsActive', 'autoUpgradeEnabled']) assert.throws(() => verifyGatewayFreePlan(withPlans({ ...v2, [flag]: true }, [free, r2Plan])));
  for (const odd of [null, {}, { rate_plan: null }, { state: { toString: 1 } }]) assert.throws(() => verifyGatewayFreePlan(withPlans(v2, [free, r2Plan, odd])), /plan unknown/);
});

// The two subscriptions of the real account, as Cloudflare returned them on 2026-12-27, without identifiers.
const usage = name => ({ name, kind: 'usage', default: 1, value: 1 });
const website = { state: 'Paid', price: 0, rate_plan: { id: 'free', public_name: 'Cloudflare Free Plan', is_contract: false, externally_managed: false },
  component_values: [{ name: 'page_rules', kind: 'sum', value: 3 }, { name: 'automatic_platform_optimization', kind: 'enum', value: 0 }] };
const liveR2 = { ...r2Plan, rate_plan: { ...r2Plan.rate_plan, public_name: 'R2 Paid' }, component_values: [
  ...['r2_storage', 'r2_class_a_operations', 'r2_class_b_operations', 'r2_ia_storage', 'r2_ia_class_a_operations', 'r2_ia_class_b_operations',
    'r2_ia_data_retrieval', 'r2_data_catalog_operations', 'r2_data_catalog_bytes_processed', 'r2_data_catalog_objects_processed', 'r2sql_bytes_read'].map(usage),
  { name: 'r2_ia_enabled', kind: 'enum', value: 1 }] };

test('the plans of the real account are accepted, although Workers Free is not listed', () => {
  assert.deepEqual(verifyGatewayFreePlan(withPlans(v2, [website, liveR2])), allowance);
  assert.deepEqual(verifyGatewayFreePlan(withPlans({}, [website])), allowance);
  for (const workersPlan of ['Paid', 'Standard', undefined]) {
    assert.throws(() => verifyGatewayFreePlan(withPlans({ ...v2, workersPlan }, [website, liveR2])), /Free evidence/);
  }
  const paidWorkers = { state: 'Paid', price: 5, rate_plan: { id: 'workers_paid', public_name: 'Workers Paid', is_contract: false, externally_managed: false } };
  for (const price of [5, 0]) {
    assert.throws(() => verifyGatewayFreePlan(withPlans(v2, [website, liveR2, { ...paidWorkers, price }])), /plan workers_paid, state Paid/);
  }
});

test('the live labels do not admit a paid website plan, an add-on or an unknown component', () => {
  const { rate_plan: plan } = website;
  for (const bad of [{ price: 20 }, { price: undefined }, { state: 'Trial' }, { rate_plan: { ...plan, id: 'pro' } }, { rate_plan: { ...plan, public_name: 'Pro Plan' } },
    { rate_plan: { ...plan, is_contract: true } }, { component_values: [{ name: 'page_rules', kind: 'sum', value: 8 }] },
    { component_values: [{ name: 'automatic_platform_optimization', kind: 'enum', value: 1 }] }, { component_values: [{ name: 'page_rules', kind: 'sum', value: 3, price: 5 }] },
    { component_values: [{ name: 'page_rules', kind: 'sum' }] }, { component_values: [usage('r2_storage')] }, { component_values: [null] }]) {
    assert.throws(() => verifyGatewayFreePlan(withPlans(v2, [{ ...website, ...bad }, liveR2])), /paid or unverified subscription/, JSON.stringify(bad));
  }
  for (const component of [usage('other'), { name: 'r2_seats', kind: 'sum', value: 1 }, { ...usage('r2_storage'), price: null }, null]) {
    assert.throws(() => verifyGatewayFreePlan(withPlans(v2, [website, { ...liveR2, component_values: [component] }])), /plan r2_paid/, JSON.stringify(component));
  }
  // Without the live name and state, a missing component price is still refused.
  assert.throws(() => verifyGatewayFreePlan(withPlans(v2, [{ ...free, component_values: website.component_values }, liveR2])), /plan free, state Provisioned/);
});
