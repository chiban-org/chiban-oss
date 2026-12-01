import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { completenessCopy } from '@/features/applications/completenessStep'
import { getStaffApplicationView } from '@/features/applications/staffApplicationView'
import { markComplete, markedCompleteMessage } from '@/features/building/completeness'
import type { ScenarioValues } from '@/features/packs/schema'
import { getPortalApplicationView } from '@/features/portal/portalView'
import { atSuiteTime } from '@/test/packSuite/clock'
import { type PinSection, renderPin } from '@/test/packSuite/pins'
import { clockRows, completenessRows, stateRows } from '@/test/packSuite/renderApplication'
import { type SuiteWorld, submitScenario } from '@/test/packSuite/world'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal

export const SHARED_INTAKE_DATES: readonly CivilDate[] = [
  '2027-06-30' as CivilDate,
  '2027-07-02' as CivilDate,
  '2027-07-03' as CivilDate,
]

async function staffViewOf(db: Db, world: SuiteWorld, applicationId: string, now: Date) {
  const view = await getStaffApplicationView(db, world.staff, applicationId, now, signal)
  if (view === null) throw new AppError(ErrorIds.DB_INVARIANT, 'no staff view for the intake')
  return view
}

async function intakeSections(
  db: Db,
  world: SuiteWorld,
  filing: { typeKey: string; values: ScenarioValues; date: CivilDate },
): Promise<PinSection[]> {
  const { typeKey, values, date } = filing
  const now = atSuiteTime(date)
  const applicationId = await submitScenario(db, world, { typeKey, receivedOn: date, values })
  const filed = await staffViewOf(db, world, applicationId, now)
  const portal = await getPortalApplicationView(db, world.applicant, applicationId, signal, now)
  const completed = await markComplete(
    db,
    world.staff,
    { applicationId, completedDate: date },
    signal,
    now,
  )
  if (!completed.ok) {
    throw new AppError(ErrorIds.DB_INVARIANT, `mark complete failed: ${completed.error}`)
  }
  const after = await staffViewOf(db, world, applicationId, now)
  return [
    {
      title: `Filed ${date}`,
      rows: [
        ...stateRows(filed, portal.ok ? portal.value : null),
        ...clockRows(filed.clocks),
        ...completenessRows(completenessCopy(filed), null),
      ],
    },
    {
      title: `Complete ${date}`,
      rows: [
        ...clockRows(after.clocks),
        ...completenessRows(
          completenessCopy(after),
          await markedCompleteMessage(db, applicationId, signal),
        ),
      ],
    },
  ]
}

export async function intakePin(db: Db, world: SuiteWorld): Promise<string> {
  const { typeKey, values, startDates } = world.suite.scenarios.intake
  const dates = [...new Set([...SHARED_INTAKE_DATES, ...startDates])].sort()
  const sections: PinSection[] = []
  for (const date of dates) {
    sections.push(...(await intakeSections(db, world, { typeKey, values, date })))
  }
  return renderPin(sections)
}

export interface IntakeBranchCase {
  readonly label: string
  readonly values: ScenarioValues
}

export const INTAKE_BRANCH_DATE = '2027-06-30' as CivilDate

export const INTAKE_BRANCHES: ReadonlyMap<string, readonly IntakeBranchCase[]> = new Map<
  string,
  readonly IntakeBranchCase[]
>([
  [
    'nh',
    [
      {
        label: 'nonresidential building',
        values: {
          work_type: 'building',
          description: 'Build a boat storage shed at Alder Pond.',
          classification: 'nonresidential',
        },
      },
      {
        label: 'residential building with ten units',
        values: {
          work_type: 'building',
          description: 'Build a ten unit lodge at Alder Pond.',
          classification: 'residential',
          dwelling_units: 10,
        },
      },
      {
        label: 'residential building with eleven units',
        values: {
          work_type: 'building',
          description: 'Build an eleven unit lodge at Alder Pond.',
          classification: 'residential',
          dwelling_units: 11,
        },
      },
    ],
  ],
])

export async function intakeBranchPins(
  db: Db,
  world: SuiteWorld,
  cases: readonly IntakeBranchCase[],
): Promise<{ label: string; text: string }[]> {
  const pins: { label: string; text: string }[] = []
  for (const each of cases) {
    const sections = await intakeSections(db, world, {
      typeKey: world.suite.scenarios.intake.typeKey,
      values: each.values,
      date: INTAKE_BRANCH_DATE,
    })
    pins.push({ label: each.label, text: renderPin(sections) })
  }
  return pins
}
