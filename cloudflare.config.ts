import { bindings, defineConfig, defineWorker } from 'cf/config';

export default defineConfig({
  worker: defineWorker({
    name: 'agentic-gateway',
    entrypoint: './tools/gateway-worker.mjs',
    // From this date fetch accepts redirect: 'error', which several connectors still use.
    compatibilityDate: '2026-12-22',
    compatibilityFlags: ['nodejs_compat'],
    workersDev: true,
    previewUrls: false,
    assets: { runWorkerFirst: true },
    env: {
      ASSETS: bindings.assets(),
      GATEWAY_BURST: bindings.rateLimit({ namespace: '42001', simple: { limit: 120, period: 60 } }),
      // The public Worker serves open data only. Tools that use private accounts stay on stdio.
      AGENTIC_GATEWAY_PROFILE: bindings.text('open-data'),
      AGENTIC_GATEWAY_ENABLE_OPEN_DATA: bindings.text('1'),
      CF_VERSION_METADATA: bindings.versionMetadata(),
    },
    observability: { enabled: true, redactQueryString: true, traces: { enabled: true, headSamplingRate: 0.1 } },
  }),
});
