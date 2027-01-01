# GitHub MCP Server Connector (Local FOSS Stdio + Hosted Remote)

`agentic-gateway` connects to GitHub's official MCP server over two surfaces:

| Surface | Transport | Token | Purpose |
|---|---|---|---|
| Device stdio | local `github-mcp-server` binary (MIT, Homebrew) | `GITHUB_PERSONAL_ACCESS_TOKEN` or `gh auth token` | Read-only tool calls on this device under a `$0` reservation |
| Hosted MCP | `https://api.githubcopilot.com/mcp/` (GitHub's remote server) | GitHub PAT | Read-only discovery/calls for a trusted host |

The two surfaces share no credentials or authority. A local stdio session proves nothing
about the hosted server, and vice versa. The `vcs/github-mcp` profile declares both as
routes (`stdio`, `gh-token`, `hosted-mcp`) with explicit prerequisites.

## Install the local binary (macOS / Linux via Homebrew)

```sh
brew install github-mcp-server
```

Verify the installed binary:

```sh
github-mcp-server --version
```

GitHub Enterprise customers can point the local server at their instance with
`--gh-host=https://github.example.com` (see `buildGitHubMcpStdioArgs` / the `--host` option).

## Offline client config (`githubMcpClientConfig`)

Generate a portable MCP host configuration (for Antigravity `~/.gemini/config/mcp_config.json` or any MCP host) without
embedding or reading credentials:

```js
import { githubMcpClientConfig } from './connectors/github-mcp.mjs';

const config = githubMcpClientConfig({
  toolsets: ['context', 'repos', 'issues', 'pull_requests'],
  readOnly: true,
});
```

- **Read-only by default**: `--read-only` is enabled unless the caller explicitly opts into `readOnly: false`.
- **`$0` / FOSS toolset defaults**: default toolsets are `context,issues,pull_requests,repos,users`. Copilot-scoped
  toolsets (`copilot`, `copilot_automations`, `copilot_issue_intents`) are refused with
  `MCP_COPILOT_TOOLSET_UNAPPROVED` unless `allowCopilotToolsets: true` is explicitly passed under a host-verified `$0`
  boundary.
- **No shell interpolation**: `buildGitHubMcpStdioArgs` emits an argument array for `spawn(..., { shell: false })`.

## Guarded local stdio client (`createGitHubMcpClient`)

```js
import { createGitHubMcpClient } from './connectors/github-mcp.mjs';

const client = createGitHubMcpClient({
  toolsets: ['context', 'repos', 'issues', 'pull_requests'],
  readOnly: true,
  reserve: reserveGitHubMcpCall,
});

const tools = await client.listTools();
const repo = await client.callTool({
  tool: 'get_file_contents',
  arguments: { owner: 'huijoohwee', repo: 'agentic-os', path: 'README.md' },
});
```

- **Host credential & `$0` boundary**: Gateway stores no GitHub tokens and never forwards arbitrary `process.env`. Each
  invocation calls `reserve(effect)` and requires an exact, unexpired, single-call `$0` grant
  `{ effect, freeTier: true, providerHardCapUsd: 0, reservedCalls: 1, expiresAt, token }` (plus `writeApproved: true`
  when `readOnly: false`). The child process receives only `PATH`, the configured token variable
  (`GITHUB_PERSONAL_ACCESS_TOKEN` by default), and optional `GITHUB_HOST`.
- **Bounded & race-safe**: Request and response payloads are capped at `480,000` UTF-8 bytes, deadlines are bounded to
  `min(timeoutMs, grantRemainingMs)`, pre-aborted `AbortSignal` calls skip reservation, and the stdio child is always
  terminated on completion, error, timeout, or cancellation.
- **No silent retries or fallbacks**: Failures surface typed error codes (`MCP_*`) on the single selected call.

## CLI vs MCP-surfaced reads

- **CLI** (`node tools/github-mcp-run.mjs <command>`): `config`, `serve`, `list-tools`, `call`, `e2e`. Best for an
  operator who owns the terminal and the token. `e2e` runs a live read-only readiness probe; when a caller narrows
  `--toolsets` below `context` (which serves `get_me`), the identity probe is skipped instead of failing.
- **MCP surface** (`gateway.github_mcp.call_readonly`, Tier 2): one read-only `tools/call` through an injected host
  client under the same `$0` reservation. Refuses when no binding is configured (`GITHUB_MCP_NOT_CONFIGURED`) and
  never exposes `execute`. Use `gateway.github_mcp.describe` (Tier 1, offline) to build a client descriptor without
  a live call.

## Exports (`connectors/github-mcp.mjs`)

- `githubMcp`, `GITHUB_MCP_PROVIDER`, `GITHUB_MCP_BINARY`, `GITHUB_MCP_HOMEBREW_FORMULA`, `GITHUB_MCP_REPOSITORY`,
  `GITHUB_MCP_LICENSE`, `GITHUB_MCP_PROTOCOL_VERSION`, `GITHUB_MCP_TOKEN_ENV`, `GITHUB_MCP_MAX_BYTES`,
  `GITHUB_MCP_TOOLSETS`, `GITHUB_MCP_DEFAULT_TOOLSETS`, `GITHUB_MCP_PAID_RISK_TOOLSETS`
- `validateGitHubMcpOptions(options)`
- `buildGitHubMcpStdioArgs(options)`
- `githubMcpClientConfig(options)`
- `buildGitHubMcpWireRequest({ id, method, params })` and `parseGitHubMcpWireReply(line, expectedId)`
- `createGitHubMcpClient(binding, options)`
