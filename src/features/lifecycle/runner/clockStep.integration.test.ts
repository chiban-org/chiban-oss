import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { loadApplicationContext } from '@/features/applications/context'
import { startFactsFor } from '@/features/clocks/startFacts'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadFactContext } from '@/features/lifecycle/facts/evaluate'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { appendCaseEvents } from '@/features/lifecycle/store/events'
import { loadPack } from '@/features/packs/loadPack'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import type { StateCategory } from '@/features/packs/schema/lifecycle'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  clockRows,
  type LifecycleWorld,
  makeSiteReview,
  setupLifecycleWorld,
} from '@/test/lifecycleFixtures'
import { XX_LIFECYCLE, XX_REVIEW_PROCESS, XX_SITE_REVIEW } from '@/test/packs/xx/lifecycle'
import { XX_SR_DECISION_KEY } from '@/test/packs/xx/lifecycleRules'
import { mapTransition, xxLifecycleWith } from '@/test/packs/xx/lifecycleVariants'
import type { CivilDate } from '@/types/civilDate'
import { runClockStep } from './clockStep'
import { effectContextFor } from './effectPort'

const signal = new AbortController().signal
const at = (day: string) => new Date(`${day}T16:00:00Z`)

const CANCEL_ON_ABANDON = xxLifecycleWith(mapTransition('abandon', { emits: ['xx.abandoned'] }), {
  rules: XX_LIFECYCLE.manifest.rules.map((r) =>
    r.key === XX_SR_DECISION_KEY && r.kind === 'clock' ? { ...r, cancelledBy: 'xx.abandoned' } : r,
  ),
  events: [...(XX_LIFECYCLE.manifest.events ?? []), { key: 'xx.abandoned', label: 'Abandoned' }],
})

const RESTRICTING = xxLifecycleWith((l) => l, {
  classifications: XX_LIFECYCLE.manifest.classifications.map((c) =>
    c.key === XX_SITE_REVIEW.key ? { ...c, landUseRestriction: 'on_approval' as const } : c,
  ),
})

let handle: TestDb
let world: LifecycleWorld
let ref: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupLifecycleWorld(handle.db)
  const made = await makeSiteReview(handle.db, world)
  ref = { kind: 'application', id: made.applicationId }
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function append(key: string, day: string) {
  return await handle.db.transaction((tx) =>
    appendCaseEvents(
      tx,
      ref,
      [{ key, effectiveOn: day as CivilDate, source: 'transition', sourceId: null }],
      at(day),
    ),
  )
}

async function step(
  emitted: Awaited<ReturnType<typeof append>>,
  entered: StateCategory,
  pack: StatePack = XX_LIFECYCLE,
) {
  setActivePackForTest(pack)
  await handle.db.transaction((tx) =>
    runClockStep(
      tx,
      { ref, lifecycle: XX_REVIEW_PROCESS, emitted, entered, decisionFacts: {} },
      signal,
    ),
  )
}

async function startFollowUpAt(day: string) {
  await handle.db.transaction(async (tx) => {
    const ctx = await effectContextFor(
      tx,
      {
        ref,
        transitionId: crypto.randomUUID(),
        outcome: null,
        fromCategory: 'open',
        toCategory: 'open',
        effectiveOn: day as CivilDate,
        recordedBy: world.staff,
        lifecycle: XX_REVIEW_PROCESS,
        recordedAt: at(day),
        decisionFacts: {},
      },
      signal,
    )
    await ctx.startClock('xx.sr.record_grant', 0)
  })
}

describe('the clock step', () => {
  it('starts a clock on its event from the event date and records the seq', async () => {
    const [opened] = await append('xx.review_opened', '2027-01-15')
    await step([opened!], 'open')
    expect(await clockRows(handle.db, ref)).toEqual([
      ['xx.sr.decision', '2027-01-15', '2027-02-15', '2027-02-14', '2027-02-15', 'running', null],
    ])
    expect((await clocksForCase(handle.db, ref))[0]!.startedByEventSeq).toBe(opened!.seq)
  })

  it('meets a clock by a later event and not by an earlier one', async () => {
    const [early] = await append('decided', '2027-01-10')
    const [opened] = await append('xx.review_opened', '2027-01-15')
    await step([early!, opened!], 'open')
    expect((await clockRows(handle.db, ref))[0]![5]).toBe('running')
    const decided = await append('decided', '2027-02-10')
    await step(decided, 'closed_approved')
    expect((await clockRows(handle.db, ref))[0]).toEqual([
      'xx.sr.decision',
      '2027-01-15',
      '2027-02-15',
      '2027-02-14',
      '2027-02-15',
      'met',
      '2027-02-10',
    ])
  })

  it('stops open clocks on a terminal category but keeps follow-ups and windows the move starts', async () => {
    await step(await append('xx.review_opened', '2027-01-15'), 'open')
    await startFollowUpAt('2027-02-01')
    await step(await append('xx.granted_by_silence', '2027-02-14'), 'closed_approved')
    expect((await clockRows(handle.db, ref)).map((r) => [r[0], r[5]])).toEqual([
      ['xx.sr.decision', 'stopped'],
      ['xx.sr.record_grant', 'running'],
      ['xx.sr.court_window', 'running'],
    ])
  })

  it('builds runner facts with the same decision facts as legacy clock starts', async () => {
    setActivePackForTest(RESTRICTING)
    const app = await loadApplicationContext(handle.db, ref.id, signal)
    for (const outcome of ['approved', 'denied'] as const) {
      const ctx = await loadFactContext(handle.db, ref, signal, { outcome })
      expect(ctx.facts).toEqual(await startFactsFor(handle.db, app!, loadPack(), { outcome }))
    }
    expect(
      (await loadFactContext(handle.db, ref, signal, { outcome: 'approved' })).facts
        .restrictionImposed,
    ).toBe(true)
    expect(
      (await loadFactContext(handle.db, ref, signal, { outcome: 'denied' })).facts
        .restrictionImposed,
    ).toBe(false)
  })

  it('cancels a clock by its cancelling event', async () => {
    await step(await append('xx.review_opened', '2027-01-15'), 'open', CANCEL_ON_ABANDON)
    await step(await append('xx.abandoned', '2027-01-20'), 'closed_other', CANCEL_ON_ABANDON)
    expect((await clocksForCase(handle.db, ref))[0]).toMatchObject({
      status: 'superseded',
      supersededReason: 'cancelled_by_event',
    })
  })
})
