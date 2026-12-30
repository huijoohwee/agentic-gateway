---
title: "Payment request and merchant route handoff — reference implementation: agentic-gateway Stripe"
doc_type: "PRD-TAD-ADR-MVP-GTM"
version: "0.2.0"
prior_revision: "0.1.0"
revision: "0.2.0"
prd_revision: "0.2.0"
tad_revision: "0.2.0"
adr_revision: "0.2.0"
mvp_revision: "0.2.0"
gtm_revision: "0.2.0"
date: "2026-12-30"
updated_date: "2026-12-31"
lang: "en-US"
frontmatter_contract: "required"
owner: "Integration Engineering"
continuity_id: "portable-capability-gateway-stripe"
parent: "portable-capability-gateway"
parent_version: "1.4.3"
local_rung: "dev-proven"
delivered_rung: "undocumented"
lifecycle_status: "proposed"
demand_status: "unvalidated"
runtime_readiness_policy: "fail-closed"
lane: "authoring"
universal_scope: false
worktree_id: "device-0232231d4a19--stripe"
agent_id: "integration-engineer"
load_policy: "on-demand"
guideline_revision: "3.6.0"
source_docs:
  - "gateway://references/entry/guideline%2Fprd-tad-adr-mvp-gtm"
  - "agentic-gateway@d676755c05a06b309e0be92ac6de28d3c4984dc3:docs/prd-tad-adr-mvp-gtm-agentic-gateway.md"
  - "agentic-gateway@d676755c05a06b309e0be92ac6de28d3c4984dc3:docs/protocol-interoperability.md"
agenticOsCanvasRenderMode: "2d"
agenticOsCanvas2dRenderer: "local-svg"
surfaces:
  - "local SVG"
  - "source-text fallback"
---

# Payment request and merchant route handoff — reference implementation: agentic-gateway Stripe

## Context and authority

**Join:** `portable-capability-gateway-stripe@0.2.0`. All five roles consume this revision. This is a companion to `portable-capability-gateway@1.4.3`, which is at 598 of 600 lines. It inherits that record's ADR-3, discovery-first federation, and its closed boundary on remote mutation and value movement.

**0:** An operator asked whether the capability gateway's payment-provider integration is ready for production. A source audit on 2026-12-30 found an offline payment-link builder and an offline plan for recording payments taken by a second processor. Neither sends a request or receives a provider event. The builder does not bind a request to its mode or to an idempotency key, accepts values the provider rejects or silently drops, and the second-processor plan misreports pending payments. The gateway has no integration with the provider's planning assistant, app platform or business directory. Demand, frequency and willingness to pay are unvalidated.

**1:** An agent or host can prepare a payment-link request that names its mode, its required scoped credential and its idempotency key, and can inspect the routes a known merchant offers, with no credential held and no money moved by the gateway. Acceptance is V1–V9 passing in one authoring lane. Observation window: that lane. Source release, consumer adoption, live payment creation, fulfillment and collected payment each need separate evidence.

**Ranked next outcome:** Build F1–F5. Riskiest uncertainty: whether any consumer will create real payment links from these descriptors. Cheapest sufficient method: harden the existing offline contract and leave dispatch with the commerce owner. Threshold: V1–V9 pass with zero provider requests. Stop on any provider request, credential in source, or two alignment cycles without fewer blockers; at most three cycles.

**Authority:** The operator asked for F1–F5 to be implemented in one authoring lane. On 2026-12-31 the operator asked for a review of this lane and, if sound, its pull request. This record does not authorize a merge, provider account, credential, live call, payment or deployment.

**Bounds for the build lane:** ETA 150 active minutes, ceiling 210; at most 2 new runtime modules; at most 70,000 bytes of runtime, type and test change; every file under 600 lines and every chunk under 500,000 bytes; no new runtime dependency; $0 provider spend; advisory 70,000 authoring tokens. Always-load delta is zero because the new connector loads on demand.

Shared-skill disposition: no-change — this slice hardens connectors and adds offline tools, and portable instructions stay with their owner.

## PRD

### Users and pain

The user is an agent or integrator preparing a payment request for a small business, or checking how a known merchant can be paid. The operator runs the gateway. The buyer is a hypothesis: a small business that collects deposits or one-off payments. The beneficiary is that business and its customer.

Current workaround: the business creates links by hand in the provider's console, and an agent uses the provider's own plugin. Problem evidence is the operator's audit request of 2026-12-30 and the reproduced defects listed under Grounding. Pain is `unvalidated`.

### Pain-to-feature mapping

| Pain | Feature | Hook → break → fix → close | Priority / reuse split |
|---|---|---|---|
| PAIN1 A prepared request can be sent in the wrong mode or twice | F1 Bound payment-link request | Prepare a payment link → test and live requests look alike and retries can duplicate them → bind mode, scoped credential and idempotency key → the host knows exactly what it may send | Must; extend the existing builder |
| PAIN2 Prepared links lose tracking or are refused | F2 Validated link inputs | Share a tracked link → invalid values are dropped or refused later → validate before building → what is prepared is what the provider accepts | Must; extend the existing builder |
| PAIN3 Payments taken elsewhere are recorded wrongly | F3 Accurate external payment record | Record an outside payment → pending is marked failed and some currencies are mis-scaled → report the true state and refuse unsupported currencies → records match the payment | Must; extend the existing second-processor connector |
| PAIN4 An agent cannot see how a known merchant takes payment | F4 Merchant route inspection | Check a merchant → directory replies contain instructions an agent could follow blindly → project only typed route candidates → the host decides and a person approves | Must; new adapter on the existing commerce boundary |
| PAIN5 The provider is reachable or suggested through the wrong path | F5 One reviewed route | Ask for payment help → unrelated questions suggest a payment link and the generic path reaches the provider → narrow routing and refuse that path → each request reaches its own contract | Must; extend existing routing and transport |
| PAIN6 Hosts must fetch directory replies themselves | F6 Host-bound directory reader | Look up a merchant → the lookup needs a preview header → one reserved, credential-free read → a bounded projection or a typed refusal | Should; extend the F4 adapter |
| PAIN7 Creating, confirming and fulfilling payments | F7 Payment execution | Collect money → needs credentials, events and approval → leave with the commerce owner → no implied payment | Won't (this increment) |
| PAIN8 Planning, apps and provider discovery | F8 Provider platform features | Plan or extend the provider account → needs the operator's own session or a hosted app → defer → no implied capability | Won't (this increment) |

### Stories and acceptance criteria

As an agent I want to prepare a payment-link request so that a host can review and send it. As a host I want each request to state its mode, credential and idempotency key so that I cannot send it in the wrong mode or twice. As a host I want external payment records to match what happened. As an agent I want to see a merchant's payment routes so that a person can choose one. As an operator I want this provider reachable only through reviewed contracts.

| VCC | Given / when / then | Verify |
|---|---|---|
| V1 | Given a payment-link request, when it is built, then it carries an idempotency key, names a scoped credential whose prefix matches its mode, and lists the permissions and fulfillment events the host needs | Verify the builder tests pass and a missing or invalid idempotency key is refused |
| V2 | Given a provider response, when it is projected for a mode, then a response from the other mode is refused | Verify the projection tests pass for matching and mismatched modes |
| V3 | Given invalid currencies, amounts, trials or tracking values, when a link is built or shared, then each is refused with a typed code | Verify the validation tests pass and valid inputs still build |
| V4 | Given a pending or completed external payment, when its record is built, then pending carries no final outcome and completed is guaranteed; unsupported currencies are refused | Verify the external-record tests pass |
| V5 | Given a merchant address and a saved directory reply, when inspected, then only the normalized hostname is requested and the projection holds typed route candidates without free-text instructions or payment authority | Verify the directory tests pass, and mismatched hosts, unknown route types and missing entries are handled |
| V6 | Given the default tool registry, when an agent uses the payment and directory tools, then every result is offline and payment tools stay in test mode | Verify the registry tests pass and the public open-data profile is unchanged |
| V7 | Given a generic host binding or preview for this provider's tool server, when it is created, then it is refused | Verify the hosted-transport tests pass and other generic bindings still work |
| V8 | Given a question about payment links, the directory or an unsupported provider feature, when tools are recommended, then each reaches its own tool or no match | Verify the recommendation tests pass |
| V9 | Given the candidate, when the repository suite runs, then it passes with no new runtime dependency | Verify `npm test` exits 0 and `package.json` has no runtime dependencies |
| V10 | Given a clean operator environment, when a person uses F1 and F4, then each finishes within its TTV target | Verify by a timed clean-user trial; deferred to P2 |
| V11 | Given a host reservation for F6, when a lookup runs against fixtures, then one credential-free read is sent and the result is the F4 projection | Verify the reader tests pass with zero external requests; Should scope |

### Success metrics

| Metric | Baseline | Target | Timeline |
|---|---|---|---|
| Reproduced defects in the offline payment code | 7 | 0 | P1 |
| Provider requests in the MVP | 0 | 0 | P1 |
| Readiness rung (local / delivered) | spec-complete / undocumented | dev-proven / undocumented | P1 |
| TTV F1 payment-link request | Unmeasured | ≤3 steps, ≤3 minutes | P2 |
| TTV F2 tracked share link | Unmeasured | ≤2 steps, ≤2 minutes | P2 |
| TTV F4 merchant route inspection | Unmeasured | ≤3 steps, ≤3 minutes | P2 |
| TTV F6 reader setup | Unmeasured | ≤4 steps, ≤15 minutes after a host exists | P3 |
| Token cost / month | 0 serving tokens | 0 serving tokens | P1 |
| Monthly TCO | Unmeasured | $0 provider spend | P1 |
| ROI score | Unmeasured | `(impact × reach) / (build + TCO + token cost)`; not computable before a pilot | P2 |

### Scope and exclusions

Min-viable scope is F1–F5. F6 is Should and is built only if the lane is admitted with it. Won't (this increment): sending payment requests, holding credentials, receiving provider events, fulfillment, refunds, subscriptions management, usage billing, tax configuration, platform or marketplace payments, custom link domains, the provider's planning assistant, provider apps and extensions, directory search, provisioning, machine-payment protocols beyond the existing one, and any new UI.

Agent-platform dimensions: Agent Discovery Surface is in scope through F1 and F4. Gateway Federation Contract is in scope through F5. OS Status Surface is out of scope because this slice adds no run state to aggregate.

Dependencies: the existing tool registry, profile catalog and commerce boundary. Execution of any payment depends on the commerce owner.

Open questions: whether the commerce owner will add payment-link creation; whether the directory preview will become generally available and how broad its coverage is; which single provider API version the fleet should share; and whether merchants want the provider to act as merchant of record for tax.

## TAD — reference implementation

### Component inventory

| ID | Component | File | Decision | Local rung | Delivered rung |
|---|---|---|---|---|---|
| T1 | Payment-link contract | `connectors/stripe-payment-link.mjs`, `connectors/stripe-payment-link.d.mts` | Extend owner | dev-proven | undocumented |
| T2 | External payment record | `connectors/hitpay.mjs`, `connectors/hitpay.d.mts` | Extend owner | dev-proven | undocumented |
| T3 | Directory adapter | `connectors/stripe-directory.mjs`, `connectors/stripe-directory.d.mts` | New, on `commerce-interoperability.mjs` | dev-proven | undocumented |
| T4 | Commerce tools | `mcp/tools-commerce.mjs`, `mcp/tools.mjs`, `mcp/profiles.mjs` | New group composed by the existing registry | dev-proven | undocumented |
| T5 | Discovery profiles | `connectors/profiles.json` | Extend owner | dev-proven | undocumented |
| T6 | Hosted transport | `connectors/hosted-mcp.mjs`, `mcp/tools-messaging.mjs` | Extend owner | dev-proven | undocumented |

### Traceability

| Feature | Criterion | Component | Decision | Evidence |
|---|---|---|---|---|
| F1 | V1, V2 | T1 | ADR-1, ADR-2 | E1 |
| F2 | V3 | T1 | ADR-2 | E1 |
| F3 | V4 | T2 | ADR-2 | E2 |
| F4 | V5 | T3 | ADR-3 | E3 |
| F1, F2, F4 | V6 | T4, T5 | ADR-1, ADR-3 | E1, E3, E4 |
| F5 | V7, V8 | T4, T6 | ADR-4 | E3, E4 |
| F1–F5 | V9, V10 | T1–T6 | ADR-1–ADR-4 | E5 for V9; V10 none yet |
| F6 | V11 | T3 | ADR-3 | None yet |

### T1: payment-link contract

T1 stays pure and portable, with no `node:` import and no I/O. It pins `Stripe-Version: 2026-12-16.endive`.

Every descriptor from `buildStripePaymentLink`, `buildStripeCustomAmountPrice` and `buildStripePaymentLinkUpdate` has this shape:

| Field | Value |
|---|---|
| `mode`, `liveMoney` | `test` by default; `live` only when the library caller asks |
| `headers.Authorization` | `{ env: 'STRIPE_RESTRICTED_KEY', scheme: 'Bearer', keyPrefix: 'rk_test_' }` or `rk_live_` for live |
| `headers['Idempotency-Key']` | Required `idempotencyKey`, 8–255 characters of `A-Z a-z 0-9 _ - : .` |
| `permissions` | `payment_links_write` for links; plus `plan_write` and `product_write` with inline prices; `plan_write` for a custom-amount price |
| `hostOwnedRequirements` | Check the key prefix, send once per idempotency key, and project the response with the same mode |
| `fulfillmentEvents` | `checkout.session.completed`, `checkout.session.async_payment_succeeded`; fulfill only when `payment_status` is not `unpaid` |
| `networkDispatched`, `dispatchReady` | Both `false` |

`projectStripePaymentLink(payload, { mode })` requires `mode` and refuses a payload whose `livemode` differs with `MODE_MISMATCH`. `buildStripePaymentLinkUpdate` refuses unknown fields.

| Input | Rule |
|---|---|
| Currency | A lowercase code present in `Intl.supportedValuesOf('currency')`; all inline prices on one link share one currency |
| Inline amount | One-time prices need at least 1; recurring prices may be 0 |
| Custom-amount price | `minimum`, `preset` and `maximum` are at least 1 |
| Trial | Refused when every line item is an inline one-time price, even with `recurring: true` |
| `paymentMethodTypes` | Removed; payment methods come from the account's Dashboard settings |
| `afterCompletion`, `adjustableQuantity` | Unknown fields and `null` are refused |
| Shared URL | HTTPS on `buy.stripe.com`, `book.stripe.com` or `donate.stripe.com`, no port, one path segment |
| `client_reference_id` | `[A-Za-z0-9_-]{1,200}` |
| `utm_*` | `[A-Za-z0-9_-]{1,150}` |
| `prefilled_promo_code` | `[A-Za-z0-9]{1,40}` |
| `locked_prefilled_email`, `prefilled_amount`, `locale` | Added: an email, a positive integer, and a supported Checkout locale |

The provider's minimum charge depends on the account's settlement currency, so T1 leaves that check to the provider.

### T2: external payment record

`planHitpayStripeCheckout`, `buildHitpayRecurringChargeRequest` and `buildHitpayStripeRecord` refuse zero-decimal currencies (`BIF CLP DJF GNF JPY KMF KRW MGA PYG RWF UGX VND VUV XAF XOF XPF`), `ISK`, three-decimal currencies (`BHD IQD JOD KWD LYD OMR TND`) and unknown codes with `INVALID_CURRENCY`, because `amountCents` assumes two decimals.

`buildHitpayStripeRecord` returns a plan for `POST /v1/payment_records/report_payment` with `amount_requested`, `payment_method_details: { type: 'custom', custom: { type: cpmId } }`, `processor_details: { type: 'custom', custom: { payment_reference } }` and `customer_presence`. A completed payment sets `outcome: 'guaranteed'`. A pending off-session renewal omits `outcome` and names `report_payment_attempt_guaranteed` as the follow-up after the HitPay webhook confirms it. The host supplies timestamps (`initiated_at`, `guaranteed_at`) and an idempotency key.

`hitpayStripe.serverSecrets` names `STRIPE_RESTRICTED_KEY` with permission `payment_records_write`. `stripeJsBeta` is removed because current Stripe guidance for custom payment methods does not use it. The embedded presentation is marked `preview: true`.

### T3: directory adapter

T3 reuses the JSON, digest and URL helpers in `commerce-interoperability.mjs` and pins preview version `2026-10-28.preview`.

| Export | Contract |
|---|---|
| `stripeDirectory` | Frozen descriptor: endpoint `https://api.stripe.com/v1/directory/inspect`, preview version, route types, source digest |
| `normalizeStripeDirectoryHost(value)` | Accepts a hostname or HTTPS URL; lowercases, drops a leading `www.`, path, query and fragment; refuses IP addresses, single labels, `localhost` and credentials |
| `buildStripeDirectoryInspectRequest({ merchant })` | Returns a `GET` descriptor with only `url=<host>` and the `Stripe-Version` header, no credential, `networkDispatched: false` |
| `projectStripeDirectoryInspect({ merchant, response })` | Returns typed route candidates or a fallback |

Projection requires `object: 'directory.inspect_result'` and a `url` equal to the normalized host. `diren_no_entry_found` returns `{ listed: false, fallback: 'existing-integration' }`. Each route keeps `type` (`api`, `mcp`, `ucp`, `browser_checkout`), `priority`, known payment mechanism names, and for `ucp` a `wellKnownEndpoint` only when it is HTTPS on the same host. Routes are ordered by priority, at most 8. Payment mechanisms keep their name and supported currencies. Known names are `card`, `link`, `machine_payments_protocol`, `mpp`, `shared_payment_token` and `x402`; Stripe does not publish this list, so other names are counted in `losses`. Documentation keeps at most 8 HTTPS URLs.

Free text is dropped: `context`, `instructions`, `description`, `merchant_advice`, `agent_prompt` and `setup`. Unknown route types are counted in `losses`. Every result carries `authority: false`, `paymentOrSettlementAuthority: false`, `humanApprovalRequired: true` and a response digest.

For F6 (not built), `inspectStripeDirectory({ merchant, reserve }, { fetchImpl, signal })` sends that one request after a host reservation proves `freeTier: true`, `providerHardCapUsd: 0` and `reservedCalls: 1`. It uses a 10-second timeout, `redirect: 'error'`, `credentials: 'omit'`, a 64,000-byte response cap and no retry. A timeout or non-success status returns `fallback: 'existing-integration'`.

### T4 and T5: commerce tools and discovery

`mcp/tools-commerce.mjs` takes over the HitPay, Stripe and commerce protocol tools from `mcp/tools.mjs`, which was at 555 lines and is now 482. Existing tool names stay the same.

| Tool | Change |
|---|---|
| `gateway.stripe.build_test_payment_link` | Requires `idempotencyKey`; adds `metadata`, `afterCompletion`, `recurring` and `trialPeriodDays`; forces `test` |
| `gateway.stripe.payment_link` | New. `action` is `describe`, `share`, `project`, `update` or `custom_amount_price`; forces `test` |
| `gateway.commerce.directory.inspect` | New. `action` is `build_request` or `project`; loads T3 on demand |

`gateway.stripe.payment_link` joins the `economy` profile. `gateway.commerce.directory.inspect` joins the `commerce` profile, so the default WebMCP surface keeps excluding it. The recommendation rule for payment links drops the bare keyword `stripe` and adds `stripe payment` and `stripe checkout`. A new rule maps `stripe directory`, `merchant directory`, `how to pay this merchant` and `how to pay a merchant` to the directory tool in the `commerce` profile. A bare `how to pay` is left out so loan questions keep their finance tool.

In `connectors/profiles.json`, `commerce/stripe-payment-link` requires `stripe-restricted-key` and `stripe-webhook-handler` on its `api` route and states that fulfillment is host-owned. New profile `commerce/stripe-directory` has route `offline` requiring `web-standard-runtime`. Each `revision` is the Git blob hash of its connector.

### T6: hosted transport

Add `mcp.stripe.com` to `DEDICATED_HOSTS` and export the predicate `isDedicatedMcpHost`. Both a `self-hosted-mcp` binding and the offline `gateway.self_hosted_mcp.build_request` refuse a dedicated host with `MCP_DEDICATED_PROVIDER_REQUIRED`. The preview loads the predicate on demand, keeping the transport out of the default import.

### Value-moving flow

| Phase | Owner / input → output | Authority and invariant | Failure / evidence / next action |
|---|---|---|---|
| Intent | T1 / items → descriptor | No authority; integer minor units; mode and idempotency key bound | Typed refusal; V1, V3 |
| Submission | Commerce owner / descriptor → Payment Link | Host checks key prefix and sends once | Reuse the same key within 24 hours; not built |
| Confirmation | Commerce owner / signed event → verified session | Signature, mode and re-read session | Existing `stripe-webhook.ts` pattern in `agentic-commerce-os` |
| Fulfillment and reversal | Commerce owner | Owner policy | Outside this record |
| External record | T2 / HitPay status → record plan | Completed status before `guaranteed` | Pending stays open; V4 |
| Merchant route | T3 / directory reply → candidates | No payment authority | Fallback to the existing integration; V5 |

### Ecosystem contract

| Participant / job | Value exchange / payer | Native owner | Interface / authority | Evidence / gap | Cost, privacy and exit |
|---|---|---|---|---|---|
| Agent or integrator | Prepared requests and routes / none | T1–T6 | Offline tools and package subpaths | Audit only | Remove the tools |
| Commerce owner | Collects and fulfills / its customers | `agentic-commerce-os` `src/local-first/stripe-checkout.ts`, `stripe-webhook.ts` | Own checkout and webhooks | No use of T1 | Restore prior pin |
| Skill consumer | Routes small-business requests / none | `agentic-commerce-os` `skills/msme-router` | `gateway.stripe.build_test_payment_link` | Listed target | Tool name kept |
| Payment worker | Provider-neutral rails / none | `agentic-graph` `cloudflare/workers/agentic-graph-payment` | Own Stripe integration | No use of T1 | Unchanged |
| Provider | Payments and directory / merchant fees on live use | Stripe | REST API and preview directory | Two directory reads during the audit | Provider terms |

Dependency order: T1, T2 and T3, then T4 and T5. T6 is independent. No cycle is introduced.

### Invocation Register

| Route | Kind | Owner | Typed arguments | Trust boundary | Token cost |
|---|---|---|---|---|---|
| `gateway.stripe.build_test_payment_link` | Existing tool identity | T4 | Closed object with `idempotencyKey` and `lineItems` | prepare-only, offline, test mode | 0 |
| `gateway.stripe.payment_link` | Tool identity | T4 | Closed object: `action` and its fields | prepare-only, offline, test mode | 0 |
| `gateway.commerce.directory.inspect` | Tool identity | T4 | Closed object: `action`, `merchant`, `responseJson` | read, offline | 0 |
| `gateway.self_hosted_mcp.build_request` | Existing tool identity | T6 | Unchanged | prepare-only, offline | 0 |
| `gateway.hosted_mcp.call_readonly` | Existing tool identity | T6 | Unchanged | approval-gated, Tier 2 | 0 |
| `commerce/stripe-payment-link`, `commerce/hitpay`, `commerce/stripe-directory` | Capability profiles | T5 | Host facts | read, offline | 0 |

No `/`, `#` or `@` route is added. F6 is a package export only, because the public Worker serves open data and the HTTP surface has one shared caller token.

### Quality attributes

| Attribute | Scenario | Pattern | Validation |
|---|---|---|---|
| Security | A test request is sent with a live key | Mode-bound key prefix and response mode check | V1, V2 |
| Security | A write reaches the provider through the generic path | T6 refusal | V7 |
| Privacy | Directory text steers an agent | Free text dropped; only the hostname is sent | V5 |
| Cost | Money moves from the gateway | No dispatch, no credential, test mode on tools | V6 |
| Reliability | A create is retried | Required idempotency key | V1 |
| Reliability | Provider schema drifts | Pinned versions; unknown fields refused | V3, V5 |
| Offline behaviour | No network | F1–F5 work fully offline | V6 |
| Device reach | Browser, edge or Node host | Portable modules with no `node:` import | V9 |
| Token cost | Any invocation | No model in the path | V6 |
| TCO | 12-month spend | See ADR-1 | V9 |

Untrusted content: provider responses and directory replies are data and never executed. Human gates are the operator who sends any prepared request, the person who approves any merchant payment, and the independent evaluator.

### Flows

| Feature | User journey | Workflow | Data flow | Harness | Topology |
|---|---|---|---|---|---|
| F1 | JRN-1 | WFL-1 | DAT-1 | N/A: no model | TOP-1 |
| F2 | JRN-1 | WFL-1 | DAT-1 | N/A: no model | TOP-1 |
| F3 | N/A: host-facing record | WFL-1 | DAT-1 | N/A: no model | TOP-1 |
| F4 | JRN-1 | WFL-1 | DAT-1 | N/A: no model | TOP-1 |
| F5 | N/A: routing guard | WFL-1 | DAT-1 | N/A: no model | TOP-1 |
| F6 | JRN-1 | WFL-1 | DAT-1 | N/A: no model | TOP-1 |

**Diagram JRN-1** · Class: Journey stage map · Notation: flowchart LR · Surface: local SVG · Version: 1 — 2026-12-30
**Caption:** An agent prepares a payment request or inspects a merchant's routes; a person or the commerce owner acts on the result.

```mermaid
flowchart LR
  start["Payment need<br/>Stage · Entry"]
  prepare["Prepare request<br/>Stage · Default"]
  inspect["Inspect merchant<br/>Stage · Agent"]
  review["Review result<br/>Stage · Human"]
  act["Owner acts<br/>Stage · Outcome"]
  start -->|"collect"| prepare
  start -->|"pay"| inspect
  prepare -->|"descriptor"| review
  inspect -->|"candidates"| review
  review -->|"approval"| act
```

**Diagram WFL-1** · Class: User workflow · Notation: flowchart LR · Surface: local SVG · Version: 1 — 2026-12-30
**Caption:** Offline tools return descriptors; only the optional reader contacts the directory.

```mermaid
flowchart LR
  caller["Caller<br/>Actor · External"]
  tool["Commerce tools<br/>Router · Service"]
  contract["Payment contracts<br/>Producer · Function"]
  reader["Optional reader<br/>Gateway · Service"]
  provider["Directory or fixture<br/>Producer · Service"]
  caller -->|"1 · prepare or inspect"| tool
  tool -->|"2 · validate"| contract
  tool -->|"3 · descriptor or candidates"| caller
  caller -->|"4 · reserved lookup"| reader
  reader -->|"5 · hostname only"| provider
  provider -->|"6 · bounded reply"| reader
  reader -->|"7 · candidates or fallback"| caller
```

**Diagram DAT-1** · Class: Data flow · Notation: flowchart LR · Surface: local SVG · Version: 1 — 2026-12-30
**Caption:** Input becomes a bound descriptor or filtered candidates; nothing is stored.

```mermaid
flowchart LR
  input["Items, status or reply<br/>Producer · Input"]
  check["Validation<br/>Router · Function"]
  descriptor["Bound descriptor<br/>Consumer · Output"]
  record["Record plan<br/>Consumer · Output"]
  routes["Route candidates<br/>Consumer · Output"]
  input -->|"typed fields"| check
  check -->|"mode and key"| descriptor
  check -->|"payment state"| record
  check -->|"typed routes"| routes
```

**Diagram TOP-1** · Class: Runtime topology · Notation: flowchart TB · Surface: local SVG · Version: 1 — 2026-12-30
**Caption:** The gateway holds no provider credential; the commerce owner keeps payment execution.

```mermaid
flowchart TB
  subgraph local["Authoring lane · local host · operator-controlled residency"]
    gateway["Gateway<br/>Gateway · Service"]
    host["Optional host reader<br/>Gateway · Service"]
    gateway -->|"sync in-process contract"| host
  end
  subgraph owner["Commerce owner boundary · separate repository"]
    commerce["Commerce owner<br/>Consumer · Service"]
  end
  subgraph remote["External provider boundary · payment access closed"]
    api["Payment API<br/>Producer · Service"]
    directory["Directory<br/>Producer · Service"]
  end
  gateway -->|"descriptor"| commerce
  commerce -->|"sync HTTPS"| api
  host -->|"sync HTTPS; fixture in rehearsal"| directory
```

| Diagram | Class | Notation | Surface | Projects | Nodes | Edges | Clusters | Version |
|---|---|---|---|---|---|---|---|---|
| JRN-1 | Journey stage map | flowchart LR | local SVG | yes | 5 | 5 | 0 | 1 |
| WFL-1 | User workflow | flowchart LR | local SVG | yes | 5 | 7 | 0 | 1 |
| DAT-1 | Data flow | flowchart LR | local SVG | yes | 5 | 4 | 0 | 1 |
| TOP-1 | Runtime topology | flowchart TB | local SVG | yes | 5 | 4 | 3 | 1 |

### Deploy Boundary Register

| Boundary | From lane | To lane | Evidence Reference | Operator instruction | Rollback statement | State |
|---|---|---|---|---|---|---|
| Source promotion | Authoring | Mirror | V9 result on the exact candidate | none | Protected revert to the prior revision | closed |
| Consumer adoption | Mirror | Delivery | Consumer checks on the released pin | none | Restore the prior consumer pin | closed |
| Live directory lookup | Authoring | Delivery | V11 plus a host reservation | none | Remove the host reservation | closed |
| Payment execution | Any | Delivery | Owned by the commerce owner | none | No dispatch route exists | closed |

## ADR — reference implementation

### ADR-1: Keep payment execution with the commerce owner

**Status:** Accepted for local implementation. **Date:** 2026-12-30.

Constraints: $0 provider spend, no credential held by the gateway, no new runtime dependency, reuse of existing owners, and human approval before money moves.

| Candidate | Disposition | Comparison |
|---|---|---|
| Hardened offline descriptors in the gateway | pass | Reuses T1 and T2 and keeps execution with its owner |
| Manual links in the Stripe Dashboard | pass, baseline | No code, but agents cannot prepare or check them |
| Gateway dispatch and webhook receiver | fail-ownership | Duplicates `agentic-commerce-os` checkout and webhooks and needs stored keys |
| Proxy `mcp.stripe.com` from the gateway | fail-authority | Exposes writes behind one shared caller token |
| FOSS payment rail through existing x402 | pass, FOSS alternative | Already present, but does not create card payment links |

Decision: the gateway prepares and inspects; `agentic-commerce-os` executes. The planner's recommendation of hosted Checkout for the direct sale matches that owner, and Payment Links fit shareable requests. Consequence: no payment can be collected from the gateway alone. Recovery: revert T1 and T2. Revisit when the commerce owner adopts T1 for link creation.

| TCO dimension | Offline descriptors | Manual Dashboard links | Gateway dispatch |
|---|---|---|---|
| Provider cost | $0 | $0 until a live payment | Per live payment |
| Infra and egress | Existing host | Existing host | Unknown |
| Token cost | $0 | $0 | $0 |
| Ops burden | Low | Low | High |
| Vendor risk | Low | Low | High |

### ADR-2: Bind each descriptor to mode, scope and idempotency

**Status:** Accepted for local implementation. **Date:** 2026-12-30.

| Candidate | Disposition | Comparison |
|---|---|---|
| Required idempotency key, mode-bound restricted key, stricter validation | pass | Closes the reproduced defects at the source |
| Optional idempotency key | fail-safety | Leaves the duplicate-create case open |
| Derive the key from the request body | fail-semantics | Two intended identical links would collapse into one |
| Keep `STRIPE_SECRET_KEY` and `paymentMethodTypes` | fail-guidance | Conflicts with Stripe's least-privilege and dynamic payment method guidance |

Decision: apply T1 and T2. Consequence: library and tool callers must pass `idempotencyKey`, `projectStripePaymentLink` needs a mode, and `paymentMethodTypes` is gone. The profile keeps `major: 1` because the resolver accepts only that value; no runtime consumer of these functions was found. Recovery: revert T1, T2 and T4. Revisit if a consumer needs a compatibility shim.

### ADR-3: Offline directory adapter with typed projection

**Status:** Accepted for local implementation. **Date:** 2026-12-30.

| Candidate | Disposition | Comparison |
|---|---|---|
| Dedicated adapter on the commerce boundary | pass | Pins the preview header and drops untrusted text |
| Generic reviewed API reader | fail-protocol | Cannot send `Stripe-Version`; the endpoint returns 404 without it |
| Stripe CLI directory search | fail-portability | Needs a CLI plugin and can lead to provisioning |
| `stripe_directory_search` on Stripe MCP | fail-access | Private preview and not exposed in the connected session |
| FOSS alternative: configured merchant list | pass, FOSS alternative | Stays the fallback when the directory has no entry |

Decision: T3 owns the adapter and F6 adds one reserved read. Consequence: endpoints described only in free text are not surfaced, and the preview contract may change. Recovery: remove T3 and its tool. Revisit when the directory leaves preview.

### ADR-4: One reviewed route per provider

**Status:** Accepted for local implementation. **Date:** 2026-12-30.

| Candidate | Disposition | Comparison |
|---|---|---|
| Refuse `mcp.stripe.com` on the generic path and narrow recommendations | pass | Extends the existing dedicated-host guard |
| Leave the generic path open | fail-authority | An offline probe forwarded `stripe_api_write` through a read-only tool |
| Add a read-only Stripe MCP provider | fail-minimum-delta | The Stripe plugin already serves the operator's own session |

Decision: T6 refuses the host in both the binding and the offline preview, and T4 narrows routing. Consequence: operators use the Stripe plugin directly for planning and account access. Recovery: revert T6. Revisit if a product needs a reviewed Stripe MCP read contract.

## MVP

**Projects:** F1–F5, T1–T6 and ADR-1–ADR-4 at `portable-capability-gateway-stripe@0.2.0`.

| Feature | VCC | Evidence Reference | Local rung | Delivered rung |
|---|---|---|---|---|
| F1 | V1, V2 | E1 | dev-proven | undocumented |
| F2 | V3 | E1 | dev-proven | undocumented |
| F3 | V4 | E2 | dev-proven | undocumented |
| F4 | V5 | E3 | dev-proven | undocumented |
| F1, F2, F4 | V6 | E1, E3, E4 | dev-proven | undocumented |
| F5 | V7, V8 | E3, E4 | dev-proven | undocumented |
| F1–F5 | V9 | E5 | dev-proven | undocumented |

### Demo skeleton

| Feature (90 s each) | Hook 10 s | Probe 15 s | Reveal 25 s | Domain action 30 s | Close 10 s |
|---|---|---|---|---|---|
| F1 | A test link went live | Prepare a deposit link | V1: mode, key prefix and idempotency key shown | Project a live response as test and see refusal | Nothing was sent |
| F2 | An order ID vanished | Share a link with a bad ID | V3: refusal names the field | Share a valid tracked link | The ID survives |
| F3 | A pending payment marked failed | Record a pending renewal | V4: no final outcome | Record the confirmed payment | Records match |
| F4 | How do I pay this merchant? | Inspect a saved reply | V5: typed routes only | Inspect an unlisted merchant | Fallback, no payment |
| F5 | Wrong tool suggested | Ask about the directory | V8: the directory tool is suggested | Bind the provider's tool server and see refusal | One reviewed route |

These beats are planned; no timed demonstration has run. Domain object: a payment handoff. The maturity rubric is unassessed until P2.

### Roadmap

| Phase / outcome | Pain evidence / rank | Reuse / new delta / owner | Prerequisite / exit VCC | Bounds / wait condition | Stop, recovery / next check |
|---|---|---|---|---|---|
| P1 offline slice | PAIN1–PAIN5, reproduced defects / 1 | T1–T6 / Integration Engineering | Admitted lane / V1–V9 | 150 min, 70,000 B, 2 new modules, 70k tokens, $0 | Stop on provider request; revert lane; review candidate |
| P2 clean-user proof | PAIN1, PAIN4 / 2 | P1 candidate / Integration Engineering | P1 / V10 | 45 min, 0 modules, $0 | Missed target: simplify inputs |
| P3 optional reader | PAIN6, unvalidated / 3 | T3 / Integration Engineering | P1 / V11 | 45 min, 15,000 B, 0 new modules, $0 | Stop on any credential use; remove reader |
| P4 commerce adoption | PAIN7 / 4 | Commerce owner's checkout and webhooks / Commerce Engineering | Released P1 and a commerce-owner decision | Wait for that owner's record | Restore prior pin |
| P5 provider app | PAIN8 / 5 | Restricted-key app / Integration Engineering | Outside merchants using their own accounts | Wait for merchant demand | Do not publish |

F7 and F8 remain Won't (this increment). Revisit F7 through the commerce owner's own record and F8 when a named need appears.

## GTM

**Projects:** the MVP slice and PAIN1–PAIN5 at `portable-capability-gateway-stripe@0.2.0`.

| Stream | Segment exists now | Distance to first dollar | Mechanism | Demand | Collected revenue |
|---|---|---|---|---|---|
| S1 Included in the existing small-business assistant | Operator only | 1 | no | no | none |
| S2 Payment setup assistance for small businesses | Unverified | 2 | no | no | none |

S1 passes the $0 constraint and S2 needs buyer evidence first, so S1 ranks nearer. Monetization is deferred. Market size, price and channel are unknown. The surrounding commerce product sells in Singapore in SGD.

Learning: before P2, register hypothesis H1 that an operator can prepare a valid payment-link request and read a merchant's routes unaided. Proposed threshold: at least 2 of 3 trial operators complete F1 and F4 on fixtures. Otherwise revise the inputs or stop. Measure integration time, failed actions and support minutes on the same journey before and after.

Operations: Integration Engineering owns provider API version and directory preview drift. The provider's service terms, tax obligations and payment regulations need review before any live payment creation. No hiring, entity or funding is needed for P1.

## Coverage and continuity

**Join:** `portable-capability-gateway-stripe@0.2.0` · **As of:** 2026-12-30 · **Owner:** Integration Engineering

| ID | Decision | Source | Evidence / gap | Next check / trigger |
|---|---|---|---|---|
| C01 | covered | PRD | Operator request and reproduced defects; pain unvalidated | P2 |
| C02 | deferred | GTM | Market sizing unknown; needs buyer evidence | Before an offer |
| C03 | covered | ADR-1, GTM | Alternatives compared | P2 |
| C04 | covered | PRD | Stories and VCCs | V10 |
| C05 | covered | TAD | Owners, contracts and flows | V9 |
| C06 | covered | TAD | Threats, value-moving flow and limits | V1, V5, V7 |
| C07 | covered | ADR | Four decisions | Lane admission |
| C08 | covered | MVP | E1–E5 local evidence | V10 |
| C09 | deferred | GTM | No acquisition or retention data | After P2 |
| C10 | covered | GTM | Drift owner named | Provider change |
| C11 | deferred | GTM | Payment terms and tax unreviewed | Before P4 |
| C12 | deferred | ADR-1, GTM | Economics incomplete | Before an offer |
| C13 | not-applicable | GTM | No capital action | Reviewer: Integration Engineering |
| C14 | covered | Context, TAD | Boundaries closed | Lane admission |
| C15 | not-applicable | GTM | No audience projection requested | Reviewer: Integration Engineering |
| C16 | covered | MVP, GTM | Thresholds and successor | P2 |

**Coverage:** 16/16 dispositioned; 10/14 applicable covered; 4 deferred; 2 not applicable. Local / delivered readiness: dev-proven / undocumented.

## Grounding — reference implementation

| Input | Owner and revision | Use |
|---|---|---|
| Authoring rules | `huijoohwee.github.io@63cbee844f496692b0f84a9c7e89a5be43cc8927`, guidelines 3.6.0, templates 1.6.1. Gateway reference `guideline/prd-tad-adr-mvp-gtm` still pins 3.5.2 | Structure |
| Gateway source | `agentic-gateway@d676755c05a06b309e0be92ac6de28d3c4984dc3` | T1–T6 |
| Parent record | `portable-capability-gateway@1.4.3`, SHA-256 `7ed3fb10aa26fc46114f08a5907ce688b56eab6cd46e58fabb9e5848ffa5cb7d` | ADR-3 and closed value-movement boundary |
| Commerce boundary | `docs/protocol-interoperability.md`, SHA-256 `dda2df03fd80733f43f203a94f95e830bedb87268105102465289da7b5101769` | T3 |
| Commerce owner | `agentic-commerce-os@de6fe7d5d3be3c29db1b26c1011be8529970ccac`, pinned to `agentic-gateway@d6ddb5c2fde1038a5d66a5d962447c1739c08ccd` | ADR-1 and `skills/msme-router/references/capabilities.json` |
| Payment worker | `agentic-graph@bd443dd6f99a2a329ae8b52df8763d28539380c3` | `grph-shared/src/payments/stripeMcpSsot.ts` |
| Lifecycle | `agentic-os@f7ee789288952b694a30dae15389c6287ec468d0` | START and release |
| Provider skills | Stripe plugin 0.15.6, SHA-256: `stripe-implementation-planner` `f82b5db89bfe882ed78df98b8d48e707c72a862f3e88799195f86002ed96579d`, `stripe-apps` `b071c045b76d353c05e3878c0210bcde6b56e8886af529459e928705112bedc8`, `stripe-directory` `205aab2676ba1750ac60f9446a1ff9a672301a6978e51aaefd82933f197f4871`, `stripe-best-practices` `0b73cc40793e150c6500b79a5f531eff47222d6710f512a1cc2827624d6b59f1` | ADR-1–ADR-4 |
| Planner output | Two draft guides from `stripe_implementation_planner` in the connected sandbox, 2026-12-30 | ADR-1 |
| Provider API | [Create a payment link](https://docs.stripe.com/api/payment-link/create), SHA-256 `e8bbd20e9768c06b0af07c88b5c8f17497c82e96742f6aded235e38b1404fa35`; [URL parameters](https://docs.stripe.com/payment-links/url-parameters); [customize](https://docs.stripe.com/payment-links/customize); [idempotency](https://docs.stripe.com/api/idempotent_requests); [currencies](https://docs.stripe.com/currencies); [permissions](https://docs.stripe.com/stripe-apps/reference/permissions), read 2026-12-30 | T1 |
| Payment records | [Report a payment](https://docs.stripe.com/api/payment-record/report), [Payment Records](https://docs.stripe.com/payments/payment-records), [custom payment methods](https://docs.stripe.com/payments/payment-element/custom-payment-methods), read 2026-12-30 | T2 |
| Directory | [Inspect](https://docs.stripe.com/directory/inspect), SHA-256 `90e32246b969d605521f355dccae7ccf5ad52c0e061f932b4f3e040df28e5125`, read 2026-12-30 | T3 |
| Provider MCP | [Stripe MCP](https://docs.stripe.com/mcp), read 2026-12-30 | T6 and ADR-4 |

Baseline at `0ee5d95`: 106 related tests passed. `d676755` only updates the `agentic-os` pin. Seven defects were reproduced offline: identical test and live wire requests; no idempotency key; invalid `client_reference_id`, UTM and promo values accepted; invalid currencies, mixed currencies and a trial on a one-time price accepted; a pending HitPay renewal reported as `failed` and `JPY` scaled by 100; unrelated Stripe questions routed to the payment-link tool; and `stripe_api_write` forwarded through `self-hosted-mcp` with a fake transport.

During the audit, unauthenticated directory reads returned a listing for `postalform.com` and no entry for `airvio.co`, and a read without the preview header returned 404. The deployed Worker at `30bceb7` served 15 open-data tools and no payment tool.

Outside this record: from 2027-01-11 Stripe MCP accepts only OAuth or an agent API key, and `agentic-graph` still references a sandbox restricted key. `agentic-commerce-os` and `agentic-graph` pin API version `2026-06-24.dahlia`.

## Execution planning record — reference implementation

### 2026-12-30

| PRD-TAD-ADR-MVP-GTM | CID | RAO | Updated Date |
|---|---|---|---|
| `portable-capability-gateway-stripe@0.2.0` | C: agentic-gateway@d676755 connectors/stripe-payment-link.mjs · I: Make prepared links safe to send · D: Bind and validate T1 for F1 and F2 | R: Integration Engineering · A: T1 builds bound, validated descriptors · O: Updated payment-link contract · check: V1, V2, V3 | 2026-12-30 |
| `portable-capability-gateway-stripe@0.2.0` | C: agentic-gateway@d676755 connectors/hitpay.mjs · I: Record outside payments accurately · D: Correct T2 for F3 | R: Integration Engineering · A: T2 reports the true payment state · O: Updated HitPay record plan · check: V4 | 2026-12-30 |
| `portable-capability-gateway-stripe@0.2.0` | C: Stripe Directory Inspect read 2026-12-30 · I: Show merchant routes safely · D: Add T3 for F4 | R: Integration Engineering · A: T3 projects typed route candidates · O: connectors/stripe-directory.mjs · check: V5 | 2026-12-30 |
| `portable-capability-gateway-stripe@0.2.0` | C: agentic-gateway@d676755 mcp/tools.mjs · I: Expose the contracts offline · D: Compose T4 and update T5 for F1, F4 and F5 | R: Integration Engineering · A: T4 serves the commerce tools · O: mcp/tools-commerce.mjs and profiles · check: V6, V8 | 2026-12-30 |
| `portable-capability-gateway-stripe@0.2.0` | C: agentic-gateway@d676755 connectors/hosted-mcp.mjs · I: Close the generic route · D: Add mcp.stripe.com to T6 for F5 | R: Integration Engineering · A: T6 refuses the Stripe MCP host · O: Updated hosted transport · check: V7 | 2026-12-30 |

Handoff: `within 210 min and $0 | Integration Engineering | via agentic-os lane | transforms portable-capability-gateway-stripe@0.2.0 | delivers P1 candidate | to evaluator | checked by npm test | on failure keep the lane and fix the failing check`

Lane paths used: `connectors/stripe-payment-link.mjs`, `connectors/stripe-payment-link.d.mts`, `connectors/hitpay.mjs`, `connectors/hitpay.d.mts`, `connectors/stripe-directory.mjs`, `connectors/stripe-directory.d.mts`, `connectors/hosted-mcp.mjs`, `connectors/hosted-mcp.d.mts`, `connectors/profiles.json`, `mcp/tools-commerce.mjs`, `mcp/tools.mjs`, `mcp/tools-messaging.mjs`, `mcp/profiles.mjs`, `package.json`, `README.md`, `docs/MCP.md`, `docs/stripe.md`, `docs/protocol-interoperability.md`, `qualification/provider-handoff.md`, `skills/gateway-mcp/references/transports-and-profiles.md`, `docs/prd-tad-adr-mvp-gtm-agentic-gateway-stripe.md`, and the tests `stripe-payment-link`, `stripe-directory`, `hitpay`, `commerce-interoperability`, `tool-recommendation`, `gateway-budgets`, `mcp-server`, `mcp-stdio`, `mcp-pack`, `mcp-security`, `provider-connectors`.

`test/mcp-server.test.mjs` is at 595 lines, so new registry assertions are in `test/stripe-directory.test.mjs` and `test/stripe-payment-link.test.mjs`.

## Evidence

All checks ran on the authoring surface of lane `agent/device-0232231d4a19/stripe` over base `495b0ad`. On 2026-12-31 the same change passed 754 of 754 tests on `b0fd833`.

| ID | VCC | Named check | Result |
|---|---|---|---|
| E1 | V1–V3, V6 | `node --test test/stripe-payment-link.test.mjs` | Exit 0 |
| E2 | V4 | `node --test test/hitpay.test.mjs` | Exit 0 |
| E3 | V5–V7 | `node --test test/stripe-directory.test.mjs` | Exit 0 |
| E4 | V6, V8 | `node --test test/tool-recommendation.test.mjs test/mcp-server.test.mjs` | Exit 0 |
| E5 | V9 | `npm test` | Exit 0, 733 of 733 passed |

## Findings, readiness and cost

| Workstream | Local rung | Delivered rung | Gap | Priority | Exit criteria |
|---|---|---|---|---|---|
| F1–F5 | dev-proven | undocumented | Not released | none | Source promotion |
| Clean-user timing | spec-complete | undocumented | Unmeasured | major | V10 |
| F6 reader | spec-complete | undocumented | Not built; Directory is in preview | none | V11 |

| Finding Type | Severity | Rule anchor | Artifact reference | Evidence excerpt | Remediation |
|---|---|---|---|---|---|
| unimplemented-guideline | major | PAG-037 — "Validate TTV on a clean environment before Phase 3 sign-off" | PRD V10 | "deferred to P2" | Locally reproducible check: timed clean-user trial |

Bounded rule sample: 11 of 12 linked (PAG-006, PAG-007, PAG-009, PAG-033, PAG-036, PAG-042, PAG-047, PAG-052, PAG-080, PAG-083, PAG-103 linked; PAG-037 open); advisory 0. Open counts: 0 blocker, 1 major, 0 minor. This is not a full conformance audit, and Phase 3 sign-off has not occurred.

Review on 2026-12-31: request fields, permissions, locales, tracking rules and pinned versions were checked again against the provider documentation, and the Inspect page still matches its digest. One gap was found and fixed: T2 accepted three-decimal and unknown currencies.

Cost: 0 provider API requests, 0 writes, $0 provider spend, 2 new runtime modules. Authoring tokens and time are unmetered.

Successor: Integration Engineering reviews this candidate for release, then runs P2.
