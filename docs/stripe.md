# Stripe contracts (offline)

`agentic-gateway` prepares Stripe Payment Link requests and inspects Stripe Directory routes. It sends nothing to Stripe, holds no key and receives no Stripe events. The host that sends a request owns payment creation and fulfillment.

## Payment Links

`agentic-gateway/connectors/stripe-payment-link` pins API version `2026-12-16.endive`.

```js
import { buildStripePaymentLink, projectStripePaymentLink } from 'agentic-gateway/connectors/stripe-payment-link';

const request = buildStripePaymentLink({
  idempotencyKey: 'deposit-2026-12-30-0001',
  lineItems: [{ priceData: { name: 'Deposit', currency: 'sgd', unitAmount: 2000 }, quantity: 1 }],
  metadata: { order: 'o1' },
});
// The host checks the key prefix, sends the request, then:
// projectStripePaymentLink(response, { mode: request.mode });
```

Every request needs an `idempotencyKey`. Its `Authorization` names `STRIPE_RESTRICTED_KEY` and the prefix that key must have, `rk_test_` or `rk_live_`. `permissions` lists the Stripe permissions the request uses. `fulfillmentEvents` lists the events the host must handle, fulfilling only when `payment_status` is not `unpaid`. Payment methods come from the account's Dashboard settings.

`shareStripePaymentLink` accepts only tracking values Stripe keeps. `projectStripePaymentLink` refuses a response from the other mode.

## HitPay payments recorded in Stripe

`buildHitpayStripeRecord` in `connectors/hitpay` plans a Payment Record. A completed payment is `guaranteed`. A pending renewal has no outcome yet and names the follow-up to send once HitPay confirms it. Unknown currencies and those without two decimals, such as JPY and KWD, are refused.

## Stripe Directory

`agentic-gateway/connectors/stripe-directory` builds a lookup for a merchant hostname and projects a saved reply into typed routes. Free-text instructions are dropped, and the result never authorizes a payment. Stripe Directory is in preview.

## MCP tools

| Tool | Profile | Use |
| --- | --- | --- |
| `gateway.stripe.build_test_payment_link` | `economy` | Build a test-mode Payment Link request |
| `gateway.stripe.payment_link` | `economy` | `describe`, `share`, `project`, `update` or `custom_amount_price`, in test mode |
| `gateway.commerce.directory.inspect` | `commerce` | `build_request` or `project` a Stripe Directory lookup |

The generic `self-hosted-mcp` path refuses `mcp.stripe.com`. Use Stripe's own MCP connection directly for account access.
