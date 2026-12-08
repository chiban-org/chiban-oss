import { ME_PACK } from '@packs/me'
import { asc, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cureNotices } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { moveEnforcementCase } from '@/features/enforcement/cases'
import { recordCivilAction } from '@/features/enforcement/civilActions'
import { sendCureNotice } from '@/features/enforcement/cureNotices'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ObjectStore } from '@/features/storage/objectStore'
import { closureLockFirst } from '@/test/caseLockRace'
import { CURE_OCCUPANT, CURE_OWNER, type CureHelpers, cureHelpers } from '@/test/cureFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { at, caseRowOf, lastMoveOf } from '@/test/enforcementCaseFixtures'
import { setupEnforcementWorld } from '@/test/enforcementFixtures'
import { makeTestStore } from '@/test/objectStore'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb
let officer: Actor
let cure: CureHelpers
let store: ObjectStore

beforeEach(async () => {
  setActivePackForTest(ME_PACK)
  handle = await makeTestDb()
  const world = await setupEnforcementWorld(handle.db)
  officer = world.staff
  store = (await makeTestStore()).store
  cure = cureHelpers(handle.db, world, store)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function meCase(): Promise<{ ref: CaseRef; findingId: string }> {
  const { caseId, findingIds } = await cure.foundCase()
  await cure.chooseCure(caseId, 'me.enf.cure')
  return { ref: { kind: 'enforcement_case', id: caseId }, findingId: findingIds[0] ?? '' }
}

function send(ref: CaseRef, findingId: string, sentOn: string, now: Date) {
  const input = {
    caseId: ref.id,
    findingIds: [findingId],
    owner: CURE_OWNER,
    occupant: CURE_OCCUPANT,
    sentOn: d(sentOn),
  }
  return sendCureNotice(handle.db, store, officer, input, signal, now)
}

function civil(ref: CaseRef, filedOn: string) {
  const input = { caseId: ref.id, filedOn: d(filedOn), court: 'Fernhollow Court', docket: null }
  return recordCivilAction(handle.db, officer, input, signal, at(filedOn))
}

async function storedObjects(): Promise<string[]> {
  return await store.list('', signal)
}

async function resolve(ref: CaseRef): Promise<void> {
  const { rowVersion } = await caseRowOf(handle.db, ref)
  const moved = await moveEnforcementCase(
    handle.db,
    officer,
    { caseId: ref.id, purpose: 'resolve', expectedRowVersion: rowVersion },
    signal,
    at('2027-04-02'),
  )
  if (!moved.ok) throw new Error(moved.error)
}

describe('sending a cure notice', () => {
  it('writes no letter when dated before the last move on the case', async () => {
    const { ref, findingId } = await meCase()
    expect(await send(ref, findingId, '2027-02-20', at('2027-03-02'))).toEqual({
      ok: false,
      error: 'date_out_of_range',
    })
    expect(await storedObjects()).toEqual([])
  })

  it('writes no letter where the case offers no cure notice', async () => {
    const { ref, findingId } = await meCase()
    await resolve(ref)
    expect(await send(ref, findingId, '2027-04-02', at('2027-04-02'))).toEqual({
      ok: false,
      error: 'invalid_transition',
    })
    expect(await storedObjects()).toEqual([])
  })

  it('links every recipient row to the one move, which carries the owner letter', async () => {
    const { ref, findingId } = await meCase()
    expect((await send(ref, findingId, '2027-03-01', at('2027-03-02'))).ok).toBe(true)
    const rows = await handle.db
      .select()
      .from(cureNotices)
      .where(eq(cureNotices.caseId, ref.id))
      .orderBy(asc(cureNotices.recipientRole))
    const move = await lastMoveOf(handle.db, ref)
    expect(rows.map((r) => [r.recipientRole, r.caseTransitionId])).toEqual([
      ['occupant', move.id],
      ['owner', move.id],
    ])
    const owner = rows.find((r) => r.recipientRole === 'owner')
    expect(move.payload).toEqual({ sent_on: '2027-03-01', document_id: owner?.documentId })
  })

  it('waits for an office closure edit before it records the notice', async () => {
    const { ref, findingId } = await meCase()
    const { waited, free, result } = await closureLockFirst(handle.db, ref, () =>
      send(ref, findingId, '2027-03-01', at('2027-03-02')),
    )
    expect(result).toMatchObject({ ok: true })
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
  })
})

describe('recording a civil action', () => {
  async function lapsedCase(): Promise<CaseRef> {
    const { ref, findingId } = await meCase()
    const sent = await send(ref, findingId, '2027-03-01', at('2027-03-02'))
    if (!sent.ok) throw new Error(sent.error)
    return ref
  }

  it('is refused when dated before the last move on the case', async () => {
    const ref = await lapsedCase()
    expect((await civil(ref, '2027-04-05')).ok).toBe(true)
    expect(await civil(ref, '2027-04-01')).toEqual({ ok: false, error: 'date_out_of_range' })
  })

  it('is refused where the case offers no civil action', async () => {
    const ref = await lapsedCase()
    await resolve(ref)
    expect(await civil(ref, '2027-04-03')).toEqual({ ok: false, error: 'invalid_transition' })
  })
})
