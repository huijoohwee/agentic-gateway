---
title: "Business messaging setup handoff — reference implementation: agentic-gateway WhatsApp Business Tools MCP"
doc_type: "PRD-TAD-ADR-MVP-GTM"
version: "0.3.0"
revision: "0.3.0"
prd_revision: "0.3.0"
tad_revision: "0.3.0"
adr_revision: "0.3.0"
mvp_revision: "0.3.0"
gtm_revision: "0.3.0"
date: "2026-12-30"
updated_date: "2026-12-31"
lang: "en-US"
frontmatter_contract: "required"
owner: "Integration Engineering"
continuity_id: "portable-capability-gateway-whatsapp-business-tools-mcp"
parent: "portable-capability-gateway"
parent_version: "1.4.3"
local_rung: "dev-proven"
delivered_rung: "undocumented"
lifecycle_status: "proposed"
demand_status: "unvalidated"
runtime_readiness_policy: "fail-closed"
lane: "authoring"
universal_scope: false
load_policy: "on-demand"
guideline_revision: "3.6.0"
source_docs:
  - "gateway://references/entry/guideline%2Fprd-tad-adr-mvp-gtm"
  - "agentic-gateway@0ee5d95ecb8d2a075a5ee3f64f8edf2c4ca2cee4:docs/prd-tad-adr-mvp-gtm-agentic-gateway.md"
  - "agentic-gateway@0ee5d95ecb8d2a075a5ee3f64f8edf2c4ca2cee4:docs/prd-tad-adr-mvp-gtm-agentic-gateway-whatsapp-cloud.md"
agenticOsCanvasRenderMode: "2d"
agenticOsCanvas2dRenderer: "local-svg"
surfaces:
  - "local SVG"
  - "source-text fallback"
---

# Business messaging setup handoff — reference implementation: agentic-gateway WhatsApp Business Tools MCP

## Context and authority

**Join:** `portable-capability-gateway-whatsapp-business-tools-mcp@0.3.0`. All five roles consume this revision. This is a companion to `portable-capability-gateway@1.4.3`, which is at 598 of 600 lines. It inherits that record's ADR-3, discovery-first federation, and ADR-4, one gated channel owner. It also amends three points of `portable-capability-gateway-whatsapp-cloud@1.1.0`, listed under ADR-2 and ADR-3.

**0:** An operator asked how the capability gateway integrates with a provider's hosted business-messaging setup server. A source audit on 2026-12-29 found no integration. The server accepts only a fixed list of clients and requires an interactive sign-in. The gateway's own messaging connector fully covers 2 of the server's 20 documented tools and partly covers 2 more. The audit also found a direct send tool with no window or quota check, and a deployment option whose check passes while no messaging tool is served. Demand, frequency and willingness to pay are unvalidated.

**1:** An operator can see offline how to set up a business messaging account and hand it to the gateway, and every message the gateway's tool surface sends passes the existing reply gate. F1–F6 are on `main` since `495b0ad`, and V13, a handoff that works in the order given, is built. What remains is V10: people who are new to the gateway finish F1 and F2 within the time targets. Observation window: three timed trials. Consumer adoption, live messaging and payment each need separate evidence.

**Ranked next outcome:** Run the clean-user trial. Riskiest uncertainty: whether an operator can follow the handoff and answer a person without help. Cheapest sufficient method: the practice host in T10, on fixtures. Threshold: H1 in GTM. Stop on any provider request or credential in source; at most three cycles.

**Authority:** The operator asked for this record to be implemented, which covers T10, and on 2026-12-31 for the V13 and discovery fixes and their pull request. This record does not authorize a merge, provider account, credential, live call or deployment.

**Bounds for the trial lane:** ETA 45 active minutes; no new runtime module; at most 30,000 bytes of tool and test change; every file under 600 lines and every chunk under 500,000 bytes; no new runtime dependency; $0 provider spend. Always-load delta is zero.

Shared-skill disposition: no-change — the provider's setup procedure stays with the provider, and portable instructions stay with their owner.

## PRD

### Users and pain

The user is an operator who wants a product to answer people on a business messaging network. The integrator maintains that product. The buyer is a hypothesis: a small team shipping a local discovery or small-business app. The beneficiary is the person who writes to the business.

Current workaround: the operator sets up the account in the provider's consoles or in a separate supported assistant, then copies identifiers and secrets into the host by hand. Problem evidence is the operator's audit request of 2026-12-29 and the defects reproduced in Grounding. Pain is `unvalidated`.

### Pain-to-feature mapping

| Pain | Feature | Hook → break → fix → close | Priority / reuse split |
|---|---|---|---|
| PAIN1 Setup and runtime are disconnected | F1 Setup handoff | See what setup needs → the setup server refuses this gateway → describe the handoff offline → the operator finishes setup in a supported client | Must; new pure connector on the existing tool registry |
| PAIN2 A direct send can escape the reply limits | F2 Gated reply tool | Answer a person → the tool checks only a confirmation flag → send through the existing channel gate → one reserved reply or a named refusal | Must; reuse the existing message channel |
| PAIN3 A passing deployment check proves too little | F3 Honest deployment surface | Deploy the public gateway → an option binds messaging secrets that nothing uses → retire that option → the public surface stays open data | Must; remove code from the existing deployment path |
| PAIN4 Account reads miss what setup needs | F4 Account read coverage | Check the account → status and single-template lookup are missing → request status and filter by template name → one read answers it | Must; extend the existing messaging connector |
| PAIN5 The generic tool path can reach the setup server | F5 Closed generic path | Route through the gateway → a host can point the generic path at the setup server → refuse that host → no unreviewed route | Must; extend the existing hosted transport |
| PAIN6 Account and template changes go unseen | F6 Account change events | Watch the account → those events are dropped → report a bounded change event → the host can react | Should; extend the existing webhook and channel |
| PAIN7 Setup writes from inside the gateway | F7 Setup writes | Onboard numbers and edit templates in place → client allowlist, cost and irreversibility → defer → no implied write | Won't (this increment) |

### Stories and acceptance criteria

As an operator I want an offline setup handoff so that I know which steps happen in the provider's tools and which values the gateway needs. As an operator I want every reply sent through the tool surface to obey the reply window and monthly cap. As an operator I want the deployment check to match what is served. As an agent I want to read a number's status and one template. As an operator I want the setup server kept off the generic path.

| VCC | Given / when / then | Verify |
|---|---|---|
| V1 | Given the default tool registry, when an agent asks for the setup handoff, then it receives the setup steps, the values the gateway needs and the webhook address, with no credential and no request | Verify the handoff tests pass, invalid origins are refused, and the public open-data profile is unchanged |
| V2 | Given a host with a message channel and a handed-off conversation, when a confirmed reply is sent through the tool surface, then the channel reserves and sends it once | Verify the reply tests pass and a second reply to the same turn is withheld |
| V3 | Given no channel, a closed window, a reached cap or a billable template, when a reply is requested, then nothing is sent | Verify each refusal case makes zero provider requests |
| V4 | Given the public deployment workflow, when it runs, then it binds no messaging secret and the public surface serves no messaging tool | Verify the deployment tests pass and the workflow names no messaging secret |
| V5 | Given a bound account, when numbers are read, then the request asks for connection and verification status | Verify the connector test finds the fixed field list in the request |
| V6 | Given a template name, when templates are read, then only templates with exactly that name are returned from that page | Verify the connector test passes and an invalid name is refused |
| V7 | Given any template language the provider lists, when a template request is built, then the language is accepted | Verify the language test covers all 111 listed codes and refuses malformed ones |
| V8 | Given a generic host binding to the setup server's host, when the binding is created, then it is refused | Verify the hosted-transport test passes and other generic bindings still work |
| V9 | Given the candidate, when the repository suite runs, then it passes with no new dependency and no new import in the five consumer-extracted messaging modules | Verify the repository suite exits 0 and those modules import only one another |
| V10 | Given a clean operator environment, when an operator uses F1 and F2, then each finishes within its TTV target | Verify by a timed clean-user trial on the practice host; no person has done it yet |
| V11 | Given a signed account, template or display-name change, when the channel receives it, then the host gets one bounded event with no phone number | Verify the event tests pass and other unknown fields are still refused; Should scope |
| V12 | Given a clean copy of the repository, when a person starts the practice host, then what it prints is enough to finish F1, F4 and F2 on fixtures, and each job is timed | Verify the practice tests pass with 0 outside connections |
| V13 | Given only the values the handoff names, when its steps are followed in order, then the webhook check answers 200, the tool in the last step exists, and the send tool's description names the fields of each draft kind | Verify by a test that walks the steps against a local host; done, see E13 |

### Success metrics

| Metric | Baseline | Target | Timeline |
|---|---|---|---|
| Ungated send tools on the tool surface | 1 | 0 | P1 |
| Provider requests in the build lane | 0 | 0 | P1 |
| Readiness rung (local / delivered) | spec-complete / undocumented | dev-proven / undocumented | P1 |
| TTV F1 setup handoff | Unmeasured | ≤2 steps, ≤2 minutes | P2 |
| TTV F2 gated reply | Unmeasured | ≤2 steps, ≤1 minute on a running channel | P2 |
| TTV F4 account read | Unmeasured | ≤1 step, ≤1 minute on a bound host | P2 |
| Token cost / month | 0 serving tokens | 0 serving tokens | P1 |
| Monthly TCO | Unmeasured | $0 provider spend | P1 |
| ROI score | Unmeasured | `(impact × reach) / (build + TCO + token cost)`; not computable before a pilot | P2 |

### Scope and exclusions

Min-viable scope is F1–F5. F6 is Should and is built only if the lane is admitted with it. F3 and F5 are operator guards with no user-facing TTV. Won't (this increment): proxying the setup server, sign-in flows, business and account discovery, partner lookups, phone-number onboarding, template creation, editing and deletion, webhook registration, payment setup, business verification, credential generation or storage, billable template sends, a messaging deployment on the public surface, and any new UI.

Dependencies: the existing messaging connector, webhook receiver and message channel; a host-supplied durable turn store for live use.

Ecosystem outcome: the operator gains a known setup path and a bounded reply path. No value is exchanged for payment. The outcome is V1–V9 in the build lane, joined to the TAD ecosystem contract at this revision.

Reuse outcome: the direct send tool and the message channel disagree on reply limits. F2 leaves one owner. Integration time and support savings are unmeasured.

Agent-platform dimensions: Agent Discovery Surface is in scope through F1. Gateway Federation Contract is in scope through F2 and F5. OS Status Surface is out of scope because this slice adds no run state to aggregate.

Open questions: whether the provider will admit custom clients to its setup server; whether the template name filter still works on the pinned API version, since the newer reference omits it; and whether consumers want F2 in their interface.

## TAD — reference implementation

### Component inventory

| ID | Component | File | Decision | Local rung | Delivered rung |
|---|---|---|---|---|---|
| T1 | Setup handoff contract | `connectors/whatsapp-business-tools-mcp.mjs`, `.d.mts` | New, pure | dev-proven | undocumented |
| T2 | Messaging tools | `mcp/tools-messaging.mjs`, `mcp/tools.mjs`, `mcp/profiles.mjs` | Extend owner | dev-proven | undocumented |
| T3 | Discovery profile | `connectors/profiles.json` | Extend owner | dev-proven | undocumented |
| T4 | Gateway server wiring | `tools/gateway-http.mjs` | Extend owner | dev-proven | undocumented |
| T5 | Message channel | `connectors/message-channel.mjs`, `.d.mts` | Reuse; extend for F6 | dev-proven | undocumented |
| T6 | Deployment path | `.github/workflows/deploy-cloudflare-worker.yml`, `tools/cloudflare-deployment.mjs` | Remove option | dev-proven | undocumented |
| T7 | Cloud API connector | `connectors/whatsapp-cloud.mjs`, `.d.mts` | Extend owner | dev-proven | undocumented |
| T8 | Hosted transport | `connectors/hosted-mcp.mjs` | Extend owner | dev-proven | undocumented |
| T9 | Webhook projection | `connectors/whatsapp-webhook.mjs`, `.d.mts` | Extend owner for F6 | dev-proven | undocumented |
| T10 | Practice host | `tools/rehearse-message-channel.mjs` | Extend owner for V10 | dev-proven | undocumented |

### Traceability

| Feature | Criterion | Component | Decision | Evidence |
|---|---|---|---|---|
| F1 | V1 | T1, T2, T3 | ADR-1 | E1 |
| F2 | V2, V3 | T2, T4, T5 | ADR-2 | E1, E8 |
| F3 | V4 | T6 | ADR-3 | E2 |
| F4 | V5, V6, V7 | T7 | ADR-1 | E3 |
| F5 | V8 | T8 | ADR-1 | E1 |
| F1–F5 | V9, V10 | T1–T8, T10 | ADR-1–ADR-3 | E5 for V9; V10 none yet |
| F1, F2, F4 | V12 | T10 | ADR-1, ADR-2 | E7 |
| F1 | V13 | T1 | ADR-1 | E13 |
| F6 | V11 | T5, T9 | ADR-2 | E4, E8 |

### T1: setup handoff contract

T1 is pure and portable. It imports no `node:` module and performs no I/O. It may import constants from `whatsapp-cloud.mjs` and `whatsapp-webhook.mjs`; neither imports T1.

| Export | Contract |
|---|---|
| `whatsappBusinessToolsMcp` | Frozen descriptor: endpoint `https://mcp.facebook.com/whatsapp_business_tools`, status `beta`, the six supported clients, the three scopes, the 20 documented `whatsapp_biz_` tool names with their gateway equivalent or `null`, and `asOf: '2026-12-30'` |
| `whatsappSetupHandoff({ origin })` | Returns `{ networkDispatched: false, requiresUserAction: true, prerequisites, steps, mcp, webhook, hostEnv, costPolicy }` |

`origin` is optional. When present it must be an `https:` origin with no credentials, path, query or fragment, at most 255 characters. `webhook.url` is then that origin plus `/webhooks/whatsapp-cloud`; otherwise `webhook.path` is given alone. `mcp` gives the host's `/mcp` address the same way, with `callerTokenEnv`, the name of the variable that holds its caller token. `webhook.fields` is `messages` plus the three F6 fields, and `webhook.topic` is `whatsapp_business_account`.

| Step | Where | Provider tool |
|---|---|---|
| 1 Connect a supported client and approve its scopes | Supported client | None |
| 2 Find the business and account | Supported client | `whatsapp_biz_businesses`, `whatsapp_biz_accounts` |
| 3 Onboard and register a number | Supported client | `whatsapp_biz_add_phone_number` through `whatsapp_biz_register_phone_number` |
| 4 Create a system user token | Business Settings | `whatsapp_biz_system_user_token` |
| 5 Set every host value and start the gateway host | Gateway host | None |
| 6 Point webhooks at the running gateway host | Supported client | `whatsapp_biz_configure_webhooks`, `whatsapp_biz_subscribe_webhook` |
| 7 Connect an MCP client to the host and confirm the number and templates | Gateway | `gateway.whatsapp_cloud.read` |

The order matters (V13). Meta checks the webhook address when step 6 configures it, so the host must already answer with its verify token. Step 7 names a Tier 2 tool, and an HTTP host with Tier 2 on starts only with a caller token. `prerequisites` lists admin access to the business, a WhatsApp-enabled Meta app connected to it, accepted Cloud API terms and a public https address.

`hostEnv` lists each variable as `{ name, value }`, where `value` says where the value comes from and is never a secret: `WHATSAPP_CLOUD_ACCESS_TOKEN`, `WHATSAPP_CLOUD_PHONE_NUMBER_ID`, `WHATSAPP_CLOUD_BUSINESS_ACCOUNT_ID`, `AGENTIC_GATEWAY_WHATSAPP_VERIFY_TOKEN`, `AGENTIC_GATEWAY_WHATSAPP_APP_SECRET`, `AGENTIC_GATEWAY_ENABLE_TIER2` and `AGENTIC_GATEWAY_MCP_BEARER_TOKEN`. `costPolicy` states that no payment method is attached and that template sends stay off. T1 builds no `tools/call` previews, because the provider publishes no argument schemas and the gateway cannot call the server.

### T2 and T3: tools and discovery

`gateway.whatsapp_business_tools.setup` is one Tier 1 tool in the `all` profile with an optional `origin`. The handler loads T1 on demand and returns the handoff with the descriptor as `descriptor`. One recommendation rule maps "whatsapp" and "whatsapp business" to it and to `gateway.whatsapp_cloud.describe`.

`gateway.whatsapp_cloud.send` keeps its name and annotations and changes its input to a closed object `{ turnId, draft, confirmSend }`. `turnId` matches `^turn_[0-9a-f]{32}$`. `draft` is a reply draft as `admitReplyDraft` accepts it, without a `control`. The handler checks `confirmSend === true` first, then requires a host-supplied `messageChannel` and otherwise refuses with `WHATSAPP_CHANNEL_REQUIRED`. It returns the channel's `{ state, reason, detail }` from `messageChannel.answer(turnId, draft)`. The caller supplies no recipient and the tool holds no access token. A template draft is refused by the channel as `draft_refused`. The input description names the fields of each draft kind. The handler stops waiting at the caller's time limit, and the channel still finishes the turn.

Profile `messaging/whatsapp-business-tools-mcp` in `connectors/profiles.json` has route `offline` requiring `web-standard-runtime`. Its `revision` is the Git blob hash of T1.

### T4 and T5: channel wiring

`createGatewayHandler` passes its `messageChannel` to `createGatewayMcpServer`, and `createGatewayToolRegistry` places it on the tool context. A host that embeds `createGatewayMcpServer` directly may pass the same option. The stdio binary passes none, so replies are refused there.

The channel's `sendTimeoutMs` defaults to 10 s and the HTTP tool timeout to 30 s. If a caller disconnects, the channel still settles the turn, and a repeat call returns `already_answered`. Closing the server waits up to 9 s for an open reply and then closes the connection it came on. A slower reply is cut off, and the next start records it as `unknown`.

When the turn store fails before it confirms the reply, the call is refused with `MESSAGE_STORE_UNAVAILABLE`, and repeating the same reply is safe. When it fails later, the result is `unknown` with reason `interrupted` and detail `MESSAGE_STORE_UNAVAILABLE`, because the reply may have left or a later run may still send it. Either way, one turn never gets two replies. An outcome that was recorded is told as it was recorded.

### T6: deployment path

Remove the `verify_whatsapp_runtime` input, the secret preparation step, the `--secrets-file` argument and the `whatsappAppSecret` branch of `verifyGatewayDeployment`. `cloudflare.config.ts` keeps the `open-data` profile. The Worker adapter's 256 KiB request cap stays, because the Worker no longer receives webhooks. A future Worker host for messaging must raise that cap to `WHATSAPP_WEBHOOK_MAX_BYTES` for the webhook path and supply a durable store.

### T7: Cloud API connector

| Change | Contract |
|---|---|
| `phone_numbers/get` | Always sends `fields=id,display_phone_number,verified_name,quality_rating,status,code_verification_status` |
| `templates/list` | Accepts optional `name` matching `^[a-z0-9_]{1,512}$`. The live call keeps only entries whose `name` equals it and returns the provider's `paging` |
| `messages/send_template` | Accepts `^[a-z]{2,3}(?:_[A-Z]{2})?$` for `language_code`. Offline building stays available |

`callWhatsAppCloudTool` remains the low-level sender that a host gives to the channel. It removes the host token from every value of a provider answer, because page links and error messages reach the caller. This is a precaution: Meta's documentation shows no answer that repeats the token. A token that a request header cannot carry is refused with `WHATSAPP_ACCESS_TOKEN_INVALID` before the request, because the error for such a header repeats it. The API version stays `v23.0`, which Meta lists as expiring on 2027-10-08. `whatsapp-cloud.mjs` gains no import.

### T8: hosted transport

Add `mcp.facebook.com` to `DEDICATED_HOSTS`. A `self-hosted-mcp` binding to that host fails with `MCP_DEDICATED_PROVIDER_REQUIRED`. This covers every Meta MCP server on that host.

### T9: account change events (F6)

`projectWhatsAppWebhookPayload` keeps a bounded `change` on entries for three fields: `message_template_status_update` (`event`, `message_template_name`, `message_template_language`, `reason`), `account_update` (`event`) and `phone_number_name_update` (`decision`, `rejection_reason`). Values are restricted to short tokens. `projectWhatsAppMessages` returns these as `changes`, and the channel emits `{ type: 'account_change', field, change }` through `onEvent`. Nothing is stored, and other fields remain `unsupported_field`. The event follows the messages of the same delivery, so a delivery that the store refused reports its change once. A delivery that Meta sends twice reports it twice. An observer that throws or rejects stops neither the turn nor the process.

### T10: practice host

`npm run rehearse:message-channel -- --practice` serves the rehearsal fixtures on loopback until it is stopped. It prints the MCP address, a random caller token and three jobs: F1, F4 and F2. Tier 2 is on, the account data is a fixture, and one conversation is already handed to a person. Replies pass the same channel gate as live ones. Stand-ins replace the network and program starts for every tool on this host, and only the WhatsApp tools get an answer.

Each job is timed from the end of the one before it, and the first from the start, so the time to connect a client counts. When the host stops it prints one JSON record: seconds, calls and failed calls for each job, all other tool calls and how many of them failed, and the number of outside connections. A job counts the calls to the tool that finishes it, until it is finished. A request refused before it reaches the tools, such as one without the caller token, is not counted. The trial owner writes down steps outside the host, such as connecting a client.

### Ecosystem contract

| Participant / job | Value exchange / payer | Native owner | Interface / authority | Evidence / gap | Cost, privacy and exit |
|---|---|---|---|---|---|
| Operator | Setup path and bounded replies / none | T1–T8 | Supported client for setup; host environment for secrets | Audit only | Remove host values and revoke the token |
| Provider | Messaging delivery / no payment method | Meta | Cloud API and signed webhooks | No live call | Provider terms; free allowance |
| Consumer product | Replies to its users / none | `msme-launch` place agent | Extracted channel modules | Offline tests | Restore prior pin |
| Turn store | Durable records / none | `agentic-database` | `MessageTurnStore` | Offline tests | Channel retention rules |

Dependency order: T7 and T9, then T5, then T1, then T2 and T3, then T4. T6 and T8 are independent. No cycle is introduced.

### Invocation Register

| Route | Kind | Owner | Typed arguments | Trust boundary | Token cost |
|---|---|---|---|---|---|
| `gateway.whatsapp_business_tools.setup` | Tool identity | T2 | Closed object: optional `origin` | read, offline | 0 |
| `gateway.whatsapp_cloud.send` | Existing tool identity | T2 | Closed object: `turnId`, `draft`, `confirmSend` | approval-gated, Tier 2, channel-gated | 0 |
| `gateway.whatsapp_cloud.read` | Existing tool identity | T2 | Adds optional `name` for `templates/list` | approval-gated, Tier 2 | 0 |
| `messaging/whatsapp-business-tools-mcp` | Capability profile | T3 | Host facts | read, offline | 0 |
| `/webhooks/whatsapp-cloud` | Existing HTTP route | T4, T9 | Signed provider payload | signature-verified | 0 |
| `npm run rehearse:message-channel -- --practice` | Local command | T10 | Optional `--port` | loopback, caller token, fixtures only | 0 |

No `/`, `#` or `@` route is added.

### Quality attributes

| Attribute | Scenario | Pattern | Validation |
|---|---|---|---|
| Security | A caller tries to send to an arbitrary number | Reply by turn ID through the channel; T8 refusal | V2, V3, V8 |
| Privacy | A recipient leaks through a tool result | Results carry only state, reason and detail | V2, V11 |
| Secrecy | A provider answer or a request error repeats the host token | Removed from every value; a token that a header cannot carry is refused | E8 |
| Cost | A send is billed | Monthly reservation, no template sends, no payment method | V3 |
| Reliability | A reply times out or the store fails | Channel reports `unknown` and does not repeat it | V2 |
| Observability | A reply is withheld | Named reason returned | V3 |
| Offline behaviour | No network | F1 works fully offline | V1 |
| Device reach | Browser, edge or Node host | Portable modules with no `node:` import | V9 |
| Token cost | Any invocation | No model in the path | V1 |
| TCO | 12-month spend | See ADR-1 | V9 |

Untrusted content: webhook payloads and provider responses are data and never executed. Human gates are the operator who completes setup in a supported client, the person who confirms a reply, the operator who authorizes live messaging, and the independent evaluator.

### Flows

| Feature | User journey | Workflow | Data flow | Harness | Topology |
|---|---|---|---|---|---|
| F1 | JRN-1 | WFL-1 | DAT-1 | N/A: no model | TOP-1 |
| F2 | JRN-1 | WFL-1 | DAT-1 | N/A: no model | TOP-1 |
| F3 | N/A: deployment guard | N/A: removal only | N/A: no data moves | N/A: no model | TOP-1 |
| F4 | JRN-1 | WFL-1 | DAT-1 | N/A: no model | TOP-1 |
| F5 | N/A: host-facing guard | N/A: refusal at binding | N/A: no data moves | N/A: no model | TOP-1 |
| F6 | N/A: host event | WFL-1 | DAT-1 | N/A: no model | TOP-1 |

**Diagram JRN-1** · Class: Journey stage map · Notation: flowchart LR · Surface: local SVG · Version: 1 — 2026-12-30
**Caption:** An operator reads the handoff, sets up the account elsewhere, then checks it and replies through the gateway.

```mermaid
flowchart LR
  handoff["Read handoff<br/>Stage · Entry"]
  setup["Set up account<br/>Stage · External"]
  check["Check account<br/>Stage · Read"]
  reply["Reply to a person<br/>Stage · Outcome"]
  handoff -->|"operator"| setup
  setup -->|"bind host values"| check
  check -->|"handed-off turn"| reply
```

**Diagram WFL-1** · Class: User workflow · Notation: flowchart LR · Surface: local SVG · Version: 1 — 2026-12-30
**Caption:** The handoff ends in the gateway; a reply leaves only through the channel gate.

```mermaid
flowchart LR
  caller["Caller<br/>Actor · External"]
  tool["Messaging tools<br/>Router · Service"]
  contract["Handoff contract<br/>Producer · Function"]
  channel["Message channel<br/>Gateway · Service"]
  provider["Cloud API or fixture<br/>Producer · Service"]
  caller -->|"1 · ask for handoff"| tool
  tool -->|"2 · describe"| contract
  caller -->|"3 · confirmed reply"| tool
  tool -->|"4 · answer turn"| channel
  channel -->|"5 · reserved send"| provider
  provider -->|"6 · signed webhook"| channel
```

**Diagram DAT-1** · Class: Data flow · Notation: flowchart LR · Surface: local SVG · Version: 1 — 2026-12-30
**Caption:** Input becomes a handoff, an account read or a reply outcome; only the channel stores turns.

```mermaid
flowchart LR
  input["Origin, filter or draft<br/>Producer · Input"]
  check["Validation<br/>Router · Function"]
  plan["Setup handoff<br/>Consumer · Output"]
  account["Account data<br/>Consumer · Output"]
  store["Turn store<br/>Store · DB"]
  outcome["Reply outcome<br/>Consumer · Output"]
  input -->|"typed fields"| check
  check -->|"steps and names"| plan
  check -->|"fixed fields"| account
  check -->|"draft"| store
  store -->|"state and reason"| outcome
```

**Diagram TOP-1** · Class: Runtime topology · Notation: flowchart TB · Surface: local SVG · Version: 1 — 2026-12-30
**Caption:** Setup happens in a supported client; messaging runs on a host that owns a channel.

```mermaid
flowchart TB
  subgraph host["Authoring lane · operator host · operator-controlled residency"]
    gateway["Gateway with channel<br/>Gateway · Service"]
    client["Supported MCP client<br/>Consumer · Service"]
  end
  subgraph edge["Delivery lane · public Worker · open data only"]
    worker["Public Worker<br/>Gateway · Service"]
  end
  subgraph remote["External provider boundary · live access closed"]
    setupserver["Setup MCP server<br/>Producer · Service"]
    api["Cloud API<br/>Producer · Service"]
  end
  client -->|"sync HTTPS, operator sign-in"| setupserver
  gateway -->|"sync HTTPS; fixture in rehearsal"| api
  api -->|"async signed webhook"| gateway
```

| Diagram | Class | Notation | Surface | Projects | Nodes | Edges | Clusters | Version |
|---|---|---|---|---|---|---|---|---|
| JRN-1 | Journey stage map | flowchart LR | local SVG | yes | 4 | 3 | 0 | 1 |
| WFL-1 | User workflow | flowchart LR | local SVG | yes | 5 | 6 | 0 | 1 |
| DAT-1 | Data flow | flowchart LR | local SVG | yes | 6 | 5 | 0 | 1 |
| TOP-1 | Runtime topology | flowchart TB | local SVG | yes | 5 | 3 | 3 | 1 |

### Deploy Boundary Register

| Boundary | From lane | To lane | Evidence Reference | Operator instruction | Rollback statement | State |
|---|---|---|---|---|---|---|
| Source promotion | Authoring | Mirror | F1–F6: Integration Gate passed on PR 249, merged as `495b0ad`. Trial lane: E9 | none for the trial lane | Protected revert to the prior revision | closed for the trial lane |
| Consumer adoption | Mirror | Delivery | E10. `msme-launch` pins `f0fa71b`, which contains `495b0ad`; the turn store still pins an earlier revision | none for the turn store | Restore the prior consumer pin | closed for the turn store |
| Live messaging | Authoring | Delivery | V2, V3, a durable store and eligibility review | none | Remove the host token and close sending | closed |
| Setup writes | Any | Delivery | Not specified | none | No write route exists | closed |

## ADR — reference implementation

### ADR-1: Offline setup handoff beside the existing Cloud API connector

**Status:** Proposed. **Date:** 2026-12-30.

Constraints: $0 provider spend, no credential held by the gateway contract, no new runtime dependency, reuse of existing owners, and the provider's client allowlist.

| Candidate | Disposition | Comparison |
|---|---|---|
| Offline handoff plus extended Cloud API reads | pass | Works today and reuses T7 |
| Manual setup in the provider's consoles | pass, baseline | No new code, but leaves the handoff undocumented for agents |
| Proxy the setup server from the gateway | fail-authority | The gateway is not a supported client and there is no client ID path |
| Reuse a supported client's OAuth grant | fail-authority | The grant belongs to that client |
| Rebuild onboarding and template writes on the Cloud API | fail-minimum-delta | Large write surface for a one-time task |
| FOSS messaging network instead | fail-reach | Does not reach people on this network |

Decision: T1 describes the handoff, T7 extends reads, and T8 closes the generic path. Consequence: setup stays manual and outside the gateway. Recovery: remove T1, its tool and the T8 entry. Revisit when Meta documents support for custom clients.

| TCO dimension | Offline handoff | Manual console setup | Gateway proxy |
|---|---|---|---|
| Provider cost | $0 | $0 | Unknown |
| Infra and egress | Existing host | Existing host | Unknown |
| Token cost | $0 | $0 | $0 |
| Ops burden | Low | Low | High |
| Vendor risk | Low | Low | High |

### ADR-2: Every tool-surface send goes through the message channel

**Status:** Proposed. **Date:** 2026-12-30.

| Candidate | Disposition | Comparison |
|---|---|---|
| Route the send tool to `messageChannel.answer` | pass | Reuses the window, opt-out and cap checks |
| Add a second reservation to the send tool | fail-duplication | Two counters could exceed one allowance |
| Remove the send tool | pass | Simplest, but leaves agents no reply path |
| Keep `confirmSend` only | fail-cost | Reproduced: no window or quota check |

Decision: the send tool answers a handed-off turn through the channel. This amends V3 of `portable-capability-gateway-whatsapp-cloud@1.1.0`. Consequence: callers must switch from `{ tool, arguments }` to `{ turnId, draft }`, only handed-off conversations can be answered, and hosts without a channel cannot send. Recovery: revert T2 and T4. Revisit if a product needs replies outside a handoff, which would be added to the channel itself.

### ADR-3: Keep messaging off the public Worker

**Status:** Proposed. **Date:** 2026-12-30.

| Candidate | Disposition | Comparison |
|---|---|---|
| Retire the Worker's WhatsApp option | pass | Matches the stated open-data role of the Worker |
| Add a messaging profile to the Worker | fail-readiness | No durable Worker store exists and the request cap is 256 KiB |
| Webhook-only Worker check | fail-value | Without a channel the endpoint stores and routes nothing |

Decision: remove the option. This amends F4 and V5 of `portable-capability-gateway-whatsapp-cloud@1.1.0`. Consequence: the Worker deployment no longer offers a WhatsApp proof. Recovery: revert T6. Revisit when a durable Worker turn store is chosen.

## MVP

**Projects:** F1–F6, T1–T10 and ADR-1–ADR-3 at `portable-capability-gateway-whatsapp-business-tools-mcp@0.3.0`.

| Feature | VCC | Evidence Reference | Local rung | Delivered rung |
|---|---|---|---|---|
| F1 | V1 | E1 | dev-proven | undocumented |
| F2 | V2, V3 | E1, E8 | dev-proven | undocumented |
| F3 | V4 | E2 | dev-proven | undocumented |
| F4 | V5, V6, V7 | E3 | dev-proven | undocumented |
| F5 | V8 | E1 | dev-proven | undocumented |
| F1–F5 | V9 | E5 | dev-proven | undocumented |
| F6 | V11 | E4, E8 | dev-proven | undocumented |
| F1, F2, F4 on fixtures | V12 | E7 | dev-proven | undocumented |
| F1 in the order given | V13 | E13 | dev-proven | undocumented |

### Demo skeleton

| Feature (90 s each) | Hook 10 s | Probe 15 s | Reveal 25 s | Domain action 30 s | Close 10 s |
|---|---|---|---|---|---|
| F1 | Setup is scattered | Ask for the handoff | V1: steps and webhook address | Try an invalid origin | Nothing was sent |
| F2 | Ungated sends | Reply to a handed-off turn | V2: one reserved reply | Repeat the reply | Second reply withheld |
| F3 | Misleading deploy check | Inspect the workflow | V4: no messaging secrets | List public tools | Open data only |
| F4 | Missing status | Read numbers from a fixture | V5: status requested | Look up one template | Exact match returned |
| F5 | Generic bypass | Bind the setup host | V8: binding refused | Bind another host | Other hosts still work |

These beats are planned; no timed demonstration has run. Domain object: a business messaging conversation. The maturity rubric is unassessed until P2.

### Roadmap

| Phase / outcome | Pain evidence / rank | Reuse / new delta / owner | Prerequisite / exit VCC | Bounds / wait condition | Stop, recovery / next check |
|---|---|---|---|---|---|
| P1 offline and gated slice, P3 account change events | PAIN1–PAIN6 / done | T1–T9 / Integration Engineering | Merged as `495b0ad` / V1–V9, V11 | Complete | Protected revert |
| P2a handoff that works in order | PAIN1, reproduced / done | T1, T2, T3 / Integration Engineering | P1 / V13 | 0 modules, $0; built, not merged | Revert T1 |
| P2b clean-user proof | PAIN1, PAIN2, PAIN4 / 2 | T10 / Integration Engineering | P2a / V10 | 45 min, 0 modules, $0; needs three people | Missed target: simplify handoff |
| P4 consumer adoption | PAIN2 / 4 | Consumer and turn-store pins / Release Engineering | Released P1 / consumer checks | `msme-launch` pins `f0fa71b`, which contains `495b0ad`; the turn store waits for release authority | Restore prior pins |
| P5 live messaging pilot | PAIN2 / 5 | T5 / operator | P4, durable store, eligibility review | Wait for operator approval; recheck pricing after 2027-01-01 | Close sending on any charge |

F7 remains Won't (this increment). Revisit only with a separate record, provider support for custom clients, cost proof and per-action approval.

## GTM

**Projects:** the MVP slice and PAIN1–PAIN5 at `portable-capability-gateway-whatsapp-business-tools-mcp@0.3.0`.

| Stream | Segment exists now | Distance to first dollar | Mechanism | Demand | Collected revenue |
|---|---|---|---|---|---|
| S1 Included in an existing consumer app | Operator only | 1 | no | no | none |
| S2 Setup assistance for small businesses | Unverified | 2 | no | no | none |

S1 passes the $0 constraint and S2 needs buyer evidence first, so S1 ranks nearer. Monetization is deferred. Market size, geography, price and channel are unknown.

Learning: before P2b, register hypothesis H1 that an operator can follow the handoff unaided. Proposed threshold: at least 2 of 3 trial operators complete F1 and F2 on fixtures. Otherwise revise the handoff or stop. Measure integration time, failed actions and support minutes on the same journey before and after.

Rehearsal on 2026-12-30: three agents without context each finished F1, F4 and F2 on the practice host with one call to each job's tool (E12). That is not a trial with people and does not count toward H1. All three said, unprompted, that the webhook step comes before the values it needs, that nothing says where each host value comes from, that connecting a client to the setup server is not a step, and that the reply draft does not name its fields. P2a covers these before anyone's time is spent on the trial.

Operations: Integration Engineering owns provider documentation drift and the `v23.0` expiry. The provider's messaging policy and platform terms need review before live messaging. No hiring, entity or funding is needed for P1.

## Coverage and continuity

**Join:** `portable-capability-gateway-whatsapp-business-tools-mcp@0.3.0` · **As of:** 2026-12-30 · **Owner:** Integration Engineering

| ID | Decision | Source | Evidence / gap | Next check / trigger |
|---|---|---|---|---|
| C01 | covered | PRD | Operator request; pain unvalidated | P2 |
| C02 | deferred | GTM | Market sizing unknown; needs buyer evidence | Before an offer |
| C03 | covered | ADR-1, GTM | Alternatives compared | P2 |
| C04 | covered | PRD | Stories and VCCs | V10 |
| C05 | covered | TAD | Owners, contracts and flows | V9 |
| C06 | covered | TAD | Threats and limits | V3, V8 |
| C07 | covered | ADR | Three decisions | Lane admission |
| C08 | covered | MVP | E1–E15 local evidence | V10 |
| C09 | deferred | GTM | No acquisition or retention data | After P2 |
| C10 | covered | GTM | Drift owner named | Provider change |
| C11 | deferred | GTM | Provider terms unreviewed | Before P5 |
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
| Gateway source | `agentic-gateway@0ee5d95ecb8d2a075a5ee3f64f8edf2c4ca2cee4` for T1–T9; `agentic-gateway@f4163d71b1df7115672ca4df917cb32f82190501` for T10 and the fixes | T1–T10 |
| Parent record | `portable-capability-gateway@1.4.3`, SHA-256 `7ed3fb10aa26fc46114f08a5907ce688b56eab6cd46e58fabb9e5848ffa5cb7d` | ADR-3 and ADR-4 |
| Sibling record | `portable-capability-gateway-whatsapp-cloud@1.1.0`, SHA-256 `0905a1c9492e2ee16844b592f0a16d1356024041ae44f7259abb03fe91ceefb6` | Amended by ADR-2 and ADR-3 |
| Consumer | `msme-launch@66b93715eaf103d5e7f0282dabf7800953cce8ab`, pinned to `agentic-gateway@5f8f557393ff5dec011bfd207c4b7f96df17ceab` | `scripts/place-chat.mjs` extracts five messaging modules |
| Turn store | `agentic-database@f98d31fd5017db6a883f57162b3ec36e3e00ba64`, pinned to `agentic-gateway@19dd6852c8728420d202faae1cc636360e75b3d4` | `test/message-store.test.mjs` |
| Lifecycle | `agentic-os@1dc400a0957911b66a8f22b7e39483cb608fcebf` | START and release |
| Provider setup server | [WhatsApp Business Tools MCP](https://developers.facebook.com/documentation/mcp/whatsapp-business-tools-mcp.md), SHA-256 `2b03109f6f1db27b41c8eef903237cdfeec872e852337f892c749f8fd7bbbb3d`, and [Connect an MCP client](https://developers.facebook.com/documentation/mcp/connect-an-mcp-client.md), read 2026-12-30 | T1 and ADR-1 |
| Provider setup skill | `facebook/agentic-tools@d691271044560b6caa8a70eddb881c116c619819`, `plugins/devtools/skills/whatsapp-business-integration/SKILL.md` | Setup order and webhook fields |
| Provider webhooks | [Create a webhook endpoint](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/create-webhook-endpoint) and [paging](https://developers.facebook.com/docs/graph-api/results), read 2026-12-30 | V13 and the token rule in T7 |
| Provider API | [Phone numbers](https://developers.facebook.com/documentation/business-messaging/whatsapp/reference/whatsapp-business-account/phone-number-management-api), [template filters](https://developers.facebook.com/docs/graph-api/reference/whats-app-business-account/message_templates/), [languages](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/supported-languages), [versions](https://developers.facebook.com/docs/graph-api/changelog/versions/), read 2026-12-30 | T7 |

Baseline at `0ee5d95`: 79 related tests passed, and an offline probe with a fake transport forwarded `whatsapp_biz_delete_template` through `self-hosted-mcp` with `readOnly: true`. At `9c9943b`, whose WhatsApp and deployment files are unchanged, a local Worker with the WhatsApp secrets and the `open-data` profile listed 15 tools and no WhatsApp tool while `verifyGatewayDeployment` passed, and a signed 300 kB webhook returned 413. No provider API call was made.

## Execution planning record — reference implementation

### 2026-12-30

| PRD-TAD-ADR-MVP-GTM | CID | RAO | Updated Date |
|---|---|---|---|
| `portable-capability-gateway-whatsapp-business-tools-mcp@0.3.0` | C: WhatsApp Business Tools MCP page read 2026-12-30 · I: Connect setup to runtime · D: Add the pure T1 contract and expose it through T2 and T3 for F1 | R: Integration Engineering · A: T2 serves the setup handoff · O: connectors/whatsapp-business-tools-mcp.mjs and its tool · check: V1 | 2026-12-30 |
| `portable-capability-gateway-whatsapp-business-tools-mcp@0.3.0` | C: agentic-gateway@0ee5d95 mcp/tools-messaging.mjs · I: Gate every tool-surface send · D: Route the send tool to T5 through T2 and T4 for F2 | R: Integration Engineering · A: T2 answers turns through the channel · O: Channel-gated send tool · check: V2, V3 | 2026-12-30 |
| `portable-capability-gateway-whatsapp-business-tools-mcp@0.3.0` | C: agentic-gateway@0ee5d95 .github/workflows/deploy-cloudflare-worker.yml · I: Match the check to what is served · D: Remove the WhatsApp option from T6 for F3 | R: Integration Engineering · A: T6 deploys open data only · O: Reduced deployment path · check: V4 | 2026-12-30 |
| `portable-capability-gateway-whatsapp-business-tools-mcp@0.3.0` | C: agentic-gateway@0ee5d95 connectors/whatsapp-cloud.mjs · I: Cover the reads setup needs · D: Extend T7 for F4 | R: Integration Engineering · A: T7 requests status and filters templates · O: Updated Cloud API connector · check: V5, V6, V7 | 2026-12-30 |
| `portable-capability-gateway-whatsapp-business-tools-mcp@0.3.0` | C: agentic-gateway@0ee5d95 connectors/hosted-mcp.mjs · I: Close the generic route · D: Add the setup host to T8 for F5 | R: Integration Engineering · A: T8 refuses the setup host · O: Updated hosted transport · check: V8 | 2026-12-30 |
| `portable-capability-gateway-whatsapp-business-tools-mcp@0.3.0` | C: agentic-gateway@0ee5d95 connectors/whatsapp-webhook.mjs · I: Surface account changes · D: Extend T9 and T5 for F6 | R: Integration Engineering · A: T5 emits bounded account change events · O: Updated webhook projection and channel · check: V11 | 2026-12-30 |
| `portable-capability-gateway-whatsapp-business-tools-mcp@0.3.0` | C: agentic-gateway@f4163d7 tools/rehearse-message-channel.mjs · I: Make the clean-user trial possible on fixtures · D: Add the practice host T10 for V10 | R: Integration Engineering · A: T10 serves and times F1, F4 and F2 · O: Practice mode of the rehearsal command · check: V12 | 2026-12-30 |
| `portable-capability-gateway-whatsapp-business-tools-mcp@0.3.0` | C: Audit of agentic-gateway@f0fa71b against this record · I: Close what the tests missed · D: Fix T4, T5 and T7 | R: Integration Engineering · A: T7 hides the host token, T5 reports a stored reply as unknown and survives a failing observer · O: Updated connector, channel and server · check: E8 | 2026-12-30 |
| `portable-capability-gateway-whatsapp-business-tools-mcp@0.3.0` | C: agentic-gateway@b334d36 connectors/whatsapp-business-tools-mcp.mjs · I: Make the handoff work in order · D: Reorder and complete T1, bound the wait in the send tool, and drop tool names that do not exist from discovery | R: Integration Engineering · A: T2 serves steps that work as given · O: Updated handoff, send tool and discovery · check: V13, E14 | 2026-12-31 |

Handoff: `within 45 min and $0 | Integration Engineering | via agentic-os lane | transforms portable-capability-gateway-whatsapp-business-tools-mcp@0.3.0 | delivers the trial candidate | to evaluator | checked by npm test | on failure keep the lane and fix the failing check`

Lane paths used: `connectors/message-channel.mjs`, `connectors/message-channel.d.mts`, `connectors/whatsapp-cloud.mjs`, `connectors/whatsapp-cloud.d.mts`, `connectors/whatsapp-webhook.d.mts`, `tools/rehearse-message-channel.mjs`, `tools/gateway-http.mjs`, this record, the parent record, and the tests `message-channel`, `message-channel-handoff`, `message-channel-rehearsal`, `message-channel-webhook`, `whatsapp-business-tools-mcp` and `whatsapp-cloud`.

The lane also corrected the parent record in place: the public Worker is deployed with open data only, and its deployment check covers no webhook and takes no Meta secret.

## Evidence

E1–E6 ran on lane `agent/device-0232231d4a19/whatsapp-business-tools-mcp` over base `d676755`. E7–E10 and E12 ran on lane `agent/device-0232231d4a19/whatsapp-clean-user-trial` over base `f4163d7`, and E11 read the deployed Worker. E13–E15 ran on lane `agent/device-0232231d4a19/whatsapp-setup-order` over base `b334d36`.

| ID | VCC | Named check | Result |
|---|---|---|---|
| E1 | V1–V3, V8 | `node --test test/whatsapp-business-tools-mcp.test.mjs test/whatsapp-mcp.test.mjs test/tool-recommendation.test.mjs` | Exit 0 |
| E2 | V4 | `node --test test/cloudflare-deployment.test.mjs` | Exit 0 |
| E3 | V5–V7 | `node --test test/whatsapp-cloud.test.mjs` | Exit 0 |
| E4 | V11 | `node --test test/message-channel-webhook.test.mjs` | Exit 0 |
| E5 | V9 | `npm test` | Exit 0, 721 of 721 passed |
| E6 | Consumer fit | `msme-launch` `node --test test/place-chat.test.mjs` with `MSME_GATEWAY_DIR` set to that lane | Exit 0, 26 of 26 passed |
| E7 | V12 | `node --test test/message-channel-rehearsal.test.mjs` | Exit 0, 4 of 4 passed |
| E8 | V2, V3, V11 and the token rule in T7 | `node --test test/whatsapp-cloud.test.mjs test/whatsapp-business-tools-mcp.test.mjs test/message-channel-webhook.test.mjs`; 7 of the 9 new cases failed on `f4163d7` first, and the other two guard behaviour that was already right | Exit 0, 33 of 33 passed |
| E9 | V9 | `npm test` on the lane, and on `9a62c63` with the lane's change applied | Exit 0, 732 of 732 and 739 of 739 passed |
| E10 | Consumer fit | `msme-launch` `test/place-chat.test.mjs` and `agentic-database` `test/message-store.test.mjs` against this lane | Exit 0, 26 of 26 and 6 of 6 passed |
| E11 | V4 | `tools/list` on the public Worker, read 2026-12-30 | 15 tools, no messaging tool |
| E12 | V10 rehearsal | Three agents without context, each with a clean copy and `npm ci`, using only the screen and the tools | F1, F4 and F2 finished with one call to each job's tool; F1 took 20 to 23 s, 0 outside connections. Not a trial with people |
| E13 | V13 | `node --test test/whatsapp-business-tools-mcp.test.mjs`, and the steps walked against `node server.mjs` with only the values the handoff names; both failed on `b334d36` first. Steps at Meta were not run | Exit 0; webhook check 200, forged event 401, last tool found |
| E14 | Send limit, discovery | `node --test test/whatsapp-business-tools-mcp.test.mjs test/mcp-server.test.mjs`, with a store that never answers and every profile's tool names checked against the registry; both failed on `b334d36` first | Exit 0 |
| E15 | V9 | `npm test` | Exit 0, 756 of 756 passed |

## Findings, readiness and cost

| Workstream | Local rung | Delivered rung | Gap | Priority | Exit criteria |
|---|---|---|---|---|---|
| F1–F6 | dev-proven | undocumented | Merged as `495b0ad`; no live messaging host | none | P4, P5 |
| Handoff in order, send limit and discovery names | dev-proven | undocumented | Not merged | none | Source promotion |
| Clean-user timing | spec-complete | undocumented | No trial with people yet | major | V10 |
| Practice mode in the README | spec-complete | undocumented | No user guide mentions `-- --practice`; another lane has `README.md` reserved | minor | One sentence in `README.md` |

| Finding Type | Severity | Rule anchor | Artifact reference | Evidence excerpt | Remediation |
|---|---|---|---|---|---|
| unimplemented-guideline | major | PAG-037 — "Validate TTV on a clean environment before Phase 3 sign-off" | PRD V10 | "no person has done it yet" | Locally reproducible check: timed clean-user trial |

Bounded rule sample: 11 of 12 linked (PAG-006, PAG-007, PAG-009, PAG-033, PAG-036, PAG-042, PAG-047, PAG-052, PAG-080, PAG-083, PAG-103 linked; PAG-037 open); advisory 0. Open counts: 0 blocker, 1 major, 0 minor. This is not a full conformance audit, and Phase 3 sign-off has not occurred.

Cost: 0 provider API requests, 0 writes, $0 provider spend, and no new runtime module in the trial lane. Authoring tokens and time are unmetered.

Successor: Integration Engineering reviews this candidate for release, then runs P2b with three people.
