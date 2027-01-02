# Sign in with Google or GitHub

One sign-in for every repo. It proves who someone is and returns the provider's stable account ID. It never asks for email, Drive or repository access, and never hands a provider token to the host.

| Import | Owns |
| --- | --- |
| `agentic-gateway/connectors/identity-sign-in` | Provider addresses, configuration rules, PKCE, sealed browser state, the callback and identity proof |
| `agentic-gateway/connectors/signed-identity-token` | RS256 token checks against an issuer's published keys. Also fits Cloudflare Access |

The host keeps its own routes, client IDs and secrets, accounts, sessions, request budget, replay table and pages. Run it on a server or Worker, never in browser code.

```js
import { completeSignIn, openSignInCallback, readSignInConfiguration, startSignIn } from 'agentic-gateway/connectors/identity-sign-in';

const binding = { callbackPath: '/auth/callback', cookieName: '__Host-my-product-sign-in', purpose: 'my-product-v1' };
const config = readSignInConfiguration({ secret, origins: ['https://my-product.example'], clients: { google: { id, secret: clientSecret } } });
if (!config) return unavailable(); // One bad value disables sign-in.

// GET /auth/login
const { location, cookie } = await startSignIn({ provider: 'google', origin, returnTo: '/', config, binding, saveChallenge });

// GET /auth/callback
const state = await openSignInCallback({ request, config, binding });
await spendRequestBudget(request);
const { provider, issuer, subject } = await completeSignIn({ request, state, config, binding, consumeChallenge });
```

- `saveChallenge(stateHash, expiresAt)` stores a row. `consumeChallenge(stateHash, now)` deletes it in one step and returns `true` only the first time. Both are required, because they stop a callback being used twice.
- Give each product its own `cookieName` and `purpose`. State sealed for one product fails in another.
- Look up the account by `provider`, `issuer` and `subject` together. An unknown identity has no access until the host grants it.
- Show `SignInFailure.message` and `status` as they are. The text is fixed and contains nothing from the provider.
- Clear the cookie with `signInCookie(binding, '')` after every callback.
- Register `<origin><callbackPath>` in the Google or GitHub client settings.

## Not sign-in

Access to Google Drive, Sheets or Maps is a separate permission with separate credentials. Use `connectors/file-storage` or `connectors/google-maps-mcp`, and never widen the sign-in scope for it.

Do not write another sign-in or copy this one. Agentic OS checks consumer repos for new uses of these provider addresses.
