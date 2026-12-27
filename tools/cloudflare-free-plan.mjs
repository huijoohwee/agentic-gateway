import { createHash } from 'node:crypto';
import { assertAccountAllowance, assertFreeAllowances } from 'agentic-os/context/json';
import { MAX_VERIFICATION_REQUESTS } from './cloudflare-deployment.mjs';

const RECEIPT_V1 = 'agentic-gateway/cloudflare-account/v1';
const RECEIPT_V2 = 'agentic-gateway/cloudflare-account/v2';
const FREE_PLANS = ['Workers Free', 'Free Plan', 'Free Website'];
// Cloudflare lists a $0 website plan with this name and the state "Paid".
const FREE_WEBSITE = Object.freeze({ id: 'free', public_name: 'Cloudflare Free Plan', state: 'Paid' });
const R2_PLAN_ID = 'r2_paid';
// The only accepted metered plan. https://developers.cloudflare.com/r2/pricing/#free-tier
// Cloudflare bills the average of daily storage peaks. The highest peak of the window can only overstate that.
const R2_FREE_LIMITS = Object.freeze({
  'r2-standard-peak-bytes/31-days': 10_000_000_000,
  'r2-class-a-operations/31-days': 1_000_000,
  'r2-class-b-operations/31-days': 10_000_000,
});

// Hash the exact UTF-8 receipt bytes, with no trailing newline. The protected
// receipt covers all subscriptions and all workloads, including in-flight usage.
// Version 1 is for an account that cannot bill. Version 2 also states that R2 can bill, and its measured usage.
export function verifyGatewayFreePlan({ accountId, revision, receipt, digest, inventory, scripts, now = Date.now() }) {
  if (typeof receipt !== 'string' || receipt.length > 16384 ||
      createHash('sha256').update(receipt).digest('hex') !== digest) {
    throw new Error('Missing or mismatched account billing receipt');
  }
  let proof;
  try { proof = JSON.parse(receipt); }
  catch { throw new Error('Malformed Cloudflare account receipt'); }
  const { allowance, observedAt, expiresAt } = proof ?? {};
  const metered = proof?.schema === RECEIPT_V2;
  if (!/^[a-f0-9]{40}$/.test(revision) || ![RECEIPT_V1, RECEIPT_V2].includes(proof?.schema) || proof.revision !== revision ||
      proof.workersPlan !== 'Free' || proof.accountHardCapUsd !== (metered ? null : 0) ||
      proof.paidPlanActive !== false || proof.addOnsActive !== false ||
      proof.overagesEnabled !== metered || proof.autoUpgradeEnabled !== false ||
      ![observedAt, expiresAt, now].every(Number.isSafeInteger) ||
      observedAt > now || expiresAt <= now || expiresAt - observedAt > 3600000 ||
      Math.floor(observedAt / 86400000) !== Math.floor(now / 86400000) ||
      allowance?.unit !== 'requests/day' || allowance.limit > 100000 || allowance.requested < MAX_VERIFICATION_REQUESTS) {
    throw new Error('Unverified, stale or insufficient account-wide Free evidence');
  }
  if (metered) assertR2FreeAllowance(proof, accountId);
  else if (proof.r2 !== undefined) throw new Error('R2 usage needs a version 2 receipt');
  if (inventory?.success !== true || !Array.isArray(scripts) ||
      scripts.some(script => !script?.id || !['standard', 'free'].includes(script.usage_model))) {
    throw new Error('Cloudflare inventory or Worker usage model is not supported');
  }
  return assertCloudflareFreeAccount({ accountId, subscriptions: inventory.result,
    resultInfo: inventory.result_info, allowance, metered });
}

// The Gateway does not use R2, so the receipt only shows that the account stays well inside the free tier.
function assertR2FreeAllowance({ r2 }, accountId) {
  const meters = assertFreeAllowances(r2?.freeAllowances);
  if (Object.keys(r2).sort().join() !== 'freeAllowances,infrequentAccessOperations,infrequentAccessPeakBytes' ||
      r2.infrequentAccessPeakBytes !== 0 || r2.infrequentAccessOperations !== 0) {
    throw new Error('R2 Infrequent Access has no free tier, so the receipt must show that it is unused');
  }
  if (meters.length !== Object.keys(R2_FREE_LIMITS).length ||
      meters.some(meter => meter.accountId !== accountId || meter.limit !== R2_FREE_LIMITS[meter.unit])) {
    throw new Error('R2 usage must cover storage and both operation classes at the current free limits');
  }
}

// A usage component has a unit price even while its usage is free. Anything else with a price is a fixed fee.
function isFree(sub) {
  const plan = sub?.rate_plan, r2 = plan?.id === R2_PLAN_ID;
  const website = plan?.id === FREE_WEBSITE.id && plan.public_name === FREE_WEBSITE.public_name && sub.state === FREE_WEBSITE.state;
  return (r2 ? ['Provisioned', 'Paid'].includes(sub.state)
    : website || (sub?.state === 'Provisioned' && FREE_PLANS.includes(plan?.public_name))) &&
    sub.price === 0 && Boolean(plan.id) && plan.is_contract === false && plan.externally_managed === false &&
    (sub.component_values === undefined || (Array.isArray(sub.component_values) &&
      sub.component_values.every(component => component?.price === 0 ||
        (r2 && component?.kind === 'usage' && Number.isFinite(component.price) && component.price > 0) ||
        (component?.price === undefined && (r2 ? isUnpricedR2(component) : website && isIncludedInFreeWebsite(component))))));
}

// Cloudflare leaves the price out of these components. The subscription price above must still be 0.
function isUnpricedR2(component) {
  return typeof component?.name === 'string' && component.name.startsWith('r2') &&
    (component.kind === 'usage' || component.name === 'r2_ia_enabled');
}

// A Free website includes three page rules. Any other component that is switched on is an add-on.
function isIncludedInFreeWebsite(component) {
  return component?.value === 0 || (component?.name === 'page_rules' && [1, 2, 3].includes(component.value));
}

// The caller authenticates the account snapshot and fetches the live subscription
// inventory. Usage models describe scripts and cannot establish billing status.
function assertCloudflareFreeAccount({ accountId, subscriptions, allowance, resultInfo, metered }) {
  const checked = assertAccountAllowance(allowance);
  if (checked.accountId !== accountId || !/^[0-9a-f]{32}$/.test(accountId)
    || !Array.isArray(subscriptions) || subscriptions.length === 0 || !resultInfo
    || resultInfo.total_count !== subscriptions.length || resultInfo.count !== subscriptions.length
    || resultInfo.page !== 1 || !Number.isSafeInteger(resultInfo.per_page)
    || resultInfo.per_page < subscriptions.length || resultInfo.per_page > 50) {
    throw new Error('Incomplete Cloudflare account inventory or account mismatch');
  }
  // Reject paid products even at zero current spend, trials and unknown plans.
  for (const sub of subscriptions) {
    if (!isFree(sub)) throw new Error(`Cloudflare account has a paid or unverified subscription (${planLabel(sub)})`);
  }
  // Cloudflare does not list Workers Free. A paid Workers plan would be listed, and the loop above refuses it.
  // The receipt states the Workers plan that the dashboard shows, and verifyGatewayFreePlan requires it to be Free.
  const r2Plans = subscriptions.filter(sub => sub.rate_plan.id === R2_PLAN_ID).length;
  if (r2Plans !== (metered ? 1 : 0)) {
    throw new Error(metered ? 'The receipt covers R2, but the account does not have exactly one R2 plan'
      : 'The account has an R2 plan, so the receipt must cover R2');
  }
  return checked;
}

// Enough to correct a refused plan, and nothing about prices or customers.
function planLabel(sub) {
  const word = value => typeof value === 'string' && /^[\w -]{1,40}$/.test(value) ? value : 'unknown';
  return `plan ${word(sub?.rate_plan?.id)}, state ${word(sub?.state)}`;
}
