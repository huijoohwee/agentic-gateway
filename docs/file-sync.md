# File sync and storage

One sync engine for every repo, browser or Worker. It has no runtime dependencies, timers or credentials of its own; the host supplies storage, permission and credentials. The [specification](prd-tad-adr-mvp-gtm-agentic-gateway-file-sync.md) records scope, evidence and open checks.

| Import | Owns | Runs in |
| --- | --- | --- |
| `agentic-gateway/transfer/file-sync` | Engine, preview, conflict rule, filters, queue, provider registry | Anywhere |
| `agentic-gateway/transfer/sync-settings` | Per-account on/off choices, transfer path, the autosave rule | Anywhere |
| `agentic-gateway/transfer/file-sync-folder` | A folder on this computer as the local side | Node |
| `agentic-gateway/connectors/file-storage` | The four remotes below, token refresh, request limits | Server or Worker |
| `agentic-database/file-sync-store` | Durable history and queue in one SQLite file | Node |

| Remote | Provider | Notes |
| --- | --- | --- |
| Google Drive | `createFileStorageSyncProvider({ storage: new GoogleDriveFileSyncProvider(...), rootResourceId })` | Deleted files go to Drive's trash |
| OneDrive | `createFileStorageSyncProvider({ storage: new OneDriveFileSyncProvider(...), rootResourceId })` | Deleted files go to the recycle bin |
| GitHub | `createGitHubSyncProvider({ owner, repository, branch, path, token })` | One commit per saved or deleted file. Public repositories can be read without a token |
| Cloudflare R2 | `createR2SyncProvider({ bucket, path })` | Every call is billable. Pass a bucket that already enforces the cost limit, and give each workspace its own `path` |

The registry refuses any other remote.

## Use from a Node host

```js
import { FileSyncEngine, FileSyncOutbox, FileSyncProviderRegistry } from 'agentic-gateway/transfer/file-sync';
import { createFolderSyncProvider } from 'agentic-gateway/transfer/file-sync-folder';
import { createGitHubSyncProvider } from 'agentic-gateway/connectors/file-storage';
import { openFileSyncStore } from 'agentic-database/file-sync-store';

const store = openFileSyncStore('/private/my-product/sync.sqlite'); // outside the synced folder
const providers = new FileSyncProviderRegistry();
providers.register(createGitHubSyncProvider({ owner, repository, branch: 'main', path: 'notes', token: readToken }));
const engine = new FileSyncEngine({
  workspaceId: 'notes', providers, runtime: () => 'local',
  cacheProvider: createFolderSyncProvider({ root: '/private/my-product/notes' }),
  ledger: store.ledger, outbox: new FileSyncOutbox(store.outbox),
});

await engine.previewReconcile('github'); // writes nothing
await engine.reconcile('github');        // two-way
store.close();
```

`push` and `pull` copy one way, and `preview` shows what either would do. A browser host supplies its own local provider and history store, as Graph does with Source Files and IndexedDB.

Without `allowRemote` the engine runs only outside production and refuses Cloudflare. Passing it makes the host responsible for that decision.

The history must outlive the process. The in-memory stores are for tests: with them every run is a first sync, so changed files are reported as conflicts.

## When not to use it

Use Git and a pinned digest for reviewed, published data. That already gives every consumer the exact bytes. Use Agentic Base or Agentic Database for records several people edit: this engine compares whole files and does not merge them. Never sync an open SQLite file; copy a closed backup instead.

## Rules

- **Nothing unseen is overwritten.** A destination is replaced only if it still matches what this device last synced. Otherwise the result is `conflict` and both versions stay. This includes a device's first sync.
- **A conflict stays a conflict** until a sync passes `onConflict: 'take-source'`.
- **Deleting is opt-in.** `deleteExtraneous` removes only unchanged, previously synced copies. It deletes nothing if a listing is incomplete or more than `maxDeletions` (25) files would go.
- **Two-way sync never deletes.** A file missing on one side after an earlier sync is reported and kept on the other.
- **Filters** use `*`, `?` and `**`; exclusions win. Files a filter hides are never deleted.
- **Offline work queues** in order, with three attempts per run. Failed entries are kept.
- **Limits:** 10 MiB and 30 seconds per file, 30 seconds to list one side, 10,000 files or queued transfers. A file over the limit is reported and the rest still sync.

Keep one ledger per device. Each user's provider access is the host's to check before it registers a remote.

## Autosave and storage sync are separate

`shouldAutosave` decides when a changed document is saved locally. `createSyncSettings` stores whether cloud sync is on for the signed-in account and workspace. A new account starts with sync off.
