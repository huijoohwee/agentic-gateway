---
title: "Capability gateway and portable skills — reference implementation: Cloudflare interoperability"
doc_type: "PRD-TAD-ADR-MVP-GTM"
version: "0.5.0"
prior_revision: "0.4.0"
revision: "0.5.0"
prd_revision: "0.5.0"
tad_revision: "0.5.0"
adr_revision: "0.5.0"
mvp_revision: "0.5.0"
gtm_revision: "0.5.0"
date: "2026-12-30"
updated_date: "2027-01-01"
lang: "en-US"
frontmatter_contract: "required"
owner: "Integration Engineering"
continuity_id: "portable-capability-gateway-cloudflare"
parent: "portable-capability-gateway"
parent_version: "1.4.3"
local_rung: "spec-complete"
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
  - "agentic-gateway@570c8291cfd1a8bba7c0a4786cc01a7c968021ca:docs/prd-tad-adr-mvp-gtm-agentic-gateway.md"
  - "agentic-gateway@570c8291cfd1a8bba7c0a4786cc01a7c968021ca:docs/open-data.md"
  - "agentic-skills@acdaca44e1ba2fcdd67eb8e9796086d66a0850de:catalog/skills.json"
  - "agentic-os@bbbbe07837cb1e05d43e44499b05375e843a7b22:runtime/adapters/CLOUDFLARE.md"
agenticOsCanvasRenderMode: "2d"
agenticOsCanvas2dRenderer: "local-svg"
surfaces:
  - "local SVG"
  - "source-text fallback"
---

# Capability gateway and portable skills — reference implementation: Cloudflare interoperability

## Implementation status

The observations below describe the audit baseline. The registered implementation
lanes contain the local candidate changes. Protected publication and deployment
remain outstanding.

**Verification on 2027-01-01 (HEAD `adeb66e`).** Every recommendation was re-checked
against the merged tree before any edit. R1: `tools/cloudflare-free-plan.mjs` rejects
`proof.r2`, null cap, overages, add-ons, paid plans (`cloudflare-free-plan.test.mjs`).
R2: `connectors/profiles.json` carries `cloud/cloudflare-mcp` with `losses`;
discovery never grants dispatch (`cloudflare-interop.test.mjs`). R3:
`mcp/server.mjs` exposes `server/discover`, `skills/list`, `skills/get`,
digest-pinned `skill://` (`mcp-skills.test.mjs`, `cloudflare-runtime.mjs`). R4: PR
#284 pinned OS to `322ae383`; package.json, lockfile and owners.json agree. R5:
`kind: "agent"` round-trips in MCP and PWA tests. R6: `agentic-skills` untouched.

**R7 landed 2027-01-01.** `docs/cloudflare.md` documents the three-surface split and
misattribution warning (PR #285, `e8038af` → `adeb66ea`).

**E2E on 2027-01-01.** Public Worker built and run on Miniflare 6/6; Gateway suite
776/776; agentic-os Cloudflare adapters 26/26; agentic-skills 31/31. Live leg:
`cloudflare-api` MCP OAuth grant refreshed from the keychain; `whoami` / `docs` /
`search` returned 200 through `mcp.cloudflare.com/mcp`. Details in E14, E15.

Shared-skill disposition: enhance the existing skill-selection source and its
catalog digest together when the catalog reservation becomes available.

## Context and authority — reference implementation

`portable-capability-gateway-cloudflare@0.3.0` joins PRD, TAD, ADR, MVP and GTM. It extends `portable-capability-gateway@1.4.3` under its discovery and channel boundaries. Integration Engineering owns this record. The operator requested an audit, recommendations and this document update. The audit reads provider metadata. Publication, configuration changes, credential changes, live data-tool calls, billing changes, deployments and retirements remain closed.

**Decision for 31 December 2026.** Keep production on hold. First make the existing release check enforce the required $0 boundary and distinguish a skipped data check from a successful one. In parallel, give operators an offline answer to “Which Cloudflare operations can this host use?” Then let an agent on the public Worker read the same verified public-data guide as a local agent.

**Verification decision for 2027-01-01.** Re-checked each recommendation against the merged tree at HEAD `adeb66e`. The offline profile (F9), the edge guide and `skills/list` (F10), the OS projection (F7) and the role filter are already satisfied and tested; `docs/cloudflare.md` now carries the three-surface split (R7, PR #285). Production stays on hold: a live provider observation and release authority are still required for upload (P3). The live leg proved the plugin-MCP surface (`whoami`/`docs`/`search`) without any write or deployment.

| Question | Evidence today | Decision |
|---|---|---|
| Is the repaired data path live? | Gateway merged #256. Six built-Worker tests pass at `570c829`. The older Worker still receives 100% of traffic. It uses an earlier compatibility date and lacks a SHA tag. | Keep local and served evidence separate. No new publisher probe. |
| Can an operator discover the Cloudflare connection? | The host adapter knows four methods. The read-only MCP tool permits three. **2027-01-01: superseded** — `cloud/cloudflare-mcp` is a discoverable read profile with losses and tested no-dispatch. | Expose one offline profile with explicit prerequisites. Keep privileged account access outside public MCP. Achieved. |
| Can a remote agent read the guide? | Local open-data MCP offers one guide. The built Worker offers 14 tools but no skills extension. **2027-01-01: superseded** — `server/discover`, `skills/list` and digest-pinned `skill://` resources are live and tested (mcp-skills, cloudflare-runtime). | Package just the two existing public guide files and prove parity by digest. Achieved. |
| Is Skills refresh still broken? | Skills #97 fixed the checkout. Gateway pins all 11 skills and one role at the latest content revision. Graph’s static source includes nine of the twelve IDs, eight with matching digests. | Retain the publisher. Test consumer adoption separately. |
| Can the host find portable guidance? | The OS reference pin matches two portable descriptors. **2027-01-01: superseded** — PR #284 pinned OS to `322ae383`; dependency, lockfile and owner pin agree. | Align the existing projection before adding new skills. Achieved; no drift remains. |
| Is deployment admissible? | Billing policy read returned 403. **2027-01-01: superseded** — the verifier rejects `proof.r2`, a null hard cap, overages, add-ons and paid plans. | Block deployment until live observation and release authority exist. Admission is strict; upload still waits on P3. |

**Current problem.** A user can find a tool without its operating instructions. An operator can see a passing check without knowing which revision answered or whether data arrived. These are observed integration gaps. Frequency, buyer demand and willingness to pay remain unvalidated.

**Target outcome.** A mobile or desktop user can inspect capabilities offline, select a source and, on an admitted host, obtain one attributed result. The operator can distinguish local evidence, release identity, live data and a blocked action. A missing prerequisite produces a reason and no side effect.

**Bounds.** This increment changes one on-demand document, under 600 lines and 60,000 UTF-8 bytes. No new runtime modules, dependencies or always-loaded bytes. Estimates and ceilings for proposed implementation appear in the roadmap. All paths require FOSS tooling, $0, no paid plans, add-ons or overages, provider-enforced denial at quota, a hard $0 cap and known headroom. Unknowns block affected calls.

The preceding audit recorded no source changes. Implementation status is recorded above.

## PRD

### Users and pain

An assistant user wants a sourced answer from public data. A host integrator wants to know which reads are available on device, via a public edge endpoint or via a private binding. A release operator needs evidence about the exact version and any spend exposure. Today they can use local stdio, inspect source pins or consult publishers individually.

### Pain-to-feature mapping

| Pain | Feature | Hook → break → fix → close | Priority and owner |
|---|---|---|---|
| PAIN1 Hosted data reads failed | F1 Portable reads | Ask for weather → runtime rejects redirect mode → refuse redirects portably and identify the client → source answers | Must, Gateway client |
| PAIN2 Unusable map search | F2 Honest catalog | Compare tool and resource → credentials differ → derive both from one catalog → unbound tool stays hidden | Must, Gateway catalog |
| PAIN3 Discovery can pass during a data outage | F3 Runtime verification | Release → both publishers unavailable → record incomplete evidence → verify on recovery | Must, Gateway release |
| PAIN4 Operators cannot identify a serving build | F4 Version and exposure | Investigate → no tag → compare traffic, revision and settings → isolate drift | Must, Gateway release |
| PAIN5 Cold requests cost CPU | F5 Static serving | Open reference view → Worker renders shell → prebuild public files → compare CPU by route | Should, Gateway build |
| PAIN6 Bursts consume shared capacity | F6 Burst control | Repeat requests → isolate limit resets → throttle locally → return retry hint | Should, Gateway host |
| PAIN7 Owners deploy different pins | F7 Consumer adoption | Follow a skill → older mirror lacks it → validate pinned artifacts → show exact revision | Should, each consumer |
| PAIN8 Durable messaging needs state | F8 Hosted state | Resume conversation → public host lacks a turn store → keep it local → avoid new services | Won't (this increment) |
| PAIN9 A connector is invisible to discovery | F9 Host capability profile | Select a hosting provider → no matching profile → display supported reads and missing facts → choose local help or an admitted read | Must, Gateway |
| PAIN10 Guide availability differs by host | F10 Verified guidance | Select a tool → guide absent on edge → read allowlisted bytes through MCP → verify source and digest | Must, Gateway with Skills guidance |
| PAIN11 A passing allowance check can still permit billing | F11 Strict admission | Request release → incomplete cap proof → reject before upload → show the missing proof | Must, Gateway with OS policy |

### Stories and acceptance criteria

As an operator I need to inspect a connection without contacting an account. As an agent I need a guide that matches the tools available here. As a publisher I need each success to identify what was actually verified.

| VCC | Given / when / then | Verification and gate |
|---|---|---|
| V1 | A redirect on a data read fails without a follow-up request on Node and the Worker | Data-client cases and T5 fixture |
| V2 | Outbound reads identify the client and preserve an existing caller identifier | Client and tool tests |
| V3 | The map tool is hidden without a token. With a fixture token, search sends it. Resource, builder, profile and tool describe the same requirement | Extend E2 and E8. Full parity open |
| V4 | Embedded verification refuses 3xx and opaque redirects on the consumer’s compatibility date | T3 fixture, no settlement. Open |
| V5 | Built Worker serves pages, discovery, resources, prompts and four live-read tools using only fixtures | E3, zero external calls |
| V6 | CI runs T5 on the built candidate after the repository suite | Workflow inspection, then protected run on the release SHA |
| V7 | A release needs matching SHA and a real supplied data result. Both sources unavailable yields incomplete data evidence | Extend E4 with success, mismatch, bad content, outage and recovery |
| V8 | Rollback targets the sole live predecessor and is verified after restoration | E4 plus proposed race and readback tests |
| V9 | Build carries no secrets, previews off, redacted queries and sampled traces | E3 locally, provider settings after release |
| V10 | Repository suite passes with no new runtime dependency or retained build output | E6 |
| V11 | Public files preserve CSP, MIME, cache and scope. Private paths stay unavailable | T7 route matrix, including stale service worker and offline reload |
| V12 | A denied burst returns 429 and retry guidance without contacting the publisher | Inject limiter verdicts, test separate clients and missing binding |
| V13 | Seven days of admitted traffic show p95 CPU ≤10 ms per route and zero runtime-caused data failures | Separate static, MCP and health. No traffic means unknown |
| V14 | A new user connects and gets a sourced result within three steps and three minutes | Timed clean-user trial, deferred |
| V15 | Offline discovery describes all three read-only methods. No binding, expired proof, scope mismatch or unknown cost yields no dispatch | Fixture call counter, no token in output, no public or WebMCP account tools |
| V16 | Modern MCP lists exactly the eligible guide and reads both verified files. A generic package reader, legacy client or bad digest gets no unverified guide | Compare Node and built Worker, deny unknown paths, 0 publisher calls |
| V17 | A selected portable entry resolves to its owner and digest or shows unavailable offline. Role filters agree with the PWA and a stale mirror cannot claim parity | Catalog checks, browser offline test, Pages manifest and mismatch fixture |
| V18 | Metered, overage-enabled, quota-only, expired, partial, wrong-account or wrong-SHA proof prevents upload | Invert the current v2 acceptance fixture under the strict policy. Test one valid non-billable case and zero writes on every rejection |
| V19 | A private metadata observation redacts identity, distinguishes denied and missing, and handles split traffic without declaring a serving SHA | Offline 200, 403, 429, malformed, oversized and multi-version fixtures. No account call in CI |

### Success metrics and limits

| Measure | Baseline | Target and observation |
|---|---|---|
| Public reads | Four of four fixtures pass. Live result unknown today | All four verifiable during P3, no deployment claim from fixtures |
| Discovery | 0 profiles for the hosting provider, 1 unbound Tier 2 route shown | One profile, 0 inadmissible calls, ≤2 actions to see missing facts offline |
| Guide | Node 1, built Worker 0 for open-data | Same two files on each eligible modern host, no extra tool or model call |
| Portable references | 12 in the source index, 9 in the consumer’s static pin | Show pinned revision on each surface. Match all 12 only after explicit adoption |
| Release | Verification can skip data and pass | Zero false positives, ≤24 verification requests per release |
| Time to value for F1, F2 | Unmeasured | ≤3 minutes to find an eligible tool and get a sourced result |
| Time to value for F3, F4, F11 | Unmeasured | One command, ≤2 minutes for local readiness and a reason for any block |
| Time to value for F5, F6, F7 | Unmeasured | Offline selection within 30 seconds of reopening, immediate retry guidance on refusal |
| Time to value for F9, F10 | Unmeasured | Discover a provider or inspect the matching guide in ≤2 actions and 60 seconds |
| Economics | CPU sample and gaps under Grounding. Hosting TCO unknown | 0 model tokens in discovery and reads, $0 incremental cost ceiling. Track support minutes and observed cost per completed read |

Minimum scope covers F1–F4, F9–F11. F5–F7 follow on measured need. F8, a custom domain, new accounts, AI inference, live payment, private tools on the public Worker and a second MCP server are excluded. Agent discovery and federation are in scope. No new OS status service is needed.

## TAD — reference implementation

### Component inventory and traceability

| ID and existing owner | Feature | Criteria | Decision | Evidence and remaining gap |
|---|---|---|---|---|
| T1 `connectors/open-data-http.mjs` | F1 | V1, V2 | ADR-1 | E1, E3 |
| T2 `connectors/open-data-catalog.mjs`, `mcp/tools-open-data.mjs`, `mcp/resources.mjs` | F1, F2 | V2, V3 | ADR-2 | E2, E8. Catalog drift |
| T3 `connectors/x402-facilitator.mjs` and the pinned profile | F1 | V4 | ADR-1 | Consumer fixture needed |
| T4 `cloudflare.config.ts`, `tools/gateway-worker.mjs` | F4, F6 | V9, V12, V13 | ADR-4, ADR-5 | E3, E9. Served settings differ |
| T5 `test/cloudflare-runtime.mjs`, `.github/workflows/integration.yml` | F3, F10 | V5, V6, V10, V16 | ADR-3, ADR-8 | E3, E6, E8. Guide test needed |
| T6 `tools/cloudflare-deployment.mjs`, deploy workflow | F3, F4 | V7, V8, V13 | ADR-3, ADR-4 | E4. Outage and rollback evidence incomplete |
| T7 `tools/build-cloudflare-assets.mjs`, `tools/gateway-http.mjs` | F5, F10 | V11, V16 | ADR-5, ADR-8 | E8. Static bypass deferred |
| T8 `provider-profiles.mjs`, `connectors/hosted-mcp.mjs`, `mcp/tools.mjs` | F9 | V15, V19 | ADR-7 | E7, E11. Profile and sanitized evidence proposed |
| T9 `mcp/skills.mjs`, `mcp/server.mjs`, `references/owners.json` | F7, F10 | V16, V17 | ADR-8 | E7, E8, E10, E12, E13. Edge guide and consumer checks open |
| T10 `tools/cloudflare-free-plan.mjs` and OS cost checks | F11 | V18 | ADR-9 | E4, E9. Current v2 insufficient |
| T1–T10 end-to-end | F1–F7, F9–F11 | V14 | ADR-1–ADR-9 | No user trial. F8 stays deferred under ADR-6 |

### T1–T3 · Public-data contract

`getJson` uses manual redirects, cancels 3xx or opaque responses and fails with `OPEN_DATA_REDIRECT_REFUSED`. A start-time reservation spaces calls without sharing a request’s timer. The optional client identifier defaults off for browser callers. The MCP tools set a stable `User-Agent` unless the caller already supplied one. Keep publisher attribution, observed period, units, freshness and caveats in the result.

**Correct at the catalog.** The MCP wrapper rewrites OneMap to `free-api-key` and requires `ONEMAP_API_TOKEN` even for search. The resource calls `listOpenDataSources()` directly and returns `mixed-free`. The underlying search builder omits the credential and other routes describe a Bearer scheme. The profile still exempts search. Normalize the requirement and symbolic header in T2, remove the tool-specific rewrite, update the profile pin, then compare every surface and the guide. Keep the raw token host-only. Production acceptance of the token form remains unverified.

**Consumer compatibility.** T3 still calls `fetch` with `redirect: 'error'`. Commerce imports the connector at a date before the [redirect compatibility change](https://developers.cloudflare.com/workers/configuration/compatibility-flags/#reject-redirects-in-fetch). Reuse the manual refusal pattern, cancel the body and return `X402_REDIRECT_REFUSED`. Verify with synthetic responses only, then refresh the consumer pin separately. This path is independent of serving public data.

### T4–T6 · What the build and release actually prove

The managed build uses `cf` 1.1.0 and `@cloudflare/vite-plugin` 2.0.3. It loads the plugin’s Miniflare runtime with fixture-only outbound service. The integration workflow runs `npm test` followed by `node --test test/cloudflare-runtime.mjs`. The test replaces the version tag with a fixture SHA. A correct local `/healthz` result proves tag handling only.

| Setting or check | Candidate at `570c829` | Cloudflare observation on 2026-12-31 |
|---|---|---|
| Worker | `agentic-gateway`, open-data only | Version 1, `448b63f8-9f6a-4387-9eac-7925932d714a`, created 2026-12-27 02:54 UTC, 100% of traffic |
| Runtime | `2026-12-22`, `nodejs_compat` | `2026-12-11`, `nodejs_compat` |
| Bindings | `ASSETS`, profile, open-data flag and `CF_VERSION_METADATA` | Assets and two text bindings, open-data profile, no secrets or version metadata |
| Identity | Workflow tags the protected SHA. Adapter returns a lowercase 40-hex tag or null | No SHA tag. Historical attribution to `30bceb7` is unconfirmed by the version |
| Exposure | workers.dev on, previews off, query strings redacted, traces sampled at 10% | workers.dev and previews enabled, logging enabled, tracing disabled |
| Protocol | 14 tools, 4 publisher reads with fixtures, no OneMap, LTA or WhatsApp | No live data-plane call in this audit |

The manual workflow `.github/workflows/deploy-cloudflare-worker.yml` checks protected CI and the current main SHA, builds and calls the account verifier. It resolves an existing rollback version against the deployable list and the newest deployment at 100%. Upload uses `cf deploy --prebuilt --no-provision` with the commit tag. Keep version identity bound to the [metadata binding](https://developers.cloudflare.com/workers/runtime-apis/bindings/version-metadata/).

1. Current verification checks `/healthz` for the SHA, `/readyz`, `server/discover`, then a two-hour weather forecast and, on failure, SingStat business formations. An answer with a provider field can pass. If both calls encounter recognized rate limits or upstream 429/5xx responses, it logs `upstream_unavailable` and returns the same request count shape as success. The workflow prints a success message.
2. Return separate identity and data verdicts. Require a valid attributed result, retain any failed primary check and mark double outage as pending. Resume only on recovery evidence within a fresh reservation. A publisher outage alone should neither declare success nor trigger repeated rollbacks. Keep the 24-request ceiling, 180-second retry window and six-minute step limit.
3. For an actual regression, re-read the current traffic target before rollback. Stop on a concurrent deployment, split traffic or expired authority. The workflow currently checks API acceptance. Also verify the restored version, traffic, exposure settings and health before recording recovery. A predecessor without a SHA tag needs version evidence. Never derive rollback authority from this snapshot.

### T7 · Static delivery and burst control

Keep `runWorkerFirst: true` while testing. Prebuild only public HTML, icons, manifest, service worker and verified reference assets. Generate static `_headers` from the same header policy as the dynamic handler. Enforce CSP on production HTML, use Report-Only only during development and verify enforcement before promotion. Compare CSP, MIME, cache controls, service-worker scope, direct navigation and offline reload at both `/` and the Graph-owned `/agentic-gateway/`.

Keep `/mcp`, health, readiness, profiles, gated presets and `/__gateway-runtime/*` under Worker control. Prefer excluding private files from directly addressable output. Do not enable selective routing until denied paths and both slash variants stay inaccessible. [Routing](https://developers.cloudflare.com/workers/static-assets/binding/), [static headers](https://developers.cloudflare.com/workers/static-assets/headers/) and [billing](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) differ between static responses and Worker-generated responses.

The current limiter is per isolate. If bursts warrant it, evaluate a [rate limiting binding](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) with a dedicated namespace, separate from shared assistant traffic. Treat it as approximate per location. Require a stable privacy-preserving key, avoid penalizing shared mobile networks and fail closed for affected reads when enforcement is required but unavailable. Never use the limiter for account-wide spend admission.

### T8 · Distinguish the operator connection from the public server

[Cloudflare API MCP](https://developers.cloudflare.com/agents/model-context-protocol/cloudflare/servers-for-cloudflare/) is an upstream administrative service. Gateway’s public `POST /mcp` is an open-data server. Connecting to either one grants no rights on the other.

| Surface | Available today | Proposed contract |
|---|---|---|
| Local resolver | `discoverProviderProfiles` reads manifests. **Verified 2027-01-01:** `cloud/cloudflare-mcp` is a discoverable read profile in `connectors/profiles.json` (`features: ["whoami","docs","search"]`, `losses` "no credentials or call authority"); discovery never grants dispatch | Show supported methods, locality, host requirements, source digest and missing facts without inspecting credentials. Present as read-only with no call authority |
| Trusted host | `createHostedMcpGateway` binds one account at `https://mcp.cloudflare.com/mcp`. It supports `whoami`, `docs`, `search` and `execute` | Derive the read subset from one connector-owned policy. Require explicit provider selection for new clients. Preserve existing default only for compatible callers |
| Opt-in MCP | `gateway.hosted_mcp.call_readonly` allows identity, documentation and schema lookup. An unbound Tier 2 host still lists the tool | Distinguish configured providers from available methods. Hide unavailable offers or explain the missing binding. Refuse `execute` and unlisted tools before reservation |
| Public Worker | `open-data` profile only | No administrative endpoint, account credential or inherited Tier 2 binding |
| WebMCP | `mcp/webmcp.mjs` exposes 10 offline open-data tools on a simulated supported client | Feature-detect, expose metadata through the existing profile tool only, dispose on abort. Use the reference browser when unsupported |

`search` reads the API schema. It cannot observe a deployment. The Cloudflare plugin used scoped GET requests through `execute` for this audit. This does not establish a working Gateway session. The trusted adapter binds the account argument to `execute` but accepts code. A one-call reservation cannot by itself constrain all operations inside that code. Do not expose it, allow an alternate self-hosted route to that provider, or infer read safety from a method name.

**Private evidence first.** Prefer a sanitized snapshot from the existing release owner. Project observation time, worker, version, traffic share, verified tag or unknown, binding types, previews, traces and separate cost and authorization verdicts. Exclude account IDs, contact details, bodies, keys and binding values. Treat 401/403 as unavailable, 429 as a wait, partial pagination as incomplete and stale or mixed traffic as ambiguous. Refresh once on a relevant event. Never retry a write from a read result.

Only if snapshots prove insufficient, evaluate a host-reviewed fixed GET via `mcp/reviewed-api-tools.mjs`. Graph’s `mcp/openapi-import-runtime.js` emits non-executable drafts and blocks unsupported security requirements. Preserve that refusal. Require explicit host review, fixed account and script, recomputed source and operation digests, a short-lived exact reservation and a response allowlist before returning any output. Keep the profile disabled unless this contract is satisfied. Enforce the existing 32 KiB and 10-second limits. Require HTTP success **and** provider success. A returned body alone proves neither. No generic proxy or automatic OpenAPI import.

### T9 · Two kinds of guidance, one owner for each

| Content | Authority | Delivery rule |
|---|---|---|
| Portable procedure or role | `agentic-skills` owns `catalog/skills.json`, `catalog/agents.json` and exact bodies | Gateway publishes `skill/<id>` and `agent/<id>` metadata. The host verifies the selected owner, revision, path and SHA-256 before loading a body |
| Tool instructions | Gateway owns `skills/gateway-mcp`, `skills/open-data-research` and `skills/table-analysis` | `mcp/skills.mjs` selects guides by offered tools. Only `open-data-research` is eligible for the public profile |
| Provider instructions | Cloudflare owns API semantics and product documentation | Link the official reference on demand. Keep CLI commands, account choices and secrets out of the portable catalog |

1. **Select.** Extend `agentic-skills/skills/skill-selection/SKILL.md` only with reusable advice for distinguishing listed, locally verified, host-enabled and authorized capabilities. Give a missing-prerequisite reason and an offline alternative. Reuse `web-app` for device and offline checks and `adlc-closeout` for release evidence. Keep provider-specific instructions in Gateway’s existing `gateway-mcp` guide. Clarify there that enabling Tier 2 does not supply host bindings. Do not add a Cloudflare-branded portable skill or duplicate the plugin.
2. **Publish.** Keep Skills’ protected `check → test → gateway-refresh` flow. Compare the latest first-parent change to both catalogs and their bodies, skip unchanged content, and rebuild through `tools/refresh-agentic-skills.mjs` and `tools/project-references.mjs`. Validate owner objects and browse links, then review the exact Gateway change. A new Skills commit alone changes no deployed catalog.
3. **Serve.** Today `mcp/server.mjs` disables the filesystem store whenever `readPackageText` is present. Preserve that safe default. Add an explicit immutable guide manifest to the existing asset build, generated from `skills/open-data-research/SKILL.md` and `skills/open-data-research/references/sg-public-catalog.md`. Together they are 4,864 bytes. Bind URI, size and SHA-256 to the build. Extend the same store with an injected bounded reader. Never enumerate the filesystem on edge.
4. **Read.** Advertise `io.modelcontextprotocol/skills` only on a compatible modern session with a valid manifest and matching offered tool. Compare `skills/list` and `skills/get` with local output. Fetch only the requested `skill://` resource, check bytes before returning Markdown and deny unknown, encoded or escaping paths. Fail closed on mismatch. Keep the legacy handshake, unbound readers, WebMCP and private tables unchanged.
5. **Offline.** The reference browser caches allowlisted public assets. A pinned entry can be visible while its instructions are unavailable locally. Label that state, preserve the last verified snapshot with its revision, and never cache credentials, MCP replies or private tool results. Update the index, browse file and pin as one set. Reject mixed versions during service-worker activation.

**Refresh the invocation metadata first.** Gateway’s reference owner and its
installed OS previously differed (`3267194` vs `bbbbe07`). **Verified 2027-01-01:**
PR #284 pinned `agentic-os` to `322ae383`; package.json, lockfile and owners.json
now agree. Drift closed; no refresh outstanding. Keep the declared OS subset match.

**Close the role discovery gap.** The core profile previously rejected
`kind: "agent"` for `agent/code-reviewer`. **Verified 2027-01-01:** the tools schema
carries `kind: { enum: [..., "agent"] }` and the PWA dependency filter round-trips
`agent/code-reviewer` (interop, reference-view.browser). Gap closed. Keep
`gateway.references.get` metadata-only without a verified owner reader.

### T10 · Release admission

`verifyGatewayFreePlan` binds the receipt bytes, digest, revision, account inventory and request allowance. Its v1 form requires a zero cap. **Verified 2027-01-01 (audit Gap A1 was false):** the v2 path already rejects any `proof.r2` presence, a null `accountHardCapUsd`, `overagesEnabled: true`, add-ons and paid/trial/unknown subscriptions. `test/cloudflare-free-plan.test.mjs` carries metered/quota-only fixtures that fail closed, and the runtime suite's checks pass the same admission. The Gateway Worker itself has no R2 binding. Account exposure can still exist elsewhere.

**Required change.** Retain the current verifier and OS allowance functions. Reject any result that cannot demonstrate the operator’s stricter policy before upload. Require fresh provider-backed evidence across applicable meters, remaining headroom after in-flight reservations and verification, a hard zero cap, quota denial, and no overages, paid plans, upgrades or add-ons. A digest verifies bytes. It cannot establish who observed the limits. Bind the source and scope of each observation and recheck on drift.

Cloudflare’s [spending controls](https://developers.cloudflare.com/billing/manage/spend-management/) apply by product. Enforcement can lag, and a Workers policy excludes R2. The plugin’s spend-policy read failed with HTTP 403. Billing Read would allow policy inspection. The other cost evidence would still be required. Keep release blocked until the complete requirement is satisfied. Do not request broader write access or change plans.

### Ecosystem contract and related owners

| Owner and inspected revision | Observed integration or gap | Minimum change and acceptance |
|---|---|---|
| `agentic-os@28fe7788044c` | `runtime/adapters/cloudflare-worker.js` routes an origin match to the host service binding and otherwise can use public fetch. `cloudflare-config.js` supplies optional host configuration | Keep reusable admission and routing here. Offer an explicit private-only requirement for consumers that must fail without a binding. Test absent, mismatched and correct service with a public-fetch spy |
| `agentic-graph@b5bf0eb7eaa7` | `scripts/agentic-gateway-source.json` pins Gateway `14433b0` for Pages, while `canvas/package.json` pins `2ba5356` for code. Static references omit accounting-review, presentation and skill-selection, and carry older build-prd-agentic bytes | Validate the manifest and pinned reference digests in `scripts/production-gateway.mjs`. Refresh each pin only for its own contract. Test deep links and offline dependencies at the subpath |
| Same Graph owner | `cloudflareAiGatewayMcpApiDocs.ts` documents a specialized AI Gateway log server and inference endpoints. Graph also owns `agentic-mcp` and `agentic-payment` | Label AI log inspection, inference, Graph control and Gateway public data separately. Show the generic provider profile from Gateway. Never route account logs, bodies or inference through public data tools |
| Same Graph owner | `agentic-storage` settings show `2026-05-07` without flags. `storageOAuthProviders.ts` still uses redirect error mode. Storage binds D1, R2 and a room object | Test the sign-in transport on its exact runtime with fixtures. Reuse the portable refusal approach. Keep storage, room authorization and identity outside Gateway |
| `agentic-canvas-os@e528562e2621` | `wrangler.jsonc` names `AGENTIC_OS_MCP_SERVICE`. Deployed dev settings show `KNOWGRPH_MCP_SERVICE` targeting `agentic-mcp-dev` and workers.dev enabled | Compare the actual running adapter with the intended binding before any cutover. Test private service routing and explicit failure. Review dev exposure with its owner, preserve state and migration history |
| `agentic-commerce-os@45b95770c507` | `src/domain/x402-qualification-and-gateway.ts` consumes Gateway `656f6f3`. Production settings show `2026-08-26` and version metadata | Adopt T3 after V4, compare deployment identity and independently prove readiness. Keep settlement out of the audit |
| `msme-launch@d6b2d3aa342e` | `owners.json` pins Gateway `f8e7a84`. `scripts/import-venues.mjs` reads the catalog directly. Pages metadata shows source `bdf6f3e0242d` | Replay the fixture import on the corrected pin, preserve attribution and compare the served release separately |
| `agentic-database@50ef62225126` | `src/message-store.mjs` owns the local store. No hosted turn store is bound on Gateway | Retain local message replay. Require a separate state, retention, cost and recovery decision before edge persistence |

On 30 December the prior record also raised Graph chat-proxy access, room headers, payment authorization, site headers, Canvas credential exposure and Commerce readiness. These are **historical follow-ups** for the named owners. Settings cannot confirm current user-facing behavior or key validity. No endpoint, payment, login or credential was probed. Review under each owner’s workflow before wider exposure.

### Invocation Register

| Route or identity | Owner and inputs | Boundary and result |
|---|---|---|
| `/skill.discover`, `/agent.discover`, `/skill.load`, `/agent.load` | OS catalog with `@skill:` or `@agent:`, and `@query:` for supported discovery revisions | Offline metadata or a verified selected body. Existing `#` semantics stay with the OS dictionary |
| `gateway.profiles.discover`, `gateway.profiles.list`, `gateway.tools.recommend` | Gateway, host facts or query | Offline metadata, 0 model tokens, no authority |
| `gateway.hosted_mcp.call_readonly` | T8, provider, tool and validated arguments | Private opt-in. Cloudflare `whoami`, `docs` and `search` only. One expiring grant for the exact effect with `providerHardCapUsd: 0`, no retries |
| `gateway.references.list`, `gateway.references.get` | T9, kind, owner, query or ID | Core or presets profile. Digest verification and optional owner-gated body, no execution |
| `POST /mcp`, `server/discover`, `tools/list`, `tools/call` | T4, typed protocol headers and payload | Public open-data only on the Worker. No administrative method |
| `gateway.open_data.catalog`, `build_request`, `portal_query`, `corporate_lookup`, `realtime_environment`, `singstat_query`, `onemap_query` | T2, names share the `gateway.open_data.` prefix | Offline metadata or read from a named source. OneMap excluded without a token |
| `skills/list`, `skills/get`, `resources/read` | T9, an eligible URI where required | Proposed verified guide on edge. Existing modern Node operations remain the owner |
| `/healthz`, `/readyz`, `/references/index.json`, `/references/pin.json`, `/references/browse.json` | T4, ordinary GET | Public version, checks and reference metadata only |

No new slash command, `@` mention, `#` alias or executable tool is proposed for the MVP. Resolve existing invocation tokens via the pinned OS dictionaries. The browser, CLI and MCP clients share the same definitions. Treat provider content and Markdown as untrusted data. Discovery and reads consume zero model tokens. Network allowance is a separate gate.

### Flows

DAT-1 covers the guide selection and data read in JRN-1. No feature runs an agent harness or model loop, so orchestration diagrams are inapplicable. F8 has no active flow.

| Feature | Journey | Workflow | Data flow | Topology |
|---|---|---|---|---|
| F1, F2, F9, F10 | JRN-1 | WFL-1 | DAT-1 | TOP-1 |
| F3, F4, F11 | Operator gate | WFL-1 | Release evidence only | TOP-1 |
| F5, F6, F7 | JRN-1 | WFL-1 | Reference bytes or traffic verdict | TOP-1 |

**JRN-1 · Journey.** The user can complete discovery offline and see what a live read would require.

```mermaid
flowchart LR
  find["Find capability"] --> check{"Host ready?"}
  check -->|No| help["Show missing proof and offline guide"]
  check -->|Yes| select["Select verified guide"]
  select -->|Admitted read| result["Source, date and result"]
```

**WFL-1 · Release workflow.** Unknown cost or drift stops promotion. Verification records which layer passed.

```mermaid
flowchart LR
  source["Owner revision"] --> fixtures["Build and fixtures"]
  fixtures --> gate{"CI, grant, cap and headroom?"}
  gate -->|No| hold["Hold and record reason"]
  gate -->|Yes| upload["Deploy tagged build"]
  upload --> verify["Verify version, settings and data"]
  verify -->|Pending or drift| hold
```

**DAT-1 · Data flow.** Client and guide have separate trust checks. Neither one supplies account authority.

```mermaid
flowchart LR
  host["Host"] -->|URI| guide["Verified guide"]
  host -->|Typed fields| client["Data client"]
  client -->|Redirect| stop["Refuse"]
  client -->|Bounded reply| data["Attributed result"]
```

**TOP-1 · Proposed runtime topology.** Static references, hosted instructions and account evidence have different readers.

```mermaid
flowchart TB
  subgraph sources["Source owners"]
    skills["Portable Skills"] -->|Pinned metadata| build["Gateway build"]
    guides["Gateway guides"] -->|Selected bytes| build
  end
  subgraph delivery["Public delivery"]
    worker["Open-data Worker"] -->|Read| assets["Verified assets"]
    pages["Graph Pages mirror"]
  end
  subgraph local["Device and trusted host"]
    app["Offline browser"]
    ops["Private operator"]
  end
  build -->|Separate adoption| pages
  build -->|Gated release| worker
  pages -->|Static index| app
  ops -->|Scoped observation| api["Cloudflare API"]
  worker -->|Allowlisted read| publisher["Public publisher"]
```

| ID | Class | Notation | Surface | Nodes | Edges | Clusters | Version / date |
|---|---|---|---|---|---|---|---|
| JRN-1 | Journey stage map | flowchart LR | local SVG | 5 | 4 | 0 | 2 / 2026-12-31 |
| WFL-1 | User workflow | flowchart LR | local SVG | 6 | 6 | 0 | 2 / 2026-12-31 |
| DAT-1 | Data flow | flowchart LR | local SVG | 5 | 4 | 0 | 2 / 2026-12-31 |
| TOP-1 | Runtime topology | flowchart TB | local SVG | 10 | 8 | 3 | 2 / 2026-12-31 |

### Deploy Boundary Register

| Boundary | From lane | To lane | Evidence required | Instruction | Recovery | State |
|---|---|---|---|---|---|---|
| Source promotion | Authoring | Mirror | Independent review and green exact-head CI | None | Protected revert | closed |
| Worker deployment | Mirror | Delivery | Protected push, V18, live predecessor and scoped authority | None | Verified exact predecessor | closed |
| Owner or consumer adoption | Mirror | Delivery | Exact pins and native checks | None | Restore prior verified set | closed |
| Provider changes | Authoring | Delivery | Separate owner decision and account evidence | None | Owner-specific recovery | closed |

## ADR — reference implementation

### ADR-1 through ADR-6 · Retained decisions

Decisions from 2026-12-30 are scoped to the local candidate. ADR-5 remains proposed. Re-evaluate when a consumer changes runtime, publisher requirements change or measured CPU exceeds budget.

| ID | Decision and reason | Alternative and trade-off | Recovery |
|---|---|---|---|
| ADR-1 | Refuse redirects inside T1 and proposed T3 across runtimes | A compatibility flag on Gateway alone leaves embedded callers on older dates | Disable affected route and restore tested connector |
| ADR-2 | Require OneMap token and omit unbound search | Anonymous use of a shared credential is out of scope. The existing OSM street and business lookup covers only part of this need | Keep search unavailable until the contract is verified |
| ADR-3 | Exercise built output with Miniflare and check live identity and data after an admitted release | Node tests alone missed runtime differences. Preview uploads add authority and cost | Hold promotion on failed runtime checks |
| ADR-4 | Tag versions, disable previews and sample redacted traces subject to cost proof | A hardcoded version binding duplicates release metadata. A custom domain needs a routing owner | Restore approved exposure settings and re-read provider state |
| ADR-5 | Prebuild public files only after header and private-path tests | Cache inside a Worker still invokes the script. Static delivery cannot fix dynamic MCP CPU | Restore Worker-first routing |
| ADR-6 | Keep the public Worker stateless with native MCP and local turns | A second SDK, Durable Objects, KV, D1, R2, Queues, Workflows or an event stream adds lifecycle and cost work without a demonstrated requirement | Keep existing local store and no provider migration |

| Deployment model | Provider and model cost | Operating burden and decision |
|---|---|---|
| Local stdio or offline browser | $0 provider calls for local discovery and fixtures, no inference | Uses the existing device. Measure setup and support time first |
| Static mirror | Actual account cost unknown, no inference | Requires pin, CSP and cache validation on adoption |
| Hosted edge | Actual account cost unknown, no inference | Requires ongoing headroom, logging, publisher and rollback checks. Blocked under V18 |
| Paid or overage-enabled hosting | Ineligible regardless of current usage | Excluded from the MVP |

### ADR-7 through ADR-9 · Proposed on 2026-12-31

| ID | Decision and reason | Rejected or deferred | Rollback and revisit |
|---|---|---|---|
| ADR-7 | Present one offline profile and a redacted release snapshot through existing owners. Host grants remain per effect | Arbitrary code, a generic proxy, exposing the operator plugin or an additional public server would expand authority. [Service bindings](https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/) fit existing private Worker calls only | Remove profile projection, keep host disabled. Revisit fixed GET only if a snapshot cannot answer a repeated task |
| ADR-8 | Use the existing skill store with an explicit manifest and pinned portable references. Eager metadata, lazy bodies | Copying the whole portable catalog into an MCP skill store loses owner and eligibility boundaries. Node filesystem access is an unsuitable package contract | Withdraw the extension and restore the prior verified index. Revisit for a second eligible guide |
| ADR-9 | Require strict cost proof and separate identity, data and recovery receipts. Unknown means blocked | Neither allowance margin nor product-wide alerts meet the operator’s requirement. An outage is a distinct observation | Retain the last safe release, keep upload disabled. Reopen only with current evidence |

## MVP

**Scope at `portable-capability-gateway-cloudflare@0.3.0`.** The smallest useful release lets an operator inspect availability offline and lets the host show a verified guide beside the eligible tool. Resolve release blockers before any production effect. F1–F4 have local evidence for the existing behavior. New criteria stay open.

| Workstream | Criteria | Evidence | Local rung | Delivered rung |
|---|---|---|---|---|
| Existing public reads and built configuration | V1, V2, V5, local V6, V9, V10 | E1–E6 | dev-proven | undocumented |
| Catalog, embedded reads and release proof | V3, V4, V7, V8 | E2, E4, E8 show gaps | spec-complete | undocumented |
| Profile, guide, cost admission and private evidence | V15–V19 | E4, E7–E13 establish baseline | spec-complete | undocumented |
| Static delivery, throttling and observation | V11–V14 | Historical CPU only | spec-complete | undocumented |

### Roadmap

With no validated buyer demand, prioritize observed release risks, then reuse of tested code. Each phase has a $0 ceiling and an advisory cap of 40,000 authoring tokens. Load guides and provider adapters only on demand. Estimates are active minutes, followed by maximum minutes, changed UTF-8 bytes and new runtime modules. Each authorized implementation uses its own owner lane. Keep every file below 600 lines and each chunk below 500,000 bytes. No new runtime dependency, paid feature, model token requirement or always-loaded prompt growth. Refresh estimates on drift. Stop after two alignment cycles without fewer blockers, with three cycles maximum.

| Order | Outcome and owner | Reuse and prerequisite | ETA / caps | Exit and failure action |
|---|---|---|---|---|
| P0 · Must | F11, F3, F4 · Gateway release | Extend T10 before T6. Emit the T8 snapshot from the release owner | 75 / 120 min, 28 kB, 0 | V7, V8, V18, V19. Block upload or mark missing data pending |
| P1 · Must | F1, F2 · Gateway data | Reconcile T2. Repair T3 separately with Commerce fixtures | 60 / 100 min, 22 kB, 0 | V1–V5. Hide unavailable routes, retain prior consumer pin |
| P1a · Must | F9 · Gateway discovery | T8 can proceed offline without P0. Use existing resolver, read allowlist and guide | 50 / 80 min, 18 kB, 0 | V15. Revert the projection if it grants access or duplicates policy |
| P1b · Must | F10 · Gateway guide | After V3, add manifest and injected reader to T7 and T9. Test in T5 | 75 / 120 min, 26 kB, 0 | V5, V6, V9, V10, V16. Leave extension absent on failure |
| P1c · Should | F7 · Gateway first, then Skills and consumers | Align OS projection and role filter. Reuse Skills refresh only for portable changes. Each consumer checks a protected pin | 40 / 65 min, 12 kB, 0 per owner | V17. Stop at first mismatch and retain last coherent pin set |
| P2 · Should | F5, F6 · Gateway host | Only on measured need, independently of account integration | 100 / 150 min, 40 kB, 1 | V11, V12. Restore Worker-first delivery and current limiter |
| P3 · Wait | Authorized release and observation · Release Engineering | P0, P1, P1a, P1b, independent review, green protected checks, authority and current proof | Wait for evidence change. Recheck once on that event | V7–V10, V13, V14, V18. Verify rollback on regression |

**Roadmap status on 2027-01-01.** P1a (F9) and P1b (F10) satisfied at HEAD — read
profile, `skills/list`, digest parity live and tested. P1c satisfied — OS and
role-filter alignment merged (PR #284, role round-trip tests). P0/P1 remain
release-scoped: code paths verified, but live observation and release authority are
still required before upload (P3). P2 stays deferred on measured need.

F8 stays deferred. The P0 tests and offline design can proceed while live release is blocked. A portable guide edit does not wait on an edge deployment, and no downstream adoption is implicit.

### Demo skeleton

| Feature | Hook 10 s | Probe 15 s | Reveal 25 s | Domain action 30 s | Close 10 s |
|---|---|---|---|---|---|
| F9 | Find the provider offline | Inspect host facts | See three permitted reads | Try an unbound fixture | Zero dispatches |
| F10 | Ask how to use a data tool | List skills | Open the public guide | Verify file and fixture result | Source and digest match |
| F11 | Inspect a release | Select a metered receipt | See missing cap | Check upload counter | Zero writes |

These are planned demonstrations. No timed trial or independent maturity assessment has run. The domain object is one attributed public-data result with its selected guide and source revision.

## GTM

**Pilot at `portable-capability-gateway-cloudflare@0.3.0`.** Start with the operator and existing public-data users, then test with a small-business researcher using a mobile assistant. The local reference browser and an existing host are the lowest-cost entry points. No new distribution service is required.

| Rank | Path to first dollar | Evidence needed | Cost and risk |
|---|---|---|---|
| 1 | Guided setup for an existing assistant using attributed local fixtures | Two of three new users complete the task unaided within three minutes. Ask whether assisted setup would save time and what they would pay | No serving model required. Track setup minutes, failed selections and repeat use |
| 2 | Hosted public-data integration for an organization | First prove use on a second occasion, willingness to pay and V13–V14 | Support, publisher terms and account-wide cost remain unknown. Do not offer yet |

Record hypothesis H1 before the pilot. If fewer than two succeed, revise selection or connection instructions once and retest before expanding. Distinguish local fixture completion from the live trial. Monetization is deferred. Neither stream has proven demand or a working sales mechanism. There is no evidence of recognized revenue or payment collected for this proposal. Price and market size are unknown. Compare saved support time with build and ongoing support effort before expanding. No payment or paid infrastructure is authorized.

## Coverage and continuity

`portable-capability-gateway-cloudflare@0.3.0` · Integration Engineering · 2026-12-31

| ID | Disposition | Source and gap | Next evidence |
|---|---|---|---|
| C01 | covered | PRD, observed operator friction | H1 |
| C02 | deferred | GTM, market unknown | Buyer interviews |
| C03 | covered | ADR and alternatives | Revisit on usage |
| C04 | covered | PRD, V1–V19 | Independent evaluation |
| C05 | covered | TAD, owner and interface map | V15–V17 |
| C06 | covered | T6–T10, privacy, cost and recovery | V18–V19 |
| C07 | covered | ADR-1–ADR-9 | Owner review |
| C08 | covered | MVP and E1–E13 | Open criteria above |
| C09 | deferred | GTM, adoption and retention unknown | Repeat use |
| C10 | covered | Owner matrix and roadmap | Refresh on pin drift |
| C11 | deferred | Publisher terms not re-reviewed | Before an offer |
| C12 | deferred | TCO and unit economics unknown | Pilot cost evidence |
| C13 | not-applicable | No capital action | Integration Engineering |
| C14 | covered | Deploy Boundary Register | Separate grant |
| C15 | not-applicable | No audience projection | Integration Engineering |
| C16 | covered | H1 and successor | Pilot decision |

All 16 have a disposition. Ten of 14 applicable items are covered, four deferred, two inapplicable. Coverage measures documentation only.

## Grounding — reference implementation

| Input | Pinned source or observation | Use and limits |
|---|---|---|
| Authoring | [Gateway reference `guideline/prd-tad-adr-mvp-gtm`](../references/README.md#guidelineprd-tad-adr-mvp-gtm) | The reference pins version 3.6.0 and its content digest |
| Gateway | `570c8291cfd1a8bba7c0a4786cc01a7c968021ca`, including `f21da2c` (#256) and `2c963c0` (#274) | [Parent](https://github.com/huijoohwee/agentic-gateway/blob/570c8291cfd1a8bba7c0a4786cc01a7c968021ca/docs/prd-tad-adr-mvp-gtm-agentic-gateway.md), [open data](https://github.com/huijoohwee/agentic-gateway/blob/570c8291cfd1a8bba7c0a4786cc01a7c968021ca/docs/open-data.md), [MCP](https://github.com/huijoohwee/agentic-gateway/blob/570c8291cfd1a8bba7c0a4786cc01a7c968021ca/docs/MCP.md), [portable refresh](https://github.com/huijoohwee/agentic-gateway/blob/570c8291cfd1a8bba7c0a4786cc01a7c968021ca/docs/portable-skills-refresh.md), [Worker](https://github.com/huijoohwee/agentic-gateway/blob/570c8291cfd1a8bba7c0a4786cc01a7c968021ca/docs/cloudflare.md) |
| Skills | `97ccda5f6f6c4313c3a2e1f093b1c8b46252b44a`, last catalog or body change `acdaca44e1ba2fcdd67eb8e9796086d66a0850de` | `.github/workflows/validate.yml` includes both catalogs since `25d8a22` (#97). The later OS pin is outside the content set |
| Agentic OS | Gateway dependency `322ae3833fdb0e80a633fecb0d4a4ec8393e3fec`, reference owner `322ae383` (**verified aligned 2027-01-01**, PR #284), inspected main `28fe7788044cc218f8c5cf7855f488f3a723a444` | The runtime dependency and the invocation catalog serve different purposes. Reference verification previously reported checkout drift (`bbbbe078`); reconciled by the pin. Reconcile only after comparing the affected content |
| Graph | `b5bf0eb7eaa7d0290c22351c918a7b50cf5ec3dc` | `scripts/production-gateway.mjs`, `mcp/openapi-import-runtime.js`, `canvas/src/features/panels/views/cloudflareAiGatewayMcpApiDocs.ts` and worker configurations. Other consumer refs appear in the owner matrix |
| Provider | Cloudflare plugin 1.0.4, read-only API metadata on 2026-12-31 and linked Cloudflare documentation. **Live leg on 2027-01-01:** `cloudflare-api` MCP connector (`mcp.cloudflare.com/mcp`), OAuth grant refreshed from the keychain, `whoami`/`docs`/`search` returned 200 | Worker settings, subdomain, traffic, specific version and Pages metadata. Account identity, binding values and credentials omitted except the `whoami` email used as the live-leg identity probe (E15). No writes |
| Prior sample | 2026-12-30 audit at `f4163d7`, 74 requests, CPU p50 5.9 ms, p75 19.6 ms, maximum 51 ms | Old distribution, no route split. [Worker limits](https://developers.cloudflare.com/workers/platform/limits/) motivate a new measurement. No inference about current p95 or billing |
| Historical reproductions | Weather redirect error, SingStat 403 without client identification, [OneMap search](https://www.onemap.gov.sg/apidocs/search) 401 without token | Retained as prior evidence only. No current endpoint replay or valid-token trial |

## Execution planning record — reference implementation

### 2026-12-31

| PRD-TAD-ADR-MVP-GTM | CID | RAO | Updated Date |
|---|---|---|---|
| `portable-capability-gateway-cloudflare@0.3.0` | C · metered receipt and skipped publisher check. I · prevent false approval. D · change T10 and T6 | R · Release Engineering. A · enforce proof before upload and record separate verdicts. O · V7, V8, V18, V19 | 2026-12-31 |
| `portable-capability-gateway-cloudflare@0.3.0` | C · mismatched catalog and consumer dates. I · keep one portable contract. D · fix T2 and T3 at source | R · Gateway Engineering. A · align builders, resources and profiles. O · V1–V5 | 2026-12-31 |
| `portable-capability-gateway-cloudflare@0.3.0` | C · hidden provider prerequisites. I · expose safe discovery. D · extend T8 | R · Gateway Engineering. A · publish one discoverable read profile. O · V15 | 2026-12-31 |
| `portable-capability-gateway-cloudflare@0.3.0` | C · Worker lacks guide. I · align local and edge. D · extend T7 and T9 | R · Gateway Engineering. A · stage eligible bytes and test digest parity. O · V5, V6, V9, V10, V16 | 2026-12-31 |
| `portable-capability-gateway-cloudflare@0.3.0` | C · divergent consumer pins. I · preserve offline meaning. D · retain exact refresh chain | R · Skills and consumer owners in sequence. A · validate the portable selection and consumer pin. O · V17 | 2026-12-31 |
| `portable-capability-gateway-cloudflare@0.3.0` | C · historical CPU sample. I · reduce device wait. D · measure before switching delivery | R · Integration Engineering. A · compare public assets and dynamic reads. O · V11–V14 | 2026-12-31 |

### 2027-01-01

| PRD-TAD-ADR-MVP-GTM | CID | RAO | Updated Date |
|---|---|---|---|
| `portable-capability-gateway-cloudflare@0.3.0` | C · recommendation parity unknown. I · avoid duplicate work. D · re-verify R1–R7 at HEAD `adeb66e` | R · Integration Engineering. A · record verified status, land R7 doc and run E2E. O · V1–V19 evidence (E14, E15) | 2027-01-01 |
| `portable-capability-gateway-cloudflare@0.3.0` | C · plugin-MCP surface untested live. I · prove authority boundary. D · refresh the keychain OAuth grant and call `whoami`/`docs`/`search` | R · Integration Engineering. A · run the live leg with zero writes. O · V15, plugin-MCP surface | 2027-01-01 |

## Evidence — reference implementation

Local checks below use Gateway `570c829` on Node 22.23.0 unless marked otherwise. E1, E2, E4 and E7 are groups within E6. E8, E11 and E13 used temporary probes outside the repository. Add regression cases to the named owners before implementation sign-off. These are authoring observations. No protected run, independent evaluation or deployment is claimed.

| ID | Named check or observed input | Result and limitation |
|---|---|---|
| E1 | `test/open-data-primitives.test.mjs`, `test/osm-businesses.test.mjs`, `test/social-posts.test.mjs` | Client fixtures pass, including redirect and identification cases |
| E2 | `test/open-data-tools.test.mjs`, `test/public-server.test.mjs` | Tool hiding and fixture auth pass. E8 shows a separate metadata failure |
| E3 | `node --test test/cloudflare-runtime.mjs` | 6/6 pass. Four publisher tools use intercepted fixtures. No remote Worker or publisher contacted |
| E4 | `test/cloudflare-deployment.test.mjs`, `test/cloudflare-free-plan.test.mjs` | Current behavior passes, including the two cases that need stricter acceptance in V7 and V18. **2027-01-01: superseded for V18** — `test/cloudflare-free-plan.test.mjs` asserts metered and quota-only proofs fail closed (E14) |
| E5 | `npm run references:check -- --owners <workspace>` | 64 references verified against pinned Git objects. Baseline reported OS checkout drift; **reconciled 2027-01-01** — dependency and owner pin agree at `322ae383` (PR #284) |
| E6 | `npm test` including preset and reference checks | 770/770 passed at the audit baseline; **776/776 at HEAD `adeb66e` (2027-01-01, E14)**. 30 presets and 64 packaged references verified. No runtime dependency added |
| E7 | `test/resolver.test.mjs`, `test/mcp-server.test.mjs`, `test/mcp-skills.test.mjs`, `test/reviewed-api-tools.test.mjs` | Local transport, guide and refusal cases pass. No real account session via Gateway proven |
| E8 | Supplemental built-Worker probe using the T5 fixture harness and modern `2026-07-28` headers | Baseline probe: `skills/list` returned HTTP 404 with RPC −32601 because no extension was advertised then. **2027-01-01: superseded** — `server/discover`, `skills/list` and `skill://` reads are live and tested (mcp-skills, cloudflare-runtime; E14). OneMap resource `mixed-free` versus catalog `free-api-key` remains an open data-path alignment item |
| E9 | Plugin GETs for scripts, Gateway deployments and version, settings, subdomains, Pages projects and spend policies | T4 table and owner matrix. Billing 403, missing `billing:read`. No provider writes. Actual account cost and headroom unknown |
| E10 | Skills `npm run check` and `npm test` from an isolated archive of `97ccda5` | Both catalogs verified, 29/29 tests pass including sparse checkout. No live refresh job triggered |
| E11 | Synthetic Graph draft and Gateway reviewed-read fixture, no network | Security requirement blocked. Plain GET draft non-executable. Missing proof sent zero requests. A host-reviewed fixture 403 returned `isError: false` with body and status, so V19 must validate both layers |
| E12 | `npm run test:browser`, local browser, plus Node registry probes | Desktop and iPhone 13 Chromium profiles pass offline role-to-skill navigation. Core list by owner returns 12. A prior `kind: agent` failure (−32602) was closed by the role-filter fix verified in `test/cloudflare-interop.test.mjs` and `test/reference-view.browser.mjs`. Simulated WebMCP lists 10 offline tools. Unbound Tier 2 returns `HOSTED_MCP_NOT_CONFIGURED` |
| E13 | In an isolated copy set only the OS reference owner to the installed dependency SHA. Run `references:build` and `references:check` with local Git owners. Compare source, owner and digest as in `tools/reference-view.mjs` | 64 verified, browse JSON 147,286 → 150,142 bytes. Four new matches for accounting-review, build-prd-core, build-prd-product and web-app. 41 → 42 invocation entries. No tracked pin changed |
| E14 | **2027-01-01 E2E:** `cloudflare-runtime.mjs` real build + Miniflare; full `npm test`; agentic-os Cloudflare adapters; agentic-skills suite | Runtime 6/6, Gateway 776/776, OS adapters 26/26, skills 31/31. `.cloudflare/` removed; tree clean. Confirms R1–R5, R7 at HEAD `adeb66e` |
| E15 | **2027-01-01 live leg:** refresh keychain `cloudflare-api` OAuth grant; `whoami`/`docs`/`search` at `mcp.cloudflare.com/mcp` | Refresh 200; `whoami` → user `huijoohwee@live.com`; `docs` → Subrequests Limit changelog; `search` → 84 workers endpoints. Plugin-MCP surface live; no writes |

## Findings, readiness and cost — reference implementation

| Finding type | Severity | Rule anchor | Artifact reference | Evidence excerpt | Remediation and owner |
|---|---|---|---|---|---|
| unimplemented-guideline | major | PAG-037, timed clean-environment validation | V14 | No user trial | Product owner runs H1 before sign-off |
| unimplemented-guideline | major | PAG-103, independent evidence and demonstration | MVP and E1–E13 | No independent evaluation or timed demo | Integration Engineering submits the scoped candidate and demonstration to the evaluator |

This bounded review covers evidence, continuity and the specified interfaces. It does not certify complete guideline conformance. Two known documentation findings remain major. V7, V8 and V18 remain release blockers alongside the other P3 prerequisites. Combined enhancement readiness is `spec-complete` locally and `undocumented` for delivery.

The lockfile records `cf` under MIT or Apache-2.0, the Vite plugin and Miniflare under MIT, and workerd under Apache-2.0. The audit added no service, dependency or runtime module and made no provider writes. Actual provider cost is unknown. The operating ceiling remains $0.

**Successor.** Gateway release owner takes P0 first. Gateway discovery and catalog owners may develop offline fixtures within their scopes. On a failed check, keep the prior verified artifact and name the missing evidence. Reopen delivery only after the relevant grant or proof changes.
