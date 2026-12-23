import { defineConfig } from 'vitest/config';
import { assetFiles } from './plugins/assetFiles';

export default defineConfig({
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
});
