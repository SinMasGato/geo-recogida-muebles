import { defineConfig } from 'vitest/config';

const runIntegration = process.env.RUN_INTEGRATION_TESTS === 'true';

export default defineConfig({
  test: {
    environment: 'node',
    exclude: runIntegration
      ? ['node_modules/**', 'dist/**']
      : ['node_modules/**', 'dist/**', 'tests/integration.test.ts'],
    env: {
      NODE_ENV: 'test',
      DB_HOST: process.env.DB_HOST ?? 'localhost',
      DB_PORT: process.env.DB_PORT ?? '5432',
      DB_NAME: process.env.DB_NAME ?? 'test_db',
      DB_USER: process.env.DB_USER ?? 'test_user',
      DB_PASSWORD: process.env.DB_PASSWORD ?? 'test_password',
      JWT_ACCESS_SECRET: process.env.JWT_ACCESS_SECRET ?? 'test-access-secret-min-32-chars-long',
      JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET ?? 'test-refresh-secret-min-32-chars-long',
    },
  },
});
