---
title: "Hosted public-data gateway readiness — reference implementation: agentic-gateway Cloudflare"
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
updated_date: "2026-12-30"
lang: "en-US"
frontmatter_contract: "required"
owner: "Integration Engineering"
continuity_id: "portable-capability-gateway-cloudflare"
parent: "portable-capability-gateway"
parent_version: "1.4.3"
local_rung: "dev-proven"
delivered_rung: "undocumented"
lifecycle_status: "proposed"
demand_status: "unvalidated"
runtime_readiness_policy: "fail-closed"
lane: "authoring"
universal_scope: false
worktree_id: "device-0232231d4a19--cloudflare"
agent_id: "integration-engineer"
load_policy: "on-demand"
guideline_revision: "3.6.0"
source_docs:
  - "gateway://references/entry/guideline%2Fprd-tad-adr-mvp-gtm"
  - "agentic-gateway@f4163d71b1df7115672ca4df917cb32f82190501:docs/prd-tad-adr-mvp-gtm-agentic-gateway.md"
  - "agentic-gateway@f4163d71b1df7115672ca4df917cb32f82190501:docs/open-data.md"
  - "agentic-os@bb71395e0b12a5aca2cfebff42bb84e5504bac76:guides/TECH-STACK.md"
agenticOsCanvasRenderMode: "2d"
agenticOsCanvas2dRenderer: "local-svg"
surfaces:
  - "local SVG"
  - "source-text fallback"
---

# Hosted public-data gateway readiness — reference implementation: agentic-gateway Cloudflare

## Context and authority

**Join:** `portable-capability-gateway-cloudflare@0.2.0`. All five roles consume this revision. This is a companion to `portable-capability-gateway@1.4.3`, which is at 598 of 600 lines. It inherits that record's ADR-3, discovery-first federation, ADR-4, one gated channel owner, and its closed deployment and value-movement boundaries.

**0:** An operator asked whether the capability gateway and its related repositories are ready for production on the edge hosting platform. An audit on 2026-12-30 found the hosted gateway deployed and answering health and discovery checks, while every tool that reads live public data failed. The data client asks for a redirect mode that the configured runtime rejects. One statistics source refuses requests that carry no client identifier, and one map source now requires a token for search. Neither the integration checks nor the post-deployment checks exercise a data tool on the hosting runtime. The hosted gateway reports no source revision, has no tracing, and uses more processor time on cold requests than the free allowance. Related repositories have separate hosting defects. Demand, frequency and willingness to pay are unvalidated.

**1:** An agent connected to the hosted gateway receives live public data from every tool the gateway offers, and the operator can tell which revision is serving and that a data tool worked after deployment. Acceptance for the build is V1–V10 passing in one authoring lane. Observation window: that lane, then seven days after a separately authorized deployment. Source release, deployment, consumer adoption and fixes in related repositories each need separate evidence.

**Ranked next outcome:** Build F1–F4. Riskiest uncertainty: whether the hosted gateway stays inside the free processor allowance under real traffic. Cheapest sufficient method: repair the data path and prove it on the hosting runtime first, then measure after deployment before rebuilding asset serving. Threshold: V1–V10 pass with zero external requests in the checks. Stop on any paid plan, new secret, external request from a check, or two alignment cycles without fewer blockers; at most three cycles.

**Authority:** The operator asked for implementation. This record authorizes no commit, push, credential, account change, live call or deployment.

**Bounds for the build lane:** ETA 150 active minutes, ceiling 210; no new runtime module; at most 60,000 bytes of runtime, type, workflow and test change, excluding the lockfile; every file under 600 lines and every chunk under 500,000 bytes; no new runtime dependency; $0 provider spend; advisory 70,000 authoring tokens. Always-load delta is zero.

Shared-skill disposition: no-change — the gateway's own skill reference is corrected in place, and no shared portable skill changes.

## PRD

### Users and pain

The user is an agent, or a person using one, that asks for public data about a place, a business or the economy. The operator runs the hosted gateway. The buyer is a hypothesis: a small business or researcher who wants public data inside an assistant. The beneficiary is that person.

Current workaround: run the gateway locally, or query each public portal by hand. Problem evidence is the operator's audit request of 2026-12-30 and the failures reproduced on the live gateway and listed under Grounding. Pain is `unvalidated`.

### Pain-to-feature mapping

| Pain | Feature | Hook → break → fix → close | Priority / reuse split |
|---|---|---|---|
| PAIN1 Live data tools fail only on the hosted gateway | F1 Working hosted data reads | Ask for today's weather → the read fails before it leaves → refuse redirects in a way every runtime supports and identify the client → the data arrives | Must; extend the existing data client |
| PAIN2 A tool is offered that cannot work | F2 Honest map tool availability | Search an address → the source now needs a token → require the token and hide the tool without it → every offered tool can answer | Must; extend the existing catalog and tool |
| PAIN3 Checks pass while data reads are broken | F3 Runtime-proven release | Deploy a release → checks only confirm discovery → run the built gateway on its runtime and call a data tool after deployment → a passing release serves data | Must; extend existing checks |
| PAIN4 The operator cannot see what is live or trace failures | F4 Identified and observable release | Investigate a failure → no revision, no traces and extra public addresses → tag each release, trace a sample and close preview addresses → each release is identifiable | Must; extend existing configuration |
| PAIN5 Cold requests exceed the free processor allowance | F5 Direct static serving | Open the reference page → the gateway rebuilds the site on a cold start → serve prebuilt files directly → pages load without gateway work | Should; extend the existing build |
| PAIN6 One caller can consume the shared daily allowance | F6 Platform rate limit | Many requests arrive → limits reset with each instance → add a platform-level limit → bursts are slowed across instances | Should; extend the existing limiter |
| PAIN7 Related repositories have hosting defects | F7 Fleet hosting repairs | Inspect the account → other owners expose or break services → hand each finding to its owner → each owner repairs its own surface | Won't (this increment) |
| PAIN8 Durable messaging and event streams on the edge | F8 Durable edge state | Store message turns or events → needs durable state or a paid stream → defer → no implied capability | Won't (this increment) |

### Stories and acceptance criteria

As an agent I want each offered data tool to return data. As an operator I want checks to fail when the hosted runtime cannot run the gateway. As an operator I want to know which revision is live and to trace failed requests. As an operator I want the gateway to stay inside the free allowance.

| VCC | Given / when / then | Verify |
|---|---|---|
| V1 | Given a data read, when the source answers with a redirect, then the read fails without following it, on both the local and hosting runtimes | Verify the data-client tests pass and the runtime test refuses a redirect |
| V2 | Given a public-data tool call, when the request is sent, then it carries a fixed client identifier and a caller-supplied one is kept | Verify the data-client and tool tests pass |
| V3 | Given the map tool, when no token is configured on the hosted gateway, then the tool is not offered; with a token, search sends it | Verify the tool and public-server tests pass |
| V4 | Given the payment-verification connector, when its source redirects, then it fails without following the redirect | Verify the payment-verification tests pass; deferred to P1b |
| V5 | Given the built gateway, when it runs on the hosting runtime against fixtures, then health, readiness, discovery, resources, prompts and every offered data tool succeed | Verify the runtime test exits 0 with zero external requests |
| V6 | Given a candidate, when the integration gate runs, then it builds the gateway and runs the runtime test | Verify the gate workflow invokes the runtime test; the hosted gate run follows at promotion |
| V7 | Given a deployment, when post-deployment checks run, then the live revision equals the deployed revision and one data tool succeeds | Verify the deployment tests pass for success, mismatch, runtime failure and source outage |
| V8 | Given an existing gateway, when a rollback target is chosen, then only the currently live version is accepted | Verify the rollback tests pass |
| V9 | Given the hosting configuration, when it is built, then tracing is sampled, preview addresses are off, and no secret is bound | Verify the configuration assertions and a dry-run deployment |
| V10 | Given the candidate, when the repository suite runs after a hosting build, then it passes with no new runtime dependency | Verify `npm test` exits 0 and `package.json` has no runtime dependencies |
| V11 | Given prebuilt static files, when a page or file is requested, then it is served without the gateway and with the same security headers | Verify the runtime test; Should scope |
| V12 | Given a burst from one caller, when it exceeds the platform limit, then the caller is refused with a retry hint | Verify the runtime test; Should scope |
| V13 | Given a separately authorized deployment, when seven days of traffic are observed, then 95% of requests stay within the free processor allowance and no data tool fails for a runtime reason | Verify from hosting metrics; deferred to P3 |
| V14 | Given a clean environment, when a person connects an agent and reads one data tool, then it finishes within its TTV target | Verify by a timed clean-user trial; deferred to P3 |

### Success metrics

| Metric | Baseline | Target | Timeline |
|---|---|---|---|
| Offered live data tools that work on the hosted gateway | 0 of 5 | 4 of 4 | P3 |
| Reproduced defects in the hosted data path | 3 | 0 | P1 |
| External requests in automated checks | 0 | 0 | P1 |
| Readiness rung (local / delivered) | spec-complete / undocumented | dev-proven / undocumented | P1 |
| Processor time at the 75th percentile | 19.6 ms | ≤10 ms at the 95th percentile | P3 |
| TTV F1 connect an agent and read data | Unmeasured | ≤3 steps, ≤3 minutes | P3 |
| TTV F3 runtime check | Unmeasured | ≤1 command, ≤2 minutes | P1 |
| TTV F4 identify the live revision | Not possible | ≤1 step, ≤1 minute | P3 |
| Token cost / month | 0 serving tokens | 0 serving tokens | P1 |
| Monthly TCO | $0 hosting | $0 hosting | P1 |
| ROI score | Unmeasured | `(impact × reach) / (build + TCO + token cost)`; not computable before a pilot | P3 |

### Scope and exclusions

Min-viable scope is F1–F4. F5 and F6 are Should and follow in P2. Won't (this increment): repairing related repositories, a custom domain, caller accounts or delegated authorization, credentialed tools on the public gateway, durable message storage on the edge, event streams, a hosted agent framework, new data sources, and any change to the reference page's appearance.

Agent-platform dimensions: Agent Discovery Surface is in scope through F1 and F2. Gateway Federation Contract is in scope through F3. OS Status Surface is out of scope because this slice adds no run state to aggregate.

Dependencies: the existing tool registry, data client, hosting adapter and deployment workflow. Deployment depends on a fresh billing receipt from the operator. Open questions: whether the hosted gateway should move to the operator's own domain; whether the map source accepts the documented token form in production, which was not tested with a valid token; and whether static serving alone brings processor time inside the allowance.

## TAD — reference implementation

### Component inventory

| ID | Component | File | Decision | Local rung | Delivered rung |
|---|---|---|---|---|---|
| T1 | Open-data client | `connectors/open-data-http.mjs`, `connectors/open-data-http.d.mts` | Extend owner | dev-proven | undocumented |
| T2 | Open-data tools | `mcp/tools-open-data.mjs`, `mcp/parameter-descriptions.mjs` | Extend owner | dev-proven | undocumented |
| T3 | Payment-verification connector | `connectors/x402-facilitator.mjs`, `connectors/profiles.json` | Extend owner in P1b | spec-complete | undocumented |
| T4 | Worker configuration and adapter | `cloudflare.config.ts`, `tools/gateway-worker.mjs` | Extend owner | dev-proven | undocumented |
| T5 | Runtime test | `test/cloudflare-runtime.mjs`, `.github/workflows/integration.yml` | New test beside the existing build | dev-proven | undocumented |
| T6 | Deployment checks | `tools/cloudflare-deployment.mjs`, `.github/workflows/deploy-cloudflare-worker.yml` | Extend owner | dev-proven | undocumented |
| T7 | Static asset build | `tools/build-cloudflare-assets.mjs`, `tools/gateway-http.mjs` | Extend owner in P2 | spec-complete | undocumented |

### Traceability

| Feature | Criterion | Component | Decision | Evidence |
|---|---|---|---|---|
| F1 | V1, V2, V4 | T1, T2, T3 | ADR-1 | E1, E2, E3 for V1, V2; V4 none yet |
| F2 | V3 | T2 | ADR-2 | E2 |
| F3 | V5, V6 | T5 | ADR-3 | E3, E4 |
| F3, F4 | V7, V8 | T4, T6 | ADR-3, ADR-4 | E3, E4 |
| F4 | V9 | T4 | ADR-4 | E2, E3, E5 |
| F1–F4 | V10 | T1–T6 | ADR-1–ADR-4 | E6 |
| F5, F6 | V11, V12 | T4, T7 | ADR-5 | None yet |
| F1–F6 | V13, V14 | T1–T7 | ADR-1–ADR-5 | None yet |

### T1: open-data client

`getJson` sends `redirect: 'manual'`. A response with status 300–399, or `type: 'opaqueredirect'` in a browser, is cancelled and fails with `OPEN_DATA_REDIRECT_REFUSED`. It is not retried. `createOpenDataHttpClient` accepts an optional `userAgent`. When set, requests carry `User-Agent` unless the call's own headers already name one in any letter case. The default stays unset, so browser users of the connector do not add a preflight header. The spacing gate replaces its shared promise chain with a reserved start time: each call takes the next slot and sleeps on its own timer. No request then waits on a timer owned by another request.

### T2: open-data tools

`buildOpenDataTier2Specs` creates its client with `userAgent: 'agentic-gateway/0.1.0 (+https://github.com/huijoohwee/agentic-gateway)'`. It also applies data.gov.sg's published request limits, so a burst waits its turn or fails with `OPEN_DATA_RATE_LIMITED`. `gateway.open_data.onemap_query` has `requiredEnv: 'ONEMAP_API_TOKEN'` and sends the raw token as `Authorization` for every operation. `gateway.open_data.catalog` reports OneMap as `free-api-key`, and `gateway.open_data.build_request` marks every OneMap request as needing `ONEMAP_API_TOKEN`. The public Worker then offers 14 tools. OneMap tokens last three days, and renewal stays with the host. `connectors/open-data-catalog.mjs`, the `open-data/public-catalog` profile and the `gateway://open-data/sources` resource still describe search as keyless until P1b.

### T3: payment-verification connector (P1b)

`dispatch` in `createX402VerifierGateway` sends `redirect: 'manual'` and fails a 300–399 or opaque redirect with `X402_REDIRECT_REFUSED` before reading the body. `agentic-commerce-os` bundles this connector into Workers on compatibility date 2026-08-26, so the fix belongs in the connector. The `commerce/a2a-x402` profile pins its revision, so both files change together in P1b.

### T4: Worker configuration and adapter

| Setting | Value |
|---|---|
| `compatibilityDate`, `compatibilityFlags` | `2026-12-22`, `['nodejs_compat']`; `fetch_redirect_error` is on by default from that date |
| `workersDev`, `previewUrls` | `true`, `false` |
| `observability` | `enabled: true`, `redactQueryString: true`, `traces: { enabled: true, headSamplingRate: 0.1 }` |
| `env.CF_VERSION_METADATA` | `bindings.versionMetadata()` |

`tools/gateway-worker.mjs` passes `revision` to `createGatewayHandler` from `env.CF_VERSION_METADATA?.tag` when that tag is a 40-character lowercase hex SHA, and `null` otherwise. `/healthz` therefore reports the deployed commit.

### T5: runtime test

`node --test test/cloudflare-runtime.mjs` builds with `tools/build-cloudflare-assets.mjs build`, then loads `.cloudflare/output/v1/workers/default` into Miniflare with the built `worker.config.json`. `dev.outboundService` answers every outbound request from fixtures and records it.

| Case | Assertion |
|---|---|
| Surface | `/healthz`, `/readyz`, `/`, `/sw.js` return 200; `/__gateway-runtime/package.json` returns 404 |
| Discovery | `server/discover`, `tools/list`, `resources/read` for each resource and `prompts/get` for each prompt succeed |
| Data tools | `portal_query`, `corporate_lookup`, `realtime_environment` and `singstat_query` succeed against fixtures and send the client identifier |
| Redirect | A 302 fixture yields `OPEN_DATA_REDIRECT_REFUSED` and one outbound request |
| Exposure and release | No OneMap, LTA or WhatsApp tool is listed; `verifyGatewayDeployment` passes against the built Worker |

The installed `cf` 1.1.0 and `@cloudflare/vite-plugin` 2.0.3 stay, and the test loads the `miniflare` that the plugin brings. `.github/workflows/integration.yml` runs the test after `npm test`. The test removes the `.cloudflare` output it created.

### T6: deployment checks

The deploy step runs `cf deploy --prebuilt --no-provision --worker agentic-gateway --tag "$GITHUB_SHA" --message "agentic-gateway $GITHUB_SHA"`.

`verifyGatewayDeployment` takes `revision` and checks, in order:

1. `/healthz` returns 200 and its `revision` equals `revision`. A different revision is retried as temporary until the deadline.
2. `/readyz` returns 200 and `server/discover` succeeds.
3. `tools/call` on `gateway.open_data.realtime_environment` with `feed: 'two-hr-forecast'` and `limit: 1` succeeds. If it fails, `gateway.open_data.singstat_query` with `table: 'business_formations'` and `limit: 1` is tried.
4. If both fail with `OPEN_DATA_HTTP_STATUS` for 429 or 5xx, the check logs `upstream_unavailable` and passes. Any other failure fails the deployment and triggers the existing rollback. Each data call may take 35 seconds.

`MAX_VERIFICATION_REQUESTS` stays 24. `resolveRollbackVersion` also takes `deployments` from `/accounts/{account}/workers/scripts/agentic-gateway/deployments` and requires that the newest deployment serves only the requested version at 100%.

### T7: static asset build (P2)

`tools/build-cloudflare-assets.mjs` renders `/`, `/manifest.webmanifest`, `/sw.js`, the icons and the reference and preset indexes at build time through the existing `createGatewayHandler`, and writes them into the asset directory. It generates `_headers` from `buildSecurityHeaders`, so the policy has one source.

`assets.runWorkerFirst` becomes `['/mcp', '/healthz', '/readyz', '/profiles', '/presets', '/presets/*', '/__gateway-runtime/*']`. Unmatched paths still reach the Worker. The Worker stops loading static files at startup. `tools/gateway-http.mjs` is at 560 lines, so the rendering export moves to a new `tools/gateway-static.mjs`.

For F6, `env.MCP_RATE_LIMIT` is `bindings.rateLimit({ namespace: '42001', simple: { limit: 120, period: 60 } })`, keyed by the canonical client address. The shared hosted-assistant range keeps its own in-memory bucket.

### Ecosystem contract

| Participant / job | Value exchange / payer | Native owner | Interface / authority | Evidence / gap | Cost, privacy and exit |
|---|---|---|---|---|---|
| Agent or person | Public data / none | T1–T4 | Anonymous read-only `/mcp` | Live tools failing | Disconnect the client |
| Commerce owner | x402 verification / none | `agentic-commerce-os` `src/domain/x402-qualification-and-gateway.ts` | `connectors/x402-facilitator` | Pinned at `d6ddb5c` | Restore prior pin |
| Pages publisher | Static reference page / none | `agentic-graph` `scripts/production-gateway.mjs` | `tools/build-pages.mjs` output | Live page at `dc6a6a9` | Unchanged |
| Launch board | Open-data and messaging modules / none | `msme-launch` `owners.json` | Pinned source | Pinned at `f0fa71b` | Restore prior pin |
| Local store | Durable message turns / none | `agentic-database` `src/message-store.mjs` | `MessageTurnStore` | Local SQLite only | Unchanged |
| Hosting provider | Compute and assets / none on Free | Cloudflare | Worker, Static Assets | Deployed `30bceb7` | Delete the Worker |
| Data publishers | Public data / none | data.gov.sg, SingStat, OneMap, LTA | HTTPS JSON | Observed 2026-12-30 | Remove the source |

Dependency order: T1, then T2, then T4, then T5 and T6. T3 follows in P1b and T7 in P2. No cycle is introduced.

### Invocation Register

| Route | Kind | Owner | Typed arguments | Trust boundary | Token cost |
|---|---|---|---|---|---|
| `gateway.open_data.portal_query`, `corporate_lookup`, `realtime_environment`, `singstat_query` | Existing tool identities | T2 | Unchanged | read, public data | 0 |
| `gateway.open_data.onemap_query` | Existing tool identity | T2 | Unchanged | read, host token required | 0 |
| `/healthz` | Existing HTTP route | T4 | None | read, public | 0 |

No `/`, `#` or `@` route and no new tool is added.

### Quality attributes

| Attribute | Scenario | Pattern | Validation |
|---|---|---|---|
| Security | A source redirects to another host | Redirect refused, never followed | V1, V4 |
| Security | A credentialed tool is exposed publicly | No secret bound; credentialed tools hidden | V3, V9 |
| Privacy | Query strings reach logs | `redactQueryString` | V9 |
| Cost | Hosting spend appears | Existing Free-plan gate unchanged | V10 |
| Reliability | Runtime differs from Node | Runtime test on the built Worker | V5, V6 |
| Reliability | A data publisher is down | Second publisher tried; outage logged | V7 |
| Recovery | A bad release is deployed | Rollback to the previously live version | V8 |
| Device reach | Browser, edge or Node host | Portable connectors with no `node:` import | V10 |
| Cost of use | Any invocation | No model in the path; TCO in ADR-6 | V5, V10 |

Untrusted content: publisher responses are data and are projected through the existing catalog. Human gates are the operator who authorizes each deployment and the independent evaluator.

### Flows

| Feature | User journey | Workflow | Data flow | Harness | Topology |
|---|---|---|---|---|---|
| F1 | JRN-1 | WFL-1 | DAT-1 | N/A: no model | TOP-1 |
| F2 | JRN-1 | WFL-1 | DAT-1 | N/A: no model | TOP-1 |
| F3 | N/A: operator check | WFL-1 | DAT-1 | N/A: no model | TOP-1 |
| F4 | N/A: operator check | WFL-1 | DAT-1 | N/A: no model | TOP-1 |
| F5 | JRN-1 | WFL-1 | N/A: static bytes only | N/A: no model | TOP-1 |
| F6 | N/A: traffic guard | WFL-1 | N/A: no data change | N/A: no model | TOP-1 |

**Diagram JRN-1** · Class: Journey stage map · Notation: flowchart LR · Surface: local SVG · Version: 1 — 2026-12-30
**Caption:** An agent connects, picks an offered data tool and receives public data with its source.

```mermaid
flowchart LR
  connect["Connect agent<br/>Stage · Entry"]
  choose["Choose tool<br/>Stage · Default"]
  read["Read data<br/>Stage · Agent"]
  use["Use sourced data<br/>Stage · Outcome"]
  connect -->|"discover"| choose
  choose -->|"call"| read
  read -->|"records"| use
```

**Diagram WFL-1** · Class: User workflow · Notation: flowchart LR · Surface: local SVG · Version: 1 — 2026-12-30
**Caption:** A candidate is proven on the hosting runtime, deployed with its revision, and checked with a data call.

```mermaid
flowchart LR
  candidate["Candidate<br/>Producer · Input"]
  runtime["Runtime test<br/>Router · Function"]
  deploy["Deploy workflow<br/>Gateway · Service"]
  worker["Hosted gateway<br/>Gateway · Service"]
  source["Data publisher<br/>Producer · Service"]
  candidate -->|"1 · build"| runtime
  runtime -->|"2 · pass"| deploy
  deploy -->|"3 · tagged version"| worker
  worker -->|"4 · data read"| source
  source -->|"5 · records"| worker
  worker -->|"6 · revision and result"| deploy
```

**Diagram DAT-1** · Class: Data flow · Notation: flowchart LR · Surface: local SVG · Version: 1 — 2026-12-30
**Caption:** A tool call becomes one identified request; redirects are refused and replies are projected.

```mermaid
flowchart LR
  call["Tool call<br/>Producer · Input"]
  client["Data client<br/>Router · Function"]
  refused["Refusal<br/>Consumer · Output"]
  records["Projected records<br/>Consumer · Output"]
  call -->|"typed fields"| client
  client -->|"redirect"| refused
  client -->|"bounded reply"| records
```

**Diagram TOP-1** · Class: Runtime topology · Notation: flowchart TB · Surface: local SVG · Version: 1 — 2026-12-30
**Caption:** The public gateway holds no secret and reads only allowlisted publishers.

```mermaid
flowchart TB
  subgraph edge["Hosting boundary · Workers Free · global edge"]
    assets["Static assets<br/>Store · Service"]
    gateway["Gateway Worker<br/>Gateway · Service"]
    gateway -->|"sync binding"| assets
  end
  subgraph publishers["External publisher boundary · read only"]
    data["Public data APIs<br/>Producer · Service"]
  end
  subgraph consumers["Consumer boundary · separate repositories"]
    commerce["Commerce owner<br/>Consumer · Service"]
  end
  gateway -->|"sync HTTPS"| data
  commerce -->|"pinned connector source"| gateway
```

| Diagram | Class | Notation | Surface | Projects | Nodes | Edges | Clusters | Version |
|---|---|---|---|---|---|---|---|---|
| JRN-1 | Journey stage map | flowchart LR | local SVG | yes | 4 | 3 | 0 | 1 |
| WFL-1 | User workflow | flowchart LR | local SVG | yes | 5 | 6 | 0 | 1 |
| DAT-1 | Data flow | flowchart LR | local SVG | yes | 4 | 3 | 0 | 1 |
| TOP-1 | Runtime topology | flowchart TB | local SVG | yes | 4 | 3 | 3 | 1 |

### Deploy Boundary Register

| Boundary | From lane | To lane | Evidence Reference | Operator instruction | Rollback statement | State |
|---|---|---|---|---|---|---|
| Source promotion | Authoring | Mirror | V6 and V10 on the exact candidate | none | Protected revert to the prior revision | closed |
| Worker deployment | Mirror | Delivery | Released revision, fresh billing receipt, live rollback version | none | Restore the previously live version | closed |
| Consumer adoption | Mirror | Delivery | Consumer checks on the released pin | none | Restore the prior consumer pin | closed |
| Related repository repairs | Authoring | Delivery | Each owner's own record | none | Owned by each repository | closed |

## ADR — reference implementation

### ADR-1: Refuse redirects inside the connectors

**Status:** Accepted for local implementation. **Date:** 2026-12-30.

Constraints: $0 spend, no new runtime dependency, one connector source for browser, edge and Node, and no followed redirect.

| Candidate | Disposition | Comparison |
|---|---|---|
| `redirect: 'manual'` and refuse 3xx in T1 and T3 | pass | Works on every compatibility date and for consumers |
| Only enable `fetch_redirect_error` on the gateway Worker | fail-portability | Consumers on older dates still fail |
| Follow redirects and recheck the final origin | fail-safety | Sends the request to an unchecked host first |
| FOSS alternative: Node `http` client | fail-portability | Does not run in browsers |

Decision: T1 and, in P1b, T3 refuse redirects themselves, and T4 also moves to 2026-12-22 so the remaining connectors work on this Worker. Consequence: redirect failures get their own codes. Recovery: revert T1 and T3. Revisit when another connector is embedded in a Worker on an older date.

### ADR-2: Require the OneMap token for search

**Status:** Accepted for local implementation. **Date:** 2026-12-30.

| Candidate | Disposition | Comparison |
|---|---|---|
| Require `ONEMAP_API_TOKEN` and hide the tool without it | pass | Matches OneMap's documentation and the existing LTA pattern |
| Bind a token on the public Worker | fail-authority | Anonymous callers would spend a personal token that expires in three days |
| Keep advertising keyless search | fail-correctness | The source answers 401 |
| FOSS alternative: existing OSM connector | pass, FOSS alternative | Covers businesses and streets, without OneMap address search |

Decision: apply T2. Consequence: the public Worker offers 14 tools. Recovery: revert T2. Revisit if OneMap restores keyless search.

### ADR-3: Prove the built Worker on its runtime

**Status:** Accepted for local implementation. **Date:** 2026-12-30.

| Candidate | Disposition | Comparison |
|---|---|---|
| Miniflare test on the build output plus a post-deploy data call | pass | Catches runtime differences before and after upload |
| Keep Node-only tests | fail-evidence | Missed the live failure |
| Vitest Workers pool | pass, heavier | Adds a second test framework |
| Preview deployment per pull request | fail-authority | Gives pull requests deploy credentials |

Decision: T5 runs in the integration gate and T6 calls a data tool after deployment. Consequence: the gate takes longer and the test relies on the plugin's `miniflare`. Recovery: remove the test and the extra check. Revisit if the gate exceeds its 10-minute timeout.

### ADR-4: Identify releases and limit exposure

**Status:** Accepted for local implementation. **Date:** 2026-12-30.

| Candidate | Disposition | Comparison |
|---|---|---|
| Version tag with the commit SHA, sampled traces, previews off | pass | Uses built-in platform features |
| Bake the SHA into a text binding | pass, alternative | Changes configuration on every build |
| Leave revision unset | fail-evidence | The live revision cannot be confirmed |
| Custom domain on `airvio.co` now | deferred | Needs a routing decision with the Pages owner |

Decision: apply T4 and T6. Consequence: the rollback input must be the live version. Recovery: revert T4 and T6. Revisit when the gateway moves to a custom domain.

### ADR-5: Serve static files directly

**Status:** Proposed. **Date:** 2026-12-30.

| Candidate | Disposition | Comparison |
|---|---|---|
| Prebuild files and serve them as Static Assets | pass | Asset requests are free and use no Worker processor time |
| Workers Cache | fail-cost | Charges every request, including static assets |
| Keep `runWorkerFirst: true` | fail-budget | Cold requests use up to 51 ms |
| Workers Paid | fail-cost | Forbidden by fleet policy |

Decision: T7 in P2. Consequence: static responses no longer pass through the Worker, so `_headers` must carry the same policy. Recovery: restore `runWorkerFirst: true`. Revisit if V13 still misses its target.

### ADR-6: Keep the gateway stateless and native

**Status:** Accepted for local implementation. **Date:** 2026-12-30.

| Candidate | Disposition | Comparison |
|---|---|---|
| Existing stateless Worker and native MCP server | pass | No runtime dependency and no stored state |
| Agents SDK `createMcpHandler` | fail-policy | Adds a runtime dependency and an external agent SDK |
| SQLite Durable Object for message turns | deferred | Free within 100,000 requests a day, but messaging is off on the Worker |
| K2 event stream | fail-cost | Requires Workers Paid |
| Queues | deferred | Free up to 10,000 operations a day; no current need |

Decision: no new storage or SDK. Consequence: message turns stay on a local host. Recovery: none needed. Revisit when a product needs hosted messaging.

| TCO dimension | Workers Free | Workers Paid | Local Node host |
|---|---|---|---|
| Provider cost | $0 | Monthly fee plus usage | $0 |
| Infra and egress | Included | Included | Operator's device |
| Token cost | $0 | $0 | $0 |
| Ops burden | Low | Low | Medium |
| Vendor risk | Medium | High | Low |

## MVP

**Projects:** F1–F4, T1–T6 and ADR-1–ADR-4 and ADR-6 at `portable-capability-gateway-cloudflare@0.2.0`.

| Feature | VCC | Evidence Reference | Local rung | Delivered rung |
|---|---|---|---|---|
| F1 | V1, V2 | E1, E2, E3 | dev-proven | undocumented |
| F1 | V4 | None yet | spec-complete | undocumented |
| F2 | V3 | E2 | dev-proven | undocumented |
| F3 | V5, V6, V7 | E3, E4 | dev-proven | undocumented |
| F4 | V8, V9 | E3, E4, E5 | dev-proven | undocumented |
| F1–F4 | V10 | E6 | dev-proven | undocumented |

### Demo skeleton

| Feature (90 s each) | Hook 10 s | Probe 15 s | Reveal 25 s | Domain action 30 s | Close 10 s |
|---|---|---|---|---|---|
| F1 | Weather lookup failed | Ask for the forecast | V2: the request is identified and data returns | Send a redirecting fixture | Redirects stay refused |
| F2 | A tool that cannot answer | List the offered tools | V3: the map tool is hidden without a token | Add a fixture token and search | Offered tools can answer |
| F3 | Green checks, broken data | Run the runtime test | V5: every data tool passes on the runtime | Break the fixture and watch it fail | Checks cover data |
| F4 | Which version is live? | Read health | V7: the revision matches the release | Offer a stale rollback target | Releases are identifiable |

These beats are planned; no timed demonstration has run. Domain object: a public-data read. The maturity rubric is unassessed until P3.

### Roadmap

| Phase / outcome | Pain evidence / rank | Reuse / new delta / owner | Prerequisite / exit VCC | Bounds / wait condition | Stop, recovery / next check |
|---|---|---|---|---|---|
| P1 working data path | PAIN1–PAIN4, reproduced / 1 | T1–T6 / Integration Engineering | Admitted lane / V1–V10 | 150 min, 60,000 B, 0 new modules, 70k tokens, $0 | Stop on external request in checks; revert lane; review candidate |
| P1b pinned profiles and tooling | PAIN1, PAIN2 / 2 | T3, catalog, `package.json`, `README.md`, `docs/MCP.md` / Integration Engineering | `stripe` lane closed / V4 | 60 min, 20,000 B, $0 | Revert lane |
| P2 static serving and limits | PAIN5, PAIN6, measured / 2 | T4, T7 / Integration Engineering | P1 released / V11, V12 | 150 min, 50,000 B, 1 new module, $0 | Header mismatch: keep gateway-first serving |
| P3 deployment and observation | PAIN1, PAIN5 / 3 | Existing deploy workflow / Release Engineering | P1 released, fresh receipt, operator authority / V13, V14 | Wait for operator authority; observe 7 days | Restore previous version |
| P4 fleet repairs | PAIN7, observed / 4 | Each owner's surface / each owner | Each owner's record | Wait for each owner | Owned by each repository |
| P5 hosted messaging | PAIN8, unvalidated / 5 | Existing turn-store contract on durable edge storage / Integration Engineering | A product needing hosted messaging | Wait for that need | Do not build |

P3 may run after P1 without waiting for P2. F7 and F8 remain Won't (this increment).

## GTM

**Projects:** the MVP slice and PAIN1–PAIN4 at `portable-capability-gateway-cloudflare@0.2.0`.

| Stream | Segment exists now | Distance to first dollar | Mechanism | Demand | Collected revenue |
|---|---|---|---|---|---|
| S1 Free public-data tools that lead to the existing small-business assistant | Operator only | 1 | no | no | none |
| S2 Hosted data setup for small businesses | Unverified | 2 | no | no | none |

S1 passes the $0 constraint and S2 needs buyer evidence first, so S1 ranks nearer. Monetization is deferred. Market size, price and channel are unknown. The data covers Singapore.

Learning: before P3, register hypothesis H1 that a person can connect an agent to the hosted gateway and read one data tool unaided. Proposed threshold: at least 2 of 3 trial users complete F1 within the TTV target. Otherwise revise the connection instructions or stop. Measure failed tool calls and support minutes before and after.

Operations: Integration Engineering owns compatibility-date and publisher-contract drift. Publisher licences and attribution are already carried in each result. No hiring, entity or funding is needed for P1.

## Coverage and continuity

**Join:** `portable-capability-gateway-cloudflare@0.2.0` · **As of:** 2026-12-30 · **Owner:** Integration Engineering

| ID | Decision | Source | Evidence / gap | Next check / trigger |
|---|---|---|---|---|
| C01 | covered | PRD | Operator request and reproduced failures; pain unvalidated | P3 |
| C02 | deferred | GTM | Market sizing unknown; needs buyer evidence | Before an offer |
| C03 | covered | ADR-6, GTM | Alternatives compared | P3 |
| C04 | covered | PRD | Stories and VCCs | V14 |
| C05 | covered | TAD | Owners, contracts and flows | V10 |
| C06 | covered | TAD | Threats, limits and recovery | V1, V3, V8 |
| C07 | covered | ADR | Six decisions | Lane admission |
| C08 | covered | MVP | E1–E6; V4 open | P1b |
| C09 | deferred | GTM | No acquisition or retention data | After P3 |
| C10 | covered | GTM | Drift owner named | Publisher change |
| C11 | deferred | GTM | Publisher terms not re-reviewed | Before an offer |
| C12 | deferred | ADR-6, GTM | Economics incomplete | Before an offer |
| C13 | not-applicable | GTM | No capital action | Reviewer: Integration Engineering |
| C14 | covered | Context, TAD | Boundaries closed | Lane admission |
| C15 | not-applicable | GTM | No audience projection requested | Reviewer: Integration Engineering |
| C16 | covered | MVP, GTM | Thresholds and successor | P3 |

**Coverage:** 16/16 dispositioned; 10/14 applicable covered; 4 deferred; 2 not applicable. Local / delivered readiness: dev-proven / undocumented.

## Grounding — reference implementation

| Input | Owner and revision | Use |
|---|---|---|
| Authoring rules | `huijoohwee.github.io@63cbee844f496692b0f84a9c7e89a5be43cc8927`, guidelines 3.6.0, templates 1.6.1. Gateway reference `guideline/prd-tad-adr-mvp-gtm` still pins 3.5.2 | Structure |
| Gateway source | `agentic-gateway@f4163d71b1df7115672ca4df917cb32f82190501` | T1–T7 |
| Parent record | `portable-capability-gateway@1.4.3`, SHA-256 `aa525f97e5f077ff2a279643147013db6e21d9b19a2e5c69c0b75260d3a38061` | ADR-3, ADR-4 and closed boundaries |
| Open-data contract | `docs/open-data.md`, SHA-256 `408daa871f08df98c4b805bdd5055d5aeb156a8f3b60b77323df88aab870dc54` | T1, T2 |
| Lifecycle and stack policy | `agentic-os@bb71395e0b12a5aca2cfebff42bb84e5504bac76`, `guides/TECH-STACK.md`, `guides/COSTS.md` | ADR-5, ADR-6 |
| Commerce owner | `agentic-commerce-os@3968facb9292c6d4ef573a5cf4e3b8bf91a0517c` | T3 |
| Graph owner | `agentic-graph@1653099a6bb62306f6024559d7bc0125c56c4aba` | F7 |
| Provider skills | Cloudflare plugin 1.0.1, SHA-256: `cloudflare` `75cff3ebad35ca82eab3a07e2026d434e61b86d6f367c2ed346c3c780adc1ec5`, `workers-best-practices` `8ae8c6e7359171ba6a1688503850fa05ce47199c4e288343bf55b5e277351bae`, `agents-sdk` `95890d0c50e3a1c871b6508f60cd93e1ae10c83732c90f471e985aa5c07d15b0`, `durable-objects` `2468c1795f439f494f076eb13a2202a3c4e579e71e6e2ed98b4d1f5ce62fef1b`, `k2` `906b7269c035872eb3802f810b3475107cc121b55b23533a19efb3e615fb5ef6`, `wrangler` `9d9bd78c79823cdad36a88dbece8e48d8512c7262c66546ccbfac64ae08d310f` | ADR-1–ADR-6 |
| Hosting docs | [Compatibility flags](https://developers.cloudflare.com/workers/configuration/compatibility-flags/), SHA-256 `fa944f9ab6a8b6cd1946b8b65189e633fa76e5d6d6edd0e91b81e64333a4f619`; [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), SHA-256 `3d81f53d9d42814d6a6531c3b697600e05d8ef3c66560cbf750868a4658b900f`; [version metadata](https://developers.cloudflare.com/workers/runtime-apis/bindings/version-metadata/); [static asset billing](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/); [Workers Cache](https://developers.cloudflare.com/workers/cache/); [rate limiting](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/); [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/); [K2 pricing](https://developers.cloudflare.com/k2/platform/pricing/), read 2026-12-30 | T4–T7, ADR-5, ADR-6 |
| Map source | [OneMap Search](https://www.onemap.gov.sg/apidocs/search) and [authentication](https://www.onemap.gov.sg/apidocs/authentication), read 2026-12-30 | T2 |

Baseline at `f0fa71b`: 74 related tests passed. `f4163d7` only updates the `agentic-os` pin. The live Worker is version `448b63f8-9f6a-4387-9eac-7925932d714a` from `30bceb7`, deployed 2026-12-27. Over 74 requests its CPU time was 5.9 ms at the median, 19.6 ms at the 75th percentile and 51 ms at the peak.

Three defects were reproduced: `realtime_environment` failed on the live Worker with an invalid redirect value; with `fetch_redirect_error` enabled locally, `singstat_query` returned 403 while Node succeeded, and SingStat accepted the proposed `User-Agent`; OneMap search returned 401 without a token. The installed runtime supports compatibility dates up to 2026-12-22.

### Findings handed to other owners

| Owner | Finding | Suggested action |
|---|---|---|
| `huijoohwee`, `agentic-graph` | `/api/llm/*` and `/__chat_proxy/*` on `airvio.co` use the server's OpenAI key without caller authentication | Remove the keys or require authentication and a spend cap |
| `agentic-graph` | Deployed `agentic-storage` verifies Google sign-in with `redirect: 'error'` on 2026-05-07 | Enable `fetch_redirect_error` and test sign-in on the runtime |
| `agentic-graph` | The canvas room proxy forwards some caller-supplied internal headers | Build a fresh internal header set |
| `agentic-graph` | `agentic-mcp` and `agentic-payment` run September builds; ACP authorization is open without a token | Release or retire them and fail closed |
| `agentic-graph` | The `airvio.co` homepage lacks CSP and HSTS | Apply the Graph security headers |
| `agentic-canvas-os` | `agentic-canvas-os-dev` from July is public with an OpenAI key | Retire the Worker and revoke the key |
| `agentic-commerce-os` | Live `/readyz` returns 503 and the checkout Worker has no logs | Restore fulfillment and allow sampled logs |
| `agentic-skills` | The gateway refresh job cannot read `catalog/skills.json` | Include the catalog files in its checkout |

## Execution planning record — reference implementation

### 2026-12-30

| PRD-TAD-ADR-MVP-GTM | CID | RAO | Updated Date |
|---|---|---|---|
| `portable-capability-gateway-cloudflare@0.2.0` | C: agentic-gateway@f4163d7 connectors/open-data-http.mjs · I: Make hosted data reads work · D: Refuse redirects portably and identify the client in T1 for F1 | R: Integration Engineering · A: T1 sends identified, non-redirecting reads · O: Updated open-data client · check: V1, V2 | 2026-12-30 |
| `portable-capability-gateway-cloudflare@0.2.0` | C: agentic-gateway@f4163d7 connectors/x402-facilitator.mjs · I: Keep embedded verification working · D: Refuse redirects portably in T3 for F1 | R: Integration Engineering · A: T3 refuses redirects · O: Updated x402 facilitator · check: V4 | 2026-12-30 |
| `portable-capability-gateway-cloudflare@0.2.0` | C: OneMap Search read 2026-12-30 · I: Offer only working tools · D: Require the OneMap token in T2 for F2 | R: Integration Engineering · A: T2 gates OneMap on its token · O: Updated catalog and tool · check: V3 | 2026-12-30 |
| `portable-capability-gateway-cloudflare@0.2.0` | C: agentic-gateway@f4163d7 cloudflare.config.ts · I: Identify and observe releases · D: Update T4 for F4 | R: Integration Engineering · A: T4 reports the revision and samples traces · O: Updated Worker configuration · check: V9 | 2026-12-30 |
| `portable-capability-gateway-cloudflare@0.2.0` | C: agentic-gateway@f4163d7 .github/workflows/integration.yml · I: Catch runtime failures before release · D: Add T5 for F3 | R: Integration Engineering · A: T5 runs the built Worker · O: test/cloudflare-runtime.mjs · check: V5, V6 | 2026-12-30 |
| `portable-capability-gateway-cloudflare@0.2.0` | C: agentic-gateway@f4163d7 tools/cloudflare-deployment.mjs · I: Confirm a release serves data · D: Extend T6 for F3 and F4 | R: Integration Engineering · A: T6 checks revision, data and rollback target · O: Updated deployment checks · check: V7, V8 | 2026-12-30 |

Handoff: `within 210 min and $0 | Integration Engineering | via agentic-os lane | transforms portable-capability-gateway-cloudflare@0.2.0 | delivers P1 candidate | to evaluator | checked by npm test and test/cloudflare-runtime.mjs | on failure keep the lane and fix the failing check`

Lane paths used: `cloudflare.config.ts`, `connectors/open-data-http.mjs`, `connectors/open-data-http.d.mts`, `mcp/tools-open-data.mjs`, `mcp/parameter-descriptions.mjs`, `tools/gateway-worker.mjs`, `tools/cloudflare-deployment.mjs`, `.github/workflows/integration.yml`, `.github/workflows/deploy-cloudflare-worker.yml`, `server.json`, `docs/open-data.md`, `docs/cloudflare.md`, `skills/open-data-research/references/sg-public-catalog.md`, this record, `test/cloudflare-runtime.mjs`, and the tests `open-data-primitives`, `open-data-tools`, `osm-businesses`, `social-posts`, `public-server`, `cloudflare-deployment`.

The open `stripe` lane reserves `README.md`, `connectors/profiles.json`, `docs/MCP.md`, `package.json` and `test/mcp-security.test.mjs`. P1b moves the OneMap rule into the catalog, applies T3, pins the newer Cloudflare tooling with `npm run test:cloudflare`, ignores `.cloudflare` in the repository scan and updates those documents.

## Evidence

All checks ran on the authoring surface of lane `agent/device-0232231d4a19/cloudflare` over base `f4163d7`.

| ID | VCC | Named check | Result |
|---|---|---|---|
| E1 | V1, V2 | `node --test test/open-data-primitives.test.mjs test/osm-businesses.test.mjs test/social-posts.test.mjs` | Exit 0 |
| E2 | V2, V3, V9 | `node --test test/open-data-tools.test.mjs test/public-server.test.mjs` | Exit 0 |
| E3 | V1, V5, V7, V9 | `node --test test/cloudflare-runtime.mjs` | Exit 0, 6 of 6 passed in about 3 s; restoring the old redirect mode and date fails it |
| E4 | V6, V7, V8 | `node --test test/cloudflare-deployment.test.mjs` | Exit 0, 14 of 14 passed |
| E5 | V9 | `cf deploy --prebuilt --no-provision --worker agentic-gateway --tag <sha> --message <text> --dry-run` | Exit 0 |
| E6 | V10 | `npm test` after the runtime test | Exit 0, 728 of 728 passed |

## Findings, readiness and cost

| Workstream | Local rung | Delivered rung | Gap | Priority | Exit criteria |
|---|---|---|---|---|---|
| F1–F4 | dev-proven | undocumented | Not released; V4 open | none | Source promotion and P1b |
| F5, F6 | spec-complete | undocumented | Scheduled for P2 | none | V11, V12 |
| Live observation and timing | spec-complete | undocumented | Unmeasured | major | V13, V14 |

| Finding Type | Severity | Rule anchor | Artifact reference | Evidence excerpt | Remediation |
|---|---|---|---|---|---|
| unimplemented-guideline | major | PAG-037 — "Validate TTV on a clean environment before Phase 3 sign-off" | PRD V14 | "deferred to P3" | Locally reproducible check: timed clean-user trial |
| unimplemented-guideline | major | PAG-103 — "Require current artifact continuity before baseline sign-off: grounding records, CID-to-RAO coverage, companion joins, artifact revisions, independent evidence, demonstration and successor references" | MVP | "None yet" | Locally reproducible check: run V4 in P1b and record the result |

Bounded rule sample: 10 of 12 linked (PAG-006, PAG-007, PAG-009, PAG-033, PAG-036, PAG-042, PAG-047, PAG-052, PAG-080, PAG-083 linked; PAG-037 and PAG-103 open); advisory 0. Open counts: 0 blocker, 2 major, 0 minor. This is not a full conformance audit, and Phase 3 sign-off has not occurred.

Cost: a few read-only requests to the hosting API and public data publishers while writing this record, 0 writes, $0 provider spend, 0 new runtime modules, about 29,000 bytes of change. Authoring tokens and time are unmetered.

Successor: Integration Engineering reviews this candidate for release, then runs P1b after the `stripe` lane closes.
