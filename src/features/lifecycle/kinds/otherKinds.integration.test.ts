import { randomUUID } from 'node:crypto'
import { eq, sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Tx } from '@/db/client'
import { clocks, townCases } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { evaluateCondition, loadFactContext } from '@/features/lifecycle/facts/evaluate'
import { linkCases } from '@/features/lifecycle/links/caseLinks'
import { loadCasePanel } from '@/features/lifecycle/panel/casePanelView'
import { openCase } from '@/features/lifecycle/runner/openCase'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { caseEventsFor } from '@/features/lifecycle/store/events'
import { lockClosuresExclusive } from '@/features/officeClosures/closureLock'
import { setActivePackForTest } from '@/features/packs/registry'
import type { OnlyWhen } from '@/features/packs/schema'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { blockedOrSettled, holdOpen } from '@/test/lockWait'
import {
  XX_SMOKE_PUBLISHED,
  XX_SMOKE_REACH,
  XX_TOWN_SMOKE_KEY,
  XX_TOWN_SMOKE_PACK,
} from '@/test/packs/xx/townSmoke'
import { submitPanelForm } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

const seamCalls = vi.hoisted((): unknown[][] => [])

vi.mock('@/features/lifecycle/holds/holdKindRules', async (original) => {
  const real = await original<typeof import('@/features/lifecycle/holds/holdKindRules')>()
  return {
    ...real,
    releaseHoldsOnEvents: (...args: Parameters<typeof real.releaseHoldsOnEvents>) => {
      const [, , events, entered] = args
      seamCalls.push(['releaseHoldsOnEvents', events.map((e) => e.key), entered])
      return real.releaseHoldsOnEvents(...args)
    },
  }
})

vi.mock('@/features/lifecycle/links/memberDelivery', async (original) => {
  const real = await original<typeof import('@/features/lifecycle/links/memberDelivery')>()
  return {
    ...real,
    deliverAfterEvents: (...args: Parameters<typeof real.deliverAfterEvents>) => {
      const [, , events, entered] = args
      seamCalls.push(['deliverAfterEvents', events.map((e) => e.key), entered])
      return real.deliverAfterEvents(...args)
    },
  }
})

vi.mock('@/features/vesting/vestingEvents', async (original) => {
  const real = await original<typeof import('@/features/vesting/vestingEvents')>()
  return {
    ...real,
    applyVestingEvents: (...args: Parameters<typeof real.applyVestingEvents>) => {
      const [, , events, entered] = args
      seamCalls.push(['applyVestingEvents', events.map((e) => e.key), entered])
      return real.applyVestingEvents(...args)
    },
  }
})

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const at = (s: string) => new Date(`${s}T16:00:00Z`)
let handle: TestDb
let world: AppLifecycleWorld
let town: CaseRef

async function insertTownCase(): Promise<CaseRef> {
  const [row] = await handle.db
    .insert(townCases)
    .values({
      number: `TC-2027-${randomUUID().slice(0, 4)}`,
      subject: 'Curative amendment petition',
      filedOn: '2027-04-01',
      lifecycleKey: XX_TOWN_SMOKE_KEY,
      lifecycleVersion: 1,
      state: 'draft',
      stateCategory: 'intake',
      createdBy: world.staff.userId,
    })
    .returning({ id: townCases.id })
  return { kind: 'town_case', id: row?.id ?? '' }
}

function openIn(tx: Tx, ref: CaseRef, on: string) {
  return openCase(
    tx,
    world.staff,
    { case: ref, onDate: d(on), expectedRowVersion: 0 },
    signal,
    at(on),
  )
}

async function open(ref: CaseRef, on: string): Promise<void> {
  expect(await handle.db.transaction((tx) => openIn(tx, ref, on))).toMatchObject({ ok: true })
}

async function rowOf(ref: CaseRef) {
  return await loadCaseRow(handle.db, ref)
}

async function eventsOf(ref: CaseRef) {
  return await caseEventsFor(handle.db, ref)
}

async function clockRowsOf(ref: CaseRef) {
  return await handle.db.select().from(clocks).where(eq(clocks.caseId, ref.id))
}

async function conditionHolds(ref: CaseRef, when: OnlyWhen): Promise<boolean> {
  return evaluateCondition(await loadFactContext(handle.db, ref, signal), when)
}

async function caseRowIsFree(ref: CaseRef): Promise<boolean> {
  try {
    await handle.db.transaction((tx) =>
      tx.execute(sql`select id from town_cases where id = ${ref.id} for update nowait`),
    )
    return ref.kind === 'town_case'
  } catch {
    return false
  }
}

const PUBLISHED_REACH: OnlyWhen = {
  fact: 'linked',
  link: XX_SMOKE_REACH,
  quantifier: 'any',
  match: {
    direction: 'incoming',
    qualifies: { fact: 'event', event: XX_SMOKE_PUBLISHED, occurred: true },
  },
}

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, XX_TOWN_SMOKE_PACK)
  town = await insertTownCase()
  seamCalls.length = 0
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('a town case on the runner', () => {
  it('opens a town case in its initial state with the received event only', async () => {
    await open(town, '2027-04-01')
    expect(await rowOf(town)).toMatchObject({ state: 'opened', stateCategory: 'intake' })
    expect((await eventsOf(town)).map((e) => e.key)).toEqual(['received'])
  })

  it('records a move on a town case through the generic case form', async () => {
    await open(town, '2027-04-01')
    expect(
      await submitPanelForm(
        handle.db,
        world.staff,
        town,
        'publish',
        { acted_on: '2027-04-05' },
        at('2027-04-05'),
      ),
    ).toMatchObject({ ok: true })
    expect(await rowOf(town)).toMatchObject({ state: 'noticed', stateCategory: 'open' })
  })

  it('hands the opening events to the after-events seams', async () => {
    await open(town, '2027-04-01')
    expect(seamCalls.slice(0, 3)).toEqual([
      ['releaseHoldsOnEvents', ['received'], 'intake'],
      ['deliverAfterEvents', ['received'], 'intake'],
      ['applyVestingEvents', ['received'], 'intake'],
    ])
  })

  it('starts a town case clock with no application id', async () => {
    await open(town, '2027-04-01')
    await submitPanelForm(
      handle.db,
      world.staff,
      town,
      'publish',
      { acted_on: '2027-04-05' },
      at('2027-04-05'),
    )
    expect(await clockRowsOf(town)).toEqual([
      expect.objectContaining({
        caseKind: 'town_case',
        caseId: town.id,
        applicationId: null,
        ruleKey: 'xx.smoke.window',
        status: 'running',
      }),
    ])
  })

  it('shows the town case panel with its lifecycle label', async () => {
    await open(town, '2027-04-01')
    const panel = await loadCasePanel(handle.db, town, world.staff, signal, at('2027-04-02'))
    expect(panel?.state.label).toBe('Opened')
  })

  it('reads a linked town case through a qualifying match', async () => {
    await open(town, '2027-04-01')
    const app = await makeApplication(handle.db, world)
    const appRef: CaseRef = { kind: 'application', id: app.applicationId }
    await handle.db.transaction((tx) =>
      linkCases(tx, {
        linkKind: XX_SMOKE_REACH,
        from: town,
        to: appRef,
        targetTransitionId: null,
        createdOn: d('2027-04-01'),
      }),
    )
    expect(await conditionHolds(appRef, PUBLISHED_REACH)).toBe(false)
    await submitPanelForm(
      handle.db,
      world.staff,
      town,
      'publish',
      { acted_on: '2027-04-05' },
      at('2027-04-05'),
    )
    expect(await conditionHolds(appRef, PUBLISHED_REACH)).toBe(true)
  })

  it('waits for an office closure edit before it locks the case when opening', async () => {
    const closure = await holdOpen(handle.db, (tx) => lockClosuresExclusive(tx))
    const running = handle.db.transaction((tx) => openIn(tx, town, '2027-04-01'))
    const waited = await blockedOrSettled(handle.db, running)
    const free = await caseRowIsFree(town)
    await closure.commit()
    expect(await running).toMatchObject({ ok: true })
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
  })

  it('waits for an office closure edit before the generic case action locks the case', async () => {
    await open(town, '2027-04-01')
    const closure = await holdOpen(handle.db, (tx) => lockClosuresExclusive(tx))
    const running = submitPanelForm(
      handle.db,
      world.staff,
      town,
      'publish',
      { acted_on: '2027-04-05' },
      at('2027-04-05'),
    )
    const waited = await blockedOrSettled(handle.db, running)
    const free = await caseRowIsFree(town)
    await closure.commit()
    expect(await running).toMatchObject({ ok: true })
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
  })
})
