import { and, desc, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { feeAssessments } from '@/db/schema'
import { addAppealNode } from '@/features/appeals/graph'
import { postEntry } from '@/features/ledger/postEntry'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { hookSteps } from '@/test/hookCaseSteps'
import { setupHookWorld } from '@/test/hookWorld'
import type { LifecycleWorld } from '@/test/lifecycleFixtures'
import type { CivilDate } from '@/types/civilDate'
import { blockedMoves } from './blockedMoves'

const signal = new AbortController().signal
const at = (day: string) => new Date(`${day}T16:00:00Z`)

let handle: TestDb
let world: LifecycleWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupHookWorld(handle.db)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('blocked moves', () => {
  it('names the open petition and the paid fee as hints', async () => {
    const fired = await hookSteps(handle.db, world).firedGrant('2027-06-08', {
      withApprovalFee: true,
    })
    await addAppealNode(
      handle.db,
      world.staff,
      { parentId: fired.nodeId, kind: 'court_petition', occurredOn: '2027-06-12' as CivilDate },
      signal,
      at('2027-06-13'),
    )
    const [assessment] = await handle.db
      .select()
      .from(feeAssessments)
      .where(
        and(
          eq(feeAssessments.applicationId, fired.ref.id),
          eq(feeAssessments.stage, 'at_approval'),
        ),
      )
      .orderBy(desc(feeAssessments.sequence))
    await handle.db.transaction((tx) =>
      postEntry(
        tx,
        {
          entryType: 'payment',
          method: 'cash',
          amountCents: 5000,
          postedAt: at('2027-06-10'),
          payerName: 'Rowan Hale',
          actor: { kind: 'user', userId: world.staff.userId },
          allocations: [
            {
              targetKind: 'fee_assessment_line',
              applicationId: fired.ref.id,
              feeAssessmentId: assessment?.id ?? '',
              stage: 'at_approval',
              feeCode: 'approval',
              amountCents: 5000,
            },
          ],
        },
        signal,
      ),
    )
    const blocked = await blockedMoves(handle.db, fired.ref, world.staff, signal, at('2027-06-13'))
    expect(blocked.find((m) => m.transitionKey === 'vote_late_refuse')?.reasons).toEqual([
      'Court petition open against Granted by operation of law.',
      'The approval fee was paid or a payment is pending; resolve it by hand.',
    ])
    expect(blocked.find((m) => m.transitionKey === 'vote_late_grant')?.reasons).toEqual([
      'Court petition open against Granted by operation of law.',
    ])
  })
})
