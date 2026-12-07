import { and, eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { applications, caseLinks, documents } from '@/db/schema'
import { loadApplicationContext } from '@/features/applications/context'
import { recordDecision } from '@/features/decisions/recordDecision'
import { recordDecisionRecording, recordFinalWrittenApproval } from '@/features/decisions/recording'
import { gateByKey } from '@/features/gates/registry'
import type { BoardWorld } from '@/test/boardFixtures'
import { BOARD_FIXTURE_NOW } from '@/test/boardFixtures'
import { decideUnderXx, HEARING_DATE, heldXxHearing, VOTES } from '@/test/deliveryFixtures'
import { postAction } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const NOW = new Date('2027-09-30T16:00:00Z')

export interface Decided {
  applicationId: string
  decisionId: string
}

export function varianceSteps(db: Db, world: BoardWorld) {
  async function approve(made: Decided, approvedOn = '2027-04-20'): Promise<Decided> {
    const result = await recordFinalWrittenApproval(
      db,
      world.staff,
      { decisionId: made.decisionId, approvedOn: approvedOn as CivilDate },
      signal,
      NOW,
    )
    if (!result.ok) throw new AppError(ErrorIds.DB_INVARIANT, `approval: ${result.error}`)
    return made
  }

  async function approvedVariance(): Promise<Decided> {
    return await approve(await decideUnderXx(db, world))
  }

  async function approvedOfType(typeKey: string): Promise<Decided> {
    const held = await heldXxHearing(db, world, typeKey)
    const decided = await recordDecision(
      db,
      world.staff,
      {
        ...held,
        votedOn: HEARING_DATE as CivilDate,
        outcome: 'approved',
        motion: 'Move to approve as presented.',
        votes: VOTES,
        findings: 'The proposal meets each criterion.',
      },
      signal,
      BOARD_FIXTURE_NOW,
    )
    if (!decided.ok) throw new AppError(ErrorIds.DB_INVARIANT, 'not decided')
    return { applicationId: held.applicationId, decisionId: decided.value.decisionId }
  }

  async function recordCertificate(made: Decided, recordedOn = '2027-05-10') {
    const [doc] = await db
      .insert(documents)
      .values({
        recordKind: 'application',
        recordId: made.applicationId,
        title: 'Certificate of approval',
        docKind: 'attachment',
        createdByKind: 'system',
      })
      .returning({ id: documents.id })
    return await recordDecisionRecording(
      db,
      world.staff,
      {
        decisionId: made.decisionId,
        registry: 'Vellmora County Registry of Deeds',
        book: '4410',
        page: '212',
        recordedOn: recordedOn as CivilDate,
        certificateDocumentId: doc?.id ?? '',
      },
      signal,
      NOW,
    )
  }

  async function relyOn(planningId: string, varianceId: string) {
    const { linkRelianceAction } = await import(
      '@/app/(staff)/staff/applications/[applicationId]/relianceActions'
    )
    return await postAction(
      db,
      world.staff,
      linkRelianceAction,
      { applicationId: planningId, varianceApplicationId: varianceId },
      NOW,
    )
  }

  async function gateResult(applicationId: string, key: string) {
    const gate = gateByKey(key)
    const context = await loadApplicationContext(db, applicationId, signal)
    if (gate === undefined || context === null) return null
    return await db.transaction((tx) =>
      gate.evaluate(tx, context, '2027-06-01' as CivilDate, signal),
    )
  }

  async function numberOf(applicationId: string): Promise<string> {
    const [row] = await db
      .select({ number: applications.number })
      .from(applications)
      .where(eq(applications.id, applicationId))
    return row?.number ?? ''
  }

  async function linksOfKind(applicationId: string, linkKind: string) {
    return await db
      .select()
      .from(caseLinks)
      .where(and(eq(caseLinks.toId, applicationId), eq(caseLinks.linkKind, linkKind)))
  }

  return {
    approve,
    approvedVariance,
    approvedOfType,
    recordCertificate,
    relyOn,
    gateResult,
    numberOf,
    linksOfKind,
  }
}
