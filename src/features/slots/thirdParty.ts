import { and, eq, isNull } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { projectParties, users } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import type { AuthoritySlot } from '@/features/packs/schema/slots'
import { formatCivilDate } from '@/lib/formatDate'
import { type CivilDate, compareCivil } from '@/types/civilDate'
import type { SlotBindingRow } from './caseBindings'

async function partyEmailsOf(db: DbOrTx, ref: CaseRef): Promise<Set<string>> {
  const row = await loadCaseRow(db, ref)
  if (row?.projectId === null || row === null) return new Set()
  const parties = await db
    .select({ email: projectParties.email, userEmail: users.email })
    .from(projectParties)
    .leftJoin(users, eq(users.id, projectParties.userId))
    .where(and(eq(projectParties.projectId, row.projectId), isNull(projectParties.removedAt)))
  return new Set(
    parties
      .flatMap((p) => [p.email, p.userEmail])
      .filter((e): e is string => typeof e === 'string' && e !== '')
      .map((e) => e.toLowerCase()),
  )
}

export async function thirdPartyIssues(
  db: DbOrTx,
  ref: CaseRef,
  check: { slot: AuthoritySlot; binding: SlotBindingRow; on: CivilDate },
): Promise<string[]> {
  const { slot, binding, on } = check
  if (slot.actorFor === undefined || binding.party === null) return []
  const { name, licensedThrough, email } = binding.party
  const out: string[] = []
  if (licensedThrough !== '' && compareCivil(licensedThrough as CivilDate, on) === -1) {
    out.push(`${name}'s license lapsed on ${formatCivilDate(licensedThrough)}.`)
  }
  if (email !== '' && (await partyEmailsOf(db, ref)).has(email.toLowerCase())) {
    out.push(`${name} is a party to this application.`)
  }
  return out
}
