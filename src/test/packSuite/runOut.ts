import { eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { applications, clocks } from '@/db/schema'
import { loadGraphNodeRows } from '@/features/appeals/graphNodeRows'
import { getStaffApplicationView } from '@/features/applications/staffApplicationView'
import { CORE_STATES, type CoreState } from '@/features/applications/states'
import { boardMeetingCalendar } from '@/features/boards/calendar'
import { loadBoardPanel } from '@/features/boards/panelData'
import { startClocksFor } from '@/features/clocks/startClocks'
import { toGraphNodes } from '@/features/decisions/decisionView'
import { loadPack } from '@/features/packs/loadPack'
import {
  BoardKindSchema,
  DECISION_OUTCOMES,
  type ScenarioRunOutCase,
} from '@/features/packs/schema'
import { getPortalApplicationView } from '@/features/portal/portalView'
import { clocksDailyJob } from '@/jobs/clocksDaily'
import { runJob } from '@/jobs/defineJob'
import { makeApplication } from '@/test/applicationFixtures'
import { atSuiteTime } from '@/test/packSuite/clock'
import { recordScenarioDeterminations } from '@/test/packSuite/determinations'
import { type PinSection, renderPin } from '@/test/packSuite/pins'
import { clockRows, panelRows, stateRows } from '@/test/packSuite/renderApplication'
import { graphRows } from '@/test/packSuite/renderBoard'
import type { SuiteWorld } from '@/test/packSuite/world'
import { addDays, type CivilDate, compareCivil } from '@/types/civilDate'

const signal = new AbortController().signal

export interface RunOutCasePin {
  readonly label: string
  readonly text: string
}

export interface RunOutResult {
  readonly text: string
  readonly cases: readonly RunOutCasePin[]
  readonly startedRuleKeys: readonly string[]
}

export interface StartedCase {
  readonly c: ScenarioRunOutCase
  readonly applicationId: string
  readonly ruleKeys: readonly string[]
}

async function ruleKeysOf(db: Db, applicationId: string): Promise<string[]> {
  const rows = await db.select().from(clocks).where(eq(clocks.applicationId, applicationId))
  return rows.map((clock) => clock.ruleKey)
}

function outcomeOf(outcome: string) {
  const found = DECISION_OUTCOMES.find((candidate) => candidate === outcome)
  if (found === undefined) {
    throw new AppError(ErrorIds.DB_INVARIANT, `unknown decision outcome ${outcome}`)
  }
  return found
}

function coreStateOf(state: string): CoreState {
  const found = CORE_STATES.find((s) => s === state)
  if (found === undefined) throw new AppError(ErrorIds.DB_INVARIANT, `${state} is not a core state`)
  return found
}

function decisionFactsOf(c: ScenarioRunOutCase) {
  const { finalReviewBoard, outcome, ...rest } = c.decisionFacts
  return {
    ...rest,
    ...(finalReviewBoard === undefined
      ? {}
      : { finalReviewBoard: BoardKindSchema.parse(finalReviewBoard) }),
    ...(outcome === undefined ? {} : { outcome: outcomeOf(outcome) }),
  }
}

export async function startCase(
  db: Db,
  world: SuiteWorld,
  c: ScenarioRunOutCase,
): Promise<StartedCase> {
  const made = await makeApplication(
    db,
    world,
    { state: coreStateOf(c.state), receivedDate: c.startOn },
    atSuiteTime(c.startOn),
    c.typeKey,
  )
  if (c.localOptions !== undefined) {
    await db
      .update(applications)
      .set({ applicability: c.localOptions })
      .where(eq(applications.id, made.applicationId))
  }
  await recordScenarioDeterminations(db, world, made.applicationId, c.determinations, c.startOn)
  await db.transaction((tx) =>
    startClocksFor(
      tx,
      made.applicationId,
      c.event,
      c.startOn,
      signal,
      loadPack(),
      boardMeetingCalendar(tx),
      decisionFactsOf(c),
    ),
  )
  return {
    c,
    applicationId: made.applicationId,
    ruleKeys: await ruleKeysOf(db, made.applicationId),
  }
}

async function latestDue(db: Db): Promise<CivilDate> {
  const rows = await db.select().from(clocks)
  const dues = rows.map((clock) => clock.currentDue as CivilDate).sort(compareCivil)
  const latest = dues.at(-1)
  if (latest === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'no run-out clock started')
  return latest
}

async function afterRunOut(
  db: Db,
  world: SuiteWorld,
  started: StartedCase,
  today: CivilDate,
): Promise<string> {
  const now = atSuiteTime(today)
  const staff = await getStaffApplicationView(db, world.staff, started.applicationId, now, signal)
  if (staff === null) throw new AppError(ErrorIds.DB_INVARIANT, 'no staff view for the case')
  const portal = await getPortalApplicationView(
    db,
    world.applicant,
    started.applicationId,
    signal,
    now,
  )
  const sections: PinSection[] = [
    { title: 'Clocks', rows: clockRows(staff.clocks) },
    { title: 'State', rows: stateRows(staff, portal.ok ? portal.value : null) },
  ]
  const panel = await loadBoardPanel(db, world.staff, started.applicationId, signal)
  if (panel !== null) sections.push({ title: 'Board panel', rows: panelRows(panel) })
  const nodes = await toGraphNodes(db, await loadGraphNodeRows(db, started.applicationId), signal)
  if (nodes.length > 0) sections.push({ title: 'Appeal graph', rows: graphRows(nodes) })
  return renderPin(sections)
}

export async function runOutPin(db: Db, world: SuiteWorld): Promise<RunOutResult> {
  const started: StartedCase[] = []
  for (const c of world.suite.scenarios.runOut) started.push(await startCase(db, world, c))
  const today = addDays(await latestDue(db), 1)
  atSuiteTime(today)
  const ran = await runJob(db, clocksDailyJob, { today }, signal)
  if (!ran.ok) throw new AppError(ErrorIds.DB_INVARIANT, `daily job: ${ran.error}`)
  const cases: RunOutCasePin[] = []
  for (const each of started) {
    cases.push({ label: each.c.label, text: await afterRunOut(db, world, each, today) })
  }
  return {
    text: cases.map((each) => each.text).join('\n'),
    cases,
    startedRuleKeys: [...new Set(started.flatMap((each) => each.ruleKeys))].sort(),
  }
}
