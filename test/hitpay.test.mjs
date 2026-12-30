import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import {
  admitHitpayOperation, buildHitpayPaymentRequest, buildHitpayPaymentStatusRequest, buildHitpayRecurringChargeRequest,
  buildHitpayStripeRecord, hitpayDeveloperTools, hitpayMcp, hitpayMcpClientConfig, hitpayStripe,
  paymentRedirectProvesPayment, planHitpayStripeCheckout, projectHitpayCheckoutPresentation,
  projectHitpayPaymentRequest, readHitpayWebhook, verifyHitpayParameterHmac, verifyHitpaySignature,
} from '../connectors/hitpay.mjs';

const endpointSalt = 'endpoint-salt';
const apiKeySalt = 'api-key-salt';
const paymentId = '9ef68e2e-3569-4f69-9f68-04c7e4bb007c';
const paynow = {
  credential: 'api-key', currency: 'SGD', amount: '25.00', payment_methods: ['paynow_online'], generate_qr: true,
  reference_number: 'order-123', redirect_url: 'https://shop.example/return', webhook: 'https://shop.example/api/webhooks/hitpay',
};

test('sandbox PayNow QR request keeps the decimal amount and leaves the API key with the host', () => {
  const request = buildHitpayPaymentRequest(paynow);
  assert.equal(request.env, 'sandbox');
  assert.equal(request.liveMoney, false);
  assert.equal(request.url, 'https://api.sandbox.hit-pay.com/v1/payment-requests');
  assert.deepEqual(request.headers['X-BUSINESS-API-KEY'], { env: 'HITPAY_API_KEY' });
  assert.equal(JSON.stringify(request.headers).includes('secret'), false);
  assert.equal(request.body, '{"amount":25.00,"currency":"SGD","payment_methods":["paynow_online"],"reference_number":"order-123","redirect_url":"https://shop.example/return","webhook":"https://shop.example/api/webhooks/hitpay","generate_qr":true}');
  assert.equal(request.redirectIsPaymentProof, false);
  assert.equal(paymentRedirectProvesPayment, false);
  assert.equal(hitpayDeveloperTools.defaultEnv, 'sandbox');
});

test('FPX is a live MYR request and is refused in the sandbox', () => {
  const request = buildHitpayPaymentRequest({
    credential: 'api-key', env: 'live', currency: 'MYR', amount: '40.50', payment_methods: ['fpx'],
    reference_number: 'order-fpx', redirect_url: 'https://shop.example/fpx',
  });
  assert.equal(request.url, 'https://api.hit-pay.com/v1/payment-requests');
  assert.equal(request.liveMoney, true);
  assert.match(request.body, /"payment_methods":\["fpx"\]/);
  assert.throws(() => buildHitpayPaymentRequest({ ...paynow, payment_methods: ['fpx'], generate_qr: false }), { code: 'SANDBOX_METHOD' });
  assert.throws(() => buildHitpayPaymentRequest({ ...paynow, payment_methods: ['card'], generate_qr: true }), { code: 'QR_METHOD' });
  assert.throws(() => buildHitpayPaymentRequest({ ...paynow, amount: '0.29' }), { code: 'INVALID_AMOUNT' });
  assert.throws(() => buildHitpayPaymentRequest({ ...paynow, amount: 25 }), { code: 'INVALID_AMOUNT' });
});

test('event webhooks verify the raw body with the endpoint salt', async () => {
  const body = new TextEncoder().encode('{"id":"' + paymentId + '","status":"completed"}');
  const signature = createHmac('sha256', endpointSalt).update(body).digest('hex');
  assert.deepEqual(await verifyHitpaySignature({ body, signature, endpointSalt }), { ok: true, saltKind: 'webhook-endpoint' });
  const changed = new Uint8Array(body);
  changed[changed.length - 2] ^= 1;
  assert.equal((await verifyHitpaySignature({ body: changed, signature, endpointSalt })).ok, false);
  const spaced = new TextEncoder().encode('{ "id": "' + paymentId + '", "status": "completed" }');
  assert.equal((await verifyHitpaySignature({ body: spaced, signature, endpointSalt })).ok, false);
  await assert.rejects(verifyHitpaySignature({ body: '{"ok":true}', signature, endpointSalt }), { code: 'RAW_BODY' });
  const event = await readHitpayWebhook({
    body, signature, endpointSalt, headers: { 'Hitpay-Event-Type': 'completed', 'Hitpay-Event-Object': 'payment_request' },
  });
  assert.equal(event.ok, true);
  assert.equal(event.eventObject, 'payment_request');
  assert.equal(event.payload.status, 'completed');
  assert.equal((await readHitpayWebhook({ body: changed, signature, endpointSalt, headers: {} })).ok, false);
});

test('older callbacks verify sorted parameter text with the API-key salt', async () => {
  const params = { status: 'completed', reference_number: 'order-123' };
  const source = 'reference_numberorder-123statuscompleted';
  params.hmac = createHmac('sha256', apiKeySalt).update(source).digest('hex');
  assert.deepEqual(await verifyHitpayParameterHmac(params, apiKeySalt), { ok: true, saltKind: 'api-key' });
  assert.equal((await verifyHitpayParameterHmac({ ...params, status: 'failed' }, apiKeySalt)).ok, false);
  await assert.rejects(verifyHitpayParameterHmac({ ...params, amount: 25 }, apiKeySalt), { code: 'INVALID_PARAMETERS' });
});

const paynowMethod = { id: 'cpmt_1Ab2Cd3Ef4', hitpayMethod: 'paynow_online', displayName: 'PayNow', chargeAutomatically: false };
const shopeeMethod = { id: 'cpmt_ShopeePay1', hitpayMethod: 'shopee_pay', hitpayRecurringMethod: 'shopee_recurring', displayName: 'ShopeePay', chargeAutomatically: true };

test('Stripe one-time PayNow embeds a QR request and leaves the PaymentIntent incomplete', () => {
  const plan = planHitpayStripeCheckout({
    flow: 'one-time', method: paynowMethod, amountCents: 2500, currency: 'sgd', reference: 'pi_3Abcd1234567890',
    webhook: 'https://shop.example/api/hitpay/webhook', credential: 'api-key', embed: true,
  });
  assert.equal(plan.paymentIntentStaysIncomplete, true);
  assert.equal(plan.hitpay.body.includes('"amount":25.00'), true);
  assert.equal(plan.hitpay.body.includes('"generate_qr":true'), true);
  assert.deepEqual(plan.embedded, { type: 'embedded', subtitle: 'Pay with PayNow', handleRender: true, handleDestroy: true, preview: true });
  assert.equal(plan.stripe.recordAfter, 'completed');
  assert.throws(() => planHitpayStripeCheckout({
    flow: 'auto-charge', method: paynowMethod, amountCents: 2500, currency: 'SGD', reference: 'sub_1234567890abcd',
    email: 'buyer@example.com', redirectUrl: 'https://shop.example/setup', credential: 'api-key',
  }), { code: 'NO_TOKEN' });
  assert.throws(() => planHitpayStripeCheckout({
    flow: 'one-time', method: { ...paynowMethod, id: 'cpmt_YOUR_PAYNOW_ID' }, amountCents: 25, currency: 'SGD',
    reference: 'pi_3Abcd1234567890', webhook: 'https://shop.example/api/hitpay/webhook', credential: 'api-key',
  }), { code: 'INVALID_CPM' });
});

test('auto-charge tokenizes ShopeePay and out-of-band PayNow waits for a completed HitPay status', () => {
  const plan = planHitpayStripeCheckout({
    flow: 'auto-charge', method: shopeeMethod, amountCents: 1000, currency: 'SGD', reference: 'sub_1234567890abcd',
    email: 'buyer@example.com', redirectUrl: 'https://shop.example/setup/complete', credential: 'api-key',
  });
  assert.equal(plan.chargeWhenStatus, 'active');
  assert.equal(plan.stripe.collection_method, 'charge_automatically');
  assert.equal(plan.hitpay.body, 'customer_email=buyer%40example.com&amount=10.00&currency=SGD&redirect_url=https%3A%2F%2Fshop.example%2Fsetup%2Fcomplete&reference=sub_1234567890abcd&generate_direct_link=true&payment_methods%5B%5D=shopee_recurring');
  const charge = buildHitpayRecurringChargeRequest({ id: 'recur_12345678', amountCents: 1000, currency: 'sgd', credential: 'api-key' });
  assert.equal(charge.requiresRecurringStatus, 'active');
  assert.equal(charge.body, '{"amount":10.00,"currency":"SGD"}');
  const invoice = planHitpayStripeCheckout({
    flow: 'out-of-band', method: paynowMethod, amountCents: 2500, currency: 'SGD', reference: 'in_1234567890abcd',
    webhook: 'https://shop.example/api/hitpay/webhook', credential: 'api-key',
  });
  assert.deepEqual(invoice.stripe.subscription, { collection_method: 'send_invoice', days_until_due: 0 });
  assert.equal(invoice.stripe.invoice.requiresHitpayStatus, 'completed');
  assert.equal(buildHitpayStripeRecord({
    cpmId: paynowMethod.id, amountCents: 2500, currency: 'SGD', hitpayPaymentId: 'pay_12345678', presence: 'on_session', hitpayStatus: 'completed',
  }).outcome, 'guaranteed');
  assert.equal(buildHitpayStripeRecord({
    cpmId: shopeeMethod.id, amountCents: 1000, currency: 'SGD', hitpayPaymentId: 'pay_12345678', presence: 'off_session', hitpayStatus: 'pending',
  }).confirmByWebhook, true);
  assert.throws(() => buildHitpayStripeRecord({
    cpmId: paynowMethod.id, amountCents: 2500, currency: 'SGD', hitpayPaymentId: 'pay_12345678', presence: 'on_session', hitpayStatus: 'pending',
  }), { code: 'UNCONFIRMED_PAYMENT' });
  assert.deepEqual(hitpayStripe.serverSecrets, ['STRIPE_RESTRICTED_KEY', 'HITPAY_API_KEY', 'HITPAY_SALT']);
  assert.deepEqual(projectHitpayCheckoutPresentation({
    qr_code_data: { qr_code: 'PAYNOW-QR' }, url: 'https://securecheckout.sandbox.hit-pay.com/payment-request/checkout',
  }), { redirectIsPaymentProof: false, qrCode: 'PAYNOW-QR', checkoutUrl: 'https://securecheckout.sandbox.hit-pay.com/payment-request/checkout' });
});

test('MCP and WebMCP keep the published money and confirmation limits', () => {
  assert.equal(hitpayMcp.url, 'https://mcp.hit-pay.com/');
  assert.deepEqual(hitpayMcpClientConfig(), { mcpServers: { hitpay: { url: 'https://mcp.hit-pay.com/' } } });
  assert.deepEqual(admitHitpayOperation('mcp', 'sales'), { surface: 'mcp', operation: 'sales' });
  assert.throws(() => admitHitpayOperation('mcp', 'refund'), { code: 'EXCLUDED_OPERATION' });
  assert.throws(() => admitHitpayOperation('plugin', 'settings'), { code: 'EXCLUDED_OPERATION' });
  assert.throws(() => admitHitpayOperation('webmcp', 'submit_payment'), { code: 'CONFIRMATION_REQUIRED' });
  assert.deepEqual(admitHitpayOperation('webmcp', 'submit_payment', { confirmed: true }), { surface: 'webmcp', operation: 'submit_payment', consequential: true });
  assert.throws(() => admitHitpayOperation('webmcp', 'submit_payment', { store: true, confirmed: true }), { code: 'STORE_DOES_NOT_SUBMIT' });
  assert.equal(admitHitpayOperation('webmcp', 'search_products', { store: true }).discovered, true);
});

test('Stripe records keep pending renewals open and refuse currencies without cents', () => {
  const input = { cpmId: shopeeMethod.id, amountCents: 1000, currency: 'SGD', hitpayPaymentId: 'pay_12345678', presence: 'off_session' };
  const pending = buildHitpayStripeRecord({ ...input, hitpayStatus: 'pending' });
  assert.equal(pending.url, 'https://api.stripe.com/v1/payment_records/report_payment');
  assert.equal(pending.outcome, undefined);
  assert.deepEqual(pending.params, {
    amount_requested: { value: 1000, currency: 'sgd' },
    payment_method_details: { type: 'custom', custom: { type: shopeeMethod.id } },
    processor_details: { type: 'custom', custom: { payment_reference: 'pay_12345678' } },
    customer_presence: 'off_session',
  });
  assert.equal(pending.followUp.operation, 'paymentRecords.reportPaymentAttemptGuaranteed');
  const done = buildHitpayStripeRecord({ ...input, hitpayStatus: 'succeeded' });
  assert.equal(done.params.outcome, 'guaranteed');
  assert.equal(done.followUp, undefined);
  assert.equal(hitpayStripe.stripeJsBeta, undefined);
  assert.deepEqual(hitpayStripe.stripePermissions, ['payment_records_write']);
  for (const currency of ['JPY', 'krw', 'ISK', 'KWD', 'bhd', 'TND', 'ZZZ']) {
    assert.throws(() => buildHitpayStripeRecord({ ...input, currency, hitpayStatus: 'completed' }), { code: 'INVALID_CURRENCY' });
    assert.throws(() => buildHitpayRecurringChargeRequest({ id: 'recur_12345678', amountCents: 1000, currency, credential: 'api-key' }), { code: 'INVALID_CURRENCY' });
    assert.throws(() => planHitpayStripeCheckout({
      flow: 'one-time', method: paynowMethod, amountCents: 2500, currency, reference: 'pi_3Abcd1234567890',
      webhook: 'https://shop.example/api/hitpay/webhook', credential: 'api-key',
    }), { code: 'INVALID_CURRENCY' });
  }
});
