import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { caseEventsFor } from '@/features/lifecycle/store/events'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { hookSteps } from '@/test/hookCaseSteps'
import { openHookCase, setupHookWorld } from '@/test/hookWorld'
import type { LifecycleWorld } from '@/test/lifecycleFixtures'
import { XX_HOOK_ANSWER_KEY } from '@/test/packs/xx/hookLifecycle'
import type { CivilDate } from '@/types/civilDate'
import { type CaseLinkRow, endLink, linkCases, linksOf, parentLinkOf } from './caseLinks'
import { invokeOnParent } from './childMoves'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const COURT = { kind: 'reserved', actor: 'court' } as const

let handle: TestDb
let world: LifecycleWorld
let parent: CaseRef
let child: CaseRef
let link: CaseLinkRow
let childTransitionId: string

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupHookWorld(handle.db)
  parent = await openHookCase(handle.db, world, '2027-04-01')
  child = await openHookCase(handle.db, world, '2027-04-01')
  const made = await hookSteps(handle.db, world).moveOn(child, 'open_case', '2027-04-01')
  childTransitionId = made.transitionId
  const created = await handle.db.transaction((tx) =>
    linkCases(tx, {
      linkKind: 'xx.related',
      from: child,
      to: parent,
      targetTransitionId: null,
      createdOn: d('2027-04-01'),
    }),
  )
  link = (await linksOf(handle.db, child)).find((l) => l.id === created.linkId) as CaseLinkRow
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

const invoke = () =>
  handle.db.transaction((tx) =>
    invokeOnParent(
      tx,
      {
        child,
        childTransitionId,
        link,
        transitionKey: 'open_case',
        decidedBy: COURT,
        effectiveOn: d('2027-04-02'),
        payload: {},
      },
      signal,
      new Date('2027-04-02T16:00:00Z'),
    ),
  )

describe('a parent move through a persisted link', () => {
  it('finds the parent of the child', async () =>
    expect(await parentLinkOf(handle.db, child)).toMatchObject({ toId: parent.id }))

  it('refuses a link kind the pack does not declare', async () =>
    await expect(
      handle.db.transaction((tx) =>
        linkCases(tx, {
          linkKind: 'xx.nowhere',
          from: child,
          to: parent,
          targetTransitionId: null,
          createdOn: d('2027-04-01'),
        }),
      ),
    ).rejects.toThrow())

  it('records a parent move through an open link', async () => {
    const moved = await invoke()
    expect(moved.ok).toBe(true)
    expect(await caseTransitionsFor(handle.db, parent)).toEqual([
      expect.objectContaining({ transitionKey: 'open_case', recordedBy: null }),
    ])
  })

  it('refuses without an open link', async () => {
    await handle.db.transaction((tx) => endLink(tx, link.id, d('2027-04-01')))
    const moved = await invoke()
    expect(moved.ok ? null : moved.error).toBe('forbidden')
  })

  it('emits on the parent and starts its clock', async () => {
    await hookSteps(handle.db, world).moveOn(child, 'open_case_and_tell_parent', '2027-04-02')
    expect((await caseEventsFor(handle.db, parent)).map((e) => e.key)).toContain('xx.hook.opened')
    const rows = (await clocksForCase(handle.db, parent)).filter(
      (c) => c.ruleKey === XX_HOOK_ANSWER_KEY,
    )
    expect(rows.map((c) => ({ startDate: c.startDate, currentDue: c.currentDue }))).toEqual([
      { startDate: '2027-04-02', currentDue: '2027-05-03' },
    ])
  })
})
