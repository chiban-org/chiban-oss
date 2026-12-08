import { ME_PACK } from '@packs/me'
import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { auditLog, clocks, cureNotices } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { mustMoveOrder } from '@/features/enforcement/orderLifecycle'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import { insertRequest } from '@/features/rtk/requests'
import { makeApplication, setupPermitWorld } from '@/test/applicationFixtures'
import { cureHelpers } from '@/test/cureFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { at } from '@/test/enforcementCaseFixtures'
import { setupEnforcementWorld } from '@/test/enforcementFixtures'
import { XX_PACK } from '@/test/packs/xx'
import { XX_CURE } from '@/test/packs/xx/cure'
import {
  answerFor,
  closeOn,
  dueWorld,
  judgmentStep,
  serveTwo,
  TODAY_ANSWER_DUES,
  TODAY_CLOSURE_DUES,
} from '@/test/packs/xx/vocabulary/clockStartsDues'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const SYSTEM = { kind: 'system', job: 'enforcement_appeal' } as const
let handle: TestDb

beforeEach(async () => {
  handle = await makeTestDb()
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function dueOf(owner: CaseRef, instanceKey: string) {
  const [clock] = await handle.db
    .select()
    .from(clocks)
    .where(
      and(
        eq(clocks.caseKind, owner.kind),
        eq(clocks.caseId, owner.id),
        eq(clocks.instanceKey, instanceKey),
      ),
    )
  return clock?.currentDue ?? null
}

describe('an office closure over order answer and judgment appeal clocks', () => {
  beforeEach(() => setActivePackForTest(XX_PACK))

  it('moves an unanswered answer due once, as today', async () => {
    const w = await dueWorld(handle.db)
    const ids = await serveTwo(w)
    const { closedOn, owner, tenant } = TODAY_CLOSURE_DUES.answer
    expect(await closeOn(handle.db, w.admin, closedOn)).toEqual({
      movedClocks: 1,
      movedDeadlines: 0,
    })
    expect({
      owner: await dueOf(w.order, ids.owner),
      tenant: await dueOf(w.order, ids.tenant),
    }).toEqual({ owner, tenant })
  })

  it('leaves an answered recipient where it was', async () => {
    const w = await dueWorld(handle.db)
    const ids = await serveTwo(w)
    await answerFor(w, ids.owner, '2027-02-10')
    expect(await closeOn(handle.db, w.admin, TODAY_CLOSURE_DUES.answer.closedOn)).toEqual({
      movedClocks: 0,
      movedDeadlines: 0,
    })
    expect(await dueOf(w.order, ids.owner)).toBe(TODAY_ANSWER_DUES.owner)
  })

  it('leaves the unanswered recipients of an annulled order and audits no move', async () => {
    const w = await dueWorld(handle.db)
    const ids = await serveTwo(w)
    await handle.db.transaction((tx) =>
      mustMoveOrder(
        tx,
        w.order.id,
        { purpose: 'annul', on: '2027-02-12' as CivilDate },
        { actor: SYSTEM, signal, now: at('2027-02-12') },
      ),
    )
    await closeOn(handle.db, w.admin, TODAY_CLOSURE_DUES.answer.closedOn)
    expect(await dueOf(w.order, ids.owner)).toBe(TODAY_ANSWER_DUES.owner)
    const audits = await handle.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, 'clock.office_closure'))
    expect(audits).toHaveLength(0)
  })

  it('moves a judgment appeal due once, as today', async () => {
    const w = await dueWorld(handle.db)
    await serveTwo(w)
    const stepId = await judgmentStep(w)
    const { closedOn, due } = TODAY_CLOSURE_DUES.appeal
    expect((await closeOn(handle.db, w.admin, closedOn)).movedDeadlines).toBe(0)
    expect(await dueOf(w.order, stepId)).toBe(due)
  })
})

describe.each([
  ['xx', XX_CURE, 'xx.enf.cure_notice'],
  ['me', ME_PACK, 'me.enf.cure'],
] as const)('an office closure over a %s cure clock', (name, pack, ruleKey) => {
  beforeEach(() => setActivePackForTest(pack))

  it('moves the cure due as today and leaves the copied column alone', async () => {
    const world = await setupEnforcementWorld(handle.db)
    const cure = cureHelpers(handle.db, world)
    const { caseId, findingIds } = await cure.foundCase()
    await cure.chooseCure(caseId, ruleKey)
    await cure.send(caseId, findingIds)
    const closed = await closeOn(handle.db, world.admin, TODAY_CLOSURE_DUES.cure.closedOn)
    expect(closed.movedDeadlines).toBe(0)
    const [notice] = await handle.db
      .select()
      .from(cureNotices)
      .where(eq(cureNotices.caseId, caseId))
    const ref: CaseRef = { kind: 'enforcement_case', id: caseId }
    expect(await dueOf(ref, notice?.id ?? '')).toBe(TODAY_CLOSURE_DUES.cure[name])
  })
})

describe('a closure that lands inside open and closed deadlines', () => {
  it('moves the open request and leaves the lapsed clock and the responded request', async () => {
    const permitWorld = await setupPermitWorld(handle.db)
    const { applicationId } = await makeApplication(handle.db, permitWorld)
    const [lapsed] = await handle.db
      .insert(clocks)
      .values({
        ruleKey: 'nh.rtk.response',
        ruleVersion: 1,
        packVersion: '1',
        startEvent: 'records_request_received',
        startDate: '2027-07-01',
        lengthUnit: 'business_days',
        lengthValue: 5,
        countingMethod: 'stored',
        computedDue: '2027-07-09',
        currentDue: '2027-07-09',
        source: 'pack_rule',
        status: 'lapsed',
        caseKind: 'application',
        caseId: applicationId,
      })
      .returning({ id: clocks.id })
    const responded = await requestReceived(permitWorld.admin, '2027-07-01')
    await handle.db
      .update(clocks)
      .set({ status: 'met' })
      .where(and(eq(clocks.caseKind, 'records_request'), eq(clocks.caseId, responded)))
    const open = await requestReceived(permitWorld.admin, '2027-07-01')
    expect(await closeOn(handle.db, permitWorld.admin, '2027-07-06')).toEqual({
      movedClocks: 1,
      movedDeadlines: 0,
    })
    const [after] = await handle.db
      .select()
      .from(clocks)
      .where(eq(clocks.id, lapsed?.id ?? ''))
    expect(after?.currentDue).toBe('2027-07-09')
    expect(await requestDue(responded)).toBe('2027-07-09')
    expect(await requestDue(open)).toBe('2027-07-12')
  })
})

async function requestReceived(admin: Actor, receivedOn: string): Promise<string> {
  const { requestId } = await handle.db.transaction((tx) =>
    insertRequest(
      tx,
      {
        receivedOn: receivedOn as CivilDate,
        receivedVia: 'email',
        description: 'Minutes',
        residencyStatementRequired: false,
        createdBy: admin.userId,
      },
      { kind: 'user', userId: admin.userId },
      signal,
    ),
  )
  return requestId
}

async function requestDue(id: string): Promise<string | null> {
  const [clock] = await handle.db
    .select()
    .from(clocks)
    .where(and(eq(clocks.caseKind, 'records_request'), eq(clocks.caseId, id)))
  return clock?.currentDue ?? null
}
