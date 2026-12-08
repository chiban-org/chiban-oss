import '@/test/panelForm'
import { and, eq, isNull, sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  releaseDevelopmentHoldAction,
  suspendUnderHoldAction,
} from '@/app/(staff)/staff/enforcement/holdActions'
import { caseHolds } from '@/db/schema'
import {
  releaseDevelopmentHold,
  revokePermitUnderHold,
} from '@/features/enforcement/developmentHolds'
import { markFindingCorrected } from '@/features/enforcement/findingChanges'
import { lockClosuresExclusive } from '@/features/officeClosures/closureLock'
import { setActivePackForTest } from '@/features/packs/registry'
import type { AppLifecycleWorld } from '@/test/appLifecycleWorld'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { holdPermitActionRows, lastMoveOf } from '@/test/developmentHoldFolds'
import { holdHelpers, setupHoldWorld } from '@/test/holdFixtures'
import {
  activeHoldKinds,
  ISSUANCE_BINDINGS,
  issuedPermitOn,
  permitRowIsFree,
  setupIssuanceWorld,
} from '@/test/issuanceAppealWorld'
import { blockedOrSettled, holdOpen } from '@/test/lockWait'
import { XX_CURE_BOTH_HOLDS, XX_DEVELOPMENT_HOLD } from '@/test/packs/xx/cure'
import { postAction } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const TODAY_RELEASE_ERROR = 'before_suspension'
let handle: TestDb
let world: AppLifecycleWorld
let held: { holdId: string; findingId: string }
let permit: string

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupIssuanceWorld(handle.db, XX_CURE_BOTH_HOLDS)
  const holdWorld = await setupHoldWorld(handle.db, world, ISSUANCE_BINDINGS)
  permit = await issuedPermitOn(handle.db, world)
  held = await holdHelpers(handle.db, holdWorld).heldCase()
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

function suspendUnderHold(actedOn: string) {
  const entries = { holdId: held.holdId, applicationId: permit, actedOn }
  return postAction(handle.db, world.staff, suspendUnderHoldAction, entries, at(actedOn))
}

function revokeUnderHold(actedOn: string) {
  const input = { holdId: held.holdId, applicationId: permit, actedOn: d(actedOn) }
  return revokePermitUnderHold(handle.db, world.staff, input, signal, at(actedOn))
}

async function correctFinding() {
  const corrected = await markFindingCorrected(
    handle.db,
    world.staff,
    { findingId: held.findingId, correctedOn: '2027-04-02', note: 'Replanted.' },
    signal,
  )
  expect(corrected.ok).toBe(true)
}

describe('hold permit actions folded into case holds and permit moves', () => {
  it('suspends a permit under a hold without a hold_permit_actions row, through the hold form', async () => {
    expect(await suspendUnderHold('2027-04-01')).toMatchObject({ ok: true })
    expect(await holdPermitActionRows(handle.db)).toEqual([])
    expect(await activeHoldKinds(handle.db, permit)).toEqual([XX_DEVELOPMENT_HOLD])
  })

  it('refuses a release dated before a suspension under the hold', async () => {
    await suspendUnderHold('2027-04-10')
    await correctFinding()
    const released = await releaseDevelopmentHold(
      handle.db,
      world.staff,
      { holdId: held.holdId, releasedOn: d('2027-04-05') },
      signal,
    )
    expect(released).toMatchObject({ ok: false, error: TODAY_RELEASE_ERROR })
  })

  it('revokes under the hold as the permit revoke move', async () => {
    await suspendUnderHold('2027-04-01')
    expect(await revokeUnderHold('2027-04-20')).toEqual({ ok: true, value: undefined })
    expect(await lastMoveOf(handle.db, permit)).toMatchObject({ transitionKey: 'revoke' })
    expect(await holdPermitActionRows(handle.db)).toEqual([])
  })

  it('releases through the form without a hold_permit_actions row', async () => {
    await suspendUnderHold('2027-04-01')
    await correctFinding()
    const entries = { holdId: held.holdId, releasedOn: '2027-04-11' }
    expect(
      await postAction(
        handle.db,
        world.staff,
        releaseDevelopmentHoldAction,
        entries,
        at('2027-04-11'),
      ),
    ).toMatchObject({ ok: true })
    expect(await activeHoldKinds(handle.db, permit)).toEqual([])
    expect(await holdPermitActionRows(handle.db)).toEqual([])
  })

  it('waits for an office closure edit before it locks the permit when revoking under a hold', async () => {
    await suspendUnderHold('2027-04-01')
    const closure = await holdOpen(handle.db, (tx) => lockClosuresExclusive(tx))
    const result = revokeUnderHold('2027-04-20')
    const waited = await blockedOrSettled(handle.db, result)
    const free = await permitRowIsFree(handle.db, permit)
    await closure.commit()
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
    expect(await result).toMatchObject({ ok: true })
  })

  it('skips a permit whose case hold ended while the release waited for the permit row', async () => {
    await suspendUnderHold('2027-04-01')
    await correctFinding()
    const holder = await holdOpen(handle.db, async (tx) => {
      await tx.execute(sql`select id from applications where id = ${permit} for update`)
      await tx
        .update(caseHolds)
        .set({ releasedOn: '2027-04-08', releaseSource: 'terminal' })
        .where(and(eq(caseHolds.caseId, permit), isNull(caseHolds.releasedOn)))
    })
    const entries = { holdId: held.holdId, releasedOn: '2027-04-11' }
    const running = postAction(
      handle.db,
      world.staff,
      releaseDevelopmentHoldAction,
      entries,
      at('2027-04-11'),
    )
    const waited = await blockedOrSettled(handle.db, running)
    await holder.commit()
    expect(waited).toBe('blocked')
    expect(await running).toMatchObject({ ok: true })
  })
})
