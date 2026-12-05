import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { caseTransitions } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  at16,
  clockRows,
  eventRows,
  type LifecycleWorld,
  move,
  moveBy,
  openSiteReview,
  setupLifecycleWorld,
  transitionRows,
} from '@/test/lifecycleFixtures'
import { applicationDocument } from '@/test/mapAmendmentSteps'
import {
  EMIT_ON_PARENT_ON_TAKE_UP,
  EXTENSIONS_ON,
  OUTCOME_EVENTS,
  REQUEST_ON_TAKE_UP,
  WHEN_EVENT_MISSING,
} from '@/test/packs/xx/runnerVariants'
import { staffActor } from '@/test/parcels'
import { err } from '@/types/result'
import { runMove } from './runMove'
import type { DeciderRef } from './types'

const signal = new AbortController().signal
const LAW: DeciderRef = { kind: 'reserved', actor: 'operation_of_law' }
const APPLICANT: DeciderRef = { kind: 'reserved', actor: 'applicant' }
const BY_LAW_PAYLOAD = {
  outcome: 'grant',
  clock: 'xx.sr.decision',
  trigger: 'on_elapse',
  due_on: '2027-02-15',
  fired_on: '2027-02-16',
}

const vote = (outcome: string, on = '2027-02-10') => ({
  outcome,
  voted_on: on,
  motion: 'Move to decide',
  votes_for: 3,
  votes_against: 0,
  votes_abstain: 0,
  votes_recused: 0,
})

let handle: TestDb
let world: LifecycleWorld
let ref: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupLifecycleWorld(handle.db)
  ref = await openSiteReview(handle.db, world, '2027-01-04')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

const takeUp = () => move(handle.db, world, ref, 'take_up', {}, '2027-01-15')

async function moveUnder(
  pack: StatePack,
  key: string,
  payload: Record<string, unknown> = {},
  on = '2027-01-15',
) {
  setActivePackForTest(pack)
  return await move(handle.db, world, ref, key, payload, on)
}

async function moveAs(
  actor: Actor,
  key: string,
  payload: Record<string, unknown> = {},
  on = '2027-01-15',
  decidedBy?: DeciderRef,
) {
  return await moveBy(
    handle.db,
    world,
    { recordedBy: actor, ...(decidedBy === undefined ? {} : { decidedBy }) },
    { ref, transitionKey: key, payload, effectiveOn: on },
  )
}

describe('running a move', () => {
  it('moves, records and emits', async () => {
    const r = await takeUp()
    expect(r.ok && r.value).toMatchObject({
      fromState: 'lodged',
      toState: 'before_land_board',
      outcome: null,
      rowVersion: 3,
    })
    expect(await eventRows(handle.db, ref)).toEqual([
      ['received', '2027-01-04', 'reserved'],
      ['completed', '2027-01-15', 'reserved'],
      ['xx.review_opened', '2027-01-15', 'transition'],
    ])
    expect(await transitionRows(handle.db, ref)).toEqual([
      ['take_up', 'lodged', 'before_land_board', null, 'staff_action', '2027-01-15'],
    ])
  })

  it('refuses a stale row version', async () => {
    const stale = await handle.db.transaction((tx) =>
      runMove(
        tx,
        {
          case: ref,
          transitionKey: 'take_up',
          expectedRowVersion: 1,
          payload: { acted_on: '2027-01-15' },
          effectiveOn: '2027-01-15' as never,
          decidedBy: { kind: 'person', userId: world.staff.userId },
          recordedBy: world.staff,
        },
        signal,
        at16('2027-01-15'),
      ),
    )
    expect(stale).toEqual(err('stale_version'))
  })

  it('refuses a move from the wrong state', async () =>
    expect(await move(handle.db, world, ref, 'decide', vote('grant'), '2027-01-15')).toEqual(
      err('invalid_transition'),
    ))

  it('refuses a recorder without the capability', async () =>
    expect(await moveAs(world.reviewer, 'take_up')).toEqual(err('forbidden')))

  it('refuses another board as decider', async () => {
    await takeUp()
    expect(
      await move(handle.db, world, ref, 'decide', vote('grant'), '2027-02-10', {
        kind: 'body',
        boardId: world.reviewPanelId,
      }),
    ).toEqual(err('forbidden'))
  })

  it('refuses a user recording an operation-of-law move', async () => {
    await takeUp()
    expect(
      await move(handle.db, world, ref, 'grant_by_silence', BY_LAW_PAYLOAD, '2027-02-14', LAW),
    ).toEqual(err('forbidden'))
  })

  it('refuses a switched-off move', async () => {
    await takeUp()
    expect(await move(handle.db, world, ref, 'extend_review', {}, '2027-02-01')).toEqual(
      err('switch_off'),
    )
  })

  it('refuses an unmet condition', async () =>
    expect(await moveUnder(WHEN_EVENT_MISSING, 'take_up')).toEqual(err('condition_unmet')))

  it('refuses an outcome the step does not return', async () => {
    await takeUp()
    expect(await move(handle.db, world, ref, 'decide', vote('maybe'), '2027-02-10')).toEqual(
      err('payload_invalid'),
    )
  })

  it('extends the decision clock on a record-only move', async () => {
    await takeUp()
    const r = await moveUnder(EXTENSIONS_ON, 'extend_review', {}, '2027-02-01')
    expect(r.ok && r.value).toMatchObject({ toState: null, fromState: 'before_land_board' })
    expect((await clockRows(handle.db, ref))[0]).toEqual([
      'xx.sr.decision',
      '2027-01-15',
      '2027-02-15',
      '2027-02-14',
      '2027-03-01',
      'running',
      null,
    ])
  })

  it('stores the recording time from now, apart from the effective date', async () => {
    await takeUp()
    const [row] = await handle.db
      .select()
      .from(caseTransitions)
      .where(eq(caseTransitions.transitionKey, 'take_up'))
    expect({
      effectiveOn: row?.effectiveOn,
      recordedAt: row?.recordedAt.toISOString(),
      firedOn: row?.firedOn,
    }).toEqual({
      effectiveOn: '2027-01-15',
      recordedAt: '2027-01-15T16:00:00.000Z',
      firedOn: null,
    })
  })

  it('refuses a date after today or before the last move', async () => {
    expect(
      await moveBy(
        handle.db,
        world,
        { recordedBy: world.staff, now: new Date('2027-01-19T16:00:00Z') },
        { ref, transitionKey: 'take_up', payload: {}, effectiveOn: '2027-01-20' },
      ),
    ).toEqual(err('date_out_of_range'))
    await takeUp()
    expect(
      await move(handle.db, world, ref, 'decide', vote('grant', '2027-01-10'), '2027-01-10'),
    ).toEqual(err('date_out_of_range'))
  })

  it('refuses a payload whose date differs from the move date', async () =>
    expect(
      await move(handle.db, world, ref, 'take_up', { acted_on: '2027-01-14' }, '2027-01-15'),
    ).toEqual(err('payload_invalid')))

  it('refuses a document that belongs to another case', async () => {
    const other = await openSiteReview(handle.db, world, '2027-01-04')
    const otherCaseDocumentId = await applicationDocument(handle.db, other.id)
    await takeUp()
    expect(
      await moveUnder(
        REQUEST_ON_TAKE_UP,
        'request_grant',
        {
          requested_on: '2027-01-16',
          requested_by: 'aggrieved_person',
          requester_name: 'Ada Moss',
          status: 'pending',
          document_id: otherCaseDocumentId,
        },
        '2027-01-16',
      ),
    ).toEqual(err('payload_invalid'))
  })

  it("emits the chosen outcome's events", async () => {
    await takeUp()
    await moveUnder(OUTCOME_EVENTS, 'decide', vote('deny'), '2027-02-10')
    expect((await eventRows(handle.db, ref)).slice(-2).map((e) => e[0])).toEqual([
      'decided',
      'xx.refused',
    ])
  })

  it('lets a party withdraw through the applicant path and no one else', async () => {
    await takeUp()
    const stranger = await staffActor(handle.db, 'applicant')
    expect(await moveAs(stranger, 'abandon', {}, '2027-01-20', APPLICANT)).toEqual(err('forbidden'))
    expect(await moveAs(world.applicant, 'decide', vote('grant'), '2027-02-10', APPLICANT)).toEqual(
      err('forbidden'),
    )
    expect((await moveAs(world.applicant, 'abandon', {}, '2027-01-20', APPLICANT)).ok).toBe(true)
  })

  it('undoes the whole move when an effect fails', async () => {
    expect(await moveUnder(EMIT_ON_PARENT_ON_TAKE_UP, 'take_up')).toEqual(err('effect_failed'))
    expect(await transitionRows(handle.db, ref)).toEqual([])
    expect(await loadCaseRow(handle.db, ref)).toMatchObject({ state: 'lodged', rowVersion: 2 })
    expect((await eventRows(handle.db, ref)).map((e) => e[0])).toEqual(['received'])
    expect(await clocksForCase(handle.db, ref)).toEqual([])
  })
})
