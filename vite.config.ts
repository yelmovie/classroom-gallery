import { readdirSync, unlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig, type Plugin } from 'vite';

function isAppleMetadata(name: string) {
  return name.startsWith('._') || name === '.DS_Store';
}

function cleanBuildOutput(directory: string) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) cleanBuildOutput(path);
    else if (isAppleMetadata(entry.name)) unlinkSync(path);
  }
}

const cleanAssets: Plugin = {
  name: 'filter-macos-build-metadata',
  configureServer(server) {
    server.middlewares.use((request, response, next) => {
      const segments = new URL(request.url ?? '/', 'http://localhost').pathname.split('/');
      if (!segments.some(isAppleMetadata)) return next();
      response.statusCode = 404;
      response.end();
    });
  },
  writeBundle(options) {
    if (options.dir) {
      cleanBuildOutput(resolve(options.dir));
    }
  },
};

export default defineConfig({
  plugins: [cleanAssets, cloudflare({ persistState: { path: './.work/cloud-state' } })],
});
