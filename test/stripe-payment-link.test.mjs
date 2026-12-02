import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildStripeCustomAmountPrice, buildStripePaymentLink, buildStripePaymentLinkUpdate,
  projectStripePaymentLink, shareStripePaymentLink, stripePaymentLinks,
} from '../connectors/stripe-payment-link.mjs';

const price = 'price_1Ab2Cd3Ef4';
const link = 'https://buy.stripe.com/test_cN25nr0iZ7bUa7meUY';

test('a fixed-price link stays on the hosted page and leaves the secret key with the host', () => {
  const request = buildStripePaymentLink({
    lineItems: [{ price, quantity: 1 }],
    paymentMethodTypes: ['card', 'klarna'],
    allowPromotionCodes: true,
    completedSessionLimit: 5,
  });
  assert.equal(request.mode, 'test');
  assert.equal(request.liveMoney, false);
  assert.equal(request.url, 'https://api.stripe.com/v1/payment_links');
  assert.deepEqual(request.headers.Authorization, { env: 'STRIPE_SECRET_KEY', scheme: 'Basic' });
  assert.equal(request.headers['Stripe-Version'], '2026-11-18.endive');
  assert.equal(request.body, 'line_items%5B0%5D%5Bprice%5D=price_1Ab2Cd3Ef4&line_items%5B0%5D%5Bquantity%5D=1&payment_method_types%5B0%5D=card&payment_method_types%5B1%5D=klarna&allow_promotion_codes=true&restrictions%5Bcompleted_sessions%5D%5Blimit%5D=5');
  assert.equal(request.dynamicPaymentMethods, false);
  assert.equal(request.purchaseLimitIsNotBillingCount, true);
  assert.equal(stripePaymentLinks.partialPayments, false);
  assert.equal(stripePaymentLinks.subscriptionPaymentCount, false);
  assert.equal(stripePaymentLinks.purchaseLimitIsNotBillingCount, true);
  assert.throws(() => buildStripePaymentLink({ lineItems: [{ price, quantity: 1 }], trialPeriodDays: 7 }), { code: 'INVALID_INPUT' });
});

test('inline prices, trials, and customer-chosen amounts keep their documented limits', () => {
  const shirt = buildStripePaymentLink({
    mode: 'live',
    lineItems: [{ priceData: { name: 'T-shirt', description: 'This is a t-shirt', currency: 'usd', unitAmount: 1000 }, quantity: 1, adjustableQuantity: { minimum: 1, maximum: 10 } }],
  });
  assert.equal(shirt.liveMoney, true);
  assert.equal(shirt.dynamicPaymentMethods, true);
  assert.match(shirt.body, /product_data%5D%5Bname%5D=T-shirt/);
  assert.match(shirt.body, /unit_amount%5D=1000/);
  assert.match(shirt.body, /adjustable_quantity%5D%5Bmaximum%5D=10/);
  const trial = buildStripePaymentLink({ recurring: true, lineItems: [{ price, quantity: 1 }], trialPeriodDays: 7 });
  assert.match(trial.body, /subscription_data%5Btrial_period_days%5D=7/);
  const chosen = buildStripeCustomAmountPrice({ product: 'prod_1Ab2Cd3Ef4', currency: 'usd', preset: 2000, minimum: 500, maximum: 1000000 });
  assert.equal(chosen.body, 'currency=usd&product=prod_1Ab2Cd3Ef4&custom_unit_amount%5Benabled%5D=true&custom_unit_amount%5Bpreset%5D=2000&custom_unit_amount%5Bminimum%5D=500&custom_unit_amount%5Bmaximum%5D=1000000');
  assert.equal(chosen.body.includes('unit_amount='), false);
  const donation = buildStripePaymentLink({ customerChoosesAmount: true, submitType: 'donate', lineItems: [{ price, quantity: 1 }] });
  assert.equal(donation.customerChoosesAmount, true);
  assert.match(donation.body, /submit_type=donate/);
  assert.throws(() => buildStripePaymentLink({ customerChoosesAmount: true, recurring: true, lineItems: [{ price, quantity: 1 }] }), { code: 'INVALID_INPUT' });
  assert.throws(() => buildStripePaymentLink({ customerChoosesAmount: true, lineItems: [{ price, quantity: 2 }] }), { code: 'INVALID_QUANTITY' });
});

test('sharing adds only tracking parameters and a saved link projects without calling Stripe', () => {
  const shared = shareStripePaymentLink(link, { client_reference_id: 'order-123', utm_source: 'newsletter', prefilled_email: 'buyer@example.com' });
  assert.equal(shared, link + '?client_reference_id=order-123&prefilled_email=buyer%40example.com&utm_source=newsletter');
  assert.throws(() => shareStripePaymentLink(link, { secret: 'sk_live_123' }), { code: 'INVALID_INPUT' });
  assert.throws(() => shareStripePaymentLink('https://example.com/pay'), { code: 'INVALID_URL' });
  assert.deepEqual(projectStripePaymentLink({
    id: 'plink_1MoC3ULkdIwHu7ixZjtGpVl2', object: 'payment_link', active: true, livemode: false, currency: 'usd',
    allow_promotion_codes: false, url: link,
  }), { id: 'plink_1MoC3ULkdIwHu7ixZjtGpVl2', active: true, livemode: false, url: link, currency: 'usd', allowPromotionCodes: false });
  const retired = buildStripePaymentLinkUpdate({ id: 'plink_1MoC3ULkdIwHu7ixZjtGpVl2', active: false, inactiveMessage: 'This link has ended.' });
  assert.equal(retired.body, 'active=false&inactive_message=This+link+has+ended.');
});
