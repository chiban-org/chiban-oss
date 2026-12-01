import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { loadGraphNodeRows } from '@/features/appeals/graphNodeRows'
import { getStaffApplicationView } from '@/features/applications/staffApplicationView'
import { generateDecisionDocuments } from '@/features/decisions/decisionDocuments'
import { loadDecisionView, toGraphNodes } from '@/features/decisions/decisionView'
import { loadDeliveryGroups } from '@/features/decisions/deliveryView'
import { fileDecision } from '@/features/decisions/fileDecision'
import type { ScenarioDecisionCase } from '@/features/packs/schema'
import { getPortalApplicationView } from '@/features/portal/portalView'
import { deliver } from '@/test/deliveryFixtures'
import { pdfBytes, uploadAs } from '@/test/documentFixtures'
import { downloadObject } from '@/test/objectBytes'
import { decidedBoardCase } from '@/test/packSuite/boardFlow'
import { atSuiteTime } from '@/test/packSuite/clock'
import { type PinSection, renderPin } from '@/test/packSuite/pins'
import { clockRows, stateRows } from '@/test/packSuite/renderApplication'
import { deliveryRows, documentRows, graphRows } from '@/test/packSuite/renderBoard'
import type { SuiteWorld } from '@/test/packSuite/world'
import { pdfWording } from '@/test/pdfWording'
import { addDays, type CivilDate, compareCivil } from '@/types/civilDate'

const signal = new AbortController().signal

export function windowLabelsShown(text: string, labels: readonly string[]): string[] {
  return labels.filter((label) => text.includes(label))
}

export async function documentSections(db: Db, world: SuiteWorld, decisionId: string) {
  const made = await generateDecisionDocuments(db, world.store, world.staff, decisionId, signal)
  if (!made.ok) {
    if (made.error === 'no_template') {
      return [
        { title: 'Notice of decision', rows: [['none']], ordered: true },
        { title: 'Decision letter', rows: [['none']], ordered: true },
      ]
    }
    throw new AppError(ErrorIds.DB_INVARIANT, `documents: ${made.error}`)
  }
  const wording = async (documentId: string) =>
    documentRows(await pdfWording(await downloadObject(db, world.store, documentId)))
  return [
    {
      title: 'Notice of decision',
      rows: await wording(made.value.noticeOfDecisionId),
      ordered: true,
    },
    { title: 'Decision letter', rows: await wording(made.value.letterId), ordered: true },
  ]
}

export async function deliverEveryRow(
  db: Db,
  world: SuiteWorld,
  applicationId: string,
  on: CivilDate,
) {
  for (const group of await loadDeliveryGroups(db, applicationId, signal)) {
    for (const row of group.rows) {
      const delivered = await deliver(db, world.staff, row.id, on)
      if (!delivered.ok) {
        throw new AppError(ErrorIds.DB_INVARIANT, `delivery: ${JSON.stringify(delivered.error)}`)
      }
    }
  }
}

export async function fileOn(
  db: Db,
  world: SuiteWorld,
  ids: { applicationId: string; decisionId: string },
  filedOn: CivilDate,
): Promise<string[]> {
  const now = atSuiteTime(filedOn)
  const minutes = await uploadAs(
    db,
    world.store,
    world.staff,
    { kind: 'application', id: ids.applicationId },
    pdfBytes('minutes'),
    { title: 'Minutes' },
  )
  const filed = await fileDecision(
    db,
    world.staff,
    { decisionId: ids.decisionId, filedOn, minutesDocumentId: minutes.documentId },
    signal,
    now,
  )
  if (!filed.ok) throw new AppError(ErrorIds.DB_INVARIANT, `filing: ${filed.error}`)
  const view = await loadDecisionView(db, world.staff, ids.decisionId, signal, filedOn)
  return [
    view?.filedText ?? 'none',
    view?.filingDue?.text ?? 'none',
    filed.value.late ? 'late' : 'on time',
  ]
}

export async function decisionPin(
  db: Db,
  world: SuiteWorld,
  c: ScenarioDecisionCase,
): Promise<string> {
  const decided = await decidedBoardCase(db, world, c)
  const { applicationId, decisionId } = decided
  const votedOn = c.board.hearing.meetingOn
  const deliveredOn = addDays(votedOn, 1)
  const documents = await documentSections(db, world, decisionId)
  const before = deliveryRows(await loadDeliveryGroups(db, applicationId, signal))
  await deliverEveryRow(db, world, applicationId, deliveredOn)
  const after = deliveryRows(await loadDeliveryGroups(db, applicationId, signal))
  const filing = c.filedOn === null ? [] : [await fileOn(db, world, decided, c.filedOn)]
  const lastDay =
    c.filedOn !== null && compareCivil(c.filedOn, deliveredOn) > 0 ? c.filedOn : deliveredOn
  const now = atSuiteTime(lastDay)
  const staff = await getStaffApplicationView(db, world.staff, applicationId, now, signal)
  const portal = await getPortalApplicationView(db, world.applicant, applicationId, signal, now)
  if (staff === null) throw new AppError(ErrorIds.DB_INVARIANT, 'no staff view after the decision')
  const graph = await toGraphNodes(db, await loadGraphNodeRows(db, applicationId), signal)
  const sections: PinSection[] = [
    ...documents,
    {
      title: 'Delivery',
      rows: [
        ...before.map((row) => ['Before delivering', ...row]),
        ...after.map((row) => ['After delivering', ...row]),
      ],
    },
    { title: 'Filing', rows: filing },
    { title: 'Appeal graph', rows: graphRows(graph) },
    { title: 'Clocks', rows: clockRows(staff.clocks) },
    { title: 'State', rows: stateRows(staff, portal.ok ? portal.value : null) },
  ]
  return renderPin(sections)
}
