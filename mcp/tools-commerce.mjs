// Offline commerce tools: HitPay, Stripe Payment Links, commerce protocols and Stripe Directory.
import { buildHitpayPaymentRequest, readHitpayWebhook, verifyHitpaySignature } from '../connectors/hitpay.mjs';
import { TIER1_ANNOTATIONS } from './schemas.mjs';

const LINK_ACTIONS = Object.freeze({
  describe: [],
  share: ['url', 'query'],
  project: ['responseJson'],
  update: ['id', 'active', 'inactiveMessage', 'idempotencyKey'],
  custom_amount_price: ['product', 'currency', 'preset', 'minimum', 'maximum', 'idempotencyKey'],
});
const DIRECTORY_ACTIONS = Object.freeze({ build_request: ['merchant'], project: ['merchant', 'responseJson'] });

function actionInput(actions, { action, ...input }, refusal) {
  const extra = Object.keys(input).find(key => !actions[action].includes(key));
  if (extra) throw refusal('INVALID_INPUT', `${extra} is not used by ${action}`);
  return input;
}

async function paymentLink(args, refusal) {
  const input = actionInput(LINK_ACTIONS, args, refusal);
  const stripe = await import('../connectors/stripe-payment-link.mjs');
  const result = value => ({ networkDispatched: false, action: args.action, ...value });
  switch (args.action) {
    case 'describe': return result({ descriptor: stripe.stripePaymentLinks });
    case 'share': return result({ url: stripe.shareStripePaymentLink(input.url, input.query ?? {}) });
    case 'project': {
      let payload;
      try { payload = JSON.parse(input.responseJson); } catch { throw refusal('INVALID_LINK', 'responseJson must be a saved payment link'); }
      return result({ link: stripe.projectStripePaymentLink(payload, { mode: 'test' }) });
    }
    case 'update': return result({ spec: stripe.buildStripePaymentLinkUpdate({ ...input, mode: 'test' }) });
    default: return result({ spec: stripe.buildStripeCustomAmountPrice({ ...input, mode: 'test' }) });
  }
}

async function directory(args, refusal) {
  const { merchant, responseJson } = actionInput(DIRECTORY_ACTIONS, args, refusal);
  const adapter = await import('../connectors/stripe-directory.mjs');
  return args.action === 'build_request'
    ? adapter.buildStripeDirectoryInspectRequest({ merchant })
    : adapter.projectStripeDirectoryInspect({ merchant, response: responseJson });
}

export function buildCommerceTier1Specs({ spec, obj, str, int, dynamicBag, refusal, ctx }) {
  const idempotencyKey = str(255, { minLength: 8, pattern: '^[A-Za-z0-9_:.-]+$', description: 'Unique key for this request; reuse it only to retry the same request.' });
  const currency = str(3, { pattern: '^[a-z]{3}$', description: 'Lowercase three-letter currency code, such as sgd.' });
  const utm = str(150);
  return [
    spec('gateway.hitpay.build_sandbox_request', 'Build Offline HitPay Sandbox Payment Request',
      'Construct an offline HitPay sandbox payment-request specification with symbolic env headers (never live, never sent).',
      obj({
        amount: str(16, { pattern: '^(?:0|[1-9]\\d{0,8})(?:\\.\\d{1,2})?$' }), currency: str(3, { pattern: '^[A-Z]{3}$' }),
        payment_methods: { type: 'array', minItems: 1, maxItems: 6, uniqueItems: true, items: str(32) },
        purpose: str(255), reference_number: str(255), generate_qr: { type: 'boolean' },
        expires_after: str(32), encoding: { type: 'string', enum: ['json', 'form'] },
      }, ['amount', 'currency']), TIER1_ANNOTATIONS, async args => ({
        networkDispatched: false, spec: buildHitpayPaymentRequest({ ...args, credential: 'api-key', env: 'sandbox' }) })),
    spec('gateway.hitpay.verify_webhook', 'Verify HitPay Webhook Signature Using Server Env Salt',
      'Verify HitPay-Signature over raw body using server-side HITPAY_WEBHOOK_SALT / HITPAY_SALT (zero secrets in arguments).',
      obj({ rawBody: { type: 'string', minLength: 2, maxLength: 200_000 }, signature: str(64, { pattern: '^[a-fA-F0-9]{64}$' }),
        eventType: str(32), eventObject: str(32) }, ['rawBody', 'signature']), TIER1_ANNOTATIONS, async args => {
        const salt = ctx.env?.HITPAY_WEBHOOK_SALT || ctx.env?.HITPAY_SALT;
        if (typeof salt !== 'string' || salt.length < 8) {
          throw refusal('HITPAY_WEBHOOK_SALT_REQUIRED', 'Configure HITPAY_WEBHOOK_SALT or HITPAY_SALT in the server environment');
        }
        const body = new TextEncoder().encode(args.rawBody);
        if (!args.eventType && !args.eventObject) return verifyHitpaySignature({ body, signature: args.signature, endpointSalt: salt });
        return readHitpayWebhook({ body, signature: args.signature, endpointSalt: salt, headers: {
          ...(args.eventType ? { 'hitpay-event-type': args.eventType } : {}),
          ...(args.eventObject ? { 'hitpay-event-object': args.eventObject } : {}) } });
      }),
    spec('gateway.stripe.build_test_payment_link', 'Build Offline Stripe Test Payment Link',
      'Construct an offline Stripe test-mode Payment Link request with a symbolic STRIPE_RESTRICTED_KEY header. Nothing is sent.',
      obj({
        idempotencyKey,
        lineItems: { type: 'array', minItems: 1, maxItems: 20, items: obj({
          price: str(80), quantity: int(1, 999_999),
          priceData: obj({ name: str(250), description: str(500), currency,
            unitAmount: int(0, 99_999_999), recurring: obj({ interval: { type: 'string', enum: ['day', 'week', 'month', 'year'] } }, ['interval']),
          }, ['name', 'currency', 'unitAmount']),
        }, ['quantity']) },
        customerChoosesAmount: { type: 'boolean' }, allowPromotionCodes: { type: 'boolean' },
        recurring: { type: 'boolean', description: 'True when a saved price is recurring.' },
        trialPeriodDays: int(1, 730),
        completedSessionLimit: int(1, 999_999), submitType: { type: 'string', enum: ['auto', 'book', 'donate', 'pay', 'subscribe'] },
        afterCompletion: obj({ type: { type: 'string', enum: ['redirect', 'hosted_confirmation'] }, url: str(2048), message: str(500) }, ['type']),
        metadata: { type: 'object', maxProperties: 50, additionalProperties: str(500), description: 'Key-value pairs copied to each Checkout Session.' },
      }, ['idempotencyKey', 'lineItems']), TIER1_ANNOTATIONS, async args => {
        const { buildStripePaymentLink } = await import('../connectors/stripe-payment-link.mjs');
        return { networkDispatched: false, spec: buildStripePaymentLink({ ...args, mode: 'test' }) };
      }),
    spec('gateway.stripe.payment_link', 'Share, Project or Update a Stripe Test Payment Link',
      'Offline only: describe Stripe Payment Links, add tracking to a link, project a saved test-mode link, or build a test-mode update or custom-amount price request.',
      obj({
        action: { type: 'string', enum: Object.keys(LINK_ACTIONS), description: 'describe, share, project, update or custom_amount_price.' },
        url: str(2048, { description: 'Payment link URL for share.' }),
        query: obj({
          client_reference_id: str(200), prefilled_email: str(254), locked_prefilled_email: str(254), prefilled_promo_code: str(40),
          prefilled_amount: int(1, 99_999_999), locale: str(8),
          utm_source: utm, utm_medium: utm, utm_campaign: utm, utm_term: utm, utm_content: utm,
        }),
        responseJson: str(64_000, { description: 'Saved payment link JSON for project.' }),
        id: str(70, { description: 'plink_ ID for update.' }), active: { type: 'boolean' }, inactiveMessage: str(500),
        product: str(70, { description: 'prod_ ID for custom_amount_price.' }), currency,
        preset: int(1, 99_999_999), minimum: int(1, 99_999_999), maximum: int(1, 99_999_999),
        idempotencyKey,
      }, ['action']), TIER1_ANNOTATIONS, args => paymentLink(args, refusal)),
    spec('gateway.commerce.protocol.inspect', 'Inspect a Commerce Protocol Contract',
      'Inspect bounded UCP profile JSON or an explicitly configured ACP endpoint offline; no discovery request is sent.',
      obj({ protocol: { type: 'string', enum: ['ucp', 'acp'] }, profileJson: str(128_000), merchantServiceUrl: str(2048), apiVersion: str(32) }, ['protocol']),
      TIER1_ANNOTATIONS, async args => {
        if (args.protocol === 'ucp') {
          const adapter = await import('../connectors/ucp-commerce.mjs');
          return adapter.inspectUcpProfile(args.profileJson);
        }
        const adapter = await import('../connectors/acp-commerce.mjs');
        return adapter.inspectAcpEndpoint({ endpoint: args.merchantServiceUrl, apiVersion: args.apiVersion });
      }),
    spec('gateway.commerce.checkout.build_request', 'Build Offline Commerce Checkout Request',
      'Build a version-pinned UCP or ACP create, read, or update descriptor without credentials or network dispatch.',
      obj({
        protocol: { type: 'string', enum: ['ucp', 'acp'] }, operation: { type: 'string', enum: ['create', 'get', 'update'] },
        profileJson: str(128_000), merchantServiceUrl: str(2048), apiVersion: str(32), sessionId: str(256),
        agentProfileUrl: str(2048), idempotencyKey: str(255), body: dynamicBag,
      }, ['protocol', 'operation']), TIER1_ANNOTATIONS, async args => {
        const input = { ...args, endpoint: args.merchantServiceUrl };
        delete input.merchantServiceUrl;
        if (args.protocol === 'ucp') {
          const adapter = await import('../connectors/ucp-commerce.mjs');
          return adapter.buildUcpCheckoutRequest({ ...input, profile: args.profileJson });
        }
        const adapter = await import('../connectors/acp-commerce.mjs');
        return adapter.buildAcpCheckoutRequest(input);
      }),
    spec('gateway.commerce.checkout.project_handoff', 'Project a Commerce Checkout Handoff',
      'Project only native status, a response digest, and an allowlisted HTTPS continue URL; the host must require a human click.',
      obj({
        protocol: { type: 'string', enum: ['ucp', 'acp'] }, responseJson: str(240_000),
        allowedOrigins: { type: 'array', maxItems: 8, uniqueItems: true, items: str(512) },
      }, ['protocol', 'responseJson']), TIER1_ANNOTATIONS, async args => {
        const adapter = await import(`../connectors/${args.protocol}-commerce.mjs`);
        const project = args.protocol === 'ucp' ? adapter.projectUcpCheckoutResponse : adapter.projectAcpCheckoutResponse;
        return project({ response: args.responseJson, allowedOrigins: args.allowedOrigins ?? [] });
      }),
    spec('gateway.commerce.directory.inspect', 'Inspect Stripe Directory Routes for a Merchant',
      'Offline only: build a credential-free Stripe Directory lookup for a merchant hostname, or project a saved reply into typed route candidates. No payment is authorized.',
      obj({
        action: { type: 'string', enum: Object.keys(DIRECTORY_ACTIONS), description: 'build_request or project.' },
        merchant: str(2048, { description: 'Merchant hostname or HTTPS URL.' }),
        responseJson: str(64_000, { description: 'Saved Stripe Directory reply for project.' }),
      }, ['action', 'merchant']), TIER1_ANNOTATIONS, args => directory(args, refusal)),
  ];
}
