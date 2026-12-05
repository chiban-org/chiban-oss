export type IntegrationScope =
  | { kind: 'none' }
  | { kind: 'full' }
  | { kind: 'related'; files: string[]; includeDemoSeed: boolean }

const NO_INTEGRATION_EFFECT_DIRS = ['e2e/', '.claude/', 'docs/']
const DOCS_SITE_DIR = 'docs-site/'
const DEMO_SEED_SOURCES = [
  'src/features/demo/',
  'scripts/seedDemo.ts',
  'scripts/resetDemoDatabase.ts',
]
const TEST_RUNNER_CONFIG = /^(vitest\.[^/]+|drizzle\.config)\.ts$/
const TYPESCRIPT_SOURCE = /\.tsx?$/

function affectsNoIntegrationTest(path: string): boolean {
  if (NO_INTEGRATION_EFFECT_DIRS.some((dir) => path.startsWith(dir))) return true
  return path.endsWith('.md') && !path.startsWith(DOCS_SITE_DIR)
}

function needsFullRun(path: string): boolean {
  return TEST_RUNNER_CONFIG.test(path) || !TYPESCRIPT_SOURCE.test(path)
}

export function integrationScope(changedPaths: readonly string[]): IntegrationScope {
  const relevant = changedPaths.filter((path) => !affectsNoIntegrationTest(path))
  if (relevant.length === 0) return { kind: 'none' }
  if (relevant.some(needsFullRun)) return { kind: 'full' }
  const files = [...new Set(relevant)].sort()
  const includeDemoSeed = files.some((path) =>
    DEMO_SEED_SOURCES.some((source) => path.startsWith(source)),
  )
  return { kind: 'related', files, includeDemoSeed }
}
