import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { endLink, linkCases } from '@/features/lifecycle/links/caseLinks'
import { caseEventsFor } from '@/features/lifecycle/store/events'
import { setActivePackForTest } from '@/features/packs/registry'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { hookSteps } from '@/test/hookCaseSteps'
import { openHookCase, setupHookWorld } from '@/test/hookWorld'
import type { LifecycleWorld } from '@/test/lifecycleFixtures'
import { XX_EMIT_TARGETS, XX_HEARD_WITH } from '@/test/packs/xx/emitTargets'
import { XX_CHALLENGE_LINK, XX_CHALLENGE_TYPE_KEY } from '@/test/packs/xx/hookKeys'
import { XX_HOOK_TYPE, XX_HOOK_TYPE_KEY } from '@/test/packs/xx/hookLifecycle'
import { XX_AFTER_RULING_KEY, XX_RULED } from '@/test/packs/xx/outcomeOnParent'
import type { CivilDate } from '@/types/civilDate'

const COURT = { kind: 'reserved', actor: 'court' } as const
const DENIED = { outcome: 'rehearing_denied' }

let handle: TestDb
let world: LifecycleWorld
let parent: CaseRef
let child: CaseRef
let heard: CaseRef
const steps = () => hookSteps(handle.db, world)

const link = async (linkKind: string, from: CaseRef, to: CaseRef) =>
  await handle.db.transaction((tx) =>
    linkCases(tx, {
      linkKind,
      from,
      to,
      targetTransitionId: null,
      createdOn: '2027-04-10' as CivilDate,
    }),
  )

const childMove = (ref: CaseRef, key: string, payload: Record<string, unknown>) =>
  steps().moveOn(ref, key, '2027-05-05', { decidedBy: COURT, payload })

const ruledEvents = async (ref: CaseRef) =>
  (await caseEventsFor(handle.db, ref)).filter((e) => e.key === XX_RULED).map((e) => e.effectiveOn)

const windowRows = (ref: CaseRef) => steps().clockRows(ref, XX_AFTER_RULING_KEY)
const RUNNING = [expect.objectContaining({ startDate: '2027-05-05', status: 'running' })]

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupHookWorld(handle.db, XX_EMIT_TARGETS)
  await saveAndPublish(handle.db, world.admin, 'application_type', XX_HOOK_TYPE_KEY, {
    ...XX_HOOK_TYPE,
    bindings: [...XX_HOOK_TYPE.bindings, XX_AFTER_RULING_KEY],
  })
  parent = await openHookCase(handle.db, world, '2027-04-01')
  heard = await openHookCase(handle.db, world, '2027-04-01')
  child = await openHookCase(handle.db, world, '2027-04-01', XX_CHALLENGE_TYPE_KEY)
  await link(XX_CHALLENGE_LINK, child, parent)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('emit_on_parent limited to outcomes', () => {
  it('writes no event on the parent for an outcome it does not name', async () => {
    await childMove(child, 'rule_on_denial', { outcome: 'rehearing_granted' })
    expect(await ruledEvents(parent)).toEqual([])
  })

  it('writes the event on the parent for an outcome it names', async () => {
    await childMove(child, 'rule_on_denial', DENIED)
    expect(await ruledEvents(parent)).toEqual(['2027-05-05'])
  })

  it('records a move it filters out on a case with no parent', async () => {
    const orphan = await openHookCase(handle.db, world, '2027-04-01', XX_CHALLENGE_TYPE_KEY)
    await childMove(orphan, 'rule_on_denial', { outcome: 'rehearing_granted' })
    expect((await steps().movesOf(orphan)).map((m) => m.transitionKey)).toContain('rule_on_denial')
  })
})

describe('emit_on_parent through a link', () => {
  it('starts the window on the case at the other end of an open link instead of the parent', async () => {
    await link(XX_HEARD_WITH, child, heard)
    await childMove(child, 'rule_heard_with', DENIED)
    expect(await windowRows(heard)).toEqual(RUNNING)
    expect(await windowRows(parent)).toEqual([])
    expect(await ruledEvents(parent)).toEqual([])
  })

  it('reaches the case at the far end of a link that points at the mover', async () => {
    await link(XX_HEARD_WITH, heard, child)
    await childMove(child, 'rule_heard_with', DENIED)
    expect(await windowRows(heard)).toEqual(RUNNING)
  })

  it('goes to the parent when the link has ended', async () => {
    const made = await link(XX_HEARD_WITH, child, heard)
    await handle.db.transaction((tx) => endLink(tx, made.linkId, '2027-04-20' as CivilDate))
    await childMove(child, 'rule_heard_with', DENIED)
    expect(await windowRows(parent)).toEqual(RUNNING)
    expect(await windowRows(heard)).toEqual([])
  })

  it('goes to the parent when there is no such link', async () => {
    await childMove(child, 'rule_heard_with', DENIED)
    expect(await windowRows(parent)).toEqual(RUNNING)
  })

  it('needs no parent when the link is open', async () => {
    const orphan = await openHookCase(handle.db, world, '2027-04-01', XX_CHALLENGE_TYPE_KEY)
    await link(XX_HEARD_WITH, orphan, heard)
    await childMove(orphan, 'rule_heard_with', DENIED)
    expect(await windowRows(heard)).toEqual(RUNNING)
  })
})
