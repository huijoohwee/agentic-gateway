import { createHash, createPublicKey, verify } from 'node:crypto';
import { assertAccountAllowance } from 'agentic-os/context/json';
import { MAX_VERIFICATION_REQUESTS } from './cloudflare-deployment.mjs';

const RECEIPT_V1 = 'agentic-gateway/cloudflare-account/v1';
const FREE_PLANS = ['Workers Free', 'Free Plan', 'Free Website'];
// Cloudflare lists a $0 website plan with this name and the state "Paid".
const FREE_WEBSITE = Object.freeze({ id: 'free', public_name: 'Cloudflare Free Plan', state: 'Paid' });
// Only a protected provider observation over the entire account can attest to
// no billing. Live inventory must independently agree. A margin never suffices.
export function verifyGatewayFreePlan({ accountId, revision, receipt, digest, inventory, scripts, signature, observerKey, rollbackVersion, origin, now = Date.now() }) {
  if (typeof receipt !== 'string' || receipt.length > 16384 ||
      createHash('sha256').update(receipt).digest('hex') !== digest) {
    throw new Error('Missing or mismatched account billing receipt');
  }
  // Trust is configured independently of the receipt. Never accept a key inside the attestation.
  let authenticated = false;
  try {
    const key = createPublicKey({ key: Buffer.from(observerKey, 'base64'), format: 'der', type: 'spki' });
    authenticated = key.asymmetricKeyType === 'ed25519' &&
      verify(null, Buffer.from(receipt), key, Buffer.from(signature, 'base64'));
  } catch { /* A missing or invalid key blocks this effect. */ }
  if (!authenticated) throw Error('Unverified billing observer');
  let proof;
  try { proof = JSON.parse(receipt); }
  catch { throw new Error('Malformed Cloudflare account receipt'); }
  const { allowance, observedAt, expiresAt } = proof ?? {};
  const issuer = proof?.evidence;
  if (!/^https:\/\/[A-Za-z0-9.-]+$/.test(origin ?? '') || proof?.origin !== origin ||
      !rollbackVersion || proof.rollbackVersion !== rollbackVersion ||
      issuer?.source !== 'cloudflare' || issuer.accountId !== accountId ||
      issuer.worker !== 'agentic-gateway' || issuer.metersComplete !== true ||
      issuer.quotaDenied !== true || issuer.billableUsagePossible !== false) {
    throw new Error('Missing provider-backed account and quota evidence');
  }
  if (!/^[a-f0-9]{40}$/.test(revision) || proof.schema !== RECEIPT_V1 || proof.r2 !== undefined || proof.revision !== revision ||
      proof.workersPlan !== 'Free' || proof.accountHardCapUsd !== 0 ||
      proof.paidPlanActive !== false || proof.addOnsActive !== false ||
      proof.overagesEnabled !== false || proof.autoUpgradeEnabled !== false ||
      ![observedAt, expiresAt, now].every(Number.isSafeInteger) ||
      observedAt > now || expiresAt <= now || expiresAt - observedAt > 3600000 ||
      Math.floor(observedAt / 86400000) !== Math.floor(now / 86400000) ||
      allowance?.unit !== 'requests/day' || allowance.limit > 100000 || allowance.requested < MAX_VERIFICATION_REQUESTS) {
    throw new Error('Unverified, stale or insufficient account-wide Free evidence');
  }
  if (inventory?.success !== true || !Array.isArray(scripts) || new Set(scripts.map(s => s?.id)).size !== scripts.length ||
      scripts.some(script => !script?.id || !['standard', 'free'].includes(script.usage_model))) {
    throw new Error('Cloudflare inventory or Worker usage model is not supported');
  }
  return assertCloudflareFreeAccount({ accountId, subscriptions: inventory.result,
    resultInfo: inventory.result_info, allowance });
}

function isFree(sub) {
  const plan = sub?.rate_plan;
  const website = plan?.id === FREE_WEBSITE.id && plan.public_name === FREE_WEBSITE.public_name && sub.state === FREE_WEBSITE.state;
  return (website || (sub?.state === 'Provisioned' && plan?.id === 'free' && FREE_PLANS.includes(plan.public_name))) &&
    sub.price === 0 && plan.is_contract === false && plan.externally_managed === false &&
    (sub.component_values === undefined || (Array.isArray(sub.component_values) &&
      sub.component_values.every(component => website && [undefined, 0].includes(component?.price) &&
        isIncludedInFreeWebsite(component))));
}

// A Free website includes three page rules. Any other component that is switched on is an add-on.
function isIncludedInFreeWebsite(component) {
  return component?.value === 0 || (component?.name === 'page_rules' && [1, 2, 3].includes(component.value));
}

// The caller authenticates the account snapshot and fetches the live subscription
// inventory. Usage models describe scripts and cannot establish billing status.
function assertCloudflareFreeAccount({ accountId, subscriptions, allowance, resultInfo }) {
  const checked = assertAccountAllowance(allowance);
  if (checked.accountId !== accountId || !/^[0-9a-f]{32}$/.test(accountId)
    || !Array.isArray(subscriptions) || subscriptions.length === 0 || !resultInfo
    || resultInfo.total_count !== subscriptions.length || resultInfo.count !== subscriptions.length
    || (resultInfo.total_pages !== undefined && resultInfo.total_pages !== 1) || resultInfo.page !== 1 || !Number.isSafeInteger(resultInfo.per_page)
    || resultInfo.per_page < subscriptions.length || resultInfo.per_page > 50) {
    throw new Error('Incomplete Cloudflare account inventory or account mismatch');
  }
  // Reject paid products even at zero current spend, trials and unknown plans.
  for (const sub of subscriptions) {
    if (!isFree(sub)) throw new Error(`Cloudflare account has a paid or unverified subscription (${planLabel(sub)})`);
  }
  // Cloudflare does not list Workers Free. A paid Workers plan would be listed, and the loop above refuses it.
  // The receipt states the Workers plan that the dashboard shows, and verifyGatewayFreePlan requires it to be Free.
  return checked;
}

// Enough to correct a refused plan, and nothing about prices or customers.
function planLabel(sub) {
  const word = value => typeof value === 'string' && /^[\w -]{1,40}$/.test(value) ? value : 'unknown';
  return `plan ${word(sub?.rate_plan?.id)}, state ${word(sub?.state)}`;
}
