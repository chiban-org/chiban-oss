import { and, eq, inArray } from 'drizzle-orm'
import { beforeAll, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { applications, clocks, configVersions } from '@/db/schema'
import { noticeCostSummary } from '@/features/abutters/noticeCosts'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { assessFees } from '@/features/fees/assess'
import type { FeeScheduleBody } from '@/features/fees/feeSchema'
import { loadCasePanel } from '@/features/lifecycle/panel/casePanelView'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import { loadPack } from '@/features/packs/loadPack'
import type { ScenarioDecisionCase } from '@/features/packs/schema'
import type { ActionResult } from '@/server/actionRunner'
import { saveAndPublish } from '@/test/configFixtures'
import { scheduledBoardCase } from '@/test/packSuite/boardFlow'
import { SUITE_PACKS, type SuitePack } from '@/test/packSuite/suitePacks'
import { publishedTypeBody, type SuiteWorld, suiteWorld } from '@/test/packSuite/world'
import type { ActionHarness } from '@/test/testHarness/actions'

type EndAction = (form: FormData) => Promise<ActionResult>

const signal = new AbortController().signal
const NOTICE_MAIL_CENTS = 1000

function suiteOf(id: string): SuitePack {
  const suite = SUITE_PACKS.find((s) => s.id === id)
  if (suite === undefined) throw new AppError(ErrorIds.DB_INVARIANT, `no suite pack ${id}`)
  return suite
}

function deniedCaseOf(suite: SuitePack): ScenarioDecisionCase {
  const found = suite.scenarios.decisions.find((c) => c.outcome === 'denied')
  if (found === undefined) {
    throw new AppError(ErrorIds.DB_INVARIANT, `no denied decision case in ${suite.id}`)
  }
  return found
}

async function chargeForMailedNotice(h: ActionHarness, world: SuiteWorld, typeKey: string) {
  const key = (await publishedTypeBody(h.db, typeKey))?.feeScheduleKey
  const [row] = await h.db
    .select({ body: configVersions.body })
    .from(configVersions)
    .where(
      and(
        eq(configVersions.kind, 'fee_schedule'),
        eq(configVersions.key, key ?? ''),
        eq(configVersions.status, 'published'),
      ),
    )
  const schedule = row?.body as FeeScheduleBody | undefined
  if (key === undefined || schedule === undefined) {
    throw new AppError(ErrorIds.DB_INVARIANT, `no fee schedule for ${typeKey}`)
  }
  await saveAndPublish(h.db, world.admin, 'fee_schedule', key, {
    ...schedule,
    lines: schedule.lines.map((line) =>
      line.code === 'notice_mail' && line.expr.op === 'per_unit'
        ? { ...line, expr: { ...line.expr, centsPerUnit: NOTICE_MAIL_CENTS } }
        : line,
    ),
  })
}

async function refusalsOffered(h: ActionHarness, world: SuiteWorld, applicationId: string) {
  const panel = await loadCasePanel(
    h.db,
    { kind: 'application', id: applicationId },
    world.staff,
    signal,
  )
  const [row] = await h.db
    .select({ key: applications.lifecycleKey, version: applications.lifecycleVersion })
    .from(applications)
    .where(eq(applications.id, applicationId))
  const lifecycle = pinnedLifecycle(loadPack(), row?.key ?? '', row?.version ?? 0)
  const refusing = lifecycle.transitions.filter((t) => t.purpose === 'refuse').map((t) => t.key)
  return (panel?.moves ?? []).map((m) => m.transitionKey).filter((k) => refusing.includes(k))
}

export function describeNoticeCostEnding(id: string, h: ActionHarness, end: EndAction): void {
  const suite = suiteOf(id)
  const c = deniedCaseOf(suite)
  let world: SuiteWorld

  beforeAll(async () => {
    world = await suiteWorld(h.db, suite)
    await chargeForMailedNotice(h, world, c.board.typeKey)
  }, 120_000)

  describe(`a ${id} board case under review with notice costs unpaid`, () => {
    it.each([
      ['the staff member', () => Promise.resolve(world.staff)],
      [
        'an administrator who records for boards but may not issue permits',
        () => h.actorFor('admin'),
      ],
    ] as const)(
      'ends through the board panel action recorded by %s and offers no refusal on the case panel',
      async (_who, recorder) => {
        const { applicationId } = await scheduledBoardCase(h.db, world, c.board)
        const assessed = await h.db.transaction((tx) =>
          assessFees(tx, applicationId, 'at_notice', world.staff, signal),
        )
        expect(assessed.ok).toBe(true)
        const before = await h.db
          .select({ state: applications.state })
          .from(applications)
          .where(eq(applications.id, applicationId))
        expect(before).toEqual([{ state: 'under_review' }])
        expect((await noticeCostSummary(h.db, applicationId, signal)).dueCents).toBeGreaterThan(0)
        expect(await refusalsOffered(h, world, applicationId)).toEqual([])
        h.signIn(await recorder())
        const result = await end(
          h.form({ applicationId, reason: 'Notice costs were not paid by the deadline.' }),
        )
        expect(result).toEqual({
          ok: true,
          message: 'The application was ended for unpaid notice costs.',
        })
        const [row] = await h.db
          .select({
            state: applications.state,
            stateCategory: applications.stateCategory,
            closureReason: applications.closureReason,
            decidedOn: applications.decidedOn,
          })
          .from(applications)
          .where(eq(applications.id, applicationId))
        expect(row).toEqual({
          state: 'denied',
          stateCategory: 'closed_denied',
          closureReason: 'notice_costs_unpaid',
          decidedOn: c.board.receivedOn,
        })
        const open = await h.db
          .select({ ruleKey: clocks.ruleKey })
          .from(clocks)
          .where(
            and(clocksOfApplication(applicationId), inArray(clocks.status, ['running', 'overdue'])),
          )
        expect(open).toEqual([])
      },
      120_000,
    )
  })
}
