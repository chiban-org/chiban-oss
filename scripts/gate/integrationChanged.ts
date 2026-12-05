import { execFileSync, spawnSync } from 'node:child_process'
import { integrationScope } from './integrationScope'

const UPSTREAM = 'origin/main'

function git(args: readonly string[]): string {
  return execFileSync('git', [...args], { encoding: 'utf8' })
}

function lines(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
}

function changedSinceUpstream(): string[] | null {
  try {
    const base = git(['merge-base', 'HEAD', UPSTREAM]).trim()
    return [
      ...lines(git(['diff', '--name-only', base])),
      ...lines(git(['ls-files', '--others', '--exclude-standard'])),
    ]
  } catch {
    return null
  }
}

function vitest(args: readonly string[], skipDemoSeedTests = false): number {
  const env = { ...process.env, GATE_SKIP_DEMO_SEED_TESTS: skipDemoSeedTests ? '1' : '0' }
  const run = spawnSync('vitest', [...args], { stdio: 'inherit', env })
  return run.status ?? 1
}

function main(): number {
  const changed = changedSinceUpstream()
  const scope = changed === null ? { kind: 'full' as const } : integrationScope(changed)
  const integration = ['--project', 'integration', '--passWithNoTests']
  if (scope.kind === 'none') {
    process.stdout.write(`Nothing changed since ${UPSTREAM} reaches an integration test.\n`)
    return 0
  }
  if (scope.kind === 'full') {
    process.stdout.write(
      `Running every integration test: the change reaches tests outside the import graph.\n`,
    )
    return vitest(['run', ...integration])
  }
  process.stdout.write(
    `Running integration tests related to ${scope.files.length} changed files.\n`,
  )
  if (!scope.includeDemoSeed) process.stdout.write('Leaving the demo seed tests to pnpm gate.\n')
  return vitest(['related', '--run', ...integration, ...scope.files], !scope.includeDemoSeed)
}

process.exit(main())
