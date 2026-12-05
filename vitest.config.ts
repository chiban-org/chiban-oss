import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { classifyTests } from './vitest.classify.ts'

const ROOT = fileURLToPath(new URL('.', import.meta.url))

const { unit, integration: allIntegration } = classifyTests(ROOT)
const DEMO_SEED_TEST_DIR = 'src/features/demo/'
const skipDemoSeedTests = process.env.GATE_SKIP_DEMO_SEED_TESTS === '1'
const integration = skipDemoSeedTests
  ? allIntegration.filter((file) => !file.startsWith(DEMO_SEED_TEST_DIR))
  : allIntegration

export default defineConfig({
  plugins: [react()],
  test: {
    globals: false,
    setupFiles: ['./vitest.setup.ts'],
    testTimeout: 60_000,
    hookTimeout: 120_000,
    environment: 'node',
    exclude: ['**/node_modules/**', '.claude/**', '.worktrees/**'],
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          include: unit,
          setupFiles: ['./vitest.setup.ts', './src/test/localTime/setup.ts'],
          globalSetup: ['./src/test/localTime/globalSetup.ts'],
        },
      },
      {
        extends: true,
        test: {
          name: 'integration',
          include: integration,
          globalSetup: ['./vitest.globalSetup.ts'],
        },
      },
    ],
  },
  resolve: {
    alias: {
      '@packs': fileURLToPath(new URL('./packs', import.meta.url)),
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
})
