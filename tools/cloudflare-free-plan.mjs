import { createHash } from 'node:crypto';
import { assertAccountAllowance } from 'agentic-os/context/json';
import { MAX_VERIFICATION_REQUESTS } from './cloudflare-deployment.mjs';

// Hash the exact UTF-8 receipt bytes, with no trailing newline. The protected
// receipt covers all subscriptions and all workloads, including in-flight usage.
export function verifyGatewayFreePlan({ accountId, revision, receipt, digest, inventory, scripts, now = Date.now() }) {
  if (typeof receipt !== 'string' || receipt.length > 16384 ||
      createHash('sha256').update(receipt).digest('hex') !== digest) {
    throw new Error('Missing or mismatched account billing receipt');
  }
  let proof;
  try { proof = JSON.parse(receipt); }
  catch { throw new Error('Malformed Cloudflare account receipt'); }
  const { allowance, observedAt, expiresAt } = proof;
  if (!/^[a-f0-9]{40}$/.test(revision) || proof.schema !== 'agentic-gateway/cloudflare-account/v1' || proof.revision !== revision ||
      proof.workersPlan !== 'Free' || proof.accountHardCapUsd !== 0 ||
      proof.paidPlanActive !== false || proof.addOnsActive !== false ||
      proof.overagesEnabled !== false || proof.autoUpgradeEnabled !== false ||
      ![observedAt, expiresAt, now].every(Number.isSafeInteger) ||
      observedAt > now || expiresAt <= now || expiresAt - observedAt > 3600000 ||
      Math.floor(observedAt / 86400000) !== Math.floor(now / 86400000) ||
      allowance?.unit !== 'requests/day' || allowance.limit > 100000 || allowance.requested < MAX_VERIFICATION_REQUESTS) {
    throw new Error('Unverified, stale or insufficient account-wide Free evidence');
  }
  if (inventory?.success !== true || !Array.isArray(scripts) ||
      scripts.some(script => !script?.id || !['standard', 'free'].includes(script.usage_model))) {
    throw new Error('Cloudflare inventory or Worker usage model is not supported');
  }
  return assertCloudflareFreeAccount({ accountId, subscriptions: inventory.result,
    resultInfo: inventory.result_info, allowance });
}

// The caller authenticates the account snapshot and fetches the live subscription
// inventory. Usage models describe scripts and cannot establish billing status.
function assertCloudflareFreeAccount({ accountId, subscriptions, allowance, resultInfo }) {
  const checked = assertAccountAllowance(allowance);
  if (checked.accountId !== accountId || !/^[0-9a-f]{32}$/.test(accountId)
    || !Array.isArray(subscriptions) || subscriptions.length === 0 || !resultInfo
    || resultInfo.total_count !== subscriptions.length || resultInfo.count !== subscriptions.length
    || resultInfo.page !== 1 || !Number.isSafeInteger(resultInfo.per_page)
    || resultInfo.per_page < subscriptions.length || resultInfo.per_page > 50) {
    throw new Error('Incomplete Cloudflare account inventory or account mismatch');
  }
  for (const sub of subscriptions) {
    // Reject paid products even at zero current spend, trials and unknown plans.
    const name = sub?.rate_plan?.public_name;
    if (sub?.state !== 'Provisioned' || sub.price !== 0
      || !['Workers Free', 'Free Plan', 'Free Website'].includes(name)
      || !sub.rate_plan.id || sub.rate_plan.is_contract !== false
      || sub.rate_plan.externally_managed !== false
      || (sub.component_values !== undefined && (!Array.isArray(sub.component_values)
        || sub.component_values.some(component => component?.price !== 0)))) {
      throw new Error('Cloudflare account has a paid or unverified subscription');
    }
  }
  if (!subscriptions.some(sub => sub.rate_plan.public_name === 'Workers Free')) {
    throw new Error('Active Workers Free subscription was not established');
  }
  return checked;
}
