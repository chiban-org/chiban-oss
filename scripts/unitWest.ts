import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { LOCAL_TIME_TESTS_FILE, REPO_ROOT, testFilesFromList } from '../src/test/localTime/listFile'

export const WEST_TIME_ZONE = 'America/Los_Angeles'

function main(): number {
  if (!existsSync(LOCAL_TIME_TESTS_FILE)) {
    process.stderr.write(`${LOCAL_TIME_TESTS_FILE} is missing; run pnpm test:unit first.\n`)
    return 1
  }
  const files = testFilesFromList(readFileSync(LOCAL_TIME_TESTS_FILE, 'utf8'))
  if (files.length === 0) {
    process.stdout.write('No unit test read the machine time zone; nothing to rerun.\n')
    return 0
  }
  process.stdout.write(`Rerunning ${files.length} unit test files in ${WEST_TIME_ZONE}.\n`)
  const run = spawnSync(
    path.join(REPO_ROOT, 'node_modules', '.bin', 'vitest'),
    ['run', '--project', 'unit', ...files],
    {
      cwd: REPO_ROOT,
      stdio: 'inherit',
      env: { ...process.env, TZ: WEST_TIME_ZONE },
    },
  )
  return run.status ?? 1
}

process.exit(main())
