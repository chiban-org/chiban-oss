import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications } from '@/db/schema'
import { loadApplicationContext } from '@/features/applications/context'
import { gateByKey } from '@/features/gates/registry'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { linkCases } from '@/features/lifecycle/links/caseLinks'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { applicationMover } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { filedCase } from '@/test/laterCallerFixtures'
import { XX_CONDITION_GATE, XX_RELIANCE_READY, XX_RELIES_ON } from '@/test/packs/xx/conditionGate'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal

let handle: TestDb
let world: AppLifecycleWorld
let app: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, XX_CONDITION_GATE)
  app = await filedCase(handle.db, world, 'BP')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function caseIn(state: string): Promise<CaseRef> {
  return { kind: 'application', id: await applicationMover(handle.db, world).made(state) }
}

async function link(from: CaseRef, to: CaseRef) {
  await handle.db.transaction((tx) =>
    linkCases(tx, {
      linkKind: XX_RELIES_ON,
      from,
      to,
      targetTransitionId: null,
      createdOn: '2027-04-01' as CivilDate,
    }),
  )
}

async function gateResult(ref: CaseRef, key: string) {
  const gate = gateByKey(key)
  const context = await loadApplicationContext(handle.db, ref.id, signal)
  if (gate === undefined || context === null) return null
  return await handle.db.transaction((tx) =>
    gate.evaluate(tx, context, '2027-05-01' as CivilDate, signal),
  )
}

async function numberOf(ref: CaseRef): Promise<string> {
  const [row] = await handle.db
    .select({ number: applications.number })
    .from(applications)
    .where(eq(applications.id, ref.id))
  return row?.number ?? ''
}

describe('a pack gate rule with a condition', () => {
  it('passes as not applicable with no link', async () =>
    expect(await gateResult(app, XX_RELIANCE_READY)).toEqual({
      status: 'pass',
      notApplicable: true,
    }))

  it('blocks naming the linked case while it is open', async () => {
    const openCase = await caseIn('under_review')
    await link(app, openCase)
    expect(await gateResult(app, XX_RELIANCE_READY)).toEqual({
      status: 'blocked',
      reason: `Relies on ${await numberOf(openCase)}, which is not ready.`,
    })
  })

  it('passes once the linked case leaves the open category', async () => {
    const decidedCase = await caseIn('decided')
    await link(app, decidedCase)
    expect(await gateResult(app, XX_RELIANCE_READY)).toEqual({ status: 'pass' })
  })
})
