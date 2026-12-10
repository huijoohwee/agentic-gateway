# Cross-Repo Integration Audit — TikTok for Business

Audit date: 2026-12-10, Asia/Singapore. Evidence cutoff: 14:00 +08:00.

## Verdict

**START completed. Audit completed. No TikTok for Business (TikTok Marketing API / Ads API / Pixel) integration exists in any of the audited repositories at the audited revisions.**

The audited stack has well-established integration patterns (hosted MCP provider bindings, REST wire profiles, OAuth/API-key credential models, $0 per-call reservations) that could support a TikTok for Business connector, but no such connector, profile, schema, or test exists today.

agentic-graph has a BytePlus (ByteDance cloud platform) integration for media generation (chat, image, video). BytePlus is a separate product from TikTok for Business; its endpoints, auth, and tool surface do not establish TikTok Ads API compatibility.

No application source, credentials, connector settings, remote workspace, or deployment was changed. This report is the only authored repository file. No commit, push, merge, deployment, paid inference, API call, or remote mutation was performed.

## START and evidence scope

- Audited repositories: `agentic-gateway`, `agentic-database`, `agentic-base`, `agentic-sheets`, `agentic-graph`.
- Exact source revisions:
  - agentic-gateway: `d3896abf4459a527963934060667244011dee2d5`
  - agentic-database: `1f01f6d023f783e86300082f8147c4f4016169c9`
  - agentic-base: `cef5851df13f1b9df233a10f9ed3933ab203ffdc`
  - agentic-sheets: `ee5cb182be1024178945181522c8e518ebb749b0`
  - agentic-graph: `53a50c7043de0816fed270824cdbb5483bd5f1ae`
- Canonical checkouts: clean (agentic-sheets has an untracked `.local-plans/` directory, unrelated to this audit).
- Harness: each repo's installed, pinned `agentic-os`.
- Method: source review across all five repos; provider/connector/profile/schema enumeration; pattern analysis against existing integrations (cloudflare, supabase, byteplus-supabase, google-maps, moomoo, stripe, hitpay, lark-base, github, open-data).
- The user-referenced `tiktok-ads` skill (`skill://tiktok-ads?type=5&id=304453634065`) is not installed in this environment and was not available as a skill. TikTok for Business API requirements below are drawn from the public Marketing API surface (campaign/ad/audience/reporting/pixel endpoints, OAuth 2.0 client credentials, `https://business-api.tiktok.com/open_api/v1.3/`).

This audit is local source review and pattern analysis. It is not a deployed security certification or a live API qualification.

## Repo-by-repo status

| Repository | Role | TikTok for Business integration | Relevant existing patterns |
|---|---|---|---|
| agentic-gateway | MCP mediation + native connectors | **None** | `connectors/hosted-mcp.mjs` provider binding; `connectors/moomoo-*.mjs` REST wire profiles; `connectors/stripe-payment-link.mjs` OAuth/key model; `connectors/profiles.json` capability profiles |
| agentic-database | SQLite-backed base engine (read/write CRDT) | **None** | `src/index.mjs` `openDatabase({authorize, limits})`; principal-scoped execution; could store TikTok campaign/ad entities as base records |
| agentic-base | React UI primitives (table, kanban, calendar, dashboard, sheets) | **None** | Table/kanban/dashboard views could render TikTok campaign/ad/audience/report data; no TikTok-specific widgets |
| agentic-sheets | Spreadsheet formula + workbook engine | **None** | Formula/model/facade/exchange/storage could compute TikTok ROI/budget pacing; no TikTok-specific functions or imports |
| agentic-graph | Knowledge graph + canvas + Cloudflare workers + commerce | **None (TikTok Ads)**; has **BytePlus media generation** | `canvas/src/features/chat/byteplusRunGeneration.ts` (BytePlus chat/image/video); Cloudflare workers for payment/marketplace/travel; MCP server runtime |

## Findings, ordered by remediation priority

### F1 — P1 integration blocker: no TikTok for Business provider binding exists

**Evidence:** `connectors/hosted-mcp.mjs:30-92` supports exactly four providers: `cloudflare`, `supabase`, `byteplus-supabase`, and `google-maps`. Any other provider string throws `MCP_UNKNOWN_PROVIDER`. `mcp/tools.mjs` Tier 2 `gateway.hosted_mcp.call_readonly` allowlist enumerates only those four. `connectors/profiles.json` has no TikTok entry.

A case-insensitive search for `tiktok`, `byte.?dance`, `ads\.tiktok`, `business\.tiktok` across all five repos returned **zero** TikTok-for-Business matches. The only ByteDance-related code is BytePlus media generation in agentic-graph, which targets BytePlus AI endpoints (`CHAT_BYTEPLUS_*_PATH`), not the TikTok Marketing API.

**Impact:** the gateway cannot represent or route any TikTok for Business operation (campaign management, ad creation, audience management, reporting, pixel/conversion events). Clients cannot discover a TikTok tool through any existing profile.

**Recommended acceptance criteria:**
- A separate explicit `tiktok-ads` provider identity in `connectors/hosted-mcp.mjs`, distinct from `byteplus-supabase` (different endpoint, auth, scope, tool set).
- Exact TikTok Marketing API endpoint (`https://business-api.tiktok.com/open_api/v1.3/` or current version).
- Host-owned OAuth 2.0 client credentials (`app_id`, `app_secret`, `access_token`) via the `reserve` grant — never stored in env vars or config, consistent with F4 from the Dola/BytePlus audit.
- Strict scope validation: `advertiser_id` required and injected into every call; reject conflicting business arguments.
- Tool allowlist bounded to read-only discovery first (e.g. `campaign/get`, `ad/get`, `report/integrated/get`); mutating tools (`campaign/create`, `ad/update`, `audience/delete`) gated behind explicit host write approval.
- A `connectors/profiles.json` entry describing the capability, routes, requirements, and losses.

### F2 — P2 scope and auth model gap: TikTok requires advertiser-scoped OAuth

**Evidence:** Existing hosted-MCP providers use either a fixed host endpoint (cloudflare, supabase, byteplus-supabase) or per-call project identity (google-maps). None implement the TikTok Marketing API model where:
- Authentication is OAuth 2.0 client credentials (long-lived `access_token` obtained from `app_id` + `app_secret`).
- Every business API call requires an `advertiser_id` query/header parameter scoping the call to a specific ad account.
- Rate limits are per-advertiser and per-endpoint.
- Pagination uses `page`/`page_size` with a `total_count` response field.

The moomoo REST connectors (`connectors/moomoo-market-rest.mjs`, `moomoo-rest-wire.mjs`) demonstrate the closest existing pattern: route tables, request builders, wire-number projection, and pagination. They do not, however, implement OAuth token acquisition/refresh or advertiser scoping.

**Impact:** a TikTok connector cannot reuse the hosted-MCP binding as-is. It needs either a new provider branch in `hosted-mcp.mjs` (if TikTok exposes an MCP server) or a dedicated REST connector (like moomoo) with OAuth lifecycle and advertiser scoping.

**Recommended approach:** If TikTok for Business offers an MCP server, follow the `hosted-mcp.mjs` provider pattern. If only the REST Marketing API is available, follow the moomoo REST connector pattern: route table, request builder, response projection, per-call `reserve` grant for the bearer token, and `advertiser_id` injection. Implement token caching/refresh server-side; never expose the `app_secret` to callers.

### F3 — P2 data persistence gap: no schema for TikTok entities

**Evidence:** `agentic-database/src/index.mjs` exposes a generic `openDatabase({authorize, limits})` backed by SQLite (`src/sqlite.mjs`) and the base CRDT engine from `@agentic-base/views-react`. There is no schema, table, migration, or seed for TikTok entities (campaigns, ad groups, ads, audiences, pixels, reports, conversion events).

`agentic-base` table/kanban/dashboard views are generic and data-driven; they can render any record shape but have no TikTok-specific column definitions, filters, or aggregations.

`agentic-sheets` formula engine has no TikTok-specific functions (e.g. `TIKTOK_ROI`, `TIKTOK_PACING`); it operates on in-memory workbook cells only.

**Impact:** even with a gateway connector, there is no canonical storage layer for TikTok data, no UI for browsing/managing campaigns, and no spreadsheet functions for ad-hoc analytics. Data would pass through transiently with no persistence or audit trail.

**Recommended acceptance criteria:**
- Define a TikTok entity schema in agentic-database (or a dedicated projection) with advertiser-scoped tables for campaigns, ads, audiences, and report snapshots.
- Add read-only table/kanban views in agentic-base for campaign/ad/audience browsing.
- Add optional spreadsheet functions in agentic-sheets for budget pacing, ROI, and conversion-rate calculations sourced from agentic-database records.
- All writes (campaign creation, budget edits) go through the gateway connector with host approval, never through direct database mutation.

### F4 — P2 cost and budget enforcement gap: TikTok Ads has real spend

**Evidence:** All existing gateway connectors enforce a `$0` hard cap via the `reserve` grant contract (`connectors/hosted-mcp.mjs:305-309`: `grant.freeTier === true && grant.providerHardCapUsd === 0 && grant.reservedCalls === 1`). This works for read-only and free-tier services.

TikTok for Business involves **real ad spend**. Campaign budgets, bid amounts, and ad delivery incur actual charges. The existing `$0` reservation model would either (a) block all mutating TikTok operations, or (b) be bypassed in an unsafe way.

**Impact:** adding a TikTok mutating connector without reworking the cost model risks unauthorized ad spend. The current reservation contract assumes free-tier calls only.

**Recommended approach:**
- Keep all read-only TikTok discovery tools under the existing `$0` reservation model (API calls to `campaign/get`, `report/integrated/get` are free; they just return data).
- For mutating tools (`campaign/create`, `ad/update`, budget changes), introduce a separate budget-authorized reservation that requires an explicit host-approved spend cap per call. Do not reuse the `freeTier: true` path.
- Never let a caller-supplied budget value bypass the host reservation. The host's `reserve` function must verify the requested spend against an authorized budget before granting the bearer token.
- Surface spend warnings in the agentic-base dashboard and agentic-sheets pacing functions.

### F5 — P3 UI/analytics gap: no TikTok dashboard or visualization

**Evidence:** agentic-graph has rich canvas, geospatial, and travel-commerce visualization surfaces. agentic-base has dashboard, table, and kanban views. Neither has a TikTok marketing dashboard, campaign funnel visualization, ad performance chart, or audience overlap view.

**Impact:** even with data flowing through the gateway and database, there is no purpose-built UI for marketers to analyze TikTok campaign performance.

**Recommended approach:** Start with a read-only campaign performance table in agentic-base backed by agentic-database records. Add chart widgets (spend over time, CTR, CPC, conversion rate) using the existing d3 dependency in agentic-base. Defer complex canvas/XR visualization until the data layer and gateway connector are qualified.

### F6 — P3 qualification gap: no live TikTok API evidence

**Evidence:** This audit is source-only. No live TikTok API call was made (no credentials, no authorization, no network access attempted). No `tools/list`, schema discovery, or end-to-end read was performed.

**Impact:** No claim can be made about TikTok API compatibility, rate limits, pagination behavior, or response shapes until a live qualification is performed with authorized credentials.

**Recommended acceptance criteria (live, after F1-F4):**
- Authorize a dedicated TikTok for Business app with `app_id`/`app_secret` and a test advertiser account.
- Verify OAuth client-credentials token acquisition and refresh.
- Capture the full `campaign/get` and `report/integrated/get` response schemas.
- Perform one bounded read-only call (e.g. list campaigns for a test advertiser) and verify the gateway envelope surfaces it correctly.
- Verify `advertiser_id` scoping and rate-limit headers.
- Do not perform any mutating call during qualification.

## Existing integration patterns that would support TikTok

### Pattern A — Hosted MCP provider binding (if TikTok offers MCP)

Source: `connectors/hosted-mcp.mjs:30-92, 268-329`.

```
bindProvider(binding) → {provider, scope, endpoint, tools, reserve}
toolArguments(binding, tool, args) → admitted arguments with scope injection
authHeaders(binding, grant) → Authorization header
callTool(request) → reserve grant → fetch endpoint → readReply
```

To add TikTok: add a `tiktok-ads` branch in `bindProvider` with `{provider, advertiser_id, reserve}`, construct the TikTok MCP endpoint, define the tool allowlist, inject `advertiser_id` in `toolArguments`, and send the reserved bearer token in `authHeaders`.

### Pattern B — REST wire connector (if only the REST API is available)

Source: `connectors/moomoo-market-rest.mjs`, `connectors/moomoo-rest-wire.mjs`, `connectors/moomoo-market-rest-routes.mjs`.

```
route table: tool → "METHOD /path"
buildMoomooSessionArguments(tool, inputs) → validated request
readWire(response) → projected typed result
completePage(response) → pagination cursor
```

To add TikTok: create `connectors/tiktok-ads.mjs` with a route table for `campaign/get`, `ad/get`, `report/integrated/get`, etc.; request builders that inject `advertiser_id` and validate filters; response projection; and pagination via `page`/`page_size`/`total_count`. Wire the bearer token through the `reserve` grant.

### Pattern C — Provider capability profile

Source: `connectors/profiles.json` (entries for hyperframes, moomoo, hitpay, stripe, google-maps, github, open-data, lark-base).

Each profile declares `id`, `owner`, `operation`, `input`, `output`, `mode`, `fidelity`, `locality`, `features`, `losses`, `routes`, `requirements`, `schemaDigest`, `revision`. A TikTok profile would follow this structure.

### Pattern D — Principal-scoped database

Source: `agentic-database/src/index.mjs`.

```
openDatabase({filename, authorize, limits}) → {execute(principalId, request), close}
```

The `authorize` function enforces per-principal access. TikTok records could be stored with `advertiser_id` as a scope dimension enforced by `authorize`.

## Summary of findings

| # | Priority | Status | Summary |
|---|---|---|---|
| F1 | P1 | OPEN | No TikTok for Business provider binding or connector in any repo |
| F2 | P2 | OPEN | No OAuth client-credentials + advertiser-scoped auth model |
| F3 | P2 | OPEN | No database schema, UI views, or spreadsheet functions for TikTok entities |
| F4 | P2 | OPEN | $0 reservation model incompatible with real ad spend; needs budget-authorized mutating path |
| F5 | P3 | OPEN | No TikTok marketing dashboard or performance visualization |
| F6 | P3 | OPEN | No live TikTok API qualification performed |

## Recommended next work — not executed

1. **Decide the integration surface**: Does TikTok for Business expose an MCP server (use Pattern A) or only the REST Marketing API (use Pattern B)? This determines the connector shape.
2. **Add the read-only connector** (F1 + F2): implement `tiktok-ads` provider binding or REST connector with OAuth client-credentials, `advertiser_id` injection, and a read-only tool allowlist (`campaign/get`, `ad/get`, `report/integrated/get`). Keep the existing `$0` reservation model for reads.
3. **Add the provider profile** (F1): register the TikTok capability in `connectors/profiles.json` with routes, requirements, and losses.
4. **Design the budget-authorized mutating path** (F4): extend the `reserve` grant contract to support a host-approved spend cap for mutating TikTok operations. Do not ship mutating tools until this is qualified.
5. **Define the data schema** (F3): add TikTok entity tables to agentic-database with advertiser scoping; add read-only table/kanban views to agentic-base.
6. **Live qualification** (F6): with authorized test credentials, verify OAuth, schema, pagination, rate limits, and one bounded read-only call.
7. **UI layer** (F5): add a campaign performance dashboard and optional spreadsheet pacing functions.

No remediation is claimed as completed. No lane was created or landed; this audit is a read-only source review.

## Evidence references and limits

Repository references above are source paths and line ranges at the exact audited SHAs. They are local inspection evidence, not claims of a live deployed integration.

TikTok for Business API requirements are drawn from the public Marketing API documentation surface (OAuth 2.0 client credentials, `advertiser_id` scoping, campaign/ad/audience/report/pixel endpoints). They were not verified against a live account because no credentials or authorization were available in this environment. The user-referenced `tiktok-ads` skill was not installed; its requirements, if different from the public API surface, must be reviewed before implementation.
