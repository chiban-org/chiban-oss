import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { JOB_NAMES } from '@/constants/jobNames'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { linkCases } from '@/features/lifecycle/links/caseLinks'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  at16,
  type LifecycleWorld,
  move,
  moveBy,
  openSiteReview,
  setupLifecycleWorld,
} from '@/test/lifecycleFixtures'
import { COURT_ORDER } from '@/test/packs/xx/runnerVariants'
import type { CivilDate } from '@/types/civilDate'
import { err } from '@/types/result'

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

describe('a parent move from a child effect', () => {
  const ruling = { ruled_on: '2027-02-01', court: 'Vellmora court' }
  let childRef: CaseRef
  let childTransitionId: string
  let linkId: string

  beforeEach(async () => {
    setActivePackForTest(COURT_ORDER)
    await takeUp()
    childRef = await openSiteReview(handle.db, world, '2027-01-04')
    const made = await move(handle.db, world, childRef, 'take_up', {}, '2027-01-15')
    childTransitionId = made.ok ? made.value.transitionId : ''
    const link = await handle.db.transaction((tx) =>
      linkCases(tx, {
        linkKind: 'xx.related',
        from: childRef,
        to: ref,
        targetTransitionId: null,
        createdOn: '2027-01-15' as CivilDate,
      }),
    )
    linkId = link.linkId
  })

  const childMove = (payload: Record<string, unknown>, withVia: boolean) =>
    moveBy(
      handle.db,
      world,
      {
        recordedBy: { kind: 'system', job: JOB_NAMES.CLOCKS_DAILY },
        decidedBy: { kind: 'reserved', actor: 'court' },
        now: at16('2027-02-01'),
      },
      {
        ref,
        transitionKey: 'note_court_order',
        payload,
        effectiveOn: '2027-02-01',
        ...(withVia
          ? {
              via: {
                kind: 'child_effect' as const,
                child: childRef,
                childTransitionId,
                linkId,
              },
            }
          : {}),
      },
    )

  it('runs with its own validated payload', async () => {
    const r = await childMove({ ...ruling, outcome: 'remanded' }, true)
    expect(r.ok && r.value).toMatchObject({
      fromState: 'before_land_board',
      toState: null,
      outcome: 'remanded',
    })
    expect(await childMove({ ...ruling, outcome: 'upheld' }, true)).toEqual(err('payload_invalid'))
    expect(await childMove({ ...ruling, outcome: 'remanded' }, false)).toEqual(err('forbidden'))
  })
})
