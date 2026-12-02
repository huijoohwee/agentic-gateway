// Offline Stripe Payment Link requests. The host sends them and holds the secret key.
const paymentMethodTypes = new Set(['affirm', 'afterpay_clearpay', 'alipay', 'alma', 'au_becs_debit', 'bacs_debit', 'bancontact', 'billie', 'bizum', 'blik', 'boleto', 'card', 'cashapp', 'eps', 'fpx', 'giropay', 'grabpay', 'ideal', 'klarna', 'konbini', 'link', 'mb_way', 'mobilepay', 'multibanco', 'oxxo', 'p24', 'pay_by_bank', 'paynow', 'paypal', 'paypay', 'payto', 'pix', 'promptpay', 'satispay', 'scalapay', 'sepa_debit', 'sequra', 'sofort', 'sunbit', 'swish', 'twint', 'upi', 'us_bank_account', 'wechat_pay', 'wero', 'zip']);
const submitTypes = new Set(['auto', 'book', 'donate', 'pay', 'subscribe']);
const intervals = new Set(['day', 'week', 'month', 'year']);
const hosts = new Set(['buy.stripe.com', 'book.stripe.com', 'donate.stripe.com']);
const shareKeys = ['client_reference_id', 'prefilled_email', 'prefilled_promo_code', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'];
const linkKeys = new Set(['mode', 'lineItems', 'customerChoosesAmount', 'recurring', 'trialPeriodDays', 'paymentMethodTypes', 'allowPromotionCodes', 'billingAddressCollection', 'phoneNumberCollection', 'shippingCountries', 'optionalItems', 'completedSessionLimit', 'afterCompletion', 'submitType', 'metadata']);

export const stripePaymentLinks = Object.freeze({
  docs: 'https://docs.stripe.com/payment-links.md',
  apiVersion: '2026-11-18.endive',
  secretEnv: 'STRIPE_SECRET_KEY',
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
});

function reject(code) { throw Object.assign(new Error(code), { code }); }
function own(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) reject('INVALID_INPUT');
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
  if (typeof value !== 'string' || !/^[a-z]{3}$/.test(value)) reject('INVALID_CURRENCY');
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
function request(mode, path, entries) {
  return {
    mode, liveMoney: mode === 'live', method: 'POST', url: 'https://api.stripe.com' + path,
    headers: {
      Authorization: { env: stripePaymentLinks.secretEnv, scheme: 'Basic' },
      'Content-Type': 'application/x-www-form-urlencoded',
      'Stripe-Version': stripePaymentLinks.apiVersion,
    },
    body: form(entries),
  };
}

export function buildStripeCustomAmountPrice(input) {
  own(input);
  for (const key of Object.keys(input)) if (!['mode', 'product', 'currency', 'preset', 'minimum', 'maximum'].includes(key)) reject('INVALID_INPUT');
  if (typeof input.product !== 'string' || !/^prod_[A-Za-z0-9]{8,64}$/.test(input.product)) reject('INVALID_PRICE');
  const entries = [['currency', currency(input.currency)], ['product', input.product], ['custom_unit_amount[enabled]', 'true']];
  const bounds = {};
  for (const key of ['preset', 'minimum', 'maximum']) if (Object.hasOwn(input, key)) bounds[key] = integer(input[key], 0, 99999999);
  if (bounds.minimum !== undefined && bounds.maximum !== undefined && bounds.minimum > bounds.maximum) reject('INVALID_AMOUNT');
  if (bounds.preset !== undefined && bounds.minimum !== undefined && bounds.preset < bounds.minimum) reject('INVALID_AMOUNT');
  if (bounds.preset !== undefined && bounds.maximum !== undefined && bounds.preset > bounds.maximum) reject('INVALID_AMOUNT');
  if (bounds.preset !== undefined) entries.push(['custom_unit_amount[preset]', String(bounds.preset)]);
  if (bounds.minimum !== undefined) entries.push(['custom_unit_amount[minimum]', String(bounds.minimum)]);
  if (bounds.maximum !== undefined) entries.push(['custom_unit_amount[maximum]', String(bounds.maximum)]);
  return request(modeOf(input.mode), '/v1/prices', entries);
}

function priceData(value, index, entries) {
  own(value);
  for (const key of Object.keys(value)) if (!['name', 'description', 'currency', 'unitAmount', 'recurring'].includes(key)) reject('INVALID_INPUT');
  entries.push([`line_items[${index}][price_data][product_data][name]`, text(value.name, 250, 'INVALID_INPUT')]);
  if (Object.hasOwn(value, 'description')) entries.push([`line_items[${index}][price_data][product_data][description]`, text(value.description, 500, 'INVALID_INPUT')]);
  entries.push([`line_items[${index}][price_data][currency]`, currency(value.currency)]);
  entries.push([`line_items[${index}][price_data][unit_amount]`, String(integer(value.unitAmount, 0, 99999999))]);
  if (!Object.hasOwn(value, 'recurring')) return false;
  own(value.recurring);
  if (Object.keys(value.recurring).join() !== 'interval' || !intervals.has(value.recurring.interval)) reject('INVALID_INPUT');
  entries.push([`line_items[${index}][price_data][recurring][interval]`, value.recurring.interval]);
  return true;
}

function lineItems(items, choosing) {
  if (!Array.isArray(items) || items.length < 1 || items.length > 20 || (choosing && items.length !== 1)) reject('INVALID_INPUT');
  const entries = [];
  let recurring = false;
  items.forEach((item, index) => {
    own(item);
    for (const key of Object.keys(item)) if (!['price', 'priceData', 'quantity', 'adjustableQuantity'].includes(key)) reject('INVALID_INPUT');
    const quantity = integer(item.quantity, 1, 999999);
    if (choosing && (quantity !== 1 || Object.hasOwn(item, 'adjustableQuantity') || !Object.hasOwn(item, 'price'))) reject('INVALID_QUANTITY');
    if (Object.hasOwn(item, 'price') === Object.hasOwn(item, 'priceData')) reject('INVALID_INPUT');
    if (item.price) entries.push([`line_items[${index}][price]`, priceId(item.price)]);
    else recurring = priceData(item.priceData, index, entries) || recurring;
    entries.push([`line_items[${index}][quantity]`, String(quantity)]);
    if (!item.adjustableQuantity) return;
    own(item.adjustableQuantity);
    if (Object.keys(item.adjustableQuantity).sort().join() !== 'maximum,minimum' || item.adjustableQuantity.enabled === false) reject('INVALID_INPUT');
    const minimum = integer(item.adjustableQuantity.minimum, 1, 99);
    const maximum = integer(item.adjustableQuantity.maximum, 1, 99);
    if (maximum < minimum || quantity < minimum || quantity > maximum) reject('INVALID_QUANTITY');
    entries.push([`line_items[${index}][adjustable_quantity][enabled]`, 'true']);
    entries.push([`line_items[${index}][adjustable_quantity][minimum]`, String(minimum)]);
    entries.push([`line_items[${index}][adjustable_quantity][maximum]`, String(maximum)]);
  });
  return { entries, recurring };
}

export function buildStripePaymentLink(input) {
  const source = own(input);
  for (const key of Object.keys(source)) if (!linkKeys.has(key)) reject('INVALID_INPUT');
  const choosing = source.customerChoosesAmount === true;
  if (Object.hasOwn(source, 'customerChoosesAmount') && source.customerChoosesAmount !== true && source.customerChoosesAmount !== false) reject('INVALID_INPUT');
  if (choosing && source.recurring === true) reject('INVALID_INPUT');
  const items = lineItems(source.lineItems, choosing);
  const entries = items.entries;
  if (source.recurring === false && items.recurring) reject('INVALID_INPUT');
  if (items.recurring || source.recurring === true) {
    if (Object.hasOwn(source, 'trialPeriodDays')) entries.push(['subscription_data[trial_period_days]', String(integer(source.trialPeriodDays, 1, 730))]);
  } else if (Object.hasOwn(source, 'trialPeriodDays')) reject('INVALID_INPUT');
  if (Object.hasOwn(source, 'paymentMethodTypes')) {
    if (!Array.isArray(source.paymentMethodTypes) || source.paymentMethodTypes.length < 1 || source.paymentMethodTypes.length > 20) reject('INVALID_METHOD');
    const seen = new Set();
    source.paymentMethodTypes.forEach((type, index) => {
      if (!paymentMethodTypes.has(type) || seen.has(type)) reject('INVALID_METHOD');
      seen.add(type);
      entries.push([`payment_method_types[${index}]`, type]);
    });
  }
  if (Object.hasOwn(source, 'allowPromotionCodes')) {
    if (typeof source.allowPromotionCodes !== 'boolean') reject('INVALID_INPUT');
    entries.push(['allow_promotion_codes', source.allowPromotionCodes ? 'true' : 'false']);
  }
  if (Object.hasOwn(source, 'billingAddressCollection')) {
    if (source.billingAddressCollection !== 'auto' && source.billingAddressCollection !== 'required') reject('INVALID_INPUT');
    entries.push(['billing_address_collection', source.billingAddressCollection]);
  }
  if (Object.hasOwn(source, 'phoneNumberCollection')) {
    if (typeof source.phoneNumberCollection !== 'boolean') reject('INVALID_INPUT');
    entries.push(['phone_number_collection[enabled]', source.phoneNumberCollection ? 'true' : 'false']);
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
    own(source.afterCompletion);
    if (source.afterCompletion.type === 'redirect') {
      text(source.afterCompletion.url, 2048, 'INVALID_URL');
      let url;
      try { url = new URL(source.afterCompletion.url); } catch { reject('INVALID_URL'); }
      if (url.protocol !== 'https:' || url.username || url.password) reject('INVALID_URL');
      entries.push(['after_completion[type]', 'redirect'], ['after_completion[redirect][url]', source.afterCompletion.url]);
    } else if (source.afterCompletion.type === 'hosted_confirmation') {
      entries.push(['after_completion[type]', 'hosted_confirmation']);
      if (Object.hasOwn(source.afterCompletion, 'message')) entries.push(['after_completion[hosted_confirmation][custom_message]', text(source.afterCompletion.message, 500, 'INVALID_INPUT')]);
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
  const built = request(modeOf(source.mode), '/v1/payment_links', entries);
  built.dynamicPaymentMethods = !Object.hasOwn(source, 'paymentMethodTypes');
  built.customerChoosesAmount = choosing;
  built.purchaseLimitIsNotBillingCount = Object.hasOwn(source, 'completedSessionLimit');
  return built;
}

export function buildStripePaymentLinkUpdate({ id, active, inactiveMessage, mode }) {
  if (typeof id !== 'string' || !/^plink_[A-Za-z0-9]{8,64}$/.test(id) || typeof active !== 'boolean') reject('INVALID_LINK');
  const entries = [['active', active ? 'true' : 'false']];
  if (inactiveMessage !== undefined) entries.push(['inactive_message', text(inactiveMessage, 500, 'INVALID_INPUT')]);
  return request(modeOf(mode), '/v1/payment_links/' + id, entries);
}

export function shareStripePaymentLink(url, query = {}) {
  text(url, 2048, 'INVALID_URL');
  let parsed;
  try { parsed = new URL(url); } catch { reject('INVALID_URL'); }
  if (parsed.protocol !== 'https:' || !hosts.has(parsed.hostname) || parsed.username || parsed.password || parsed.search || parsed.hash) reject('INVALID_URL');
  own(query);
  for (const key of Object.keys(query)) if (!shareKeys.includes(key)) reject('INVALID_INPUT');
  if (query.client_reference_id !== undefined) parsed.searchParams.set('client_reference_id', text(query.client_reference_id, 200, 'INVALID_INPUT'));
  if (query.prefilled_email !== undefined) {
    text(query.prefilled_email, 254, 'INVALID_EMAIL');
    if (!/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(query.prefilled_email)) reject('INVALID_EMAIL');
    parsed.searchParams.set('prefilled_email', query.prefilled_email);
  }
  if (query.prefilled_promo_code !== undefined) parsed.searchParams.set('prefilled_promo_code', text(query.prefilled_promo_code, 40, 'INVALID_INPUT'));
  for (const key of shareKeys.slice(3)) if (query[key] !== undefined) parsed.searchParams.set(key, text(query[key], 100, 'INVALID_INPUT'));
  return parsed.toString();
}

export function projectStripePaymentLink(payload) {
  own(payload);
  if (payload.object !== 'payment_link' || typeof payload.id !== 'string' || !/^plink_[A-Za-z0-9]{8,64}$/.test(payload.id)) reject('INVALID_LINK');
  if (typeof payload.active !== 'boolean' || typeof payload.livemode !== 'boolean') reject('INVALID_LINK');
  const url = shareStripePaymentLink(payload.url);
  currency(payload.currency);
  return { id: payload.id, active: payload.active, livemode: payload.livemode, url, currency: payload.currency, allowPromotionCodes: payload.allow_promotion_codes === true };
}
