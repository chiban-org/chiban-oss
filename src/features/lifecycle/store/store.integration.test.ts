import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { appendCaseEvents, caseEventsFor, maxEventSeq } from '@/features/lifecycle/store/events'
import {
  caseTransitionsFor,
  recordCaseTransition,
} from '@/features/lifecycle/store/transitions'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import type { CivilDate } from '@/types/civilDate'

const d = (s: string) => s as CivilDate
let handle: TestDb
let world: PermitWorld
let ref: CaseRef
let otherRef: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db)
  ref = { kind: 'application', id: (await makeApplication(handle.db, world)).applicationId }
  otherRef = { kind: 'application', id: (await makeApplication(handle.db, world)).applicationId }
})
afterEach(async () => {
  await handle.drop()
})

describe('case events and transitions', () => {
  it('appends events in order and reads them back by seq', async () => {
    const rows = await handle.db.transaction((tx) =>
      appendCaseEvents(
        tx,
        ref,
        [
          { key: 'received', effectiveOn: d('2027-01-04'), source: 'reserved', sourceId: null },
          {
            key: 'xx.review_opened',
            effectiveOn: d('2027-01-15'),
            source: 'transition',
            sourceId: crypto.randomUUID(),
          },
        ],
        new Date('2027-01-15T16:00:00Z'),
      ),
    )
    expect(rows.map((r) => r.key)).toEqual(['received', 'xx.review_opened'])
    expect(rows[1]!.seq).toBeGreaterThan(rows[0]!.seq)
    expect(
      (await caseEventsFor(handle.db, ref)).map((r) => [r.key, r.effectiveOn, r.source]),
    ).toEqual([
      ['received', '2027-01-04', 'reserved'],
      ['xx.review_opened', '2027-01-15', 'transition'],
    ])
    expect(await maxEventSeq(handle.db, ref)).toBe(rows[1]!.seq)
  })

  it('records a transition and lists it', async () => {
    const made = await handle.db.transaction((tx) =>
      recordCaseTransition(tx, {
        caseKind: 'application',
        caseId: ref.id,
        lifecycleKey: 'xx.review_process',
        lifecycleVersion: 1,
        transitionKey: 'take_up',
        fromState: 'lodged',
        toState: 'before_land_board',
        outcome: null,
        stepType: 'staff_action',
        payload: { note: 'Ready' },
        decidedBy: { kind: 'person', userId: world.staff.userId },
        recordedBy: world.staff.userId,
        effectiveOn: d('2027-01-15'),
        settingVersions: {},
        recordedAt: new Date('2027-01-15T16:00:00Z'),
        firedOn: null,
      }),
    )
    expect(
      (await caseTransitionsFor(handle.db, ref)).map((t) => [
        t.id,
        t.transitionKey,
        t.toState,
        t.recordedAt.toISOString(),
        t.firedOn,
      ]),
    ).toEqual([[made.id, 'take_up', 'before_land_board', '2027-01-15T16:00:00.000Z', null]])
  })

  it('reads no events for another case', async () => {
    await handle.db.transaction((tx) =>
      appendCaseEvents(
        tx,
        ref,
        [{ key: 'received', effectiveOn: d('2027-01-04'), source: 'reserved', sourceId: null }],
        new Date('2027-01-15T16:00:00Z'),
      ),
    )
    expect(await caseEventsFor(handle.db, otherRef)).toEqual([])
    expect(await maxEventSeq(handle.db, otherRef)).toBe(0)
  })
})
