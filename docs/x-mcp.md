# X MCP contract (offline)

`agentic-gateway/connectors/x-mcp` prepares X post links and previews a small set of read-only [X MCP](https://docs.x.com/tools/mcp) calls. It sends nothing to X and holds no credential.

```js
import { buildXMcpRequest, xMcpClientConfig, xPostIntent } from 'agentic-gateway/connectors/x-mcp';

xPostIntent({ text: 'Laksa is back', url: 'https://example.com/menu', hashtags: ['laksa'] });
buildXMcpRequest({ tool: 'search_posts_all', arguments: { query: 'laksa -is:retweet' } });
xMcpClientConfig();
```

## Post links

`xPostIntent({ text, url, hashtags })` returns an `https://x.com/intent/tweet` link with `requiresUserAction: true`. A person reviews and posts it in X. Text is 1 to 280 characters, `url` must be HTTPS, and up to four hashtags are allowed. X counts length in its own way, so its composer may still ask for a shorter post.

## Read previews

`buildXMcpRequest({ tool, arguments })` accepts `search_posts_all`, `get_posts_by_id`, `get_users_by_username`, `get_users_posts`, `get_posts_counts_recent` and `get_trends_by_woeid`. `xMcp.arguments` lists what each takes. The contract fixes the requested fields, caps pages at 20 and leaves out media expansions.

`estimate.maxUsd` is the most the call could cost at the [prices published](https://docs.x.com/x-api/getting-started/pricing) on 2026-12-29. It assumes each expanded author is billed as a user read. It is information only and reserves nothing.

`xMcpClientConfig()` describes a read-only connection to `https://api.x.com/mcp?read_only=true`. The host supplies the client ID of its own X app as `X_MCP_CLIENT_ID`.

## MCP tool

`gateway.x_mcp.inspect` is in the `all` profile. `action` is `describe`, `build_request` (with `tool` and `arguments`) or `post_intent` (with `text` and optional `url` and `hashtags`).

The generic `self-hosted-mcp` path refuses `api.x.com`. Posting through the API, messages, calls and livestreams are not supported.
