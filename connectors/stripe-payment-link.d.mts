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
}>;

export interface StripeFormRequest {
  mode: StripeMode;
  liveMoney: boolean;
  method: 'POST';
  url: string;
  headers: {
    Authorization: { env: string; scheme: 'Basic' };
    'Content-Type': 'application/x-www-form-urlencoded';
    'Stripe-Version': string;
  };
  body: string;
  dynamicPaymentMethods?: boolean;
  customerChoosesAmount?: boolean;
  purchaseLimitIsNotBillingCount?: boolean;
}

export function buildStripeCustomAmountPrice(input: {
  mode?: StripeMode;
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
  lineItems: readonly StripeLineItemInput[];
  customerChoosesAmount?: boolean;
  recurring?: boolean;
  trialPeriodDays?: number;
  paymentMethodTypes?: readonly string[];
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
}): StripeFormRequest;

export function shareStripePaymentLink(
  url: string,
  query?: {
    client_reference_id?: string;
    prefilled_email?: string;
    prefilled_promo_code?: string;
    utm_source?: string;
    utm_medium?: string;
    utm_campaign?: string;
    utm_term?: string;
    utm_content?: string;
  },
): string;

export function projectStripePaymentLink(payload: Record<string, unknown>): {
  id: string;
  active: boolean;
  livemode: boolean;
  url: string;
  currency: string;
  allowPromotionCodes: boolean;
};
