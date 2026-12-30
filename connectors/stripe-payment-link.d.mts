export type StripeMode = 'test' | 'live';

export const stripePaymentLinks: Readonly<{
  docs: string;
  apiVersion: string;
  secretEnv: string;
  hosted: true;
  reusable: true;
  adaptivePricing: true;
  dynamicPaymentMethods: true;
  partialPayments: false;
  paymentPlans: false;
  quotes: false;
  customerChoosesAmount: true;
  customerChoosesAmountRecurring: false;
  editableQuantities: true;
  promotionCodes: true;
  optionalItems: true;
  subscriptionBillingDate: false;
  subscriptionEndDate: false;
  subscriptionPaymentCount: false;
  purchaseLimitIsNotBillingCount: true;
  buyButton: 'dashboard';
  fulfillmentEvents: readonly ['checkout.session.completed', 'checkout.session.async_payment_succeeded'];
}>;

export interface StripeFormRequest {
  mode: StripeMode;
  liveMoney: boolean;
  method: 'POST';
  url: string;
  headers: {
    Authorization: { env: 'STRIPE_RESTRICTED_KEY'; scheme: 'Bearer'; keyPrefix: 'rk_test_' | 'rk_live_' };
    'Content-Type': 'application/x-www-form-urlencoded';
    'Stripe-Version': string;
    'Idempotency-Key': string;
  };
  body: string;
  permissions: string[];
  hostOwnedRequirements: string[];
  fulfillmentEvents: string[];
  fulfillmentRule: string;
  networkDispatched: false;
  dispatchReady: false;
  dynamicPaymentMethods?: boolean;
  customerChoosesAmount?: boolean;
  purchaseLimitIsNotBillingCount?: boolean;
}

export function buildStripeCustomAmountPrice(input: {
  mode?: StripeMode;
  idempotencyKey: string;
  product: string;
  currency: string;
  preset?: number;
  minimum?: number;
  maximum?: number;
}): StripeFormRequest;

export interface StripeLineItemInput {
  price?: string;
  priceData?: {
    name: string;
    description?: string;
    currency: string;
    unitAmount: number;
    recurring?: { interval: 'day' | 'week' | 'month' | 'year' };
  };
  quantity: number;
  adjustableQuantity?: { minimum: number; maximum: number };
}

export function buildStripePaymentLink(input: {
  mode?: StripeMode;
  idempotencyKey: string;
  lineItems: readonly StripeLineItemInput[];
  customerChoosesAmount?: boolean;
  recurring?: boolean;
  trialPeriodDays?: number;
  allowPromotionCodes?: boolean;
  billingAddressCollection?: 'auto' | 'required';
  phoneNumberCollection?: boolean;
  shippingCountries?: readonly string[];
  optionalItems?: readonly { price: string; quantity: number }[];
  completedSessionLimit?: number;
  afterCompletion?:
    | { type: 'redirect'; url: string }
    | { type: 'hosted_confirmation'; message?: string };
  submitType?: 'auto' | 'book' | 'donate' | 'pay' | 'subscribe';
  metadata?: Record<string, string>;
}): StripeFormRequest;

export function buildStripePaymentLinkUpdate(input: {
  id: string;
  active: boolean;
  inactiveMessage?: string;
  mode?: StripeMode;
  idempotencyKey: string;
}): StripeFormRequest;

export function shareStripePaymentLink(
  url: string,
  query?: {
    client_reference_id?: string;
    prefilled_email?: string;
    locked_prefilled_email?: string;
    prefilled_promo_code?: string;
    prefilled_amount?: number;
    locale?: string;
    utm_source?: string;
    utm_medium?: string;
    utm_campaign?: string;
    utm_term?: string;
    utm_content?: string;
  },
): string;

export function projectStripePaymentLink(payload: Record<string, unknown>, options: { mode: StripeMode }): {
  id: string;
  active: boolean;
  livemode: boolean;
  url: string;
  currency: string;
  allowPromotionCodes: boolean;
};
