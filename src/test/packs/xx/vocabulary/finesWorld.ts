import { eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import {
  counselOutcomes,
  counselReferrals,
  documents,
  enforcementCases,
  enforcementFines,
} from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { openEnforcementCase } from '@/features/enforcement/cases'
import type { CaseRef } from '@/features/lifecycle/caseRef'

const signal = new AbortController().signal

export interface DailyFine {
  amountCents?: number
  perDayCents: number
  accruesFrom: string
  accruesUntil?: string
  capCents?: number
}

export async function fineCase(db: Db, staff: Actor, openedAt: Date): Promise<CaseRef> {
  const opened = await openEnforcementCase(
    db,
    staff,
    { locationText: '6 Ledger Lane' },
    signal,
    openedAt,
  )
  if (!opened.ok) throw new AppError(ErrorIds.DB_INVARIANT, 'fine case not opened')
  await db
    .update(enforcementCases)
    .set({ state: 'violation_found', stateCategory: 'open' })
    .where(eq(enforcementCases.id, opened.value.caseId))
  return { kind: 'enforcement_case', id: opened.value.caseId }
}

async function counselOutcome(db: Db, caseId: string, staff: Actor): Promise<string> {
  const [doc] = await db
    .insert(documents)
    .values({
      recordKind: 'enforcement_case',
      recordId: caseId,
      title: 'Counsel packet',
      docKind: 'attachment',
      createdByKind: 'system',
    })
    .returning({ id: documents.id })
  const [referral] = await db
    .insert(counselReferrals)
    .values({
      caseId,
      referredOn: '2027-01-15',
      counselName: 'Town counsel',
      purpose: 'penalty_action',
      packetDocumentId: doc?.id ?? '',
      referredBy: staff.userId,
    })
    .returning({ id: counselReferrals.id })
  const [outcome] = await db
    .insert(counselOutcomes)
    .values({
      referralId: referral?.id ?? '',
      kind: 'judgment_for_town',
      occurredOn: '2027-01-29',
      court: 'Vellmora District Court',
      docket: '2027-CV-0601',
      recordedBy: staff.userId,
    })
    .returning({ id: counselOutcomes.id })
  return outcome?.id ?? ''
}

export async function dailyFine(
  db: Db,
  ref: CaseRef,
  staff: Actor,
  fine: DailyFine,
): Promise<string> {
  const [row] = await db
    .insert(enforcementFines)
    .values({
      caseId: ref.id,
      kind: 'civil_penalty',
      amountCents: fine.amountCents ?? 0,
      perDayCents: fine.perDayCents,
      accruesFrom: fine.accruesFrom,
      accruesUntil: fine.accruesUntil ?? null,
      capCents: fine.capCents ?? null,
      imposedOn: '2027-01-29',
      court: 'Vellmora District Court',
      docket: '2027-CV-0601',
      counselOutcomeId: await counselOutcome(db, ref.id, staff),
      recordedBy: staff.userId,
    })
    .returning({ id: enforcementFines.id })
  return row?.id ?? ''
}
