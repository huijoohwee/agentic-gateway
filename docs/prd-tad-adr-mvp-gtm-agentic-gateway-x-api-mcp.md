---
title: "Social network handoff — reference implementation: agentic-gateway X API MCP"
doc_type: "PRD-TAD-ADR-MVP-GTM"
version: "0.2.0"
prior_revision: "0.1.0"
revision: "0.2.0"
prd_revision: "0.2.0"
tad_revision: "0.2.0"
adr_revision: "0.2.0"
mvp_revision: "0.2.0"
gtm_revision: "0.2.0"
date: "2026-12-29"
updated_date: "2026-12-29"
lang: "en-US"
frontmatter_contract: "required"
owner: "Integration Engineering"
continuity_id: "portable-capability-gateway-x-api-mcp"
parent: "portable-capability-gateway"
parent_version: "1.4.3"
local_rung: "dev-proven"
delivered_rung: "undocumented"
lifecycle_status: "proposed"
demand_status: "unvalidated"
runtime_readiness_policy: "fail-closed"
lane: "authoring"
universal_scope: false
worktree_id: "device-0232231d4a19--x-api-mcp"
agent_id: "integration-engineer"
load_policy: "on-demand"
guideline_revision: "3.6.0"
source_docs:
  - "gateway://references/entry/guideline%2Fprd-tad-adr-mvp-gtm"
  - "agentic-gateway@3d6ab86d5867739b019804af5befc99fbfd90b97:docs/prd-tad-adr-mvp-gtm-agentic-gateway.md"
agenticOsCanvasRenderMode: "2d"
agenticOsCanvas2dRenderer: "local-svg"
surfaces:
  - "local SVG"
  - "source-text fallback"
---

# Social network handoff — reference implementation: agentic-gateway X API MCP

## Context and authority

**Join:** `portable-capability-gateway-x-api-mcp@0.2.0`. All five roles consume this revision. This is a companion to `portable-capability-gateway@1.4.3`, which is at 598 of 600 lines. It inherits that record's ADR-3, discovery-first federation, and its reservation contract, and does not replace it.

**0:** An operator asked how the capability gateway integrates with a hosted social-network tool server. A source audit on 2026-12-29 found no integration. The provider bills per resource, requires its own sign-in, and exposes 47 state-changing tools. Demand, frequency and willingness to pay are unvalidated.

**1:** A consumer of the gateway can offer a person a search and a prepared post on that network with no credential and no provider spend, and an agent can inspect a bounded, read-only request contract offline. Acceptance is V1–V8 passing in one authoring lane. Observation window: that lane. Source release, consumer adoption, live reads and payment each need separate evidence.

**Ranked next outcome:** Build the offline slice F1–F4. Riskiest uncertainty: whether any live read can be proven to cost $0. Cheapest sufficient method: keep live reads out of the MVP and record the provider's published prices. Threshold: V1–V8 pass with zero provider requests. Stop on any provider request, credential in source, or two alignment cycles without fewer blockers; at most three cycles.

**Authority:** The operator asked for F1–F4 to be implemented in one authoring lane. This record does not authorize a commit, push, provider account, credential, live call or deployment.

**Bounds for the build lane:** ETA 120 active minutes, ceiling 180; at most 2 new runtime modules; at most 60,000 bytes of runtime, type and test change; every file under 600 lines and every chunk under 500,000 bytes; no new runtime dependency; $0 provider spend; advisory 60,000 authoring tokens. Always-load delta is zero because the new connector loads on demand.

Shared-skill disposition: no-change — this slice adds a connector and one offline tool, and portable instructions stay with their owner.

## PRD

### Users and pain

The user is a person browsing a consumer app who wants to look further on a social network or share a draft. The integrator maintains that app. The operator runs the gateway. The buyer is a hypothesis: a small team shipping a local discovery or small-business app. The beneficiary is the person using it.

Current workaround: the person opens the network and types the search or draft again, and an agent uses a separate vendor plugin. Problem evidence is the operator's audit request of 2026-12-29. Pain is `unvalidated`.

| Pain | Feature | Hook → break → fix → close | Priority / reuse split |
|---|---|---|---|
| PAIN1 A network is missing from search handoffs | F1 Search and presence | See where else to look → this network is absent → add its search address and recognize it on business records → the person opens it themselves | Must; extend two existing connectors |
| PAIN2 A draft must be retyped to share it | F2 Prepared post | Share this draft → publishing through an API costs money and needs approval → prepare a link the person reviews and posts → the person stays the publisher | Must; new pure function in the new connector |
| PAIN3 Agents cannot tell what a read would send or cost | F3 Offline read contract | Inspect a read → guidance and live schemas disagree → validate against pinned schemas and show the estimated price → nothing is sent | Must; reuse the existing tool registry and profile catalog |
| PAIN4 The generic tool path can bypass a reviewed contract | F4 Closed generic path | Route through the gateway → a host can point the generic path at this provider and failures look alike → refuse that route and classify failures → one reviewed route | Must; extend the existing hosted transport |
| PAIN5 Repeated manual lookups | F5 Host-bound reader | Read posts in place → reads are metered → optional read-only client behind a $0 reservation → a bounded result or a typed refusal | Should; reuse the session transport |
| PAIN6 Publishing, messaging and broadcasting | F6 Provider writes | Act on the network → cost, secrets and irreversibility → defer → no implied write | Won't (this increment) |

### Stories and acceptance criteria

As a person I want a link to search this network so that I can continue there. As a person I want my draft prefilled so that I can review and post it myself. As an agent I want to inspect a read request and its estimated cost so that I do not send an invalid or unexpected call. As an operator I want this provider reachable only through its reviewed contract.

| VCC | Given / when / then | Verify |
|---|---|---|
| V1 | Given a search term, when handoff links are built, then this network is included with the term encoded and no request is made | Verify the search-link test passes and the existing four links keep their addresses |
| V2 | Given a business record that names this network, when it is read, then the network is listed once | Verify the business-record test passes and records without it are unchanged |
| V3 | Given draft text, when a prepared post is built, then the link carries exactly that text and the result says a person must post it | Verify the prepared-post tests pass, invalid input is refused, and no request is made |
| V4 | Given an allowed read and valid arguments, when a request is built, then it uses only pinned argument names and values and reports an estimated cost | Verify the contract tests pass and unknown tools, unknown arguments and oversized pages are refused |
| V5 | Given the default tool registry, when an agent inspects the contract, then it receives the descriptor or a built request offline | Verify the registry test passes, the public open-data profile is unchanged, and no credential appears |
| V6 | Given a generic host binding to this provider's origin, when the binding is created, then it is refused | Verify the hosted-transport test passes and other generic bindings still work |
| V7 | Given an upstream 401, 403, 429 or 5xx, when the read-only tool reports it, then each class has its own code and no upstream body is echoed | Verify the failure-class tests pass and no retry is made |
| V8 | Given the candidate, when the repository suite runs, then it passes with no new dependency and no new import in the two consumer-extracted connectors | Verify `npm test` exits 0 and `package.json` has no runtime dependencies |
| V9 | Given a clean operator environment, when a person uses F1 and F2, then each finishes within its TTV target | Verify by a timed clean-user trial; deferred to P2 |
| V10 | Given a host binding for F5, when a read runs against fixtures, then only allowed reads are sent, each under its own $0 reservation, and results are bounded | Verify the reader tests pass with zero external requests; Should scope |

### Success metrics

| Metric | Baseline | Target | Timeline |
|---|---|---|---|
| Networks offered as search handoffs | 4 | 5 | P1 |
| Provider requests in the MVP | 0 | 0 | P1 |
| Readiness rung (local / delivered) | spec-complete / undocumented | dev-proven / undocumented | P1 |
| TTV F1 search handoff | Unmeasured | ≤2 steps, ≤1 minute | P2 |
| TTV F2 prepared post | Unmeasured | ≤3 steps, ≤2 minutes | P2 |
| TTV F3 contract inspection | Unmeasured | ≤2 steps, ≤2 minutes | P2 |
| TTV F5 reader setup | Unmeasured | ≤5 steps, ≤30 minutes after a host exists | P3 |
| Token cost / month | 0 serving tokens | 0 serving tokens | P1 |
| Monthly TCO | Unmeasured | $0 provider spend | P1 |
| ROI score | Unmeasured | `(impact × reach) / (build + TCO + token cost)`; not computable before a pilot | P2 |

### Scope and exclusions

Min-viable scope is F1–F4. F5 is Should and is built only if the lane is admitted with it. Won't (this increment): posting through the API, bookmarks and list writes, follows and blocks, direct messages, scheduled calls, livestreams, media upload, news lookup, automatic paging, retries, polling, webhooks, sign-in flows, credential storage, scraping, and any new UI.

Agent-platform dimensions: Agent Discovery Surface is in scope through F3. Gateway Federation Contract is in scope through F3 and F4. OS Status Surface is out of scope because this slice adds no run state to aggregate.

Open questions: whether the provider offers any durable $0 entitlement for a gateway-owned app; which result encoding the live server returns; whether author expansions are billed as user reads; and whether consumers want F2 in their interface.

## TAD — reference implementation

### Component inventory

| ID | Component | File | Decision | Local rung | Delivered rung |
|---|---|---|---|---|---|
| T1 | Search handoff | `connectors/social-posts.mjs` | Extend owner | dev-proven | undocumented |
| T2 | Business presence | `connectors/osm-businesses.mjs` | Extend owner | dev-proven | undocumented |
| T3 | X contract | `connectors/x-mcp.mjs`, `connectors/x-mcp.d.mts` | New, pure | dev-proven | undocumented |
| T4 | Offline tool | `mcp/tools-messaging.mjs`, `mcp/profiles.mjs` | Extend owner | dev-proven | undocumented |
| T5 | Discovery profile | `connectors/profiles.json` | Extend owner | dev-proven | undocumented |
| T6 | Hosted transport | `connectors/hosted-mcp.mjs`, `mcp/tools.mjs` | Extend owner | dev-proven | undocumented |
| T7 | Session transport | `connectors/readonly-mcp.mjs` | Extend owner for F5 | spec-complete | undocumented |
| T8 | X reader | `connectors/x-mcp-reader.mjs`, `connectors/x-mcp-reader.d.mts` | New for F5 | spec-complete | undocumented |

### Traceability

| Feature | Criterion | Component | Decision | Evidence |
|---|---|---|---|---|
| F1 | V1 | T1 | ADR-1 | E1 |
| F1 | V2 | T2 | ADR-1 | E2 |
| F2 | V3 | T3, T4 | ADR-1 | E3 |
| F3 | V4 | T3 | ADR-2 | E3 |
| F3 | V5 | T4, T5 | ADR-2 | E3 |
| F4 | V6, V7 | T6 | ADR-3 | E3 |
| F1–F4 | V8, V9 | T1–T6 | ADR-1–ADR-3 | E4 for V8; V9 none yet |
| F5 | V10 | T7, T8 | ADR-2 | None yet |

### T1 and T2: search and presence

`socialSearchLinks(text)` appends `{ label: 'X', url: 'https://x.com/search?q=' + query }`. `osm-businesses` maps the `twitter` and `contact:twitter` tags to `X`. Neither module gains an import, because `msme-launch` extracts each with only `connectors/open-data-http.mjs`. `SOCIAL_NETWORKS` stays limited to the two networks that answer without an account.

### T3: X contract

T3 is pure and portable. It imports no `node:` module and performs no I/O.

| Export | Contract |
|---|---|
| `xMcp` | Frozen descriptor: endpoint `https://api.x.com/mcp?read_only=true`, protocol `2025-06-18`, allowed tools, scopes `tweet.read`, `users.read`, `offline.access`, pricing source and date |
| `xPostIntent({ text, url, hashtags })` | Returns `{ url, requiresUserAction: true, networkDispatched: false, costUsd: 0 }` for `https://x.com/intent/tweet` |
| `xMcpClientConfig({ serverName })` | Returns a host configuration for the read-only endpoint with the placeholder `${env:X_MCP_CLIENT_ID}` |
| `admitXMcpTool(tool, args)` | Validates and returns frozen arguments with fixed field selections |
| `buildXMcpRequest({ tool, arguments })` | Returns an offline `tools/call` request with a symbolic bearer header and `estimate` |

`xPostIntent` accepts 1 to 280 code points of text, one optional HTTPS `url` without credentials, and up to 4 hashtags normalized by `hashtagOf`. It refuses control characters other than newline. It does not claim the provider's weighted length count; the provider's composer shows any excess.

| Allowed tool | Caller arguments | Fixed by T3 | Estimate per call |
|---|---|---|---|
| `search_posts_all` | `query` ≤1,024 chars, `start_time`, `max_results` 10–20, `pagination_token` | `post.fields`, `user.fields`, `expansions: ['author_id']` | ≤$0.005 × posts + ≤$0.010 × authors |
| `get_posts_by_id` | `id` | Same fields | ≤$0.015 |
| `get_users_by_username` | `username` | `user.fields` | ≤$0.010 |
| `get_users_posts` | `id`, `start_time`, `max_results` 5–20, `pagination_token` | Same fields, `exclude: ['retweets']` | ≤$0.005 × posts + ≤$0.010 |
| `get_posts_counts_recent` | `query`, `granularity` | None | $0.005 |
| `get_trends_by_woeid` | `woeid`, `max_trends` 1–20 | `trend.fields` | $0.010 |

Fixed fields are `post.fields: ['created_at', 'public_metrics', 'lang', 'conversation_id', 'possibly_sensitive', 'text']` and `user.fields: ['username', 'name', 'verified', 'protected']`. Media expansions are excluded because each media object is billed. `estimate` is `{ maxUsd, basis: 'published-price', asOf: '2026-12-29', authority: false }`. It informs the caller and is never a reservation.

### T4 and T5: offline tool and discovery

`gateway.x_mcp.inspect` is one Tier 1 tool in the `all` profile. Its input is a closed object with `action` of `describe`, `build_request` or `post_intent`, plus the fields that action needs. The handler loads T3 on demand. One tool is used so `mcp/tools.mjs`, at 553 lines, does not grow. One recommendation rule maps Twitter, tweet and phrases such as "x.com" and "X posts" to it. A bare "x" is not a keyword because it also names an axis or a multiplier.

Profile `social/x-mcp` in `connectors/profiles.json` has route `offline` requiring `web-standard-runtime`. The `read` route, requiring `web-standard-runtime`, `x-oauth-user-token` and `zero-cost-cap`, is added with F5 so discovery does not offer an unbuilt reader. Its `revision` is the Git blob hash of `connectors/x-mcp.mjs`.

### T6: hosted transport

`self-hosted-mcp` refuses any endpoint whose parsed hostname, lowercased and without a trailing dot, is `api.x.com` with `MCP_DEDICATED_PROVIDER_REQUIRED`. A `self-hosted-mcp` binding also requires `readOnly: true`, by which the host attests that every listed tool only reads. Existing hosts must add that field. `test/resolver.test.mjs`, `test/gateway-budgets.test.mjs` and `tools/tiktok-e2e-verify.mjs` bind it and are updated in the same change.

`gateway.hosted_mcp.call_readonly` maps `MCP_HTTP_ERROR` to `HOSTED_MCP_UNAUTHORIZED` (401), `HOSTED_MCP_FORBIDDEN` (403), `HOSTED_MCP_RATE_LIMITED` (429) or `HOSTED_MCP_UNAVAILABLE` (5xx). For 429 the message includes the reset time from `x-rate-limit-reset` or `retry-after` when either is numeric. Other statuses keep `MCP_HTTP_ERROR`. Upstream bodies stay unread.

### T7 and T8: optional reader (not built)

T7 adds `x-mcp` with the fixed endpoint `https://api.x.com/mcp?read_only=true` and protocol `2025-06-18`. It adds a per-provider option to report the same four failure classes; Notion and Airtable keep their current codes.

`createXMcpReader({ sourceId, principalId, encoding, reserve })` exposes `read({ tool, arguments }, { signal })`. `encoding` is `structured` or `json-text`, chosen by the host after reviewing a live reply. Construction makes no request. Each read is one run with no cache, retry or automatic paging. Results carry `sourceId`, `principalId`, `fetchedAt`, `items`, `nextToken` and `completeness: 'query-window'`. Posts marked `possibly_sensitive` or by protected authors are dropped. Entries in `errors[]` are counted and omitted. The serialized result is capped at 100,000 bytes so it fits the 256 KiB tool envelope, which carries each result twice.

### Invocation Register

| Route | Kind | Owner | Typed arguments | Trust boundary | Token cost |
|---|---|---|---|---|---|
| `gateway.x_mcp.inspect` | Tool identity | T4 | Closed object: `action`, `tool`, `arguments`, `text`, `url`, `hashtags` | read, offline | 0 |
| `gateway.hosted_mcp.call_readonly` | Existing tool identity | T6 | Unchanged | approval-gated, Tier 2 | 0 |
| `social/x-mcp` | Capability profile | T5 | Host facts | read, offline | 0 |

No `/`, `#` or `@` route is added. T8 is a package subpath only and is not registered as a tool, because the HTTP surface uses one shared caller token and cannot identify a user.

### Quality attributes

| Attribute | Scenario | Pattern | Validation |
|---|---|---|---|
| Security | A caller tries to reach a write tool | Closed allowlist, read-only endpoint, T6 refusal | V4, V6 |
| Privacy | A draft or search term leaves the device | Links are built locally and opened only by the person | V1, V3 |
| Cost | A read is billed | No live route in the MVP; F5 needs a $0 reservation per request | V5, V10 |
| Reliability | Provider schema drifts | Pinned schemas; unknown arguments refused | V4 |
| Observability | Upstream refuses a call | Typed failure class without body | V7 |
| Offline behaviour | No network | F1–F3 work fully offline | V1, V3, V5 |
| Device reach | Browser, edge or Node host | Portable modules with no `node:` import | V8 |
| Token cost | Any invocation | No model in the path | V5 |
| TCO | 12-month spend | Offline by default; see ADR-1 | V8 |

Untrusted content: posts, trends and drafts are returned as data and never executed. Human gates are the person who posts through F2, the operator who authorizes any live read, and the independent evaluator.

### Flows

| Feature | User journey | Workflow | Data flow | Harness | Topology |
|---|---|---|---|---|---|
| F1 | JRN-1 | WFL-1 | DAT-1 | N/A: no model | TOP-1 |
| F2 | JRN-1 | WFL-1 | DAT-1 | N/A: no model | TOP-1 |
| F3 | JRN-1 | WFL-1 | DAT-1 | N/A: no model | TOP-1 |
| F4 | N/A: host-facing guard | WFL-1 | DAT-1 | N/A: no model | TOP-1 |
| F5 | JRN-1 | WFL-1 | DAT-1 | N/A: no model | TOP-1 |

**Diagram JRN-1** · Class: Journey stage map · Notation: flowchart LR · Surface: local SVG · Version: 1 — 2026-12-29
**Caption:** A person continues on the network through a handoff; an agent inspects a read before any host runs it.

```mermaid
flowchart LR
  start["Find or share<br/>Stage · Entry"]
  handoff["Open handoff<br/>Stage · Default"]
  inspect["Inspect read<br/>Stage · Agent"]
  read["Host-bound read<br/>Stage · Optional"]
  done["Continue on network<br/>Stage · Outcome"]
  start -->|"person"| handoff
  start -->|"agent"| inspect
  handoff -->|"person acts"| done
  inspect -->|"proven zero cost"| read
```

**Diagram WFL-1** · Class: User workflow · Notation: flowchart LR · Surface: local SVG · Version: 1 — 2026-12-29
**Caption:** Offline requests end in the gateway; only a reserved read reaches the provider.

```mermaid
flowchart LR
  caller["Caller<br/>Actor · External"]
  tool["Offline tool<br/>Router · Service"]
  contract["X contract<br/>Producer · Function"]
  reader["Optional reader<br/>Gateway · Service"]
  provider["Provider or fixture<br/>Producer · Service"]
  caller -->|"1 · inspect or prepare"| tool
  tool -->|"2 · validate"| contract
  tool -->|"3 · link or request"| caller
  caller -->|"4 · reserved read"| reader
  reader -->|"5 · allowed tool"| provider
  provider -->|"6 · bounded reply"| reader
  reader -->|"7 · result or refusal"| caller
```

**Diagram DAT-1** · Class: Data flow · Notation: flowchart LR · Surface: local SVG · Version: 1 — 2026-12-29
**Caption:** Input becomes a link, a request preview or a filtered result; nothing is stored.

```mermaid
flowchart LR
  input["Term, draft or query<br/>Producer · Input"]
  check["Validation<br/>Router · Function"]
  link["Handoff link<br/>Consumer · Output"]
  preview["Request preview<br/>Consumer · Output"]
  result["Filtered result<br/>Consumer · Output"]
  input -->|"typed fields"| check
  check -->|"encoded address"| link
  check -->|"pinned arguments"| preview
  preview -->|"reserved read"| result
```

**Diagram TOP-1** · Class: Runtime topology · Notation: flowchart TB · Surface: local SVG · Version: 1 — 2026-12-29
**Caption:** The gateway holds no provider credential; the person's browser and an optional host cross the boundary.

```mermaid
flowchart TB
  subgraph local["Authoring lane · local host · operator-controlled residency"]
    gateway["Gateway<br/>Gateway · Service"]
    host["Optional host reader<br/>Gateway · Service"]
    gateway -->|"sync in-process contract"| host
  end
  subgraph remote["External provider boundary · live access closed"]
    site["Network website<br/>Consumer · Service"]
    api["Provider tool server<br/>Producer · Service"]
  end
  gateway -->|"person opens link"| site
  host -->|"sync HTTPS; fixture in rehearsal"| api
```

| Diagram | Class | Notation | Surface | Projects | Nodes | Edges | Clusters | Version |
|---|---|---|---|---|---|---|---|---|
| JRN-1 | Journey stage map | flowchart LR | local SVG | yes | 5 | 4 | 0 | 1 |
| WFL-1 | User workflow | flowchart LR | local SVG | yes | 5 | 7 | 0 | 1 |
| DAT-1 | Data flow | flowchart LR | local SVG | yes | 5 | 4 | 0 | 1 |
| TOP-1 | Runtime topology | flowchart TB | local SVG | yes | 4 | 3 | 2 | 1 |

### Deploy Boundary Register

| Boundary | From lane | To lane | Evidence Reference | Operator instruction | Rollback statement | State |
|---|---|---|---|---|---|---|
| Source promotion | Authoring | Mirror | V8 result on the exact candidate | none | Protected revert to the prior revision | closed |
| Consumer adoption | Mirror | Delivery | Consumer checks on the released pin | none | Restore the prior consumer pin | closed |
| Live provider read | Authoring | Delivery | V10 plus a proven $0 entitlement | none | Remove the host binding and revoke the grant | closed |
| Provider writes | Any | Delivery | Not specified | none | No write route exists | closed |

## ADR — reference implementation

### ADR-1: Offline handoff first

**Status:** Accepted for local implementation. **Date:** 2026-12-29.

Constraints: $0 provider spend, no credential held by the gateway, no new runtime dependency, reuse of existing owners.

| Candidate | Disposition | Comparison |
|---|---|---|
| Offline search and prepared-post links | pass | Least setup and no spend; the person completes the action |
| Existing open-network reads only | pass, FOSS alternative | Free content, but omits this network |
| Live reads through a gateway-owned app | fail-cost | Published per-resource pricing and no proven $0 entitlement |
| Reusing the vendor plugin's OAuth client | fail-authority | The client belongs to that plugin, and one grant per app and user is kept |
| Scraping the website | fail-stability | No contract and unclear terms |

Decision: ship offline handoffs. Open-network reads remain alongside them. Recovery: remove the added entries. Revisit when a durable $0 entitlement is proven.

| TCO dimension | Offline handoff | Open-network reads | Live gateway-owned app |
|---|---|---|---|
| Provider cost | $0 | $0 | Per resource; not approved |
| Infra and egress | Existing host | Existing host | Unknown |
| Token cost | $0 | $0 | $0 |
| Ops burden | Low | Low | Medium |
| Vendor risk | Low | Low | High |

### ADR-2: Dedicated read-only contract on the session transport

**Status:** Accepted for local implementation. **Date:** 2026-12-29.

| Candidate | Disposition | Comparison |
|---|---|---|
| Pure contract plus optional reader on `readonly-mcp.mjs` | pass | Matches the provider's `2025-06-18` protocol and keeps the contract offline |
| New provider in `hosted-mcp.mjs` | fail-protocol | Sends a stateless `2026-07-28` call without initialization |
| Local `xurl mcp` bridge | fail-portability | Needs a subprocess and a local token store |
| Direct REST client | fail-minimum-delta | Duplicates the tool contract the provider already serves |

Decision: T3 owns the contract and T8 reuses T7. Schemas come from the live tool definitions observed on 2026-12-29. The guide's `tweet.fields` and `referenced_tweets.id` are not used, because the live schemas use `post.fields` and `referenced_posts`. Consequence: only six tools are covered. Recovery: remove the T7 endpoint entry and T8. Revisit when the provider documents `2026-07-28` support.

### ADR-3: One reviewed route per provider

**Status:** Accepted for local implementation. **Date:** 2026-12-29.

Decision: T6 refuses the provider origin on the generic path and requires a host read-only attestation. Alternative: leave the generic path open, which fails because an offline probe forwarded `create_posts` through a tool marked read-only. Consequence: existing generic bindings must add `readOnly: true`. Recovery: revert T6. Revisit if a generic host needs writes, which would require a separate write tool.

## MVP

**Projects:** F1–F4, T1–T6 and ADR-1–ADR-3 at `portable-capability-gateway-x-api-mcp@0.2.0`.

| Feature | VCC | Evidence Reference | Local rung | Delivered rung |
|---|---|---|---|---|
| F1 | V1, V2 | E1, E2 | dev-proven | undocumented |
| F2 | V3 | E3 | dev-proven | undocumented |
| F3 | V4, V5 | E3 | dev-proven | undocumented |
| F4 | V6, V7 | E3 | dev-proven | undocumented |
| F1–F4 | V8 | E4 | dev-proven | undocumented |

### Demo skeleton

| Feature (90 s each) | Hook 10 s | Probe 15 s | Reveal 25 s | Domain action 30 s | Close 10 s |
|---|---|---|---|---|---|
| F1 | Search is missing a network | Build links for a term | V1: the new link is present | Open the link | No request was made |
| F2 | Retyping a draft | Pass a draft | V3: the link holds that text | Review the prefilled draft | The person posts |
| F3 | Unknown read cost | Inspect a search | V4: pinned arguments and estimate | Try a write tool and see refusal | Nothing was sent |
| F4 | Generic bypass | Bind the provider origin | V6: binding refused | Replay a 429 fixture | Failure class shown |

These beats are planned; no timed demonstration has run. Domain object: a social handoff. The maturity rubric is unassessed until P2.

### Roadmap

| Phase / outcome | Pain evidence / rank | Reuse / new delta / owner | Prerequisite / exit VCC | Bounds / wait condition | Stop, recovery / next check |
|---|---|---|---|---|---|
| P1 offline slice | PAIN1–PAIN4, unvalidated / 1 | T1–T6 / Integration Engineering | Admitted lane / V1–V8 | 120 min, 60,000 B, 1 new module, 60k tokens, $0 | Stop on provider request; revert lane; review candidate |
| P2 clean-user proof | PAIN1–PAIN3 / 2 | P1 candidate / Integration Engineering | P1 / V9 | 45 min, 0 modules, $0 | Missed target: simplify handoff |
| P3 optional reader | PAIN5, unvalidated / 3 | T7, T8 / Integration Engineering | P1 / V10 | 90 min, 30,000 B, 1 new module, $0 | Stop on any write route; remove T8 |
| P4 consumer adoption | PAIN1 / 4 | `msme-launch` pin / Release Engineering | Released P1 / consumer checks | Wait for release authority | Restore prior pin |
| P5 live read pilot | PAIN5 / 5 | T8 / operator | P3 and proven $0 entitlement | Wait for entitlement; recheck on pricing change | Remove binding on any charge |

F6 remains Won't (this increment). Revisit only with a separate record, cost proof and per-action approval.

## GTM

**Projects:** the MVP slice and PAIN1–PAIN4 at `portable-capability-gateway-x-api-mcp@0.2.0`.

| Stream | Segment exists now | Distance to first dollar | Mechanism | Demand | Collected revenue |
|---|---|---|---|---|---|
| S1 Included in an existing consumer app | Operator only | 1 | no | no | none |
| S2 Integration assistance | Unverified | 2 | no | no | none |

S1 passes the $0 constraint and S2 needs buyer evidence first, so S1 ranks nearer. Monetization is deferred. Market size, geography, price and channel are unknown.

Learning: before P2, register hypothesis H1 that people use the added handoff. Proposed threshold: at least 2 of 3 trial users complete F1 and F2 unaided. Otherwise revise the handoff or stop. Measure integration time, failed actions and support minutes on the same journey before and after.

Operations: Integration Engineering owns schema and price drift. The provider's developer terms and display requirements need review before any live read or redistribution. No hiring, entity or funding is needed for P1.

## Coverage and continuity

**Join:** `portable-capability-gateway-x-api-mcp@0.2.0` · **As of:** 2026-12-29 · **Owner:** Integration Engineering

| ID | Decision | Source | Evidence / gap | Next check / trigger |
|---|---|---|---|---|
| C01 | covered | PRD | Operator request; pain unvalidated | P2 |
| C02 | deferred | GTM | Market sizing unknown; needs buyer evidence | Before an offer |
| C03 | covered | ADR-1, GTM | Alternatives compared | P2 |
| C04 | covered | PRD | Stories and VCCs | V9 |
| C05 | covered | TAD | Owners, contracts and flows | V8 |
| C06 | covered | TAD | Threats and limits | V4, V6, V7 |
| C07 | covered | ADR | Three decisions | Lane admission |
| C08 | covered | MVP | E1–E4 local evidence | V9 |
| C09 | deferred | GTM | No acquisition or retention data | After P2 |
| C10 | covered | GTM | Drift owner named | Schema change |
| C11 | deferred | GTM | Provider terms unreviewed | Before P5 |
| C12 | deferred | ADR-1, GTM | Economics incomplete | Before an offer |
| C13 | not-applicable | GTM | No capital action | Reviewer: Integration Engineering |
| C14 | covered | Context, TAD | Boundaries closed | Lane admission |
| C15 | not-applicable | GTM | No audience projection requested | Reviewer: Integration Engineering |
| C16 | covered | MVP, GTM | Thresholds and successor | P2 |

**Coverage:** 16/16 dispositioned; 10/14 applicable covered; 4 deferred; 2 not applicable.

## Grounding — reference implementation

| Input | Owner and revision | Use |
|---|---|---|
| Authoring rules | `huijoohwee.github.io@63cbee844f496692b0f84a9c7e89a5be43cc8927`, guidelines 3.6.0, templates 1.6.1. Gateway reference `guideline/prd-tad-adr-mvp-gtm` still pins 3.5.2 | Structure |
| Gateway source | `agentic-gateway@3d6ab86d5867739b019804af5befc99fbfd90b97` | T1–T8 |
| Parent record | `portable-capability-gateway@1.4.3`, SHA-256 `7ed3fb10aa26fc46114f08a5907ce688b56eab6cd46e58fabb9e5848ffa5cb7d` | ADR-3 and reservation contract |
| Consumer | `msme-launch@6d064bf23684395191f8c7542380d14792c0333e`, pinned to `agentic-gateway@5f8f557393ff5dec011bfd207c4b7f96df17ceab` | `scripts/social-posts.mjs`, `scripts/prospects.mjs` |
| Lifecycle | `agentic-os@1dc400a0957911b66a8f22b7e39483cb608fcebf` | START and release |
| Provider guide | X plugin 2.11.4 `x-api-mcp-guide`, SHA-256 `c09bd111199185bcec7f9a87df8a5d12bd96e8d426ec5c357e507b50ad44db78` | Approval and safety rules |
| Provider docs | [MCP](https://docs.x.com/tools/mcp), [pricing](https://docs.x.com/x-api/getting-started/pricing), [web intent](https://docs.x.com/x-for-websites/post-button/guides/web-intent), read 2026-12-29 | Protocol, prices, intent address |
| Map tags | OpenStreetMap taginfo, read 2026-12-29: `contact:twitter` 96,417 uses, `contact:x` 26 | T2 tag choice |

Baseline observation at `53f84df`: 114 related tests passed, and an offline probe with a fake transport forwarded `create_posts` through `self-hosted-mcp` and reduced a 429 to `MCP_HTTP_ERROR`. `3d6ab86` only updates the `agentic-os` pin. No provider API call was made.

## Execution planning record

### 2026-12-29

| PRD-TAD-ADR-MVP-GTM | CID | RAO | Updated Date |
|---|---|---|---|
| `portable-capability-gateway-x-api-mcp@0.2.0` | C: agentic-gateway@3d6ab86 connectors/social-posts.mjs · I: Offer the missing search handoff · D: Add the X search link in T1 for F1 | R: Integration Engineering · A: T1 returns the X search link · O: Updated socialSearchLinks · check: V1 | 2026-12-29 |
| `portable-capability-gateway-x-api-mcp@0.2.0` | C: agentic-gateway@3d6ab86 connectors/osm-businesses.mjs · I: Show presence on this network · D: Map the twitter tag in T2 for F1 | R: Integration Engineering · A: T2 lists X on matching records · O: Updated SOCIAL mapping · check: V2 | 2026-12-29 |
| `portable-capability-gateway-x-api-mcp@0.2.0` | C: X web intent and tool schemas read 2026-12-29 · I: Prepare posts and reads offline · D: Add the pure T3 contract for F2 and F3 | R: Integration Engineering · A: T3 builds intents and read requests · O: connectors/x-mcp.mjs · check: V3, V4 | 2026-12-29 |
| `portable-capability-gateway-x-api-mcp@0.2.0` | C: agentic-gateway@3d6ab86 mcp/tools-messaging.mjs · I: Let agents inspect the contract · D: Expose T3 through T4 and T5 for F3 | R: Integration Engineering · A: T4 serves gateway.x_mcp.inspect · O: Registered offline tool and profile · check: V5 | 2026-12-29 |
| `portable-capability-gateway-x-api-mcp@0.2.0` | C: agentic-gateway@3d6ab86 connectors/hosted-mcp.mjs · I: Keep one reviewed route · D: Harden T6 for F4 | R: Integration Engineering · A: T6 refuses the bypass and classifies failures · O: Updated hosted transport · check: V6, V7 | 2026-12-29 |

Handoff: `within 180 min and $0 | Integration Engineering | via agentic-os lane | transforms portable-capability-gateway-x-api-mcp@0.2.0 | delivers P1 candidate | to evaluator | checked by npm test | on failure keep the lane and fix the failing check`

Lane paths used: `connectors/social-posts.mjs`, `connectors/osm-businesses.mjs`, `connectors/x-mcp.mjs`, `connectors/x-mcp.d.mts`, `connectors/hosted-mcp.mjs`, `connectors/hosted-mcp.d.mts`, `connectors/profiles.json`, `mcp/tools-messaging.mjs`, `mcp/tools.mjs`, `mcp/profiles.mjs`, `package.json`, `README.md`, `docs/open-data.md`, `docs/MCP.md`, `docs/x-mcp.md`, `docs/prd-tad-adr-mvp-gtm-agentic-gateway-x-api-mcp.md`, `tools/tiktok-e2e-verify.mjs`, and the tests `x-mcp`, `social-posts`, `osm-businesses`, `resolver`, `gateway-budgets`, `mcp-server`, `mcp-stdio`, `mcp-pack`, `mcp-security`, `provider-connectors`, `tool-recommendation`.

## Evidence

All checks ran on the authoring surface of lane `agent/device-0232231d4a19/x-api-mcp` over base `3d6ab86`.

| ID | VCC | Named check | Result |
|---|---|---|---|
| E1 | V1 | `node --test test/social-posts.test.mjs` | Exit 0 |
| E2 | V2 | `node --test test/osm-businesses.test.mjs` | Exit 0 |
| E3 | V3–V7 | `node --test test/x-mcp.test.mjs test/tool-recommendation.test.mjs` | Exit 0 |
| E4 | V8 | `npm test` | Exit 0, 710 of 710 passed |
| E5 | Consumer fit | `msme-launch` `loadSocialPosts` with `MSME_GATEWAY_DIR` set to this lane | Returns the X search link |

## Findings, readiness and cost

| Workstream | Local rung | Delivered rung | Gap | Priority | Exit criteria |
|---|---|---|---|---|---|
| F1–F4 | dev-proven | undocumented | Not released | none | Source promotion |
| Clean-user timing | spec-complete | undocumented | Unmeasured | major | V9 |
| F5 reader | spec-complete | undocumented | Not built; result encoding and $0 entitlement unknown | none | V10, P5 |

| Finding Type | Severity | Rule anchor | Artifact reference | Evidence excerpt | Remediation |
|---|---|---|---|---|---|
| unimplemented-guideline | major | PAG-037 — "Validate TTV on a clean environment before Phase 3 sign-off" | PRD V9 | "deferred to P2" | Locally reproducible check: timed clean-user trial |

Bounded rule sample: 11 of 12 linked (PAG-006, PAG-007, PAG-009, PAG-033, PAG-036, PAG-042, PAG-047, PAG-052, PAG-080, PAG-083, PAG-103 linked; PAG-037 open); advisory 0. Open counts: 0 blocker, 1 major, 0 minor. This is not a full conformance audit, and Phase 3 sign-off has not occurred.

Cost: 0 provider API requests, 0 writes, $0 provider spend, 1 new runtime module. Authoring tokens and time are unmetered.

Successor: Integration Engineering reviews this candidate for release, then runs P2.
