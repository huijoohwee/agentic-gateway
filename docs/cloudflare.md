# Cloudflare Worker

`cloudflare.config.ts` describes the public Worker. It serves the read-only `open-data` profile and binds no secret.

## Three Cloudflare surfaces

Cloudflare access appears on three surfaces. They share no code, credentials or authority. A session on one surface is never evidence of authority on another.

| Surface | Owner | Purpose | Cost model |
|---|---|---|---|
| Public Worker (`*.workers.dev`) | `agentic-gateway` | Serves the read-only `open-data` MCP profile to any caller | $0 free plan, strict provider-backed account receipt |
| Hosted MCP (`mcp.cloudflare.com`) | Gateway trusted host | `whoami` / `docs` / `search` reads for an operator through `cloud/cloudflare-mcp` | $0, per-effect reservation, bound account |
| Plugin MCP + skills (`trae-remote-official:cloudflare`) | Trae plugin | Authorized account and metadata access for an operator agent | Account-backed, out of the public path |

- **Public Worker** is the only surface anyone can reach. It never holds a Cloudflare credential, so a caller can only use the `open-data` profile.
- **Hosted MCP** is a Gateway-declared connector. It pins one account at `https://mcp.cloudflare.com/mcp` and derives its read subset from `connectors/profiles.json`. See `provider-profiles.mjs` and `connectors/hosted-mcp.mjs`.
- **Plugin MCP** is the Cloudflare plugin installed in an agent host. It is account-backed and may expose operations the public Worker and hosted MCP deliberately exclude.

When a report mixes results from these surfaces, state which surface produced each result. A plugin session grants nothing on the public Worker, and a public Worker response grants no Cloudflare account authority.

- **Runtime:** compatibility date `2026-12-22` with `nodejs_compat`. From that date `fetch` accepts `redirect: 'error'`, which some connectors still use. The open-data client refuses redirects itself, so it also works on older dates.
- **Tools:** 14 tools are offered. LTA and OneMap are left out because their keys are not bound.
- **Revision:** deployment tags each version with its commit SHA, and `/healthz` reports that SHA as `revision`.
- **Observability:** logs are on with query strings redacted, and 10% of requests are traced. Preview addresses are off.

## Check a candidate

`node --test test/cloudflare-runtime.mjs` builds the Worker and runs it on the Cloudflare runtime. Fixtures answer every outbound request. The Integration Gate runs it after `npm test`.

Remove `.cloudflare/` after `npm run build:cloudflare` before running `npm test`, because the repository scan does not expect build output.

## Deployment

`.github/workflows/deploy-cloudflare-worker.yml` accepts only the Worker version that now serves all traffic as `rollback_version_id`.

If both publishers are busy or rate-limited, the check logs `upstream_unavailable` and passes.

After the upload, `tools/cloudflare-deployment.mjs` waits until `/healthz` reports the deployed SHA, then checks `/readyz`, MCP discovery and one data tool. It tries the weather forecast first and SingStat second. If both publishers answer 429 or 5xx, the check logs `upstream_unavailable` and passes. Any other failure rolls the deployment back.
