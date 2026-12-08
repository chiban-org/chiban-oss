import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clockAdjustments, clocks } from '@/db/schema'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { createClock } from '@/features/clocks/createClock'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_LIFECYCLE } from '@/test/packs/xx/lifecycle'
import type { CivilDate } from '@/types/civilDate'
import { err, ok } from '@/types/result'
import { EFFECTS } from './registry'
import type { EffectContext } from './types'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const facts = { classification: 'residential', dwellingUnits: 1, afterTheFact: false } as const
let handle: TestDb
let world: PermitWorld
let applicationId: string

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db)
  applicationId = (await makeApplication(handle.db, world)).applicationId
  setActivePackForTest(XX_LIFECYCLE)
  const pack = loadPack()
  const starts = [
    ['xx.sr.decision', 'xx.review_opened', '2027-01-15'],
    ['xx.bp.decision', 'application_completed', '2027-03-02'],
  ] as const
  for (const [key, event, on] of starts) {
    const rule = ruleByKey(pack, key)
    if (rule.kind !== 'clock') throw new Error('shape')
    await handle.db.transaction((tx) =>
      createClock(
        tx,
        {
          owner: { kind: 'application', id: applicationId },
          rule,
          facts,
          event,
          onDate: d(on),
          pack,
        },
        signal,
      ),
    )
  }
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function clockOf(ruleKey: string) {
  const rows = await handle.db.select().from(clocks).where(clocksOfApplication(applicationId))
  const row = rows.find((c) => c.ruleKey === ruleKey)
  if (row === undefined) throw new Error(`no clock ${ruleKey}`)
  return row
}

async function ctxFor(ruleKey: string): Promise<EffectContext> {
  const clock = await clockOf(ruleKey)
  return {
    case: { kind: 'application', id: applicationId },
    transitionId: 't1',
    outcome: null,
    recordedAt: new Date('2027-03-01T16:00:00Z'),
    fromCategory: 'open',
    toCategory: 'open',
    effectiveOn: d('2027-03-02'),
    recordedBy: { kind: 'system', job: 'test' },
    payload: {},
    decidedBy: { kind: 'reserved', actor: 'operation_of_law' },
    parent: null,
    signal,
    lastEventSeq: 1,
    openClock: () => Promise.resolve(clock),
    startClock: () => Promise.resolve('started'),
    emit: () => Promise.resolve(),
  }
}

async function adjustmentsOf() {
  const clock = await clockOf('xx.sr.decision')
  const bp = await clockOf('xx.bp.decision')
  return await handle.db
    .select()
    .from(clockAdjustments)
    .then((rows) => rows.filter((r) => r.clockId === clock.id || r.clockId === bp.id))
}

describe('adjust_clock effect', () => {
  it('extends an extendable clock by the declared days', async () => {
    const ctx = await ctxFor('xx.sr.decision')
    const result = await handle.db.transaction((tx) =>
      EFFECTS.adjust_clock.apply(tx, ctx, {
        type: 'adjust_clock',
        clock: 'xx.sr.decision',
        kind: 'extension',
        days: 14,
        reason: 'The land board extended its review.',
      }),
    )
    expect(result).toEqual(ok(undefined))
    expect(await clockOf('xx.sr.decision')).toMatchObject({
      currentDue: '2027-03-01',
      status: 'running',
    })
    expect(await adjustmentsOf()).toEqual([
      expect.objectContaining({ kind: 'extension', days: 14, newDue: '2027-03-01' }),
    ])
  })

  it('refuses to extend a clock whose rule forbids extension, and writes nothing', async () => {
    const before = await clockOf('xx.bp.decision')
    const ctx = await ctxFor('xx.bp.decision')
    const result = await handle.db.transaction((tx) =>
      EFFECTS.adjust_clock.apply(tx, ctx, {
        type: 'adjust_clock',
        clock: 'xx.bp.decision',
        kind: 'extension',
        days: 14,
        reason: 'x',
      }),
    )
    expect(result).toEqual(err('adjustment_refused'))
    expect(await clockOf('xx.bp.decision')).toMatchObject({
      currentDue: before.currentDue,
      status: 'running',
    })
    expect(await adjustmentsOf()).toEqual([])
  })
})
