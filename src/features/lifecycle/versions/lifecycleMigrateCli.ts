import type { Db } from '@/db/client'
import { activePack } from '@/features/packs/registry'
import { err, ok, type Result } from '@/types/result'
import {
  applyLifecycleTransition,
  type LifecycleVersionTransition,
} from './applyLifecycleTransition'

const SYSTEM_ACTOR = { kind: 'system', job: 'lifecycles:migrate' } as const

export function parseLifecycleMigrateArgs(args: string[]): Result<'apply', string> {
  if (args.length === 1 && args[0] === '--apply') return ok('apply')
  return err('Pass exactly --apply')
}

export function declaredLifecycleTransitions(
  lifecycles: ReadonlyArray<{
    key: string
    version: number
    lifecycleTransitions?: { fromVersion: number }[]
  }>,
): LifecycleVersionTransition[] {
  return lifecycles.flatMap((l) =>
    (l.lifecycleTransitions ?? []).map((m) => ({
      id: `${l.key}:${m.fromVersion}-${l.version}`,
      lifecycleKey: l.key,
      fromVersion: m.fromVersion,
      toVersion: l.version,
    })),
  )
}

function inDependencyOrder(
  transitions: readonly LifecycleVersionTransition[],
): LifecycleVersionTransition[] {
  return [...transitions].sort(
    (a, b) =>
      a.lifecycleKey.localeCompare(b.lifecycleKey) ||
      a.fromVersion - b.fromVersion ||
      a.toVersion - b.toVersion,
  )
}

export async function runLifecycleMigrate(
  db: Db,
  transitions: readonly LifecycleVersionTransition[],
  print: (line: string) => void,
  signal: AbortSignal,
): Promise<number> {
  if (transitions.length === 0) {
    print('No lifecycle version transitions are declared.')
    return 0
  }
  const refused = new Map<string, string>()
  for (const t of inDependencyOrder(transitions)) {
    const blocker = refused.get(t.lifecycleKey)
    if (blocker !== undefined) {
      print(`${t.id}: skipped, waits for ${blocker}`)
      continue
    }
    const result = await applyLifecycleTransition(db, SYSTEM_ACTOR, t, signal)
    if (result.ok) print(`${t.id}: applied, ${result.value.affected} affected`)
    else if (result.error === 'already_applied') print(`${t.id}: already applied`)
    else {
      refused.set(t.lifecycleKey, t.id)
      print(`${t.id}: refused, ${JSON.stringify(result.error)}`)
    }
  }
  return refused.size === 0 ? 0 : 1
}

export async function lifecycleMigrateMain(db: Db, args: string[]): Promise<number> {
  const mode = parseLifecycleMigrateArgs(args)
  if (!mode.ok) {
    process.stderr.write(`${mode.error}\n`)
    return 1
  }
  return await runLifecycleMigrate(
    db,
    declaredLifecycleTransitions(activePack().manifest.lifecycles ?? []),
    (l) => process.stdout.write(`${l}\n`),
    AbortSignal.timeout(60_000),
  )
}
