import type { DbOrTx } from '@/db/client'
import type { clocks } from '@/db/schema'
import { loadApplicationContext } from '@/features/applications/context'
import { factsWithDeterminations } from '@/features/clocks/derivedFacts'
import type { ProjectFacts } from '@/features/forms/validateSubmission'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadFactContext } from '@/features/lifecycle/facts/loadContext'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'

export interface ClockOwnerFacts {
  owner: CaseRef
  facts: ProjectFacts
  applicationId: string | undefined
}

export function clockOwnerOf(
  clock: Pick<typeof clocks.$inferSelect, 'caseKind' | 'caseId'>,
): CaseRef {
  return { kind: clock.caseKind, id: clock.caseId }
}

export async function clockOwnerFacts(
  db: DbOrTx,
  clock: Pick<typeof clocks.$inferSelect, 'caseKind' | 'caseId'>,
  signal: AbortSignal,
): Promise<ClockOwnerFacts | null> {
  const owner = clockOwnerOf(clock)
  if (owner.kind === 'application') {
    const app = await loadApplicationContext(db, owner.id, signal)
    if (app === null) return null
    const facts = await factsWithDeterminations(db, owner.id, app.facts)
    return { owner, facts, applicationId: owner.id }
  }
  const row = await loadCaseRow(db, owner)
  if (row === null || row.lifecycleKey === null) return null
  const ctx = await loadFactContext(db, owner, signal)
  return { owner, facts: ctx.facts, applicationId: undefined }
}
