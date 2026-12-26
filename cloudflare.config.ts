import { bindings, defineConfig, defineWorker } from 'cf/config';

export default defineConfig({
  worker: defineWorker({
    name: 'agentic-gateway',
    entrypoint: './tools/gateway-worker.mjs',
    compatibilityDate: '2026-12-11',
    compatibilityFlags: ['nodejs_compat'],
    assets: { runWorkerFirst: true },
    env: {
      ASSETS: bindings.assets(),
      // The public Worker serves open data only. Tools that use private accounts stay on stdio.
      AGENTIC_GATEWAY_PROFILE: bindings.text('open-data'),
      AGENTIC_GATEWAY_ENABLE_OPEN_DATA: bindings.text('1'),
    },
    observability: { enabled: true },
  }),
});
