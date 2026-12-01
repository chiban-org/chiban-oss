import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import type { StaffApplicationView } from '@/features/applications/staffApplicationView'
import { getStaffApplicationView } from '@/features/applications/staffApplicationView'
import { resolveRuleLength } from '@/features/clocks/ruleEngine'
import { createClock } from '@/features/clocks/startClocks'
import type { ProjectFacts } from '@/features/forms/validateSubmission'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import type { ClockRule } from '@/features/packs/schema'
import { makeApplication } from '@/test/applicationFixtures'
import { dueTargets, startFor } from '@/test/packSuite/dueTargets'
import { renderPin } from '@/test/packSuite/pins'
import { clockRows } from '@/test/packSuite/renderApplication'
import type { SuiteWorld } from '@/test/packSuite/world'
import { type CivilDate, dayOfWeek } from '@/types/civilDate'

const signal = new AbortController().signal

const NO_FACTS: ProjectFacts = { classification: null, dwellingUnits: null, afterTheFact: false }

const CLOCK_TYPE_LABELS: Record<ClockRule['clockType'], string> = {
  action_due: 'action due',
  filing_window: 'filing window',
  notice_lead: 'notice lead',
  exercise_by: 'exercise by',
}

export interface HolidayProbe {
  readonly year: number
  readonly holiday: string
}

export const HOLIDAY_PROBES: ReadonlyMap<string, readonly HolidayProbe[]> = new Map([
  ['me', [{ year: 2028, holiday: 'Juneteenth' }]],
])

function probeTarget(world: SuiteWorld, probe: HolidayProbe): CivilDate {
  const found = world.suite.pack.holidays(probe.year).find((h) => h.name === probe.holiday)
  if (found === undefined || dayOfWeek(found.date) < 1 || dayOfWeek(found.date) > 5) {
    throw new AppError(ErrorIds.DB_INVARIANT, `${probe.holiday} is not a weekday in ${probe.year}`)
  }
  return found.date
}

async function dueDatePinsFor(
  db: Db,
  world: SuiteWorld,
  targets: readonly CivilDate[],
  labelSuffix: string,
): Promise<{ caseLabel: string; text: string }[]> {
  const pack = loadPack()
  const clockRules = pack.rules.flatMap((rule) =>
    rule.kind === 'clock' && rule.length.unit !== 'stated_date' ? [rule] : [],
  )
  const made = await makeApplication(db, world, { state: 'under_review' }, new Date(), 'BP')
  const typeByClockKey = new Map<string, ClockRule['clockType']>()
  for (const rule of clockRules) typeByClockKey.set(rule.key, rule.clockType)
  await db.transaction(async (tx) => {
    for (const rule of clockRules) {
      const setting = 'fromSetting' in rule.length ? ruleByKey(pack, rule.length.fromSetting) : null
      const length = resolveRuleLength(rule, NO_FACTS, setting, undefined)
      for (const target of targets) {
        await createClock(
          tx,
          {
            applicationId: made.applicationId,
            rule,
            facts: NO_FACTS,
            event: rule.startEvent,
            onDate: startFor(rule, length.value, length.unit, target),
            pack,
          },
          signal,
        )
      }
    }
  })
  const view = await getStaffApplicationView(
    db,
    world.staff,
    made.applicationId,
    new Date(),
    signal,
  )
  if (view === null)
    throw new AppError(ErrorIds.DB_INVARIANT, 'no staff view for the due date application')
  const groups = new Map<ClockRule['clockType'], StaffApplicationView['clocks']>()
  for (const clock of view.clocks) {
    const type = typeByClockKey.get(clock.ruleKey)
    if (type === undefined) continue
    groups.set(type, [...(groups.get(type) ?? []), clock])
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([type, clocks]) => ({
      caseLabel: `${CLOCK_TYPE_LABELS[type]}${labelSuffix}`,
      text: renderPin([{ title: 'Clocks', rows: clockRows(clocks) }]),
    }))
}

export async function dueDatePins(
  db: Db,
  world: SuiteWorld,
): Promise<{ caseLabel: string; text: string }[]> {
  return await dueDatePinsFor(db, world, dueTargets(world.suite.pack, 2027), '')
}

export async function holidayProbePins(
  db: Db,
  world: SuiteWorld,
  probes: readonly HolidayProbe[],
): Promise<{ caseLabel: string; text: string }[]> {
  const pins: { caseLabel: string; text: string }[] = []
  for (const probe of probes) {
    pins.push(
      ...(await dueDatePinsFor(
        db,
        world,
        [probeTarget(world, probe)],
        ` ${probe.holiday} ${probe.year}`,
      )),
    )
  }
  return pins
}
