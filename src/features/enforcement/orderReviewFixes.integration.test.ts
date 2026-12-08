import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { enforcementAppeals, enforcementCases, violationNotices } from '@/db/schema'
import { recordEnforcementAppeal, resolveEnforcementAppeal } from '@/features/enforcement/appeals'
import { designateEnforcementOfficer } from '@/features/enforcement/designations'
import { markFindingCorrected } from '@/features/enforcement/findingChanges'
import { sendViolationNotice } from '@/features/enforcement/notices'
import { draftOrder, issueOrder, reviseDraftOrder } from '@/features/enforcement/orders'
import { stayFor } from '@/features/enforcement/stay'
import type { ObjectStore } from '@/features/storage/objectStore'
import { closureLockFirst } from '@/test/caseLockRace'
import { withState } from '@/test/caseStates'
import { makeTestDb, type TestDb } from '@/test/db'
import { at } from '@/test/enforcementCaseFixtures'
import {
  type EnforcementWorld,
  type IssuedOrder,
  issuedOrder,
  must,
  setupEnforcementWorld,
} from '@/test/enforcementFixtures'
import { completeService, makeStepper } from '@/test/enforcementServiceFixtures'
import { runWhileCaseLocked, skipLockedRows } from '@/test/lockOrder'
import { makeTestStore } from '@/test/objectStore'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
let handle: TestDb
let store: ObjectStore
let world: EnforcementWorld

beforeEach(async () => {
  handle = await makeTestDb()
  store = (await makeTestStore()).store
  world = await setupEnforcementWorld(handle.db)
})
afterEach(async () => {
  await handle.drop()
})

const caseOf = (o: IssuedOrder) => ({ kind: 'enforcement_case' as const, id: o.caseId })
const orderOf = (o: IssuedOrder) => ({ kind: 'enforcement_order' as const, id: o.orderId })
const asResult = <T, E>(r: { ok: true; value: T } | { ok: false; error: E }) =>
  r.ok ? r : { ok: false as const, error: JSON.stringify(r.error) }

async function appealOn(
  o: IssuedOrder,
  target: { kind: 'order' | 'notice'; id: string },
  on: string,
) {
  return must(
    await recordEnforcementAppeal(
      handle.db,
      world.staff,
      {
        caseId: o.caseId,
        targetKind: target.kind,
        targetId: target.id,
        filedOn: on,
        appellantName: 'Pat Doe',
      },
      signal,
      at(on),
    ),
    'appeal',
  )
}

async function noticeOf(caseId: string) {
  const [notice] = await handle.db
    .select({ id: violationNotices.id })
    .from(violationNotices)
    .where(eq(violationNotices.caseId, caseId))
  return notice?.id ?? ''
}

async function designate() {
  must(
    await designateEnforcementOfficer(
      handle.db,
      world.admin,
      {
        userId: world.staff.userId,
        title: 'Code Enforcement Officer',
        adoptingAuthority: 'Select Board',
        adoptedOn: '2027-01-05',
      },
      signal,
    ),
    'designate',
  )
}

describe('order writers after the review', () => {
  it('locks the case before its orders when a finding settles', async () => {
    const order = await issuedOrder(handle.db, store, world)
    const outcome = await runWhileCaseLocked(
      handle.db,
      caseOf(order),
      () =>
        markFindingCorrected(
          handle.db,
          world.staff,
          { findingId: order.findingId, correctedOn: '2027-03-20', note: '' },
          signal,
        ),
      (tx) => skipLockedRows(tx, orderOf(order)),
    )
    expect(outcome).toMatchObject({ finishedWhileLocked: false, rowFreeToHolder: true })
  })

  it('waits for a closure edit before it drafts an order', async () => {
    const draft = await issuedOrder(handle.db, store, world, { skipDesignation: true })
    const race = await closureLockFirst(handle.db, caseOf(draft), async () =>
      asResult(
        await draftOrder(
          handle.db,
          world.staff,
          {
            caseId: draft.caseId,
            findingIds: [draft.findingId],
            correctiveAction: 'Remove it.',
            correctiveDeadline: null,
            ceaseImmediately: true,
          },
          signal,
        ),
      ),
    )
    expect(race.result).toMatchObject({ ok: true })
    expect({ waited: race.waited, free: race.free }).toEqual({ waited: 'blocked', free: true })
  })

  it('waits for a closure edit before it revises a draft', async () => {
    const draft = await issuedOrder(handle.db, store, world, { skipDesignation: true })
    const race = await closureLockFirst(handle.db, orderOf(draft), () =>
      reviseDraftOrder(
        handle.db,
        world.staff,
        {
          orderId: draft.orderId,
          expectedRowVersion: 1,
          correctiveAction: 'Remove it now.',
          correctiveDeadline: null,
          ceaseImmediately: true,
        },
        signal,
      ),
    )
    expect(race.result).toMatchObject({ ok: true })
    expect({ waited: race.waited, free: race.free }).toEqual({ waited: 'blocked', free: true })
  })

  it('ends the stay on the recorded annulment date, before a later judgment', async () => {
    const order = await issuedOrder(handle.db, store, world)
    await completeService(handle.db, store, world, order, '2027-03-01')
    const step = makeStepper(handle.db, store, world, order, at('2027-07-20'))
    must(await step('filed_with_clerk', '2027-03-10'), 'file')
    must(await step('motion_to_enforce', '2027-03-23'), 'motion')
    const { appealId } = await appealOn(order, { kind: 'order', id: order.orderId }, '2027-03-25')
    must(await step('judgment', '2027-05-03', { judgmentOutcome: 'affirmed' }), 'judgment')
    must(
      await resolveEnforcementAppeal(
        handle.db,
        world.staff,
        { appealId, outcome: 'annulled', resolvedOn: '2027-04-20' },
        signal,
        at('2027-05-10'),
      ),
      'resolve',
    )
    expect(await stayFor(handle.db, order.caseId, '2027-04-25' as CivilDate, signal)).toMatchObject(
      {
        stayed: false,
      },
    )
  })

  it('issues a paper order dated before an appeal even after a later case move', async () => {
    const draft = await issuedOrder(handle.db, store, world, {
      skipDesignation: true,
      issuedOn: '2027-02-20',
    })
    await designate()
    await appealOn(draft, { kind: 'notice', id: await noticeOf(draft.caseId) }, '2027-03-01')
    must(
      await sendViolationNotice(
        handle.db,
        store,
        world.staff,
        {
          caseId: draft.caseId,
          findingIds: [draft.findingId],
          sentOn: '2027-03-10',
          method: 'in_hand',
        },
        signal,
        at('2027-03-10'),
      ),
      'second notice',
    )
    expect(
      asResult(
        await issueOrder(
          handle.db,
          store,
          world.staff,
          { orderId: draft.orderId, issuedOn: '2027-02-25', expectedRowVersion: 1 },
          signal,
          at('2027-03-12'),
        ),
      ),
    ).toMatchObject({ ok: true })
  })

  it('decides a notice appeal between the notice date and a later case move', async () => {
    const order = await issuedOrder(handle.db, store, world, { issuedOn: '2027-03-05' })
    must(
      await sendViolationNotice(
        handle.db,
        store,
        world.staff,
        {
          caseId: order.caseId,
          findingIds: [order.findingId],
          sentOn: '2027-02-10',
          method: 'in_hand',
        },
        signal,
        at('2027-03-06'),
      ),
      'paper notice',
    )
    const [paper] = await handle.db
      .select({ id: violationNotices.id })
      .from(violationNotices)
      .where(
        and(eq(violationNotices.caseId, order.caseId), eq(violationNotices.sentOn, '2027-02-10')),
      )
    const { appealId } = await appealOn(
      order,
      { kind: 'notice', id: paper?.id ?? '' },
      '2027-02-15',
    )
    expect(
      await resolveEnforcementAppeal(
        handle.db,
        world.staff,
        { appealId, outcome: 'upheld', resolvedOn: '2027-02-20' },
        signal,
        at('2027-03-06'),
      ),
    ).toMatchObject({ ok: true })
    const [side] = await handle.db
      .select({ filedOn: enforcementAppeals.filedOn, resolvedOn: enforcementAppeals.resolvedOn })
      .from(enforcementAppeals)
      .where(eq(enforcementAppeals.id, appealId))
    expect(side).toEqual({ filedOn: '2027-02-15', resolvedOn: '2027-02-20' })
  })

  it('issues on the case state when the legacy status lags behind it', async () => {
    const draft = await issuedOrder(handle.db, store, world, { skipDesignation: true })
    await designate()
    await handle.db
      .update(enforcementCases)
      .set({ ...withState('enforcement_case', 'investigating') })
      .where(eq(enforcementCases.id, draft.caseId))
    expect(
      asResult(
        await issueOrder(
          handle.db,
          store,
          world.staff,
          { orderId: draft.orderId, issuedOn: '2027-02-26', expectedRowVersion: 1 },
          signal,
          at('2027-02-26'),
        ),
      ),
    ).toMatchObject({ ok: true })
  })
})
