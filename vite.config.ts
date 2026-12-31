import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';

// Only in the built site, because the dev server needs inline scripts and a web socket.
// `connect-src 'self'` means the page cannot send an opened log to any other site.
const contentSecurityPolicy: Plugin = {
  name: 'content-security-policy',
  apply: 'build',
  transformIndexHtml: () => [
    {
      tag: 'meta',
      injectTo: 'head-prepend',
      attrs: {
        'http-equiv': 'Content-Security-Policy',
        content:
          "default-src 'self'; connect-src 'self'; img-src 'self' data: blob:; style-src 'self'; script-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'",
      },
    },
  ],
};

// `base` must match the GitHub repository name, because GitHub Pages serves
// project sites from https://<user>.github.io/<repo>/.
export default defineConfig({
  base: '/lakehouse-lab/',
  plugins: [react(), contentSecurityPolicy],
  // Only the tests load Parquet files, as fixtures.
  assetsInclude: ['**/*.parquet'],
  test: {
    include: ['tests/**/*.test.ts'],
    // Without this, Vitest replaces CSS with an empty file, and the contrast test needs the colours.
    css: true,
    environment: 'node',
  },
});
