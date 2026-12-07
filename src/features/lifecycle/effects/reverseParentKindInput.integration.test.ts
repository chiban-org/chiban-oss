import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { linkCases } from '@/features/lifecycle/links/caseLinks'
import { runMove } from '@/features/lifecycle/runner/runMove'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  filedCase,
  issuedPermit,
  publishReviewlessPermit,
  publishVariant,
} from '@/test/laterCallerFixtures'
import {
  XX_CHILD_REVOKE,
  XX_CHILD_REVOKE_WITHOUT_REASON,
  XX_REVOCATION_LINK,
  XX_REVOKING_CLASSIFICATION_KEY,
  XX_REVOKING_TYPE_KEY,
} from '@/test/packs/xx/childRevoke'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal

let handle: TestDb
let world: AppLifecycleWorld
let permit: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function rowOf(ref: CaseRef) {
  const [row] = await handle.db.select().from(applications).where(eq(applications.id, ref.id))
  return row
}

async function challengeOn(pack: StatePack): Promise<CaseRef> {
  world = await setupAppLifecycleWorld(handle.db, pack)
  await publishReviewlessPermit(handle.db, world)
  permit = await issuedPermit(handle.db, world)
  await publishVariant(handle.db, world, XX_REVOKING_TYPE_KEY, {
    classification: XX_REVOKING_CLASSIFICATION_KEY,
    bindings: [],
  })
  const challenge = await filedCase(handle.db, world, XX_REVOKING_TYPE_KEY)
  await handle.db.transaction((tx) =>
    linkCases(tx, {
      linkKind: XX_REVOCATION_LINK,
      from: challenge,
      to: permit,
      targetTransitionId: null,
      createdOn: '2027-04-20' as CivilDate,
    }),
  )
  return challenge
}

async function childMove(challenge: CaseRef, key: string, day: string) {
  const row = await rowOf(challenge)
  return await handle.db.transaction((tx) =>
    runMove(
      tx,
      {
        case: challenge,
        transitionKey: key,
        expectedRowVersion: row?.rowVersion ?? 0,
        payload: { acted_on: day },
        effectiveOn: day as CivilDate,
        decidedBy: { kind: 'reserved', actor: 'court' },
        recordedBy: world.staff,
      },
      signal,
      at(day),
    ),
  )
}

describe('reverse_parent with a kind input', () => {
  it('revokes the parent with the closure reason the effect passes', async () => {
    const challenge = await challengeOn(XX_CHILD_REVOKE)
    expect((await childMove(challenge, 'overturn', '2027-05-03')).ok).toBe(true)
    expect(await rowOf(permit)).toMatchObject({
      state: 'closed',
      closureReason: 'revoked_on_appeal',
    })
    expect((await caseTransitionsFor(handle.db, permit)).at(-1)).toMatchObject({
      transitionKey: 'revoke',
      recordedBy: null,
      decidedBy: { kind: 'reserved', actor: 'official' },
    })
  })

  it('fails the child move when the parent refuses a revocation without its reason', async () => {
    const challenge = await challengeOn(XX_CHILD_REVOKE_WITHOUT_REASON)
    const moved = await childMove(challenge, 'overturn', '2027-05-03')
    expect(moved.ok ? null : moved.error).toBe('effect_failed')
  })
})
