import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { globalSetup: './test/global-setup.ts', fileParallelism: false, testTimeout: 30000, hookTimeout: 60000,
  env: { NODE_ENV: 'test', DATABASE_URL_APP: 'postgres://nu_app:appdev@localhost:5433/nu_test', DATABASE_URL_AUTH: 'postgres://nu_auth:authdev@localhost:5433/nu_test',
    DATA_KEY: Buffer.alloc(32, 7).toString('base64'), MAIL_MODE: 'dev' } } });
