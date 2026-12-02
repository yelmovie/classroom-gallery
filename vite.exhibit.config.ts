import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

const threeLicense = readFileSync(new URL('./node_modules/three/LICENSE', import.meta.url), 'utf8').trimEnd();

export default defineConfig({
  publicDir: false,
  build: {
    outDir: 'public/exhibit-3d/runtime',
    emptyOutDir: true,
    lib: {
      entry: 'src/exhibit-3d/index.js',
      formats: ['es'],
      fileName: () => 'exhibit.js',
    },
    rolldownOptions: {
      output: { codeSplitting: false, banner: `/*!\n${threeLicense}\n*/` },
    },
  },
});
