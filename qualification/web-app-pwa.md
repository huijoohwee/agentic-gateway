# Web App Manifest & PWA Capabilities Qualification

| Handoff | Evidence and preserved features | Limits and explicit losses |
|---|---|---|
| W3C / ChromeOS Web App Manifest → Gateway `web/app-manifest` | Pure Web-standard JS (`connectors/web-app-manifest.mjs`, zero `node:*` imports, zero npm runtime dependencies) validates raw JSON or manifest objects up to `262,144` B against HTTPS or loopback origins, enforces same-origin `id`/`start_url`/`scope` containment, separates `"any"` (`192x192`, `512x512`, SVG) and `"maskable"` icon purposes while flagging `"any maskable"` safe-zone clipping, validates `display_override` (`window-controls-overlay`, `tabbed`), `file_handlers`, `share_target` (`GET` and `POST` `multipart/form-data`), `protocol_handlers` (`%s`), `shortcuts`, and `launch_handler`, emits deterministic JSON, and projects `resolver.mjs` route requirements offline. | Static manifest preflight does not verify decoded PNG/WebP pixel buffers or live Service Worker network responses. OS shelf pinning, file-association prompts, and share-sheet registration remain governed by browser installation state. |
| Browser / OS Web Capabilities → Gateway `web/app-capabilities` | Pure Web-standard JS (`connectors/web-app-capabilities.mjs`) collects deterministic `hostFacts` without UA sniffing or permission prompts, bridges `window.launchQueue` and `showOpenFilePicker` with `transfer/browser-files` (`importWithFallback` + `writeBlobToFileHandle`), bridges `navigator.share` and GET/POST `share_target` payloads with `transfer/copied-page` (`createPageCaptureStore`), tracks multi-input priority (`touch`/`pen` > `keyboard`/`mouse` > `gamepad`) via O(1) `now()` timestamps with zero timers, and reads bounded `navigator.managed` JSON dictionaries. | Writable `FileSystemFileHandle` edit permissions do not persist across browser restarts without user re-grant. Unmanaged browsers return `null` from `readManagedConfiguration`. Paid store billing APIs (such as Digital Goods / Play Billing) are excluded under the `$0` runtime rule. |
| Gateway Reference Preview (`tools/dev.mjs` + `tools/pwa-surface.mjs`) | Serves deterministic `/manifest.webmanifest`, distinct `"any"` and `"maskable"` SVG icons, `200`-only GET `/sw.js` Cache Storage precache (ignoring `Range` requests), strict CSP (`default-src 'none'`, `script-src 'self'`, `manifest-src 'self'`, `worker-src 'self'`, `img-src 'self'`), deep-linkable URL state (`?kind=`, `?q=`, `?layout=`, `?ref=`), `/` keyboard search focus, `>=44px` hit targets, `javaScriptEnabled: false` fallback links, and `assertAnnotationTargets` across desktop and mobile viewports with zero external requests. | Loopback document CSP retains `style-src-elem 'self' 'unsafe-inline'` in Dev enforce mode solely for the annotation overlay stylesheet probe while Report-Only enforces the strict production policy without `'unsafe-inline'`. |

## Offline Reproduction

Run from the `agentic-gateway` checkout:

```sh
npm run presets:check
npm run references:check
node --test test/web-app-manifest.test.mjs test/web-app-capabilities.test.mjs test/transfer.test.mjs test/dev.test.mjs
npm test
npm run test:browser
```

All checks execute offline against synthetic `launchQueue` handles, `FileSystemFileHandle` mocks, `FormData` share payloads, deterministic clocks, and loopback `http.createServer` + Playwright Chromium viewports (`macbook-pro-16`, `iphone-13`, and `javaScriptEnabled: false`).

[W3C Web Application Manifest](https://www.w3.org/TR/appmanifest/) · [File Handling API](https://wicg.github.io/file-handling/) · [Web Share Target](https://w3c.github.io/web-share-target/)
