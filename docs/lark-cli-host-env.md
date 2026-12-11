# Lark CLI Host Env Contract

This page documents the small env-driven host contract for the CLI-backed Lark readers exposed through:

- `buildExampleLarkCliHostConfigFromEnv(...)`
- `createExampleLarkCliHostFromEnv(...)`

Reference implementation:

- [docs/lark-cli-host-example.mjs](file:///Users/huijoohwee/Documents/GitHub/agentic-gateway/docs/lark-cli-host-example.mjs)

## Shared Variables

These apply to both the Base and Database client paths.

| Variable | Required | Meaning |
|---|---|---|
| `AGENTIC_GATEWAY_LARK_PROFILE` | No | Optional `lark-cli` profile name |
| `AGENTIC_GATEWAY_LARK_CWD` | No | Optional working directory passed to `lark-cli` |

## Base Reader Variables

Set these when constructing the CLI-backed Base table reader.

| Variable | Required | Meaning |
|---|---|---|
| `AGENTIC_GATEWAY_LARK_BASE_SOURCE_ID` | Yes, if Base path is enabled | Local source identifier for provenance |
| `AGENTIC_GATEWAY_LARK_BASE_TOKEN` | Yes, if Base path is enabled | Lark Base application token |
| `AGENTIC_GATEWAY_LARK_BASE_TABLE_ID` | Yes, if Base path is enabled | Bound table identifier |
| `AGENTIC_GATEWAY_LARK_BASE_VIEW_ID` | No | Optional bound view identifier |
| `AGENTIC_GATEWAY_LARK_BASE_PRINCIPAL_ID` | Yes, if Base path is enabled | Expected user `open_id` |
| `AGENTIC_GATEWAY_LARK_BASE_FIELD_IDS` | Yes, if Base path is enabled | Comma-separated selected field IDs |

Notes:

- `AGENTIC_GATEWAY_LARK_BASE_FIELD_IDS` is parsed as CSV.
- Empty items are removed.
- Duplicate field IDs are rejected.

## Database Reader Variables

Set these when constructing the CLI-backed Lark Base Database SQL reader.

| Variable | Required | Meaning |
|---|---|---|
| `AGENTIC_GATEWAY_LARK_DB_SOURCE_ID` | Yes, if Database path is enabled | Local source identifier for provenance |
| `AGENTIC_GATEWAY_LARK_DB_SITE_TOKEN` | Yes, if Database path is enabled | Real Lark Base Database site token |
| `AGENTIC_GATEWAY_LARK_DB_ENVIRONMENT` | Yes, if Database path is enabled | `preview` or `prod` |
| `AGENTIC_GATEWAY_LARK_DB_IDENTITY` | Yes, if Database path is enabled | `user` or `bot` |
| `AGENTIC_GATEWAY_LARK_DB_PRINCIPAL_ID` | Yes, if Database path is enabled | Expected principal identifier |
| `AGENTIC_GATEWAY_LARK_DB_FUNCTIONS_JSON` | Yes, if Database path is enabled | JSON array of reviewed `{functionId, contractDigest}` pins |

`AGENTIC_GATEWAY_LARK_DB_FUNCTIONS_JSON` must decode to an array like:

```json
[
  {
    "functionId": "listTasks",
    "contractDigest": "sha256:..."
  }
]
```

## Minimal Example

```sh
export AGENTIC_GATEWAY_LARK_PROFILE=cli_app
export AGENTIC_GATEWAY_LARK_CWD=/tmp/lark-host

export AGENTIC_GATEWAY_LARK_BASE_SOURCE_ID=source_base
export AGENTIC_GATEWAY_LARK_BASE_TOKEN=app_base
export AGENTIC_GATEWAY_LARK_BASE_TABLE_ID=tbl_base
export AGENTIC_GATEWAY_LARK_BASE_PRINCIPAL_ID=ou_xxx
export AGENTIC_GATEWAY_LARK_BASE_FIELD_IDS=fld_done,fld_title

export AGENTIC_GATEWAY_LARK_DB_SOURCE_ID=source_db
export AGENTIC_GATEWAY_LARK_DB_SITE_TOKEN=site_db
export AGENTIC_GATEWAY_LARK_DB_ENVIRONMENT=preview
export AGENTIC_GATEWAY_LARK_DB_IDENTITY=user
export AGENTIC_GATEWAY_LARK_DB_PRINCIPAL_ID=ou_xxx
export AGENTIC_GATEWAY_LARK_DB_FUNCTIONS_JSON='[{"functionId":"listTasks","contractDigest":"sha256:..."}]'
```

```js
import { createExampleLarkCliHostFromEnv } from './docs/lark-cli-host-example.mjs';

const host = createExampleLarkCliHostFromEnv();
const baseSnapshot = await host.baseClient.read();
const databaseRows = await host.databaseClient.read({
  functionId: 'listTasks',
  params: { limit: 20 },
});
```

## Validation Rules

- At least one path must be configured: Base or Database.
- Partial Base bindings are rejected.
- Partial Database bindings are rejected.
- Invalid JSON in `AGENTIC_GATEWAY_LARK_DB_FUNCTIONS_JSON` is rejected.
- `AGENTIC_GATEWAY_LARK_DB_FUNCTIONS_JSON` must not repeat `functionId`.
- The loader only assembles explicit reviewed bindings; it does not discover source IDs, table IDs, field IDs, function contracts, or permissions automatically.
