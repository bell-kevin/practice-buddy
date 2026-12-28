/// <reference types="node" />
// tsconfig pins `types` to vite/client, so Node's globals (`process`) are
// requested explicitly here rather than relied on implicitly.
import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Same-origin path to a locally running `omr-service` container, so photo and
 * PDF recognition works in `npm run dev` and `npm run preview` with no
 * configuration and no CORS setup. Production keeps the worker on its own
 * origin; the built `dist/` output stays a plain static site.
 */
const omrProxy = {
  '/omr': {
    target: process.env.OMR_DEV_TARGET || 'http://127.0.0.1:8000',
    changeOrigin: true,
    rewrite: (path: string) => path.replace(/^\/omr/, ''),
    timeout: 300_000,
    proxyTimeout: 300_000,
  },
};

export default defineConfig({
  // Relative addresses let one build run at the root of a domain and in a
  // folder, which is where GitHub Pages puts it (/practiceBuddy/).
  base: './',
  plugins: [react()],
  server: {
    watch: {
      ignored: ['**/.tools/**', '**/.git/**', '**/dist/**'],
    },
    proxy: omrProxy,
  },
  preview: {
    proxy: omrProxy,
  },
  // homr-web finds its Web Worker and onnxruntime its .wasm files relative to
  // their own modules, which pre-bundling for the dev server would move.
  optimizeDeps: {
    exclude: ['homr-web', 'onnxruntime-web'],
    include: ['homr-web > @techstark/opencv-js'],
  },
  // One file per worker: split up, OpenCV's chunk loads the worker's entry again.
  worker: {
    format: 'es',
    rolldownOptions: { output: { inlineDynamicImports: true } },
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('.', import.meta.url)),
    },
  },
  build: {
    target: 'es2022',
    sourcemap: true,
  },
});
