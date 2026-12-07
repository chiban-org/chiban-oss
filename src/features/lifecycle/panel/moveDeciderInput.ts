import { z } from 'zod'
import type { DbOrTx } from '@/db/client'
import { loadApplicationContext } from '@/features/applications/context'
import type { Actor } from '@/features/auth/actor'
import { trimmed } from '@/features/input/field'
import { inputField } from '@/features/input/schemas'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { DeciderRef } from '@/features/lifecycle/runner/types'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'
import type { CivilDate } from '@/types/civilDate'
import { err, ok } from '@/types/result'
import { deciderFor } from './moveDecider'
import { decidersFor } from './moveDeciders'

export function decidedByField() {
  return inputField((raw) => {
    const value = trimmed(raw)
    if (value === '') return ok(null)
    return z.uuid().safeParse(value).success ? ok(value) : err('Choose who decides.')
  })
}

export async function chosenDecider(
  db: DbOrTx,
  choice: { ref: CaseRef; transition: LifecycleTransition; decidedBy: string | null },
  decidedOn: CivilDate,
  signal: AbortSignal,
): Promise<DeciderRef | false | null> {
  const { ref, transition, decidedBy } = choice
  if (decidedBy === null) return null
  if (ref.kind !== 'application') return false
  const app = await loadApplicationContext(db, ref.id, signal)
  if (app === null) return false
  const deciders = await decidersFor(db, app, transition, decidedOn, signal)
  return deciders.some((d) => d.userId === decidedBy)
    ? { kind: 'person', userId: decidedBy }
    : false
}

export async function deciderOfChoice(
  db: DbOrTx,
  viewer: Actor,
  move: { transition: LifecycleTransition; payload: Record<string, unknown> },
  chosen: DeciderRef | null,
): Promise<DeciderRef> {
  if (chosen?.kind === 'slot') return chosen
  const person = chosen?.kind === 'person' ? chosen.userId : undefined
  return await deciderFor(db, viewer, move.transition, move.payload, person)
}
