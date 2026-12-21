import { defineConfig } from 'vitest/config';
import backendConfig from './vitest.config.js';

export default defineConfig({
  plugins: backendConfig.plugins,
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
  },
});
