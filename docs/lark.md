# Lark (Feishu) integration surfaces

The agentic stack exposes Lark (Feishu) through three distinct surfaces. Each has
its own authority, transport and consumer. Picking the wrong surface is the most
common integration mistake.

## Surface 1 — Plugin skills (`trae-remote-official:lark`)

The `trae-remote-official:lark` plugin wraps the official `lark-cli` and exposes
~28 first-party skills: Base, Sheets, Docs, Wiki, Slides, Calendar, Tasks, IM,
Mail, Meetings, Approvals, Contacts, Drive, Whiteboard, Markdown, OKR, Events,
Attendance, and workflow composites.

- **Authority:** plugin session only; carries the user's Lark identity.
- **Transport:** `lark-cli` invoked by the plugin runtime.
- **Consumer:** interactive agent sessions.
- **When to use:** ad-hoc Lark operations inside a plugin session; any surface
  not yet covered by a gateway connector.
- **Not for:** headless/CI gateways, offline discovery, or bounded $0 reservations.

## Surface 2 — Gateway connectors (`agentic-gateway/connectors/lark-*`)

The gateway owns headless, read-only, $0-reserved Lark connectors that wrap the
same `lark-cli` binary but enforce host-controlled allowlists, byte caps, identity
pinning and schema-drift rejection.

| Connector | File | Surface | Read |
|---|---|---|---|
| Lark Base (Bitable) | `lark-base.mjs` | `gateway.lark_base.describe`, `gateway.lark.call_readonly` (source=`lark-base`) | table snapshot |
| Lark Base Database | `lark-base-database.mjs` | `gateway.lark.call_readonly` (source=`lark-base-database`) | reviewed SQL function rows |
| Lark Sheets | `lark-sheets.mjs` | (planned) | sheet range values |
| Lark Docs / Wiki | `lark-doc.mjs`, `lark-wiki.mjs` | (planned) | document / wiki node content |

The `lark-cli.mjs` bridge provides the shared transport (`createLarkCliFetch`)
and `$0` reservation (`createLarkCliReserve`).

- **Authority:** host binding only; no credentials in MCP output.
- **Transport:** `lark-cli` via `createLarkCliFetch`; read-only by construction.
- **Consumer:** Gateway MCP sessions (`gateway.lark.*` tools), `agentic-sheets`
  Lark Base preview, `agentic-graph` knowledge ingestion.
- **When to use:** any headless read of Lark data that must be bounded,
  attributable and offline-discoverable.
- **Offline discovery:** `data/lark-base` and `data/lark-base-database` profiles
  in `connectors/profiles.json` list supported reads and missing facts without
  authorizing live calls.

## Surface 3 — Graph knowledge source (`agentic-graph/.../larkKnowledgeSourceProvider`)

`agentic-graph` owns a server-only read-only Lark Base/Wiki/Doc knowledge-source
provider for ingestion into the graph. It uses Lark OpenAPI directly with its own
paging, byte caps, retry/redaction and AEAD-scoped handoff tokens.

- **Authority:** graph server only; not exposed on the Gateway MCP surface.
- **Transport:** Lark OpenAPI (not `lark-cli`).
- **Consumer:** graph knowledge ingestion pipeline.
- **When to use:** indexing Lark Base/Wiki/Doc content into the graph.
- **Boundary:** Base reads should be reconciled with the gateway `lark-base`
  connector; Wiki/Doc remain graph-owned until a gateway connector lands.

## How to choose

| Need | Surface |
|---|---|
| Ad-hoc Lark op in a plugin session | Plugin skills |
| Headless, bounded, attributable Lark read | Gateway connector |
| Index Lark content into the graph | Graph knowledge source |
| Offline "what can this host read?" | Gateway profiles |

## Safety model (all gateway connectors)

- Read-only; writes are not implemented.
- Per-call `$0` reservation via `lark-cli whoami`; no bearer token persisted.
- Host binding supplies allowlisted table/function config; caller only triggers reads.
- Bounded byte caps, timeout, schema-drift rejection, redacted errors.
- No credentials, tokens or app secrets appear in any MCP output.
