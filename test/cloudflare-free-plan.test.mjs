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
