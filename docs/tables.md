# Local tables and read-only SQL

Gateway can offer tables on this computer to an MCP host. Data-analysis skills and plugins that expect a data warehouse
can then explore the schema, check data quality and run SQL. Gateway defines the tools and carries the calls. The host
supplies the tables; Gateway stores none and adds no dependency.

## Review a merchant month

Preview the period, currency, count and omissions on the journal device. Keep the full backup private.
For a workbook review, open the separate review copy locally and grant the reviewer only the chosen cells.
For SQL, extract only the approved review tables and their `datapackage.json` into a new private directory.
Point `AGENTIC_TABLES` at that directory alone and use the local stdio setup below for one trusted recipient.
Anyone with access to that process can read all of its attached tables. Stop it after the review.

Start with `gateway.tables.list`, then `gateway.tables.describe`. Confirm the package revision, fields and
coverage before using `gateway.tables.query`. Group by currency and kind, sum integer minor units and check the
row count against the preview. Missing dates remain unknown. A table of journal activity alone cannot show
who owes money or which deposits cleared. Request independent invoice or statement evidence for those questions.

Use the selected host accounting procedure or the verified portable `skill/accounting-review` reference once.
The reference catalog provides metadata. A host reader must supply the exact verified bytes. Discovery suggestions
grant no access and never initiate payment. Remove the temporary copy under the owner's retention policy.

## Set up with Agentic Data and Agentic Database

1. In `agentic-data`, export the reviewed tables to a folder outside Git:

   ```sh
   npm run tables -- --out="$HOME/.agentic/tables"
   ```

2. Add Gateway to the MCP host. `AGENTIC_TABLES` lists folders and database files, separated by `:` (`;` on Windows):

   ```json
   {
     "mcpServers": {
       "local-tables": {
         "command": "node",
         "args": [
           "/path/to/agentic-gateway/bin/agentic-gateway-mcp.mjs",
           "--stdio", "--profile=tables",
           "--tables=/path/to/agentic-database/src/table-source.mjs"
         ],
         "env": { "AGENTIC_TABLES": "/Users/me/.agentic/tables" }
       }
     }
   }
   ```

3. Check it from a terminal:

   ```sh
   AGENTIC_TABLES="$HOME/.agentic/tables" node bin/agentic-gateway-mcp.mjs --profile=tables \
     --tables=/path/to/agentic-database/src/table-source.mjs --call=gateway.tables.list
   ```

Without MCP, open the exported CSV files in the analysis tool and give it `datapackage.json` for the column meanings.

## Tools

| Tool | Returns |
|---|---|
| `gateway.tables.list` | Tables with their meaning, row count, date and the SQL dialect |
| `gateway.tables.describe` | Columns with type and meaning, keys, links, sample rows, source, licence and caveat |
| `gateway.tables.profile` | Exact counts, empty and distinct values, range, percentiles and common values for each column |
| `gateway.tables.query` | Rows from one `SELECT` or `WITH` query, with the sources it used |

All four are marked read-only and closed-world. They appear only when a table source is present, in the `all` and `tables`
profiles. The `table-analysis` skill gives the workflow and the SQLite notes. Gateway serves it with the tools, so a host
that supports [skills over MCP](#skills-over-mcp) needs no plugin to get it.

## Skills over MCP

Gateway serves its own skills with the `io.modelcontextprotocol/skills` extension, on protocol `2026-07-28` only.
`skills/list` and `skills/get` name each skill's files with their size and SHA-256 digest, and `resources/read` returns the
files from `skill://<name>/<path>`. A skill is listed only beside the tool it explains: `table-analysis` with a table source,
`open-data-research` with the open-data catalog and `gateway-mcp` with the reference tools. A host that passes its own
`readPackageText`, such as the Cloudflare Worker, serves none.

## Supply another source

`--tables=<module>` (or `AGENTIC_GATEWAY_TABLES`) names a module that exports `openTableSource()`. A host that embeds Gateway
passes `tableSource` to `createGatewayMcpServer` instead. The source is an object with `list`, `describe`, `profile` and
`query`; see `TableSource` in [tools.d.mts](../mcp/tools.d.mts). The source must:

- refuse anything but reading, and stop a query that does not finish;
- keep each result under 100 kB, and say when rows were left out;
- return its source, date and licence with every answer;
- offer only tables that every caller may read. Gateway does not tell callers apart.

## Decision

Proposed on 31 December 2026. Data-analysis skills look for a source with schema discovery and read-only SQL, and Gateway had
none. Gateway owns the tool contract, Agentic Database owns the queries and Agentic Data owns the table descriptions. An SQL
engine inside Gateway would make a second query owner. A hosted warehouse would cost money and copy the data. Revisit this if a
source needs separate rights for each caller.

## Access

Over `stdio`, the caller is the program that started Gateway. Over HTTP, Gateway refuses to start with a table source until
`AGENTIC_GATEWAY_MCP_BEARER_TOKEN` or `callerAuth` is set, on loopback too. The public Cloudflare Worker and browser WebMCP
have no table source.
