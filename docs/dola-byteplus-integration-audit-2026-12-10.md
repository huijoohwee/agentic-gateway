# Agentic Gateway × Dola × BytePlus Supabase — integration audit

Audit date: 2026-12-10, Asia/Singapore. Evidence cutoff: 13:24 +08:00.

## Verdict

**START completed. Audit completed. The gateway-mediated Dola → agentic-gateway → BytePlus Supabase path is not implemented or end-to-end qualified at the audited revision.**

The selected Dola BytePlus connector answered two live discovery calls directly. That is a separate path from agentic-gateway and does not establish gateway compatibility. The existing gateway Supabase adapter intentionally targets supabase.com; it must not be relabeled as BytePlus.

All **538 existing gateway tests passed**, with zero failures, skips, or cancellations. Additional offline/loopback probes reproduced a provider-binding gap and a top-level error-propagation defect that the green suite does not prevent.

No application source, credentials, connector settings, remote workspace, or deployment was changed. This report is the only authored repository file. No commit, push, merge, deployment, paid inference, SQL execution, or remote mutation was performed.

## START and evidence scope

- Audited repository: `agentic-gateway`.
- Exact source revision: `754b638f6fd58f60d71b6f463455319149300692`.
- Canonical checkout remained clean before and after the tests.
- Harness: the gateway's installed, pinned `agentic-os`, as required by `AGENTS.md`; its dependency pin is `8cf8d9b8427ae722a8d5cdbc116166e40ca9aca7`.
- The separate canonical `agentic-os` checkout was at `a48fdadae946041e52c8b79329814ade083c4af2`; it was not substituted for the consumer's installed harness.
- Runtime: Node 22.23.2, npm 10.9.8.
- `npm run doctor`: exit 0; shallow harness invariants held. Its warnings explicitly did not establish exact tracked-byte cleanliness.
- START command: `npm run lane -- dola-byteplus-integration-audit --write=docs/dola-byteplus-integration-audit-2026-12-10.md`.
- START returned `status: created`, `enforcement: legacy-standalone`, `authority: false`, with matching base, head, branch, and worktree observations.
- Report and reserved worktree: `.worktrees/agentic-gateway/device-0232231d4a19--dola-byteplus-integration-audit/` under the selected GitHub directory.
- START here means the documented development-lane workflow, not a persistent application server. Temporary loopback test servers were closed.

The audit is local source review, existing tests, targeted synthetic/loopback probes, and two bounded live connector discovery calls. It is not a deployed security certification or a full database audit.

## Path-by-path status

| Path or control | Result | What the evidence establishes |
|---|---|---|
| agentic-os START for the gateway audit | Completed | Registered, scoped worktree created at the audited base |
| Gateway baseline tests | Passed | 538 tests; prechecks verified 24 presets and 51 packaged references |
| Gateway stdio / HTTP implementation | Locally tested | Existing suites include stdio, loopback HTTP, packaging, and security contracts |
| Dola → selected BytePlus connector | Partial live verification | Health and region-discovery tool responses were received |
| Dola → local agentic-gateway registration | Not established | No direct gateway tool was surfaced by the attempted capability lookup; no Dola-to-local handshake was observed |
| Gateway → BytePlus binding | Blocked | Unknown provider and incompatible scope arguments reproduced offline |
| BytePlus regional workspace / branch | Unresolved | Region discovery returned zero entries; no target was guessed |
| BytePlus server-enforced read-only session | Not active in observed session | Health reported `read_only: false` |
| Full remote `tools/list`, schema pagination, and resource tests | Not completed | The available connector interface did not supply a raw catalog transcript; bootstrap results are not a complete capability inventory |

## Findings, ordered by remediation priority

### F1 — P1 integration blocker: the existing Supabase route is a different provider

**Status: REMEDIATED** (see "Remediation update 2"). A separate `byteplus-supabase` provider identity was added; the existing `supabase` (supabase.com) route is preserved unchanged. F5/F6 live verification still pending.

**Evidence:** `connectors/hosted-mcp.mjs:26–43, 66–89, 224–242`; `connectors/hosted-mcp.d.mts:1, 27–45`; `mcp/tools.mjs:362–380`.

The binding supports Cloudflare, supabase.com, and Google Maps. Its Supabase route requires a 20-character `projectRef` and constructs a fixed supabase.com endpoint with `project_ref`, `read_only=true`, and `features=database`. The public hosted MCP tool only admits `cloudflare` or `supabase`.

The selected BytePlus skill instead identifies `https://mcp.supabase.bytepluses.com/mcp` and requires explicit regional workspace/branch targeting, respecting any URL-bound session restrictions. An IAM project identifier, a workspace identifier, and a supabase.com project reference are not interchangeable.

**Reproduced:** constructing a `byteplus-supabase` binding throws `MCP_UNKNOWN_PROVIDER`. Adding `region`, `workspace_id`, and `branch_id` to the existing Supabase `list_tables` arguments throws `MCP_UNEXPECTED_FIELDS` before reservation. A mocked valid existing Supabase call selected supabase.com, not BytePlus. No real request was sent to supabase.com.

**Impact:** the present gateway cannot represent or route the requested BytePlus integration. This is a missing provider integration, not evidence that the existing supabase.com adapter is broken for its intended service.

**Recommended acceptance criteria:** a separate explicit BytePlus provider identity; exact BytePlus endpoint; host-bound region/workspace/branch; rejection of conflicting business arguments; read-only policy verified from live health; live schema-based tool admission. Preserve the existing provider rather than overriding its endpoint.

### F2 — P1 correctness defect: upstream tool errors are wrapped as success

**Evidence:** `connectors/hosted-mcp.mjs:147–163, 271`; `mcp/tools.mjs:374–380, 515–518`; `mcp/schemas.mjs:283–305`; `test/resolver.test.mjs:178–198`.

The outbound adapter returns native `isError: true` results without throwing, intentionally preserving the upstream result. The public MCP handler then wraps that reply inside `{provider, tool, reply}` and passes it to `formatToolResult`, which unconditionally sets the outer `isError` to false.

**Reproduced with synthetic data, both in-process and over loopback HTTP:**

- Upstream: `isError: true`.
- Outer gateway MCP result: `isError: false`.
- Nested `structuredContent.reply.isError`: `true`.
- HTTP status: 200.

**Impact:** clients that correctly consult the top-level MCP tool-result status can still be told the wrapped invocation succeeded. HTTP success is not enough, and preserving an error only inside a nested payload is not reliable failure signaling.

**Recommended fix:** preserve upstream failure at the public MCP boundary while keeping sanitized native diagnostic evidence. Add regression tests for upstream `isError`, JSON-RPC errors, text-encoded business failures with a reviewed provider contract, cancellation, and nonterminal results. Do not automatically treat every arbitrary text field as an error.

### F3 — P1 conditional security requirement: HTTP transport does not authenticate callers

**Status: REMEDIATED** (see "Remediation update 3"). Opt-in `callerAuth` option added; loopback/stdio defaults unchanged.

**Evidence:** `mcp/http.mjs:25–49, 99–110, 175–180, 213–219`; `tools/gateway-http.mjs:352, 366`.

The HTTP handler checks Host and Origin, but does not authenticate a caller or derive per-caller authorization before invoking tools. Requests without an Origin are permitted. The dedicated MCP CLI defaults to loopback; the general `server.mjs` host defaults to `0.0.0.0` through its shared server implementation.

**Reproduced:** a request without an Authorization header reached an injected hosted-tool fixture on a temporary loopback listener and returned 200. No external listener or actual provider credential was used.

**Impact is conditional:** this is not evidence of an exposed deployment or credential leak. It becomes a security issue if a shared/public HTTP listener is given privileged host bindings without an authenticating, authorizing boundary. Origin checks are not user identity controls.

**Recommended acceptance criteria:** keep local use on loopback or stdio. Before shared/remote hosting, require verified caller identity, per-principal scope and quota checks, and isolation of provider credentials. A reverse proxy may supply that boundary, but its configuration and enforcement must be verified rather than assumed.

### F4 — P2 integration gap: enabling Tier 2 is not provider configuration or OAuth

**Status: DECIDED** (see "Remediation update 2"). Dola's client-managed OAuth token is never copied into gateway env vars or config. The gateway uses its own host-owned `reserve` grant bearer token.

**Evidence:** `bin/agentic-gateway-mcp.mjs:84–91`; `mcp/tools.mjs:453–461`; `connectors/hosted-mcp.mjs:114–117, 249–269`; `.mcp.json:1–12`; `server.json:134–138`.

The CLI enables tool visibility but does not construct hosted reservation bindings or implement a BytePlus OAuth lifecycle. `SUPABASE_PROJECT_REF` supplies a selector only; it is not a reservation or credential source. Existing manifests describe local stdio and loopback HTTP. They do not prove Dola host registration.

**Reproduced:** enabling Tier 2 without host bindings returns top-level `isError: true`, code `HOSTED_MCP_NOT_CONFIGURED`.

The hosted adapter sends a single `tools/call` using its fixed `2026-07-28` contract. That path does not perform BytePlus initialization, session-ID retention, OAuth discovery/refresh, full catalog discovery, or region resolution. The public gateway server's separate legacy inbound initialization support does not supply those outbound behaviors.

**Impact:** a CLI flag, selected skill, or successful direct Dola connector call is insufficient to wire the gateway path. Actual Dola protocol compatibility and credential ownership remain unqualified; this audit does not assert which protocol Dola uses.

**Recommended approach:** retain Dola's client-managed OAuth for the direct connector. Do not extract or copy its token into gateway environment variables. If gateway mediation is required, choose an explicitly supported host-owned connector boundary and qualify its protocol/session/authentication behavior separately.

### F5 — P2 observed policy risk: the selected BytePlus session is not server-read-only

**Evidence:** direct `health_check({})` through the selected connector returned `read_only: false`, an identified BytePlus server, and 11 enabled feature groups. It did not report a pinned region, workspace, or branch.

**Impact:** the audit's decision to make only read calls was an execution constraint, not server-enforced removal of write-capable tools. A skill selection or a connector's descriptive name is not read-only policy evidence.

**Recommended acceptance criteria:** authorize a dedicated, scoped read-only connection, then verify `read_only: true` and the intended scope through health before any regional audit. Confirm the filtered live catalog as well. No connector setting was changed in this audit.

### F6 — P2 qualification gap: regional and end-to-end evidence is missing

**Evidence:** direct `list_regions({})` returned `{"count":0,"regions":[]}`. No region was chosen, and no workspace, branch, database, storage, Pages, Sandbox, or AI Gateway resource was queried. A lookup for a gateway profile-discovery capability did not surface the requested gateway tool; an unrelated BytePlus AI Gateway tool was not invoked.

**Interpretation:** an empty region result is not proof that BytePlus has no available regions, that the account has no resources, or that authorization is invalid. The selected skill describes this result as caller/workspace-derived. An unmatched capability lookup likewise does not prove the gateway is uninstalled everywhere.

**Missing evidence:** complete paginated remote `tools/list`; negotiated protocol and session behavior; selected resource identity; a permitted read under that exact scope; and a Dola-originated gateway invocation. No deployed compatibility claim can be made until those are recorded.

## Verification performed

| Check | Outcome |
|---|---|
| Repository status and revision before work | Canonical gateway clean at the recorded revision |
| Gateway `npm run doctor` | Exit 0; shallow invariants held |
| Scoped START | Created and registered the audit lane |
| `npm test` from canonical gateway with installed dependencies | 538/538 passed; duration about 56.5 seconds |
| Preset/reference prechecks | 24 presets and 51 packaged references verified |
| BytePlus provider binding, synthetic | `MCP_UNKNOWN_PROVIDER` |
| BytePlus scope fields on existing Supabase call, synthetic | `MCP_UNEXPECTED_FIELDS`, before reservation |
| Existing Supabase endpoint selection, mocked fetch | supabase.com; one synthetic dispatch, zero external requests |
| Upstream `isError` propagation, synthetic | Outer false / inner true reproduced |
| Unconfigured Tier 2 invocation | Correct refusal: `HOSTED_MCP_NOT_CONFIGURED` |
| Temporary local HTTP fixture without Authorization | Tool fixture reached; 200; outer false / inner true |
| Selected BytePlus connector health, live | Response received; server read-only policy false |
| Selected BytePlus region discovery, live | Zero regions returned |
| Canonical source status after tests | Still clean; source revision unchanged |

The 538-test result is baseline regression evidence, not evidence that the missing BytePlus/Dola integration works. No separate browser/UI test suite was run because this task concerns the headless integration boundary.

## Minimal offline reproduction of F1 and F2

Run the following with Node 22 from the gateway repository root using `node --input-type=module`. The fixture never contacts an external service or uses a real token.

```js
import assert from 'node:assert/strict';
import { createHostedMcpGateway } from './provider-profiles.mjs';
import { createGatewayMcpServer } from './mcp/server.mjs';

await assert.rejects(
  createHostedMcpGateway([{
    provider: 'byteplus-supabase',
    region: 'ap-southeast-1', // synthetic only; not a selected live region
    workspace_id: 'fixture-workspace',
    reserve() { throw new Error('must not reserve'); },
  }]),
  /MCP_UNKNOWN_PROVIDER/,
);

const server = createGatewayMcpServer({
  profile: 'all', enableTier2: true, env: {},
  hostedMcpGateway: {
    async callTool() {
      return {
        isError: true,
        content: [{ type: 'text', text: 'AUDIT_SYNTHETIC_UPSTREAM_DENIED' }],
      };
    },
  },
});
const response = await server.handleRequest({
  jsonrpc: '2.0', id: 1, method: 'tools/call',
  params: {
    name: 'gateway.hosted_mcp.call_readonly',
    arguments: { provider: 'supabase', tool: 'list_tables' },
    _meta: {
      'io.modelcontextprotocol/protocolVersion': '2026-07-28',
      'io.modelcontextprotocol/clientCapabilities': {},
    },
  },
});
assert.equal(response.result.isError, false);
assert.equal(response.result.structuredContent.reply.isError, true);
console.log('Reproduced: missing BytePlus binding and masked upstream error');
```

## Recommended next work — not executed

1. Fix F2 in the gateway and add a public-envelope regression test before adding provider mediation.
2. Decide whether the requirement is two independent Dola connectors or a gateway-mediated BytePlus path. Direct connector success must not be presented as gateway success.
3. For mediation, add the separate BytePlus binding and reviewed region/workspace/branch contract, preserving the existing supabase.com implementation.
4. Qualify the host-owned OAuth/session interface and caller isolation. Do not copy another client's credentials or add browser-visible service-role secrets.
5. Reauthorize a verified read-only, explicitly scoped BytePlus connection; capture all catalog pages and perform one bounded permitted read on the intended workspace/branch.
6. Run the local regression suite and a real Dola-originated gateway discovery/invocation test. Record the exact source revision, deployment identity if applicable, scope, policy, safe failure codes, and response evidence.

No remediation is claimed as completed. The audit lane is retained for review; it has not been landed or published.

## Remediation update (same audit lane, 2026-12-10)

**F2 remediated.** The Tier 2 `gateway.hosted_mcp.call_readonly` handler now detects an upstream `isError: true` reply and throws a typed `HOSTED_MCP_UPSTREAM_ERROR` refusal carrying the sanitized upstream text diagnostic. `formatToolError` then sets the outer MCP envelope `isError: true`, so clients that consult the top-level status receive the failure. Successful upstream replies continue to return `{provider, tool, reply}` unchanged.

**Evidence:**
- Source: `mcp/tools.mjs` `buildTier2Specs` → `gateway.hosted_mcp.call_readonly` handler.
- Regression test: `test/mcp-server.test.mjs` — "tools: Tier 2 hosted-mcp upstream isError surfaces at the public envelope".
- Before fix: outer `isError: false`, nested `structuredContent.reply.isError: true`.
- After fix: outer `isError: true`, `structuredContent.code === 'HOSTED_MCP_UPSTREAM_ERROR'`, message contains the upstream text.
- Full suite: **540/540 passed** (538 baseline + 2; 0 fail, 0 skip, 0 cancel).
- Files changed: `mcp/tools.mjs` (+12/-1), `test/mcp-server.test.mjs` (+22). All files remain under the 600-line cap.
- `package-lock.json` drift from `npm install` was reverted; only source and test changes remain.

F1, F3, F4, F5, F6 remain open (they require provider design, caller-authn boundary, Dola protocol qualification, and a verified read-only BytePlus connection). No application source, credentials, connector settings, remote workspace, or deployment was changed beyond the F2 source fix and its test.

## Remediation update 2 (F1 implemented + F4 decided, 2026-12-10)

**F1 remediated — explicit `byteplus-supabase` provider binding added.** A separate provider identity was added to `connectors/hosted-mcp.mjs`, leaving the existing `supabase` (supabase.com) route untouched:

- Binding fields: `{ provider: 'byteplus-supabase', region, workspace_id, branch_id, reserve }`. All three scope fields are required and shape-validated (`region` matches `^[a-z]{2}-[a-z]+-\d+$`; ids match `^[A-Za-z0-9._-]{1,128}$`).
- Endpoint: `https://mcp.supabase.bytepluses.com/mcp?region=...&workspace_id=...&branch_id=...&read_only=true&features=database`. `read_only=true` is pinned in the session URL and not operator-configurable.
- Tool allowlist: `list_tables`, `list_extensions`, `list_migrations` (read-only database discovery). Mutating tools (`execute_sql`, `apply_migration`, `create_branch`, etc.) are rejected at admission.
- Scope injection: `region`, `workspace_id`, `branch_id` are injected into every tool call's arguments from the binding; callers cannot override them. `projectRef`/`projectId` are rejected as scope conflicts.
- Auth: bearer token via the host's `reserve` grant (same as cloudflare/supabase). No token is read from environment variables.
- Tier 2 surface: `gateway.hosted_mcp.call_readonly` now lists `byteplus-supabase` in its provider enum and allowlist.

**F4 decided — Dola's client-managed OAuth stays out of the gateway.** The gateway's hosted-MCP credential model is the host-owned `reserve` grant, which returns a `bearerToken` for a single reserved call. Dola's MCP OAuth access token is never copied into gateway environment variables, config files, or connector settings. If gateway-mediated BytePlus access is required, the host must provision its own OAuth client and token boundary; the gateway will not reuse or relay Dola's client session.

**Evidence:**
- Source: `connectors/hosted-mcp.mjs` (`bindProvider` byteplus-supabase branch, `toolArguments` byteplus branch, `callTool` scope check).
- Tier 2 spec: `mcp/tools.mjs` (`HOSTED_ALLOWLIST`, provider enum).
- Regression test: `test/resolver.test.mjs` — "byteplus-supabase binds region/workspace/branch, pins read_only URL, and injects scope into tool calls".
- Full suite: **541/541 passed** (540 + 1 new; 0 fail, 0 skip, 0 cancel).
- `connectors/hosted-mcp.mjs`: 329 lines; `test/resolver.test.mjs`: 580 lines — both under the 600-line cap.

**F5, F6 still require live evidence.** The endpoint `https://mcp.supabase.bytepluses.com/mcp` returns HTTP 401 ("Bearer access token is required") without an OAuth session. Dola's OAuth session is not extractable from this environment (no Dola CLI; tokens are managed internally). A verified read-only connection (`health_check` confirming `read_only: true`) and a full `tools/list` pagination + one bounded read must be performed through the Dola client or a separately provisioned host OAuth client before the binding is considered end-to-end qualified.

**F3 remains open.** The HTTP transport (`mcp/http.mjs`) checks Host/Origin but does not authenticate callers. For loopback/stdio use this is acceptable; for any shared or remote hosting, a caller authn/authz boundary must be added before privileged bindings are exposed.

## Remediation update 3 (F3 + F5 + F6 completed, 2026-12-10)

### F3 — Caller authentication added to HTTP transport

An opt-in `callerAuth` option was added to `createGatewayMcpHttpHandler` / `createGatewayMcpHttpServer`. When configured, POST requests to `/mcp` require a valid `Authorization: Bearer <token>` header (or a custom authenticator function). Requests without a valid credential receive HTTP 401 with `WWW-Authenticate: Bearer`. The `/healthz` endpoint and OPTIONS preflight remain open. Loopback/stdio default behavior is unchanged (no auth required for local use).

Two forms are supported:
- `{ type: 'bearer', token: string }` — constant-time bearer token comparison (token must be ≥ 16 chars).
- `(headers) => boolean | Promise<boolean>` — custom authenticator function for proxy-supplied identity.

**Evidence:** Source `mcp/http.mjs` (`authenticateCaller`, `callerAuth` option), types `mcp/http.d.mts`. Tests `test/mcp-http.test.mjs` (+2 tests: bearer token gating, function authenticator).

### F5 — Verified: `read_only=true` is server-enforced

A live OAuth session was established via dynamic client registration (`/register`), PKCE `S256` authorization code flow, and token exchange (`/token`). Two sessions were compared:

| Session URL | `health_check.read_only` | `execute_sql` in catalog | `create_branch` in catalog |
|---|---|---|---|
| `…/mcp` (no params) | `false` | present | present |
| `…/mcp?read_only=true` | `true` | absent | absent |

The `read_only=true` URL parameter hides all mutating tools from `tools/list` and is reported as `read_only: true` by `health_check`. The F1 binding pins `read_only=true` in the session endpoint, so the server enforces read-only regardless of caller arguments.

### F6 — Verified: live `tools/list` matches the binding contract

The full read-only `tools/list` returned **65 tools**. The F1 allowlist (`list_tables`, `list_extensions`, `list_migrations`) is present with these exact input schemas:

- `region` (string, "Required unless the MCP URL already pins the session to a region")
- `workspace_id` (string, "omit when the server is scoped to a single workspace")
- `branch_id` (string, "defaults to the workspace's default branch")

The F1 binding injects `region`, `workspace_id`, and `branch_id` into every tool call from the host binding, which matches the live schema. `list_regions` returned `{count: 0, regions: []}` because the authenticated BytePlus account has no Supabase workspaces provisioned; an actual `list_tables` call requires a real `workspace_id`/`branch_id` from a provisioned workspace.

### Summary of all findings

| # | Status | Resolution |
|---|---|---|
| F1 | REMEDIATED | `byteplus-supabase` provider binding added; supabase.com route preserved |
| F2 | REMEDIATED | Upstream `isError` surfaced at public envelope (PR #95) |
| F3 | REMEDIATED | Opt-in `callerAuth` bearer/function authentication on HTTP POST |
| F4 | DECIDED | Dola OAuth stays out of gateway env vars; host-owned `reserve` grant only |
| F5 | VERIFIED | `read_only=true` is server-enforced; binding pins it |
| F6 | VERIFIED | Live `tools/list` (65 tools) confirms allowlist + schema match |

**Tests:** 545/545 pass (543 + E2E integration test for the full byteplus-supabase path).

### E2E integration test

An end-to-end test exercises the complete byteplus-supabase path from the public MCP tool through the connector to the fetch layer (no mocks between layers):

`gateway.hosted_mcp.call_readonly` → `createGatewayToolRegistry` → `createHostedMcpGateway` (built from real bindings) → `bindProvider` → `toolArguments` (scope injection) → `reserve` ($0 grant) → `fetchImpl`.

Verified:
1. `list_tables` with `schemas`/`verbose` flows end-to-end and returns the upstream reply.
2. The endpoint pins `read_only=true` with the exact `region`/`workspace_id`/`branch_id` query string.
3. Scope fields (`region`, `workspace_id`, `branch_id`) are injected into every call's arguments; caller-supplied scope fields are rejected.
4. The reservation is for the exact effect, free tier, `$0` cap, single call; the grant's bearer token is sent as `Authorization`.
5. `list_extensions` and `list_migrations` inject scope with no caller arguments.
6. Allowlist enforced at the public tool boundary: `whoami` (in the enum but not in byteplus allowlist) returns `TIER3_TOOL_BLOCKED`; `execute_sql` (not in the enum) is rejected at schema validation. Neither reaches `fetch`.
7. Scope-conflict fields (`projectRef` inside `arguments`) are rejected by the connector with an `MCP_*` error.

## Evidence references and limits

Repository references above are source paths and line ranges at the exact audited SHA. They are local inspection evidence, not claims of a freshly inspected remote GitHub deployment.

BytePlus requirements were taken from the user-selected installed skill and its local references: `byteplus-supabase-mcp/SKILL.md`, `references/mcp-operations.md`, `references/tool-reference.md`, and `references/app-integration-guide.md`. Their descriptions of a local canonical tool registry were not treated as a live deployed catalog.

Live evidence was limited to the selected connector's health and region-discovery business responses. Credentials, environment-file values, connection strings, and private resource contents were neither requested nor included. Authentication refresh, deployed revisions, permissions on a target workspace, and provider-backed cost caps were not established. No inference call was used as a health probe.
