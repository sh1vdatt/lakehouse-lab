import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// `base` must match the GitHub repository name, because GitHub Pages serves
// project sites from https://<user>.github.io/<repo>/.
export default defineConfig({
  base: '/lakehouse-lab/',
  plugins: [react()],
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
