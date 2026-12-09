import { and, eq } from 'drizzle-orm'
import type { DbOrTx, Tx } from '@/db/client'
import { caseSubjectParties, registeredParties } from '@/db/schema'
import { toAuditActor } from '@/features/audit/actorRef'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { refreshDisclosure } from '@/features/disclosure/refresh'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { lockCaseRow } from '@/features/lifecycle/store/caseRow'
import type { SubjectParty } from '@/features/lifecycle/vocabulary/otherCases/partyFact'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export interface SubjectPartyLink {
  case: CaseRef
  partyId: string
  role: string
}

export async function linkSubjectParty(
  tx: Tx,
  input: SubjectPartyLink,
  actor: Actor,
  signal: AbortSignal,
): Promise<Result<void, 'not_found'>> {
  signal.throwIfAborted()
  await lockClosuresShared(tx)
  if ((await lockCaseRow(tx, input.case)) === null) return err('not_found')
  const [party] = await tx
    .select({ id: registeredParties.id })
    .from(registeredParties)
    .where(eq(registeredParties.id, input.partyId))
  if (party === undefined) return err('not_found')
  await tx
    .insert(caseSubjectParties)
    .values({
      caseKind: input.case.kind,
      caseId: input.case.id,
      partyId: input.partyId,
      role: input.role,
      linkedBy: actor.userId,
    })
    .onConflictDoNothing()
  await writeAudit(
    tx,
    {
      actor: toAuditActor(actor),
      action: 'case.subject_party_linked',
      entityType: input.case.kind,
      entityId: input.case.id,
      after: { partyId: input.partyId, role: input.role },
    },
    signal,
  )
  await refreshDisclosure(tx, input.case, new Date(), signal)
  return ok(undefined)
}

export async function subjectPartiesOf(
  db: DbOrTx,
  ref: CaseRef,
  role: string,
): Promise<SubjectParty[]> {
  const rows = await db
    .select({
      id: registeredParties.id,
      status: registeredParties.status,
      credential: registeredParties.credential,
      expiresOn: registeredParties.credentialExpiresOn,
    })
    .from(caseSubjectParties)
    .innerJoin(registeredParties, eq(registeredParties.id, caseSubjectParties.partyId))
    .where(
      and(
        eq(caseSubjectParties.caseKind, ref.kind),
        eq(caseSubjectParties.caseId, ref.id),
        eq(caseSubjectParties.role, role),
      ),
    )
  return rows.map((r) => ({
    id: r.id,
    status: r.status,
    credential: r.credential !== null && r.credential.trim() !== '',
    expiresOn: r.expiresOn as CivilDate | null,
  }))
}

export async function casesWithSubjectParties(
  db: DbOrTx,
  partyIds: readonly string[],
  role: string,
): Promise<CaseRef[]> {
  const out: CaseRef[] = []
  for (const partyId of partyIds) {
    const rows = await db
      .select({ kind: caseSubjectParties.caseKind, id: caseSubjectParties.caseId })
      .from(caseSubjectParties)
      .where(and(eq(caseSubjectParties.partyId, partyId), eq(caseSubjectParties.role, role)))
    out.push(...rows)
  }
  return out
}

export async function casesOfParty(db: DbOrTx, partyId: string): Promise<CaseRef[]> {
  return await db
    .selectDistinct({ kind: caseSubjectParties.caseKind, id: caseSubjectParties.caseId })
    .from(caseSubjectParties)
    .where(eq(caseSubjectParties.partyId, partyId))
    .orderBy(caseSubjectParties.caseKind, caseSubjectParties.caseId)
}
