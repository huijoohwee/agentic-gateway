import { bindings, defineConfig, defineWorker } from 'cf/config';

export default defineConfig({
  worker: defineWorker({
    name: 'agentic-gateway',
    entrypoint: './tools/gateway-worker.mjs',
    compatibilityDate: '2026-12-11',
    compatibilityFlags: ['nodejs_compat'],
    assets: { runWorkerFirst: true },
    env: { ASSETS: bindings.assets() },
  }),
});
