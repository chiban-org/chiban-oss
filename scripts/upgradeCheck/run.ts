import path from 'node:path'
import { parseArgs } from 'node:util'
import { beforeCodeRefusal, childEnvironment, scratchDatabaseRefusal } from './guard'
import {
  beforeCodeFacts,
  copyCheckInto,
  devDatabaseUrl,
  envFileValues,
  mainCheckoutEnvFile,
  runTsx,
  SCRATCH_BUCKET,
  writeDiff,
} from './steps'

const PACKS = ['nh', 'me'] as const
const AFTER_ROOT = path.resolve(import.meta.dirname, '../..')

const { values } = parseArgs({
  options: {
    before: { type: 'string' },
    out: { type: 'string' },
    pack: { type: 'string', multiple: true },
    now: { type: 'string' },
  },
})
const beforeRoot = path.resolve(values.before ?? '')
const outDir = path.resolve(values.out ?? '')
if (values.before === undefined || values.out === undefined) {
  console.error(
    'usage: DATABASE_URL=postgres://.../chiban_upgrade_<name> run.ts --before <pre-round worktree> --out <dir> [--pack nh|me] [--now ISO]',
  )
  process.exit(1)
}
const packs = values.pack ?? [...PACKS]
const now = values.now ?? `${new Date().toISOString().slice(0, 10)}T16:00:00.000Z`

// eslint-disable-next-line no-restricted-properties -- CLI boundary
const operator: NodeJS.ProcessEnv = process.env
const envFile = mainCheckoutEnvFile(AFTER_ROOT)
const refusal =
  scratchDatabaseRefusal(operator.DATABASE_URL, devDatabaseUrl(envFile)) ??
  beforeCodeRefusal(beforeCodeFacts(beforeRoot, AFTER_ROOT))
if (refusal !== null) {
  console.error(`refusing to run: ${refusal}`)
  process.exit(1)
}
const envFileDefaults = envFileValues(envFile)

function envFor(pack: string): NodeJS.ProcessEnv {
  return {
    ...childEnvironment(operator, envFileDefaults),
    NODE_ENV: 'development',
    ENABLE_DEV_SIGN_IN: 'true',
    S3_BUCKET: SCRATCH_BUCKET,
    CHIBAN_PACK: pack,
  }
}

function checkPack(pack: string): boolean {
  const env = envFor(pack)
  const render = path.join('scripts', 'upgradeCheck', 'render.ts')
  runTsx(beforeRoot, ['scripts/resetDemoDatabase.ts'], env)
  runTsx(beforeRoot, ['src/entrypoints/migrate.ts'], env)
  runTsx(beforeRoot, ['scripts/seedDemo.ts'], env)
  runTsx(beforeRoot, [render, path.join(outDir, 'before', pack), now], env)
  runTsx(AFTER_ROOT, ['src/entrypoints/migrate.ts'], env)
  runTsx(AFTER_ROOT, [render, path.join(outDir, 'after', pack), now], env)
  return writeDiff(outDir, pack).length === 0
}

const removeCopy = copyCheckInto(AFTER_ROOT, beforeRoot)
let clean = true
try {
  runTsx(beforeRoot, ['src/entrypoints/storageInit.ts'], envFor(packs[0] ?? 'nh'))
  for (const pack of packs) clean = checkPack(pack) && clean
} finally {
  removeCopy()
  runTsx(AFTER_ROOT, [path.join('scripts', 'upgradeCheck', 'dropBucket.ts')], envFor('nh'))
}
console.warn(`[upgrade-check] rendered at ${now}; output in ${outDir}`)
process.exit(clean ? 0 : 2)
