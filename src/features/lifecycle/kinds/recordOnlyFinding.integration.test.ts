import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Actor } from '@/features/auth/actor'
import { markComplete } from '@/features/building/completeness'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { availableMoves } from '@/features/lifecycle/runner/availableMoves'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { revoke, staffWith } from '@/test/staffUsers'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const FOUND_ON = '2027-03-03'

let handle: TestDb
let world: PermitWorld
let issuer: Actor

beforeAll(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db)
  await revoke(handle.db, 'staff', 'board.record')
  await revoke(handle.db, 'staff', 'application.manage')
  issuer = await staffWith(handle.db, ['staff'])
})

afterAll(async () => {
  await handle.drop()
})

async function submittedPermit(): Promise<CaseRef> {
  const made = await makeApplication(handle.db, world, {
    state: 'submitted',
    receivedDate: '2027-03-02',
  })
  return { kind: 'application', id: made.applicationId }
}

describe('the record-only completeness finding on a New Hampshire building permit', () => {
  it('is offered to staff who may issue the permit but hold no board.record', async () => {
    const permit = await submittedPermit()
    const listed = await availableMoves(handle.db, permit, issuer, signal, at(FOUND_ON))
    expect(listed.map((m) => m.transitionKey)).toContain('complete')
  })

  it('is recorded for them, as core let permit.issue on the classification complete it', async () => {
    const permit = await submittedPermit()
    const found = await markComplete(
      handle.db,
      issuer,
      { applicationId: permit.id, completedDate: FOUND_ON as CivilDate },
      signal,
      at(FOUND_ON),
    )
    expect(found).toMatchObject({ ok: true })
    expect((await caseTransitionsFor(handle.db, permit)).map((t) => t.transitionKey)).toEqual([
      'complete',
    ])
  })
})
