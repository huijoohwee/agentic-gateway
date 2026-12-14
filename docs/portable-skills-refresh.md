# Portable skills refresh

The `agentic-skills` repository owns its catalog and skill bytes. After source `check` and `test`
pass on a protected `main` push, its refresh job compares Gateway's pinned owner revision with the
latest protected commit that changed `catalog/skills.json` or `skills/`. It skips unchanged content.

For a new revision, the job reads the catalog and skill bytes from that exact Git commit, updates
Gateway's `agentic-skills` owner pin, rebuilds the generated reference index and browse projections
from the other pinned owner Git objects, then opens a Gateway pull request. Every catalog skill maps
to one `skill/<id>` reference. Removed entries disappear on refresh; other owner pins are retained.

The source repository needs the `AGENTIC_GATEWAY_REFRESH_TOKEN` Actions secret. Use a fine-grained
token scoped only to `huijoohwee/agentic-gateway` with `Contents: write` and `Pull requests: write`.
The workflow fails clearly if a refresh is needed and that secret is missing. The token is used only
after source checks pass, on protected `main` pushes. The refresh opens a PR; Gateway's own checks,
independent review, exact-head approval, and deployment boundaries remain unchanged.
