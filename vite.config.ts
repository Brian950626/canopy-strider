import { defineConfig } from 'vitest/config';
import { assetFiles } from './plugins/assetFiles';

/** GitHub Pages serves the game from a folder named after the repository. */
const PAGES_BASE = '/canopy-strider/';

export default defineConfig(({ command, isPreview }) => ({
  // For what gets deployed and the preview of it; the dev server and the tests stay at the root.
  base: command === 'build' || isPreview ? PAGES_BASE : '/',
  plugins: [assetFiles()],
  server: {
    port: 5173,
  },
  build: {
    target: 'es2022',
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
}));
