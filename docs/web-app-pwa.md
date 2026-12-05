# Universal Web App Manifest & PWA Capabilities

`agentic-gateway` ships portable, browser/OS-agnostic, zero-dependency contracts for W3C/WHATWG and desktop/ChromeOS Progressive Web Apps (`connectors/web-app-manifest.mjs` and `connectors/web-app-capabilities.mjs`), alongside deterministic offline PWA assets for the local reference browser (`tools/pwa-surface.mjs`).

## Design Rules

- **Zero runtime dependencies & $0 cost**: Pure Web-standard JavaScript (`URL`, `TextEncoder`, `Blob`, `FormData`) with zero `node:*` imports in connector modules. Runs offline in browsers, Service Workers, and Node `>=22.22.0`.
- **Standards feature detection over sniffing**: `collectWebAppHostFacts(host)` inspects injected host interfaces without reading `navigator.userAgent`, opening network ports, or triggering permission prompts.
- **Timestamp-driven multi-input hysteresis**: `createInputModeTracker({ hysteresisMs, now })` implements O(1) active-input prioritization (`touch` / `pen` `>` `keyboard` / `mouse` `>` `gamepad`) without `setTimeout` or `setInterval`. Action handlers remain active for every input method simultaneously.

## 1. Web App Manifest Validation & Capability Projection

Import `validateWebAppManifest`, `serializeWebAppManifest`, `projectWebAppManifestCapabilities`, and `createWebAppManifestEntry` from `agentic-gateway/connectors/web-app-manifest`:

```js
import {
  validateWebAppManifest,
  serializeWebAppManifest,
  projectWebAppManifestCapabilities,
} from 'agentic-gateway/connectors/web-app-manifest';

const report = validateWebAppManifest(manifestJson, {
  baseUrl: 'https://app.example/manifest.webmanifest',
});
if (report.ok && report.installable) {
  const canonicalJson = serializeWebAppManifest(report.normalized, {
    baseUrl: 'https://app.example/manifest.webmanifest',
  });
  const projection = projectWebAppManifestCapabilities(report.normalized, {
    baseUrl: 'https://app.example/manifest.webmanifest',
  });
}
```

### Enforced Manifest Contracts

- **Secure origin & scope containment**: Requires `https:` or loopback (`http://127.0.0.1`, `http://localhost`, `http://[::1]`) without embedded credentials. Verifies `id`, `start_url`, `shortcuts[].url`, `file_handlers[].action`, `share_target.action`, and `protocol_handlers[].url` stay on the manifest origin and within `scope`.
- **Separate `"any"` and `"maskable"` icons**: Verifies `192x192` and `512x512` (or scalable SVG) `"any"` icons for desktop/shelf launcher fidelity, tracks dedicated `"maskable"` icon coverage, and warns on combined `"any maskable"` entries (`PWA_MANIFEST_COMBINED_ANY_MASKABLE_ICON`) that clip safe-zone artwork.
- **Desktop windowing & OS handlers**: Audits `display` and `display_override` (`window-controls-overlay`, `tabbed`), `file_handlers` (`accept` MIME-to-extension maps and `launch_type`), `share_target` (`GET` query or `POST` `multipart/form-data` with `files`), `protocol_handlers` (`web+*` and WHATWG safelisted schemes containing `%s`), `launch_handler.client_mode`, and `handle_links`.

## 2. Host Facts, `launchQueue`, File Picker, Web Share & Managed Config

Import capability bridges from `agentic-gateway/connectors/web-app-capabilities`:

```js
import {
  collectWebAppHostFacts,
  consumeLaunchQueueFiles,
  openFilesWithFallback,
  writeBackFileItem,
  shareWithFallback,
  consumeShareTarget,
  createInputModeTracker,
  readManagedConfiguration,
} from 'agentic-gateway/connectors/web-app-capabilities';
```

- **`collectWebAppHostFacts(host, { probeCanvas })`**: Emits sorted host facts (`browser-dom`, `secure-context`, `service-worker`, `cache-storage`, `offline-ready`, `standalone-display`, `window-controls-overlay`, `tabbed-display`, `file-system-access`, `file-handling-launch-queue`, `web-share`, `web-share-files`, `async-clipboard`, `pointer-events`, `touch-points`, `gamepad`, `wake-lock`, `managed-configuration`, `webmcp-model-context`, and optional `canvas-desynchronized`) ready for `resolver.discover(hostFacts)`.
- **`consumeLaunchQueueFiles` & `openFilesWithFallback`**: Bridges OS File Handling `window.launchQueue.setConsumer(...)` and `showOpenFilePicker` / fallback file lists through `transfer/browser-files` (`importWithFallback`), enforcing `maxFiles`, `maxBytes`, and MIME/extension filters while preserving writable `FileSystemFileHandle` references for `writeBackFileItem(item, blob)`.
- **`shareWithFallback` & `consumeShareTarget`**: Dispatches `navigator.canShare` / `navigator.share` (returning `'shared'`, `''` on `AbortError` cancellation, or `'fallback'` when delegating to download/clipboard) and stages inbound `share_target` `URLSearchParams` or `FormData` payloads directly into `createPageCaptureStore` (`transfer/copied-page`) plus bounded file items.
- **`createInputModeTracker({ hysteresisMs = 5000, now })`**: Immediately promotes higher-priority tactile inputs (`touch`, `pen`) and steps down to `keyboard`, `mouse`, or `gamepad` only after `hysteresisMs` of quiet on higher-priority tiers.
- **`readManagedConfiguration(keys, navigatorLike)`**: Reads `navigator.managed.getManagedConfiguration(keys)` on managed ChromeOS/enterprise sessions, returning a deep-frozen requested-key object or `null` on unmanaged browsers.

## References

- [W3C Web Application Manifest](https://www.w3.org/TR/appmanifest/)
- [Desktop Progressive Web Apps on ChromeOS](https://developers.google.com/chromeos/app-development/learn/desktop-progressive-web-apps)
- [Handling Input Changes](https://developers.google.com/chromeos/app-development/learn/handling-input-changes)
