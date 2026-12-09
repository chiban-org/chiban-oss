import { asc, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applicationConditions } from '@/db/schema'
import { loadApplicationContext } from '@/features/applications/context'
import { CONDITIONS_GATE_KEY } from '@/features/gates/coreGates'
import { evaluateGates } from '@/features/gates/evaluateGates'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { linkCases } from '@/features/lifecycle/links/caseLinks'
import { conditionsInForce } from '@/features/lifecycle/readers/outcomeMoves'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { openHookCase, setupHookWorld } from '@/test/hookWorld'
import { at16, eventRows, type LifecycleWorld } from '@/test/lifecycleFixtures'
import { XX_HOOK_ANSWER_KEY } from '@/test/packs/xx/hookKeys'
import {
  XX_APPEAL_CHILD_OF,
  XX_CHILDREN_PACK,
  XX_CROSS_KIND_AMEND_PACK,
  XX_RECONSIDERATION_OPENED,
} from '@/test/packs/xx/vocabulary/linksChildren'
import { submitPanelForm } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

let handle: TestDb
let world: LifecycleWorld
let parent: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupHookWorld(handle.db, XX_CHILDREN_PACK)
  parent = await openHookCase(handle.db, world, '2027-04-01')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function appealChild(): Promise<CaseRef> {
  const made = await openHookCase(handle.db, world, '2027-04-05')
  await handle.db.transaction((tx) =>
    linkCases(tx, {
      linkKind: XX_APPEAL_CHILD_OF,
      from: made,
      to: parent,
      targetTransitionId: null,
      createdOn: '2027-04-05' as CivilDate,
    }),
  )
  return made
}

function record(ref: CaseRef, key: string, on: string, entries: Record<string, string> = {}) {
  return submitPanelForm(handle.db, world.staff, ref, key, { acted_on: on, ...entries }, at16(on))
}

const decideParent = () =>
  record(parent, 'decide_with_conditions', '2027-04-10', {
    conditions: 'Fence the yard\nPlant trees',
  })

async function answerClockStatus(ref: CaseRef): Promise<string | undefined> {
  return (await clocksForCase(handle.db, ref)).find((c) => c.ruleKey === XX_HOOK_ANSWER_KEY)?.status
}

describe('emit_on_children', () => {
  it('reaches each open child by the link kind and cancels its clock', async () => {
    const open = await appealChild()
    const closed = await appealChild()
    expect(await record(open, 'open_case', '2027-04-06')).toMatchObject({ ok: true })
    expect(await record(closed, 'withdraw', '2027-04-06')).toMatchObject({ ok: true })
    expect(await answerClockStatus(open)).toBe('running')
    expect(await decideParent()).toMatchObject({ ok: true })
    expect(await record(parent, 'reconsider_children', '2027-04-20')).toMatchObject({ ok: true })
    expect(await eventRows(handle.db, open)).toContainEqual([
      XX_RECONSIDERATION_OPENED,
      '2027-04-20',
      'link',
    ])
    expect(await answerClockStatus(open)).toBe('superseded')
    expect((await eventRows(handle.db, closed)).map(([key]) => key)).not.toContain(
      XX_RECONSIDERATION_OPENED,
    )
    expect((await eventRows(handle.db, parent)).map(([key]) => key)).not.toContain(
      XX_RECONSIDERATION_OPENED,
    )
  })
})

describe('amend_parent_conditions', () => {
  it("puts the child's decided conditions in force on the parent", async () => {
    const child = await appealChild()
    expect(await decideParent()).toMatchObject({ ok: true })
    expect((await conditionsInForce(handle.db, parent.id)).map((c) => c.text)).toEqual([
      'Fence the yard',
      'Plant trees',
    ])
    expect(
      await record(child, 'decide_appeal', '2027-05-01', {
        conditions: 'Fence the yard\nPlant six trees',
      }),
    ).toMatchObject({ ok: true })
    expect(await conditionsInForce(handle.db, parent.id)).toEqual([
      { code: 'C1', text: 'Fence the yard', precedent: false },
      { code: 'C2', text: 'Plant six trees', precedent: false },
    ])
  })
})

describe('conditions in force beside an amendment of another case kind', () => {
  it('keeps the decided conditions after an ordinary move that shares the amended move key', async () => {
    setActivePackForTest(XX_CROSS_KIND_AMEND_PACK)
    expect(await decideParent()).toMatchObject({ ok: true })
    expect(await record(parent, 'reconsider_children', '2027-04-20')).toMatchObject({ ok: true })
    expect((await conditionsInForce(handle.db, parent.id)).map((c) => c.text)).toEqual([
      'Fence the yard',
      'Plant trees',
    ])
  })
})

describe('amended conditions and the issuance gate', () => {
  async function gateOn(day: string) {
    const signal = new AbortController().signal
    return await handle.db.transaction(async (tx) => {
      const app = await loadApplicationContext(tx, parent.id, signal)
      if (app === null) return undefined
      const results = await evaluateGates(tx, app, 'active', day as CivilDate, signal)
      return results.find((r) => r.key === CONDITIONS_GATE_KEY)?.effective
    })
  }

  async function rows() {
    return await handle.db
      .select({
        id: applicationConditions.id,
        text: applicationConditions.textSnapshot,
        blocks: applicationConditions.blocksIssuance,
        status: applicationConditions.status,
        reason: applicationConditions.statusReason,
      })
      .from(applicationConditions)
      .where(eq(applicationConditions.applicationId, parent.id))
      .orderBy(asc(applicationConditions.textSnapshot))
  }

  it('blocks issuance on a before-issuance condition added on appeal', async () => {
    const child = await appealChild()
    expect(await decideParent()).toMatchObject({ ok: true })
    expect(
      await record(child, 'decide_appeal', '2027-05-01', {
        conditions: 'Fence the yard\nBefore issuance: Post a bond',
      }),
    ).toMatchObject({ ok: true })
    expect(await gateOn('2027-05-02')).toBe('blocked')
  })

  it('keeps a matching row, and waives a condition a later amendment drops', async () => {
    const child = await appealChild()
    const second = await appealChild()
    expect(await decideParent()).toMatchObject({ ok: true })
    expect(
      await record(child, 'decide_appeal', '2027-05-01', {
        conditions: 'Fence the yard\nBefore issuance: Post a bond',
      }),
    ).toMatchObject({ ok: true })
    const [fence] = await rows()
    expect(
      await record(second, 'decide_appeal', '2027-05-03', { conditions: 'Fence the yard' }),
    ).toMatchObject({ ok: true })
    expect(await rows()).toEqual([
      { id: fence?.id, text: 'Fence the yard', blocks: false, status: 'unmet', reason: null },
      {
        id: expect.any(String),
        text: 'Post a bond',
        blocks: true,
        status: 'waived',
        reason: 'Removed on appeal',
      },
    ])
    expect(await gateOn('2027-05-04')).toBe('pass')
  })
})
