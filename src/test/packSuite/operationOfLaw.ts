import { noticeStatusText } from '@/app/(staff)/staff/applications/[applicationId]/decisionNoticePanel'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { loadGraphNodeRows } from '@/features/appeals/graphNodeRows'
import { recordDecisionNotice } from '@/features/applications/decisionNotice'
import { getStaffApplicationView } from '@/features/applications/staffApplicationView'
import type { CoreState } from '@/features/applications/states'
import { toGraphNodes } from '@/features/decisions/decisionView'
import type { ScenarioRunOutCase } from '@/features/packs/schema'
import { getPortalApplicationView } from '@/features/portal/portalView'
import { clocksDailyJob } from '@/jobs/clocksDaily'
import { runJob } from '@/jobs/defineJob'
import { pdfBytes, uploadAs } from '@/test/documentFixtures'
import { atSuiteTime } from '@/test/packSuite/clock'
import { type PinSection, renderPin } from '@/test/packSuite/pins'
import { clockRows, stateRows } from '@/test/packSuite/renderApplication'
import { graphRows } from '@/test/packSuite/renderBoard'
import { startCase } from '@/test/packSuite/runOut'
import type { SuiteWorld } from '@/test/packSuite/world'
import { addDays, type CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const date = (iso: string): CivilDate => iso as CivilDate

export interface OperationOfLawCase {
  readonly label: string
  readonly state: CoreState
  readonly noticeMailedOn: CivilDate | null
}

export interface OperationOfLawPlan {
  readonly typeKey: string
  readonly startEvent: ScenarioRunOutCase['event']
  readonly startOn: CivilDate
  readonly cases: readonly OperationOfLawCase[]
}

export const OPERATION_OF_LAW_PLANS: ReadonlyMap<string, OperationOfLawPlan> = new Map([
  [
    'me',
    {
      typeKey: 'BP',
      startEvent: 'application_received',
      startOn: date('2027-03-02'),
      cases: [
        { label: 'refused by silence', state: 'under_review', noticeMailedOn: null },
        { label: 'notice recorded in time', state: 'decided', noticeMailedOn: date('2027-03-30') },
      ],
    },
  ],
])

async function recordNotice(
  db: Db,
  world: SuiteWorld,
  applicationId: string,
  mailedOn: CivilDate,
): Promise<void> {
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
    { applicationId, documentId: uploaded.documentId, mailedOn },
    signal,
    atSuiteTime(mailedOn),
  )
  if (!recorded.ok) throw new AppError(ErrorIds.DB_INVARIANT, `notice: ${recorded.error}`)
}

async function afterTheClock(
  db: Db,
  world: SuiteWorld,
  applicationId: string,
  today: CivilDate,
): Promise<string> {
  const now = atSuiteTime(today)
  const staff = await getStaffApplicationView(db, world.staff, applicationId, now, signal)
  if (staff === null) throw new AppError(ErrorIds.DB_INVARIANT, 'no staff view for the case')
  const portal = await getPortalApplicationView(db, world.applicant, applicationId, signal, now)
  const notice = staff.decisionNotice
  const sections: PinSection[] = [
    { title: 'Clocks', rows: clockRows(staff.clocks) },
    { title: 'State', rows: stateRows(staff, portal.ok ? portal.value : null) },
    {
      title: 'Decision notice panel',
      rows: [[notice === null ? 'none' : noticeStatusText(notice, staff.state, staff.today)]],
    },
  ]
  const nodes = await toGraphNodes(db, await loadGraphNodeRows(db, applicationId), signal)
  sections.push({ title: 'Appeal graph', rows: nodes.length === 0 ? [['none']] : graphRows(nodes) })
  return renderPin(sections)
}

export async function operationOfLawPins(
  db: Db,
  world: SuiteWorld,
  plan: OperationOfLawPlan,
): Promise<{ label: string; text: string }[]> {
  const started: { label: string; applicationId: string }[] = []
  for (const each of plan.cases) {
    const base: ScenarioRunOutCase = {
      label: each.label,
      typeKey: plan.typeKey,
      state: each.state,
      event: plan.startEvent,
      startOn: plan.startOn,
      determinations: [],
      decisionFacts: {},
    }
    const case_ = await startCase(db, world, base)
    if (each.noticeMailedOn !== null) {
      await recordNotice(db, world, case_.applicationId, each.noticeMailedOn)
    }
    started.push({ label: each.label, applicationId: case_.applicationId })
  }
  const today = addDays(date('2027-04-01'), 1)
  atSuiteTime(today)
  const ran = await runJob(db, clocksDailyJob, { today }, signal)
  if (!ran.ok) throw new AppError(ErrorIds.DB_INVARIANT, `daily job: ${ran.error}`)
  const pins: { label: string; text: string }[] = []
  for (const each of started) {
    pins.push({
      label: each.label,
      text: await afterTheClock(db, world, each.applicationId, today),
    })
  }
  return pins
}
