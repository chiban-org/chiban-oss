import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clockAdjustments, clocks, recordEvents } from '@/db/schema'
import { shownOutcomeOf } from '@/features/applications/firedOutcomes'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { firedMoveOf } from '@/features/lifecycle/readers/outcomeMoves'
import { availableMoves } from '@/features/lifecycle/runner/availableMoves'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { firedCase } from '@/test/mapAmendmentFired'
import {
  decisionRowOf,
  type MapAmendmentWorld,
  setupMapAmendmentWorld,
  stateOf,
} from '@/test/mapAmendmentFixtures'
import { lateDenial, moveCase } from '@/test/mapAmendmentMoves'
import { auditActions, liveClockRows, operativeNodes } from '@/test/mapAmendmentReads'
import { at, clockStatus } from '@/test/mapAmendmentSteps'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import { portalLabelOf } from '@/test/portalLabelFixtures'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb
let world: MapAmendmentWorld
let app: string

const errorOf = (result: { ok: true } | { ok: false; error: unknown }) =>
  result.ok ? null : result.error
const ref = () => ({ kind: 'application', id: app }) as const
const denial = (votedOn: string, overrides: Record<string, unknown> = {}) =>
  lateDenial(handle.db, world, app, votedOn, at('2027-06-13'), overrides)

beforeEach(async () => {
  setActivePackForTest(XX_MAP_AMENDMENT)
  handle = await makeTestDb()
  world = await setupMapAmendmentWorld(handle.db)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('a council vote entered after the outcome fired', () => {
  it('supersedes a fired approval with a council denial dated day 80 and entered day 95', async () => {
    app = await firedCase(handle.db, world)
    expect((await denial('2027-05-29')).ok).toBe(true)
    expect(await stateOf(handle.db, app)).toMatchObject({ state: 'denied' })
    expect(await decisionRowOf(handle.db, app)).toMatchObject({ decidedOn: '2027-05-29' })
    expect(await firedMoveOf(handle.db, ref())).toBeNull()
    expect(await shownOutcomeOf(handle.db, app)).toBeNull()
    expect(await operativeNodes(handle.db, app)).toEqual([
      { kind: 'legislative_decision', occurredOn: '2027-05-29', outcome: 'denied' },
    ])
    expect(await liveClockRows(handle.db, app, 'xx.appeal.map_court')).toEqual([
      { startDate: '2027-05-29', currentDue: '2027-06-28' },
    ])
    expect(await clockStatus(handle.db, app, 'xx.ma.legislative')).toEqual({
      status: 'met',
      metOn: '2027-05-29',
    })
    expect(await portalLabelOf(handle.db, app)).toBe('Denied')
    expect(await auditActions(handle.db, app)).toContain('case.move_superseded')
  })

  it('lists a late council vote on a fired case, held to the hold-back checks', async () => {
    app = await firedCase(handle.db, world)
    const listed = (
      await availableMoves(handle.db, ref(), world.staff, signal, at('2027-06-13'))
    ).filter((m) => m.transitionKey === 'final_action_late')
    expect(listed).toMatchObject([{ conditional: true }])
    expect((await denial('2027-05-29')).ok).toBe(true)
  })

  it('refuses to revive a fired approval that was withdrawn afterwards', async () => {
    app = await firedCase(handle.db, world)
    const withdrawn = await moveCase(
      handle.db,
      world.staff,
      { applicationId: app, transitionKey: 'withdraw', effectiveOn: d('2027-06-12'), payload: {} },
      at('2027-06-12'),
    )
    expect(withdrawn.ok).toBe(true)
    expect(errorOf(await denial('2027-05-29'))).toBe('invalid_transition')
    expect(await stateOf(handle.db, app)).toMatchObject({ state: 'withdrawn' })
  })

  it('refuses a council vote dated day 91 after firing', async () => {
    app = await firedCase(handle.db, world)
    expect(errorOf(await denial('2027-06-09'))).toBe('condition_unmet')
  })

  it('supersedes a fired disapproval with an adopting override and leaves no clock stopped', async () => {
    app = await firedCase(handle.db, world, 'disapprove')
    expect(await stateOf(handle.db, app)).toMatchObject({ state: 'denied_by_law' })
    const adopted = await denial('2027-05-29', {
      outcome: 'approved',
      plan_finding: 'agrees_with_plan',
      findings: 'The plan calls for it.',
      votes_for: 5,
      votes_against: 2,
    })
    expect(errorOf(adopted)).toBeNull()
    expect(await stateOf(handle.db, app)).toMatchObject({
      state: 'adopted',
      stateCategory: 'decided',
      substep: 'adopted',
    })
    expect(await decisionRowOf(handle.db, app)).toMatchObject({ decidedOn: '2027-05-29' })
    const denials = await handle.db
      .select()
      .from(recordEvents)
      .where(and(eq(recordEvents.applicationId, app), eq(recordEvents.kind, 'application_denied')))
    expect(denials).toEqual([])
    const stopped = await handle.db
      .select({ id: clocks.id })
      .from(clocks)
      .where(and(clocksOfApplication(app), eq(clocks.status, 'stopped')))
    const waived = await handle.db
      .select({ clockId: clockAdjustments.clockId })
      .from(clockAdjustments)
    expect(stopped.filter((c) => !waived.some((w) => w.clockId === c.id))).toEqual([])
    expect(await operativeNodes(handle.db, app)).toEqual([
      { kind: 'legislative_decision', occurredOn: '2027-05-29', outcome: 'approved' },
    ])
  })

  it('keeps one live by-law move after the supersession', async () => {
    app = await firedCase(handle.db, world)
    expect((await denial('2027-05-29')).ok).toBe(true)
    expect(await firedMoveOf(handle.db, ref())).toBeNull()
    expect(await stateOf(handle.db, app)).toMatchObject({ state: 'denied' })
  })
})
