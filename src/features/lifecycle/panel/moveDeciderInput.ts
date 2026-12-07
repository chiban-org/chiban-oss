import { z } from 'zod'
import type { DbOrTx } from '@/db/client'
import { loadApplicationContext } from '@/features/applications/context'
import { trimmed } from '@/features/input/field'
import { inputField } from '@/features/input/schemas'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'
import type { CivilDate } from '@/types/civilDate'
import { err, ok } from '@/types/result'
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
): Promise<string | false | null> {
  const { ref, transition, decidedBy } = choice
  if (decidedBy === null) return null
  if (ref.kind !== 'application') return false
  const app = await loadApplicationContext(db, ref.id, signal)
  if (app === null) return false
  const deciders = await decidersFor(db, app, transition, decidedOn, signal)
  return deciders.some((d) => d.userId === decidedBy) ? decidedBy : false
}
