import { eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { applications, clocks } from '@/db/schema'
import { loadGraphNodeRows } from '@/features/appeals/graphNodeRows'
import { recordDecisionNotice } from '@/features/applications/decisionNotice'
import { unmetItems } from '@/features/applications/documentChecklist'
import { documentItemsOf } from '@/features/applications/documentItemSchema'
import { acceptWithoutDocument } from '@/features/applications/documentItems'
import { getStaffApplicationView } from '@/features/applications/staffApplicationView'
import { decideStaffApplication } from '@/features/applications/staffDecision'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { recordCounterPayment } from '@/features/counter/counterPayment'
import { toGraphNodes } from '@/features/decisions/decisionView'
import { issueApplication } from '@/features/issuance/issueApplication'
import { feeBalance } from '@/features/ledger/feeBalance'
import { moveApplication } from '@/features/lifecycle/kinds/applicationMoves'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import { buildPermitPdf } from '@/features/permits/permitDocuments'
import { getPortalApplicationView } from '@/features/portal/portalView'
import { expireLapsedPermits } from '@/jobs/clocksDaily'
import { pdfBytes, uploadAs } from '@/test/documentFixtures'
import { atSuiteTime } from '@/test/packSuite/clock'
import { type PinSection, renderPin } from '@/test/packSuite/pins'
import { clockRows, stateRows } from '@/test/packSuite/renderApplication'
import { documentRows, graphRows } from '@/test/packSuite/renderBoard'
import { publishedTypeBody, type SuiteWorld, submitScenario } from '@/test/packSuite/world'
import { pdfWording } from '@/test/pdfWording'
import { signedOffReview } from '@/test/reviewFixtures'
import { addDays, type CivilDate, compareCivil } from '@/types/civilDate'

const signal = new AbortController().signal

async function rowVersionOf(db: Db, applicationId: string): Promise<number> {
  const [row] = await db
    .select({ rowVersion: applications.rowVersion })
    .from(applications)
    .where(eq(applications.id, applicationId))
  if (row === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'no application row')
  return row.rowVersion
}

async function viewOf(db: Db, world: SuiteWorld, applicationId: string, on: CivilDate) {
  const now = atSuiteTime(on)
  const staff = await getStaffApplicationView(db, world.staff, applicationId, now, signal)
  if (staff === null) throw new AppError(ErrorIds.DB_INVARIANT, 'no staff view for the permit')
  const portal = await getPortalApplicationView(db, world.applicant, applicationId, signal, now)
  return { staff, portal: portal.ok ? portal.value : null }
}

async function recordNoticeWhenOwed(
  db: Db,
  world: SuiteWorld,
  applicationId: string,
  decidedOn: CivilDate,
) {
  const { staff } = await viewOf(db, world, applicationId, decidedOn)
  if (staff.decisionNotice?.required !== true || staff.decisionNotice.mailedOn !== null) return
  const uploaded = await uploadAs(
    db,
    world.store,
    world.staff,
    { kind: 'application', id: applicationId },
    pdfBytes('decision notice'),
    { title: 'Decision notice' },
  )
  const recorded = await recordDecisionNotice(
    db,
    world.staff,
    { applicationId, documentId: uploaded.documentId, mailedOn: decidedOn },
    signal,
    atSuiteTime(decidedOn),
  )
  if (!recorded.ok) throw new AppError(ErrorIds.DB_INVARIANT, `notice: ${recorded.error}`)
}

async function acceptBeforeIssueItems(
  db: Db,
  world: SuiteWorld,
  applicationId: string,
  typeKey: string,
  values: Readonly<Record<string, string | number | boolean>>,
) {
  const body = await publishedTypeBody(db, typeKey)
  for (const item of unmetItems(documentItemsOf(body ?? {}), ['before_issue'], values)) {
    const accepted = await acceptWithoutDocument(
      db,
      world.staff,
      { applicationId, itemKey: item.key, reason: 'Seen at the counter.' },
      signal,
    )
    if (!accepted.ok) {
      throw new AppError(ErrorIds.DB_INVARIANT, `document ${item.key} not accepted`)
    }
  }
}

async function payFeesDue(db: Db, world: SuiteWorld, applicationId: string, on: CivilDate) {
  const due = (await feeBalance(db, applicationId, signal)).lines.filter(
    (line) => line.dueCents > 0 && line.stage !== 'at_renewal',
  )
  if (due.length === 0) return
  const paid = await recordCounterPayment(
    db,
    world.staff,
    {
      method: 'cash',
      amountCents: due.reduce((sum, line) => sum + line.dueCents, 0),
      payerName: 'Recipient 1',
      allocations: due.map((line) => ({
        targetKind: 'fee_assessment_line' as const,
        applicationId,
        feeAssessmentId: line.feeAssessmentId,
        stage: line.stage,
        feeCode: line.feeCode,
        amountCents: line.dueCents,
      })),
    },
    signal,
    atSuiteTime(on),
  )
  if (!paid.ok) throw new AppError(ErrorIds.DB_INVARIANT, `payment: ${paid.error}`)
}

async function latestExerciseByDue(db: Db, applicationId: string): Promise<CivilDate | null> {
  const pack = loadPack()
  const rows = await db.select().from(clocks).where(clocksOfApplication(applicationId))
  const dues = rows
    .filter((clock) => clock.status === 'running')
    .filter((clock) => {
      const rule = ruleByKey(pack, clock.ruleKey, clock.ruleVersion)
      return rule.kind === 'clock' && rule.clockType === 'exercise_by'
    })
    .map((clock) => clock.currentDue as CivilDate)
    .sort(compareCivil)
  return dues.at(-1) ?? null
}

function afterIssueSections(
  staff: Awaited<ReturnType<typeof viewOf>>,
  prefix: string,
  graph: ReturnType<typeof graphRows> | null,
): PinSection[] {
  const sections: PinSection[] = [
    { title: `${prefix} clocks`, rows: clockRows(staff.staff.clocks) },
    { title: `${prefix} state`, rows: stateRows(staff.staff, staff.portal) },
  ]
  if (graph !== null) sections.push({ title: 'Appeal graph', rows: graph })
  return sections
}

export async function permitPin(db: Db, world: SuiteWorld): Promise<string> {
  const { typeKey, values, receivedOn, decidedOn } = world.suite.scenarios.permit
  const applicationId = await submitScenario(db, world, { typeKey, receivedOn, values })
  const reviewVersion = await rowVersionOf(db, applicationId)
  const reviewed = await db.transaction((tx) =>
    moveApplication(
      tx,
      world.staff,
      {
        applicationId,
        purpose: 'complete',
        coreTarget: 'under_review',
        expectedRowVersion: reviewVersion,
      },
      signal,
      atSuiteTime(receivedOn),
    ),
  )
  if (!reviewed.ok)
    throw new AppError(ErrorIds.DB_INVARIANT, `review: ${JSON.stringify(reviewed.error)}`)
  const body = await publishedTypeBody(db, typeKey)
  if (body?.workflow.reviewRequired !== false) {
    await signedOffReview(db, world, applicationId, signal)
  }
  atSuiteTime(decidedOn)
  const decided = await decideStaffApplication(
    db,
    world.staff,
    {
      applicationId,
      outcome: 'decided',
      reason: null,
      decidedOn,
      expectedRowVersion: await rowVersionOf(db, applicationId),
    },
    world.store,
    signal,
  )
  if (!decided.ok)
    throw new AppError(ErrorIds.DB_INVARIANT, `decision: ${JSON.stringify(decided.error)}`)
  await recordNoticeWhenOwed(db, world, applicationId, decidedOn)
  await acceptBeforeIssueItems(db, world, applicationId, typeKey, values)
  await payFeesDue(db, world, applicationId, decidedOn)
  atSuiteTime(decidedOn)
  const issued = await issueApplication(db, world.staff, { applicationId }, signal, {
    store: world.store,
    now: atSuiteTime(decidedOn),
  })
  if (!issued.ok)
    throw new AppError(ErrorIds.DB_INVARIANT, `issue: ${JSON.stringify(issued.error)}`)
  const pdf = await buildPermitPdf(db, applicationId, signal)
  if (!pdf.ok) throw new AppError(ErrorIds.DB_INVARIANT, 'no permit pdf')
  const graph = graphRows(
    await toGraphNodes(db, await loadGraphNodeRows(db, applicationId), signal),
  )
  const issuedView = await viewOf(db, world, applicationId, decidedOn)
  const sections: PinSection[] = [
    { title: 'Permit', rows: documentRows(await pdfWording(pdf.value)), ordered: true },
    ...afterIssueSections(issuedView, 'Issued', graph),
  ]
  const lapseDue = await latestExerciseByDue(db, applicationId)
  if (lapseDue !== null) {
    const expiredOn = addDays(lapseDue, 1)
    atSuiteTime(expiredOn)
    const failures = await db.transaction((tx) => expireLapsedPermits(tx, expiredOn, signal))
    if (failures.length > 0) {
      throw new AppError(ErrorIds.DB_INVARIANT, `expiry: ${failures.join('; ')}`)
    }
    sections.push(
      ...afterIssueSections(await viewOf(db, world, applicationId, expiredOn), 'Expired', null),
    )
  }
  return renderPin(sections)
}
