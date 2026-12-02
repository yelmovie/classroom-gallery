import { bindings, defineConfig, exports } from 'cf/config';

export default defineConfig({
  worker: {
    name: 'classroom-doodle-wall',
    entrypoint: './worker.mjs',
    compatibilityDate: '2026-11-29',
    workersDev: true,
    previewUrls: false,
    assets: {
      htmlHandling: 'none',
      runWorkerFirst: ['/', '/draw', '/draw/', '/index.html', '/village', '/village/', '/village.html', '/api/*'],
    },
    env: {
      ASSETS: bindings.assets(),
      ROOM_CREATION_LIMIT: bindings.rateLimit({
        namespace: '734219081',
        simple: { limit: 8, period: 60 },
      }),
      VILLAGE_REACTION_LIMIT: bindings.rateLimit({
        namespace: '734219082',
        simple: { limit: 300, period: 60 },
      }),
    },
    exports: {
      GalleryRoom: exports.durableObject({ storage: 'sqlite' }),
    },
    observability: {
      enabled: true,
      redactQueryString: true,
      logs: { enabled: true, invocationLogs: false },
      traces: { enabled: true, headSamplingRate: 0.01 },
    },
  },
});
