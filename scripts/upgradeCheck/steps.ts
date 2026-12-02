import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { compareTrees, type FileChange, isExpectedChange } from './compare'
import { type BeforeCodeFacts, databaseUrlFromEnvFile } from './guard'

export const SCRATCH_BUCKET = 'chiban-upgrade-check'
export const CHECK_DIR = 'scripts/upgradeCheck'

export function mainCheckoutEnvFile(cwd: string): string {
  const common = spawnSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
    cwd,
    encoding: 'utf8',
  })
  if (common.status !== 0) throw new AppError(ErrorIds.CFG_MISSING, 'git rev-parse failed', { cwd })
  return path.join(path.dirname(common.stdout.trim()), '.env')
}

export function envFileValues(file: string): Record<string, string> {
  if (!existsSync(file)) return {}
  const values: Record<string, string> = {}
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*)$/.exec(line)
    if (match?.[1] !== undefined && match[2] !== undefined) {
      values[match[1]] = match[2].trim().replace(/^(['"])(.*)\1$/, '$2')
    }
  }
  return values
}

export function devDatabaseUrl(file: string): string | null {
  return existsSync(file) ? databaseUrlFromEnvFile(readFileSync(file, 'utf8')) : null
}

export function runTsx(cwd: string, args: readonly string[], env: NodeJS.ProcessEnv): void {
  console.warn(`[upgrade-check] ${path.basename(cwd)}: tsx ${args.join(' ')}`)
  const result = spawnSync(path.join(cwd, 'node_modules/.bin/tsx'), args, {
    cwd,
    env,
    stdio: 'inherit',
  })
  if (result.status !== 0) {
    throw new AppError(ErrorIds.JOB_HANDLER_FAIL, 'tsx step failed', {
      cwd,
      args,
      status: result.status,
    })
  }
}

export function copyCheckInto(fromRoot: string, toRoot: string): () => void {
  const target = path.join(toRoot, CHECK_DIR)
  if (existsSync(target))
    throw new AppError(ErrorIds.FS_WRITE_FAIL, 'check copy target exists', { target })
  cpSync(path.join(fromRoot, CHECK_DIR), target, { recursive: true })
  return () => {
    rmSync(target, { recursive: true, force: true })
  }
}

function unifiedDiff(change: FileChange, beforeDir: string, afterDir: string): string {
  const before = change.before === null ? '/dev/null' : path.join(beforeDir, change.path)
  const after = change.after === null ? '/dev/null' : path.join(afterDir, change.path)
  const result = spawnSync('diff', ['-u', before, after], { encoding: 'utf8' })
  return result.stdout
}

export function writeDiff(outDir: string, pack: string): FileChange[] {
  const beforeDir = path.join(outDir, 'before', pack)
  const afterDir = path.join(outDir, 'after', pack)
  const changes = compareTrees(beforeDir, afterDir)
  const unexpected = changes.filter((change) => !isExpectedChange(change))
  const expected = changes.filter((change) => isExpectedChange(change))
  const summary = [
    `pack ${pack}: ${String(changes.length)} changed files`,
    `expected (${String(expected.length)}): ${expected.map((c) => c.path).join(', ') || 'none'}`,
    `unexpected (${String(unexpected.length)}):`,
    ...unexpected.map((change) => `  ${change.path}`),
  ]
  mkdirSync(path.join(outDir, 'diff'), { recursive: true })
  writeFileSync(path.join(outDir, 'diff', `${pack}-summary.txt`), `${summary.join('\n')}\n`)
  writeFileSync(
    path.join(outDir, 'diff', `${pack}.diff`),
    changes.map((change) => unifiedDiff(change, beforeDir, afterDir)).join(''),
  )
  console.warn(summary.join('\n'))
  return unexpected
}

function git(cwd: string, args: readonly string[]): ReturnType<typeof spawnSync> {
  return spawnSync('git', args, { cwd, encoding: 'utf8' })
}

export const CODE_PATHS = ['src', 'packs', 'drizzle'] as const

function codeTreesOf(cwd: string): string {
  return CODE_PATHS.map((codePath) => {
    const result = git(cwd, ['rev-parse', `HEAD:${codePath}`])
    if (result.status !== 0) {
      throw new AppError(ErrorIds.CFG_MISSING, 'no git tree', { cwd, codePath })
    }
    return String(result.stdout).trim()
  }).join(' ')
}

export function beforeCodeFacts(beforeRoot: string, afterRoot: string): BeforeCodeFacts {
  const commit = git(beforeRoot, ['rev-parse', 'HEAD'])
  if (commit.status !== 0) {
    throw new AppError(ErrorIds.CFG_MISSING, 'no git commit', { cwd: beforeRoot })
  }
  const beforeCommit = String(commit.stdout).trim()
  const ancestor = git(afterRoot, ['merge-base', '--is-ancestor', beforeCommit, 'HEAD'])
  const packSuite = git(beforeRoot, ['cat-file', '-e', 'HEAD:src/test/packSuite'])
  return {
    beforeCommit,
    beforeHasPackSuite: packSuite.status === 0,
    beforeTree: codeTreesOf(beforeRoot),
    headTree: codeTreesOf(afterRoot),
    beforeIsAncestor: ancestor.status === 0,
  }
}
