import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildStripeCustomAmountPrice, buildStripePaymentLink, buildStripePaymentLinkUpdate,
  projectStripePaymentLink, shareStripePaymentLink, stripePaymentLinks,
} from '../connectors/stripe-payment-link.mjs';
import { createGatewayMcpServer } from '../mcp/server.mjs';

const price = 'price_1Ab2Cd3Ef4';
const link = 'https://buy.stripe.com/test_cN25nr0iZ7bUa7meUY';
const idempotencyKey = 'order-0001-link';
const build = input => buildStripePaymentLink({ idempotencyKey, lineItems: [{ price, quantity: 1 }], ...input });
const inline = (extra = {}) => ({ priceData: { name: 'Deposit', currency: 'sgd', unitAmount: 2000, ...extra }, quantity: 1 });
const saved = { id: 'plink_1MoC3ULkdIwHu7ixZjtGpVl2', object: 'payment_link', active: true, livemode: false, currency: 'usd', allow_promotion_codes: false, url: link };

test('a payment link request is bound to its mode, a restricted key and an idempotency key', () => {
  const request = build({ allowPromotionCodes: true, completedSessionLimit: 5 });
  assert.equal(request.mode, 'test');
  assert.equal(request.liveMoney, false);
  assert.equal(request.url, 'https://api.stripe.com/v1/payment_links');
  assert.deepEqual(request.headers.Authorization, { env: 'STRIPE_RESTRICTED_KEY', scheme: 'Bearer', keyPrefix: 'rk_test_' });
  assert.equal(request.headers['Stripe-Version'], '2026-12-16.endive');
  assert.equal(request.headers['Idempotency-Key'], idempotencyKey);
  assert.equal(request.body, 'line_items%5B0%5D%5Bprice%5D=price_1Ab2Cd3Ef4&line_items%5B0%5D%5Bquantity%5D=1&allow_promotion_codes=true&restrictions%5Bcompleted_sessions%5D%5Blimit%5D=5');
  assert.deepEqual(request.permissions, ['payment_links_write']);
  assert.deepEqual(request.fulfillmentEvents, ['checkout.session.completed', 'checkout.session.async_payment_succeeded']);
  assert.equal(request.hostOwnedRequirements.length, 3);
  assert.equal(request.networkDispatched, false);
  assert.equal(request.dispatchReady, false);
  assert.equal(request.dynamicPaymentMethods, true);
  assert.equal(request.purchaseLimitIsNotBillingCount, true);
  assert.equal(stripePaymentLinks.partialPayments, false);
  assert.equal(stripePaymentLinks.subscriptionPaymentCount, false);
  assert.equal(stripePaymentLinks.purchaseLimitIsNotBillingCount, true);
  assert.equal(build({ mode: 'live' }).headers.Authorization.keyPrefix, 'rk_live_');
});

test('every request builder refuses a missing or invalid idempotency key', () => {
  for (const key of [undefined, 'short', 'has spaces in it', 'x'.repeat(256)]) {
    assert.throws(() => build({ idempotencyKey: key }), { code: 'INVALID_IDEMPOTENCY_KEY' });
    assert.throws(() => buildStripeCustomAmountPrice({ idempotencyKey: key, product: 'prod_1Ab2Cd3Ef4', currency: 'usd' }), { code: 'INVALID_IDEMPOTENCY_KEY' });
    assert.throws(() => buildStripePaymentLinkUpdate({ idempotencyKey: key, id: saved.id, active: false }), { code: 'INVALID_IDEMPOTENCY_KEY' });
  }
});

test('inline prices, trials, and customer-chosen amounts keep their documented limits', () => {
  const shirt = build({
    mode: 'live',
    lineItems: [{ priceData: { name: 'T-shirt', description: 'This is a t-shirt', currency: 'usd', unitAmount: 1000 }, quantity: 1, adjustableQuantity: { minimum: 1, maximum: 10 } }],
  });
  assert.equal(shirt.liveMoney, true);
  assert.deepEqual(shirt.permissions, ['payment_links_write', 'plan_write', 'product_write']);
  assert.match(shirt.body, /product_data%5D%5Bname%5D=T-shirt/);
  assert.match(shirt.body, /unit_amount%5D=1000/);
  assert.match(shirt.body, /adjustable_quantity%5D%5Bmaximum%5D=10/);
  assert.match(build({ recurring: true, trialPeriodDays: 7 }).body, /subscription_data%5Btrial_period_days%5D=7/);
  assert.match(build({ lineItems: [inline({ unitAmount: 0, recurring: { interval: 'month' } })], trialPeriodDays: 7 }).body, /trial_period_days%5D=7/);
  const chosen = buildStripeCustomAmountPrice({ idempotencyKey, product: 'prod_1Ab2Cd3Ef4', currency: 'usd', preset: 2000, minimum: 500, maximum: 1000000 });
  assert.equal(chosen.body, 'currency=usd&product=prod_1Ab2Cd3Ef4&custom_unit_amount%5Benabled%5D=true&custom_unit_amount%5Bpreset%5D=2000&custom_unit_amount%5Bminimum%5D=500&custom_unit_amount%5Bmaximum%5D=1000000');
  assert.deepEqual(chosen.permissions, ['plan_write']);
  const donation = build({ customerChoosesAmount: true, submitType: 'donate' });
  assert.equal(donation.customerChoosesAmount, true);
  assert.match(donation.body, /submit_type=donate/);
  assert.throws(() => build({ customerChoosesAmount: true, recurring: true }), { code: 'INVALID_INPUT' });
  assert.throws(() => build({ customerChoosesAmount: true, lineItems: [{ price, quantity: 2 }] }), { code: 'INVALID_QUANTITY' });
});

test('inputs Stripe would refuse are refused before a request is built', () => {
  const cases = [
    [{ lineItems: [inline({ currency: 'zzz' })] }, 'INVALID_CURRENCY'],
    [{ lineItems: [inline(), inline({ currency: 'usd' })] }, 'INVALID_CURRENCY'],
    [{ lineItems: [inline({ unitAmount: 0 })] }, 'INVALID_AMOUNT'],
    [{ trialPeriodDays: 7 }, 'INVALID_TRIAL'],
    [{ lineItems: [inline()], recurring: true, trialPeriodDays: 7 }, 'INVALID_TRIAL'],
    [{ paymentMethodTypes: ['card'] }, 'INVALID_INPUT'],
    [{ afterCompletion: { type: 'redirect', url: 'https://example.com', extra: 1 } }, 'INVALID_INPUT'],
    [{ lineItems: [{ price, quantity: 1, adjustableQuantity: null }] }, 'INVALID_INPUT'],
  ];
  for (const [input, code] of cases) assert.throws(() => build(input), { code });
  assert.throws(() => buildStripeCustomAmountPrice({ idempotencyKey, product: 'prod_1Ab2Cd3Ef4', currency: 'usd', minimum: 0 }), { code: 'INVALID_AMOUNT' });
  assert.throws(() => buildStripePaymentLinkUpdate({ idempotencyKey, id: saved.id, active: true, extra: 1 }), { code: 'INVALID_INPUT' });
});

test('sharing adds only valid tracking parameters', () => {
  const shared = shareStripePaymentLink(link, { client_reference_id: 'order-123', utm_source: 'newsletter', prefilled_email: 'buyer@example.com' });
  assert.equal(shared, link + '?client_reference_id=order-123&prefilled_email=buyer%40example.com&utm_source=newsletter');
  assert.equal(shareStripePaymentLink(link, { locked_prefilled_email: 'a@b.co', prefilled_promo_code: 'SAVE10', prefilled_amount: 2000, locale: 'en-GB' }),
    link + '?locked_prefilled_email=a%40b.co&prefilled_promo_code=SAVE10&prefilled_amount=2000&locale=en-GB');
  const cases = [
    [{ secret: 'sk_live_123' }, 'INVALID_INPUT'],
    [{ client_reference_id: 'order:42' }, 'INVALID_REFERENCE'],
    [{ utm_source: 'news letter' }, 'INVALID_UTM'],
    [{ prefilled_promo_code: 'SAVE-10' }, 'INVALID_PROMO_CODE'],
    [{ prefilled_amount: 0 }, 'INVALID_AMOUNT'],
    [{ locale: 'english' }, 'INVALID_LOCALE'],
  ];
  for (const [query, code] of cases) assert.throws(() => shareStripePaymentLink(link, query), { code });
  for (const url of ['https://example.com/pay', 'https://buy.stripe.com:8443/abc', 'https://buy.stripe.com/', 'https://buy.stripe.com/a/b']) {
    assert.throws(() => shareStripePaymentLink(url), { code: 'INVALID_URL' });
  }
});

test('a saved link projects only in the expected mode', () => {
  assert.deepEqual(projectStripePaymentLink(saved, { mode: 'test' }),
    { id: saved.id, active: true, livemode: false, url: link, currency: 'usd', allowPromotionCodes: false });
  assert.throws(() => projectStripePaymentLink({ ...saved, livemode: true }, { mode: 'test' }), { code: 'MODE_MISMATCH' });
  assert.throws(() => projectStripePaymentLink(saved, { mode: 'live' }), { code: 'MODE_MISMATCH' });
  assert.throws(() => projectStripePaymentLink(saved), { code: 'INVALID_INPUT' });
  const retired = buildStripePaymentLinkUpdate({ idempotencyKey, id: saved.id, active: false, inactiveMessage: 'This link has ended.' });
  assert.equal(retired.body, 'active=false&inactive_message=This+link+has+ended.');
});

test('the Stripe tools stay offline and in test mode', async () => {
  const server = createGatewayMcpServer({ env: {} });
  const built = await server.callTool('gateway.stripe.build_test_payment_link', {
    idempotencyKey, lineItems: [inline()], metadata: { order: 'o1' }, afterCompletion: { type: 'redirect', url: 'https://shop.example/done' },
  });
  assert.equal(built.networkDispatched, false);
  assert.equal(built.spec.mode, 'test');
  assert.match(built.spec.body, /metadata%5Border%5D=o1/);
  await assert.rejects(server.callTool('gateway.stripe.build_test_payment_link', { lineItems: [inline()] }));
  await assert.rejects(server.callTool('gateway.stripe.build_test_payment_link', { idempotencyKey, lineItems: [inline()], mode: 'live' }));

  const call = args => server.callTool('gateway.stripe.payment_link', args);
  assert.equal((await call({ action: 'describe' })).descriptor.apiVersion, stripePaymentLinks.apiVersion);
  assert.equal((await call({ action: 'share', url: link, query: { client_reference_id: 'o1' } })).url, link + '?client_reference_id=o1');
  assert.equal((await call({ action: 'project', responseJson: JSON.stringify(saved) })).link.id, saved.id);
  await assert.rejects(call({ action: 'project', responseJson: JSON.stringify({ ...saved, livemode: true }) }));
  const update = await call({ action: 'update', id: saved.id, active: false, idempotencyKey });
  assert.equal(update.spec.headers.Authorization.keyPrefix, 'rk_test_');
  const custom = await call({ action: 'custom_amount_price', product: 'prod_1Ab2Cd3Ef4', currency: 'sgd', idempotencyKey });
  assert.equal(custom.spec.mode, 'test');
  await assert.rejects(call({ action: 'describe', url: link }));
  const economy = createGatewayMcpServer({ env: {}, profile: 'economy' }).listTools().map(tool => tool.name);
  assert.ok(economy.includes('gateway.stripe.payment_link'));
  const openData = createGatewayMcpServer({ env: {}, profile: 'open-data' }).listTools().map(tool => tool.name);
  assert.equal(openData.some(name => name.startsWith('gateway.stripe.') || name.startsWith('gateway.commerce.')), false);
});
