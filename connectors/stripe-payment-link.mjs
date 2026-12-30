// Offline Stripe Payment Link requests. The host sends them and holds the restricted key.
const submitTypes = new Set(['auto', 'book', 'donate', 'pay', 'subscribe']);
const intervals = new Set(['day', 'week', 'month', 'year']);
const hosts = new Set(['buy.stripe.com', 'book.stripe.com', 'donate.stripe.com']);
const currencies = new Set(Intl.supportedValuesOf('currency').map(code => code.toLowerCase()));
const utmKeys = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'];
const shareKeys = new Set(['client_reference_id', 'prefilled_email', 'locked_prefilled_email', 'prefilled_promo_code', 'prefilled_amount', 'locale', ...utmKeys]);
const linkKeys = new Set(['mode', 'idempotencyKey', 'lineItems', 'customerChoosesAmount', 'recurring', 'trialPeriodDays', 'allowPromotionCodes', 'billingAddressCollection', 'phoneNumberCollection', 'shippingCountries', 'optionalItems', 'completedSessionLimit', 'afterCompletion', 'submitType', 'metadata']);
const locales = new Set('ar auto bg cs da de el en en-GB es es-419 et fi fil fr fr-CA he hr hu id it ja ko lt lv ms mt nb nl pl pt pt-BR ro ru sk sl sv th tr vi zh zh-HK zh-TW'.split(' '));
const emailPattern = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

export const stripePaymentLinks = Object.freeze({
  docs: 'https://docs.stripe.com/payment-links.md',
  apiVersion: '2026-12-16.endive',
  secretEnv: 'STRIPE_RESTRICTED_KEY',
  hosted: true,
  reusable: true,
  adaptivePricing: true,
  dynamicPaymentMethods: true,
  partialPayments: false,
  paymentPlans: false,
  quotes: false,
  customerChoosesAmount: true,
  customerChoosesAmountRecurring: false,
  editableQuantities: true,
  promotionCodes: true,
  optionalItems: true,
  subscriptionBillingDate: false,
  subscriptionEndDate: false,
  subscriptionPaymentCount: false,
  purchaseLimitIsNotBillingCount: true,
  buyButton: 'dashboard',
  fulfillmentEvents: Object.freeze(['checkout.session.completed', 'checkout.session.async_payment_succeeded']),
});

function reject(code, message = code) { throw Object.assign(new Error(message), { code }); }
function own(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) reject('INVALID_INPUT');
  return value;
}
function only(value, keys) {
  own(value);
  for (const key of Object.keys(value)) if (!keys.includes(key)) reject('INVALID_INPUT', `Unsupported field ${key.slice(0, 40)}`);
  return value;
}
function text(value, max, code) {
  if (typeof value !== 'string' || value.length < 1 || value.length > max || /[\u0000-\u001f\u007f]/.test(value)) reject(code);
  return value;
}
function integer(value, min, max) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) reject('INVALID_INPUT');
  return value;
}
function currency(value) {
  if (typeof value !== 'string' || !currencies.has(value)) reject('INVALID_CURRENCY');
  return value;
}
function priceId(value) {
  if (typeof value !== 'string' || !/^price_[A-Za-z0-9]{8,64}$/.test(value)) reject('INVALID_PRICE');
  return value;
}
function modeOf(value) {
  const mode = value ?? 'test';
  if (mode !== 'test' && mode !== 'live') reject('INVALID_INPUT');
  return mode;
}
function form(entries) {
  const params = new URLSearchParams();
  for (const [key, value] of entries) params.append(key, value);
  return params.toString();
}
function request(input, path, entries, permissions) {
  const mode = modeOf(input.mode);
  const key = input.idempotencyKey;
  if (typeof key !== 'string' || !/^[A-Za-z0-9_:.-]{8,255}$/.test(key)) reject('INVALID_IDEMPOTENCY_KEY');
  return {
    mode, liveMoney: mode === 'live', method: 'POST', url: 'https://api.stripe.com' + path,
    headers: {
      Authorization: { env: stripePaymentLinks.secretEnv, scheme: 'Bearer', keyPrefix: `rk_${mode}_` },
      'Content-Type': 'application/x-www-form-urlencoded',
      'Stripe-Version': stripePaymentLinks.apiVersion,
      'Idempotency-Key': key,
    },
    body: form(entries),
    permissions,
    hostOwnedRequirements: [
      `Check that ${stripePaymentLinks.secretEnv} starts with rk_${mode}_`,
      'Send once per idempotency key and reuse that key on retry',
      `Project the response with mode ${mode}`,
    ],
    fulfillmentEvents: [...stripePaymentLinks.fulfillmentEvents],
    fulfillmentRule: 'Fulfill only when the Checkout Session payment_status is not unpaid',
    networkDispatched: false,
    dispatchReady: false,
  };
}

export function buildStripeCustomAmountPrice(input) {
  only(input, ['mode', 'idempotencyKey', 'product', 'currency', 'preset', 'minimum', 'maximum']);
  if (typeof input.product !== 'string' || !/^prod_[A-Za-z0-9]{8,64}$/.test(input.product)) reject('INVALID_PRICE');
  const entries = [['currency', currency(input.currency)], ['product', input.product], ['custom_unit_amount[enabled]', 'true']];
  const bounds = {};
  for (const key of ['preset', 'minimum', 'maximum']) {
    if (!Object.hasOwn(input, key)) continue;
    if (input[key] === 0) reject('INVALID_AMOUNT');
    bounds[key] = integer(input[key], 1, 99999999);
  }
  if (bounds.minimum !== undefined && bounds.maximum !== undefined && bounds.minimum > bounds.maximum) reject('INVALID_AMOUNT');
  if (bounds.preset !== undefined && bounds.minimum !== undefined && bounds.preset < bounds.minimum) reject('INVALID_AMOUNT');
  if (bounds.preset !== undefined && bounds.maximum !== undefined && bounds.preset > bounds.maximum) reject('INVALID_AMOUNT');
  for (const key of ['preset', 'minimum', 'maximum']) {
    if (bounds[key] !== undefined) entries.push([`custom_unit_amount[${key}]`, String(bounds[key])]);
  }
  return request(input, '/v1/prices', entries, ['plan_write']);
}

function priceData(value, index, entries) {
  only(value, ['name', 'description', 'currency', 'unitAmount', 'recurring']);
  const prefix = `line_items[${index}][price_data]`;
  entries.push([`${prefix}[product_data][name]`, text(value.name, 250, 'INVALID_INPUT')]);
  if (Object.hasOwn(value, 'description')) entries.push([`${prefix}[product_data][description]`, text(value.description, 500, 'INVALID_INPUT')]);
  const code = currency(value.currency);
  const recurring = Object.hasOwn(value, 'recurring');
  const amount = integer(value.unitAmount, 0, 99999999);
  if (amount === 0 && !recurring) reject('INVALID_AMOUNT');
  entries.push([`${prefix}[currency]`, code], [`${prefix}[unit_amount]`, String(amount)]);
  if (recurring) {
    own(value.recurring);
    if (Object.keys(value.recurring).join() !== 'interval' || !intervals.has(value.recurring.interval)) reject('INVALID_INPUT');
    entries.push([`${prefix}[recurring][interval]`, value.recurring.interval]);
  }
  return { code, recurring };
}

function lineItems(items, choosing) {
  if (!Array.isArray(items) || items.length < 1 || items.length > 20 || (choosing && items.length !== 1)) reject('INVALID_INPUT');
  const entries = [];
  let recurring = false, inline = false, saved = false, code = null;
  items.forEach((item, index) => {
    only(item, ['price', 'priceData', 'quantity', 'adjustableQuantity']);
    const quantity = integer(item.quantity, 1, 999999);
    if (choosing && (quantity !== 1 || Object.hasOwn(item, 'adjustableQuantity') || !Object.hasOwn(item, 'price'))) reject('INVALID_QUANTITY');
    if (Object.hasOwn(item, 'price') === Object.hasOwn(item, 'priceData')) reject('INVALID_INPUT');
    if (Object.hasOwn(item, 'price')) {
      entries.push([`line_items[${index}][price]`, priceId(item.price)]);
      saved = true;
    } else {
      const price = priceData(item.priceData, index, entries);
      if (code !== null && code !== price.code) reject('INVALID_CURRENCY', 'All line items must use one currency');
      code = price.code;
      inline = true;
      recurring ||= price.recurring;
    }
    entries.push([`line_items[${index}][quantity]`, String(quantity)]);
    if (!Object.hasOwn(item, 'adjustableQuantity')) return;
    only(item.adjustableQuantity, ['minimum', 'maximum']);
    const minimum = integer(item.adjustableQuantity.minimum, 1, 99);
    const maximum = integer(item.adjustableQuantity.maximum, 1, 99);
    if (maximum < minimum || quantity < minimum || quantity > maximum) reject('INVALID_QUANTITY');
    entries.push([`line_items[${index}][adjustable_quantity][enabled]`, 'true']);
    entries.push([`line_items[${index}][adjustable_quantity][minimum]`, String(minimum)]);
    entries.push([`line_items[${index}][adjustable_quantity][maximum]`, String(maximum)]);
  });
  return { entries, recurring, inline, saved };
}

export function buildStripePaymentLink(input) {
  const source = own(input);
  for (const key of Object.keys(source)) if (!linkKeys.has(key)) reject('INVALID_INPUT', `Unsupported field ${key.slice(0, 40)}`);
  for (const flag of ['customerChoosesAmount', 'recurring']) {
    if (Object.hasOwn(source, flag) && typeof source[flag] !== 'boolean') reject('INVALID_INPUT');
  }
  const choosing = source.customerChoosesAmount === true;
  if (choosing && source.recurring === true) reject('INVALID_INPUT');
  const items = lineItems(source.lineItems, choosing);
  const entries = items.entries;
  if (source.recurring === false && items.recurring) reject('INVALID_INPUT');
  if (Object.hasOwn(source, 'trialPeriodDays')) {
    // Only a saved price can be recurring without saying so here.
    if (!items.recurring && !(source.recurring === true && items.saved)) reject('INVALID_TRIAL', 'A trial needs a recurring line item');
    entries.push(['subscription_data[trial_period_days]', String(integer(source.trialPeriodDays, 1, 730))]);
  }
  if (Object.hasOwn(source, 'allowPromotionCodes')) {
    if (typeof source.allowPromotionCodes !== 'boolean') reject('INVALID_INPUT');
    entries.push(['allow_promotion_codes', String(source.allowPromotionCodes)]);
  }
  if (Object.hasOwn(source, 'billingAddressCollection')) {
    if (source.billingAddressCollection !== 'auto' && source.billingAddressCollection !== 'required') reject('INVALID_INPUT');
    entries.push(['billing_address_collection', source.billingAddressCollection]);
  }
  if (Object.hasOwn(source, 'phoneNumberCollection')) {
    if (typeof source.phoneNumberCollection !== 'boolean') reject('INVALID_INPUT');
    entries.push(['phone_number_collection[enabled]', String(source.phoneNumberCollection)]);
  }
  if (Object.hasOwn(source, 'shippingCountries')) {
    if (!Array.isArray(source.shippingCountries) || source.shippingCountries.length < 1 || source.shippingCountries.length > 50) reject('INVALID_INPUT');
    const seen = new Set();
    source.shippingCountries.forEach((country, index) => {
      if (typeof country !== 'string' || !/^[A-Z]{2}$/.test(country) || seen.has(country)) reject('INVALID_INPUT');
      seen.add(country);
      entries.push([`shipping_address_collection[allowed_countries][${index}]`, country]);
    });
  }
  if (Object.hasOwn(source, 'optionalItems')) {
    if (choosing || !Array.isArray(source.optionalItems) || source.optionalItems.length < 1 || source.optionalItems.length > 10) reject('INVALID_INPUT');
    if (source.lineItems.length + source.optionalItems.length > 20) reject('INVALID_INPUT');
    source.optionalItems.forEach((item, index) => {
      own(item);
      if (Object.keys(item).sort().join() !== 'price,quantity') reject('INVALID_INPUT');
      entries.push([`optional_items[${index}][price]`, priceId(item.price)]);
      entries.push([`optional_items[${index}][quantity]`, String(integer(item.quantity, 1, 999999))]);
    });
  }
  if (Object.hasOwn(source, 'completedSessionLimit')) entries.push(['restrictions[completed_sessions][limit]', String(integer(source.completedSessionLimit, 1, 999999))]);
  if (Object.hasOwn(source, 'afterCompletion')) {
    const after = own(source.afterCompletion);
    if (after.type === 'redirect') {
      only(after, ['type', 'url']);
      text(after.url, 2048, 'INVALID_URL');
      let url;
      try { url = new URL(after.url); } catch { reject('INVALID_URL'); }
      if (url.protocol !== 'https:' || url.username || url.password) reject('INVALID_URL');
      entries.push(['after_completion[type]', 'redirect'], ['after_completion[redirect][url]', after.url]);
    } else if (after.type === 'hosted_confirmation') {
      only(after, ['type', 'message']);
      entries.push(['after_completion[type]', 'hosted_confirmation']);
      if (Object.hasOwn(after, 'message')) entries.push(['after_completion[hosted_confirmation][custom_message]', text(after.message, 500, 'INVALID_INPUT')]);
    } else reject('INVALID_INPUT');
  }
  if (Object.hasOwn(source, 'submitType')) {
    if (!submitTypes.has(source.submitType)) reject('INVALID_INPUT');
    entries.push(['submit_type', source.submitType]);
  }
  if (Object.hasOwn(source, 'metadata')) {
    own(source.metadata);
    const keys = Object.keys(source.metadata).sort();
    if (keys.length < 1 || keys.length > 50) reject('INVALID_INPUT');
    for (const key of keys) {
      if (!/^[A-Za-z0-9_]{1,40}$/.test(key)) reject('INVALID_INPUT');
      entries.push([`metadata[${key}]`, text(source.metadata[key], 500, 'INVALID_INPUT')]);
    }
  }
  const permissions = items.inline ? ['payment_links_write', 'plan_write', 'product_write'] : ['payment_links_write'];
  const built = request(source, '/v1/payment_links', entries, permissions);
  built.dynamicPaymentMethods = true;
  built.customerChoosesAmount = choosing;
  built.purchaseLimitIsNotBillingCount = Object.hasOwn(source, 'completedSessionLimit');
  return built;
}

export function buildStripePaymentLinkUpdate(input) {
  const { id, active, inactiveMessage } = only(input, ['id', 'active', 'inactiveMessage', 'mode', 'idempotencyKey']);
  if (typeof id !== 'string' || !/^plink_[A-Za-z0-9]{8,64}$/.test(id) || typeof active !== 'boolean') reject('INVALID_LINK');
  const entries = [['active', String(active)]];
  if (inactiveMessage !== undefined) entries.push(['inactive_message', text(inactiveMessage, 500, 'INVALID_INPUT')]);
  return request(input, '/v1/payment_links/' + id, entries, ['payment_links_write']);
}

function shareValue(query, key, pattern, code) {
  const value = query[key];
  if (typeof value !== 'string' || !pattern.test(value)) reject(code, `${key} has a value Stripe would drop`);
  return value;
}

export function shareStripePaymentLink(url, query = {}) {
  text(url, 2048, 'INVALID_URL');
  let parsed;
  try { parsed = new URL(url); } catch { reject('INVALID_URL'); }
  if (parsed.protocol !== 'https:' || !hosts.has(parsed.hostname) || parsed.port || parsed.username || parsed.password
    || parsed.search || parsed.hash || !/^\/[A-Za-z0-9_-]{1,128}$/.test(parsed.pathname)) reject('INVALID_URL');
  own(query);
  for (const key of Object.keys(query)) if (!shareKeys.has(key)) reject('INVALID_INPUT', `Unsupported field ${key.slice(0, 40)}`);
  const set = (key, value) => parsed.searchParams.set(key, value);
  if (query.client_reference_id !== undefined) set('client_reference_id', shareValue(query, 'client_reference_id', /^[A-Za-z0-9_-]{1,200}$/, 'INVALID_REFERENCE'));
  for (const key of ['prefilled_email', 'locked_prefilled_email']) {
    if (query[key] === undefined) continue;
    text(query[key], 254, 'INVALID_EMAIL');
    set(key, shareValue(query, key, emailPattern, 'INVALID_EMAIL'));
  }
  if (query.prefilled_promo_code !== undefined) set('prefilled_promo_code', shareValue(query, 'prefilled_promo_code', /^[A-Za-z0-9]{1,40}$/, 'INVALID_PROMO_CODE'));
  if (query.prefilled_amount !== undefined) {
    const amount = query.prefilled_amount;
    if (!Number.isSafeInteger(amount) || amount < 1 || amount > 99999999) reject('INVALID_AMOUNT', 'prefilled_amount must be a positive integer');
    set('prefilled_amount', String(amount));
  }
  if (query.locale !== undefined) {
    if (!locales.has(query.locale)) reject('INVALID_LOCALE', 'locale is not a supported Stripe locale');
    set('locale', query.locale);
  }
  for (const key of utmKeys) if (query[key] !== undefined) set(key, shareValue(query, key, /^[A-Za-z0-9_-]{1,150}$/, 'INVALID_UTM'));
  return parsed.toString();
}

export function projectStripePaymentLink(payload, options) {
  const mode = own(options).mode;
  if (mode !== 'test' && mode !== 'live') reject('INVALID_INPUT', 'mode must be test or live');
  own(payload);
  if (payload.object !== 'payment_link' || typeof payload.id !== 'string' || !/^plink_[A-Za-z0-9]{8,64}$/.test(payload.id)) reject('INVALID_LINK');
  if (typeof payload.active !== 'boolean' || typeof payload.livemode !== 'boolean') reject('INVALID_LINK');
  if (payload.livemode !== (mode === 'live')) reject('MODE_MISMATCH', `Expected a ${mode} mode payment link`);
  const url = shareStripePaymentLink(payload.url);
  currency(payload.currency);
  return { id: payload.id, active: payload.active, livemode: payload.livemode, url, currency: payload.currency, allowPromotionCodes: payload.allow_promotion_codes === true };
}
