import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Tx } from '@/db/client'
import { applications } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { linkCases } from '@/features/lifecycle/links/caseLinks'
import { runMove } from '@/features/lifecycle/runner/runMove'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  filedCase,
  issuedPermit,
  publishReviewlessPermit,
  publishVariant,
} from '@/test/laterCallerFixtures'
import { blockedOrSettled, holdOpen } from '@/test/lockWait'
import {
  XX_CHILD_REVOKE_WHILE_ACTIVE,
  XX_REVOCATION_LINK,
  XX_REVOKING_CLASSIFICATION_KEY,
  XX_REVOKING_TYPE_KEY,
} from '@/test/packs/xx/childRevoke'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const RULED_ON = '2027-05-03'

let handle: TestDb
let world: AppLifecycleWorld
let permit: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, XX_CHILD_REVOKE_WHILE_ACTIVE)
  await publishReviewlessPermit(handle.db, world)
  permit = await issuedPermit(handle.db, world)
  await publishVariant(handle.db, world, XX_REVOKING_TYPE_KEY, {
    classification: XX_REVOKING_CLASSIFICATION_KEY,
    bindings: [],
  })
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function challenge(): Promise<CaseRef> {
  const made = await filedCase(handle.db, world, XX_REVOKING_TYPE_KEY)
  await handle.db.transaction((tx) =>
    linkCases(tx, {
      linkKind: XX_REVOCATION_LINK,
      from: made,
      to: permit,
      targetTransitionId: null,
      createdOn: '2027-04-20' as CivilDate,
    }),
  )
  return made
}

async function rowVersionOf(ref: CaseRef): Promise<number> {
  const [row] = await handle.db
    .select({ rowVersion: applications.rowVersion })
    .from(applications)
    .where(eq(applications.id, ref.id))
  return row?.rowVersion ?? 0
}

async function overturn(tx: Tx, ref: CaseRef, expectedRowVersion: number) {
  return await runMove(
    tx,
    {
      case: ref,
      transitionKey: 'overturn',
      expectedRowVersion,
      payload: { acted_on: RULED_ON },
      effectiveOn: RULED_ON as CivilDate,
      decidedBy: { kind: 'reserved', actor: 'court' },
      recordedBy: world.staff,
    },
    signal,
    at(RULED_ON),
  )
}

describe('two child rulings reversing one parent at once', () => {
  it('records the second ruling and skips the parent effect once the parent is closed', async () => {
    const first = await challenge()
    const second = await challenge()
    const firstVersion = await rowVersionOf(first)
    const secondVersion = await rowVersionOf(second)
    const held = await holdOpen(handle.db, (tx) => overturn(tx, first, firstVersion))
    const racing = handle.db.transaction((tx) => overturn(tx, second, secondVersion))
    expect(await blockedOrSettled(handle.db, racing)).toBe('blocked')
    await held.commit()
    const moved = await racing
    expect(moved.ok ? null : moved.error).toBeNull()
    const revokes = (await caseTransitionsFor(handle.db, permit)).filter(
      (t) => t.transitionKey === 'revoke',
    )
    expect(revokes).toHaveLength(1)
  })
})
