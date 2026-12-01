import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { loadGraphNodeRows } from '@/features/appeals/graphNodeRows'
import { recentApplicationActivity } from '@/features/applications/activity'
import { getStaffApplicationView } from '@/features/applications/staffApplicationView'
import { recordSelectmenCertification } from '@/features/boards/certification'
import { loadBoardPanel } from '@/features/boards/panelData'
import { toGraphNodes } from '@/features/decisions/decisionView'
import { getPortalApplicationView } from '@/features/portal/portalView'
import { atSuiteTime } from '@/test/packSuite/clock'
import { type PinSection, renderPin } from '@/test/packSuite/pins'
import { clockRows, panelRows, stateRows } from '@/test/packSuite/renderApplication'
import { graphRows } from '@/test/packSuite/renderBoard'
import { startCase } from '@/test/packSuite/runOut'
import type { SuiteWorld } from '@/test/packSuite/world'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const date = (iso: string): CivilDate => iso as CivilDate

export interface CertificationRequest {
  readonly requestedOn: CivilDate
  readonly outcome: 'pending' | 'certified' | 'refused'
  readonly decidedOn?: CivilDate
}

export interface CertificationCase {
  readonly label: string
  readonly requests: readonly CertificationRequest[]
}

export interface CertificationPlan {
  readonly baseRunOutLabel: string
  readonly cases: readonly CertificationCase[]
}

export const CERTIFICATION_PLANS: ReadonlyMap<string, CertificationPlan> = new Map([
  [
    'nh',
    {
      baseRunOutLabel: 'site plan decision, regional impact',
      cases: [
        {
          label: 'certification pending',
          requests: [{ requestedOn: date('2027-07-19'), outcome: 'pending' }],
        },
        {
          label: 'certification certified',
          requests: [
            {
              requestedOn: date('2027-07-19'),
              outcome: 'certified',
              decidedOn: date('2027-07-25'),
            },
          ],
        },
        {
          label: 'certification refused',
          requests: [{ requestedOn: date('2027-07-19'), outcome: 'refused' }],
        },
        {
          label: 'two requests refused then certified',
          requests: [
            { requestedOn: date('2027-07-19'), outcome: 'refused' },
            {
              requestedOn: date('2027-07-26'),
              outcome: 'certified',
              decidedOn: date('2027-07-28'),
            },
          ],
        },
      ],
    },
  ],
])

async function afterRequests(
  db: Db,
  world: SuiteWorld,
  applicationId: string,
  on: CivilDate,
): Promise<string> {
  const now = atSuiteTime(on)
  const staff = await getStaffApplicationView(db, world.staff, applicationId, now, signal)
  if (staff === null) throw new AppError(ErrorIds.DB_INVARIANT, 'no staff view for the case')
  const portal = await getPortalApplicationView(db, world.applicant, applicationId, signal, now)
  const sections: PinSection[] = [
    { title: 'Clocks', rows: clockRows(staff.clocks) },
    { title: 'State', rows: stateRows(staff, portal.ok ? portal.value : null) },
  ]
  const panel = await loadBoardPanel(db, world.staff, applicationId, signal)
  if (panel !== null) sections.push({ title: 'Board panel', rows: panelRows(panel) })
  const activity = await recentApplicationActivity(db, world.staff, applicationId, signal)
  sections.push({ title: 'Activity', rows: activity.map((entry) => [entry.what]) })
  const nodes = await toGraphNodes(db, await loadGraphNodeRows(db, applicationId), signal)
  sections.push({ title: 'Appeal graph', rows: nodes.length === 0 ? [['none']] : graphRows(nodes) })
  return renderPin(sections)
}

export async function certificationPins(
  db: Db,
  world: SuiteWorld,
  plan: CertificationPlan,
): Promise<{ label: string; text: string }[]> {
  const base = world.suite.scenarios.runOut.find((c) => c.label === plan.baseRunOutLabel)
  if (base === undefined) {
    throw new AppError(ErrorIds.DB_INVARIANT, `no run-out case ${plan.baseRunOutLabel}`)
  }
  const pins: { label: string; text: string }[] = []
  for (const each of plan.cases) {
    const started = await startCase(db, world, base)
    let last = base.startOn
    for (const request of each.requests) {
      atSuiteTime(request.requestedOn)
      const recorded = await recordSelectmenCertification(
        db,
        world.staff,
        { applicationId: started.applicationId, ...request },
        signal,
      )
      if (!recorded.ok) {
        throw new AppError(
          ErrorIds.DB_INVARIANT,
          `certification: ${JSON.stringify(recorded.error)}`,
        )
      }
      last = request.decidedOn ?? request.requestedOn
    }
    pins.push({
      label: each.label,
      text: await afterRequests(db, world, started.applicationId, last),
    })
  }
  return pins
}
