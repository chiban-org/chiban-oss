import { inArray } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { auditLog } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { linkCases } from '@/features/lifecycle/links/caseLinks'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { at } from '@/test/applicationMoveWorld'
import { closureLockFirst } from '@/test/caseLockRace'
import { makeTestDb, type TestDb } from '@/test/db'
import { applicationsOn, holdsOn } from '@/test/packs/xx/vocabulary/otherCasesHistoryWorld'
import {
  PROVIDER_CREDENTIAL_VALID,
  THREE_REVIEWS_THIS_YEAR,
  XX_PARTIES_PACK,
  XX_PRIVATE_PROVIDER,
  XX_PROVIDER_ROLE,
  XX_RELIES_ON_REVIEW,
} from '@/test/packs/xx/vocabulary/otherCasesParties'
import type { CivilDate } from '@/types/civilDate'
import { type PartyStatus, registerParty, setPartyStatus } from './registry'
import { linkSubjectParty } from './subjectParties'

const signal = new AbortController().signal
const NOT_IN_GOOD_STANDING =
  "Not yet: the case's xx.reviewing_provider is a registered party that is active and holds a credential valid on the date of the move."

let handle: TestDb
let world: AppLifecycleWorld
let apps: ReturnType<typeof applicationsOn>

beforeAll(() => {
  setActivePackForTest(XX_PARTIES_PACK)
})
afterAll(() => {
  setActivePackForTest(null)
})
beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, XX_PARTIES_PACK)
  apps = applicationsOn(handle.db, world)
})
afterEach(async () => {
  await handle.drop()
})

async function provider(name = 'Ridgeline Plan Review', partyKind = XX_PRIVATE_PROVIDER) {
  return await handle.db.transaction((tx) =>
    registerParty(
      tx,
      {
        partyKind,
        name,
        credential: 'PR-0042',
        credentialExpiresOn: '2027-06-30' as CivilDate,
        registeredOn: '2026-10-01' as CivilDate,
      },
      world.staff,
      signal,
    ),
  )
}

async function providerId(name?: string): Promise<string> {
  const made = await provider(name)
  if (!made.ok) throw new AppError(ErrorIds.DB_INVARIANT, `register failed: ${made.error}`)
  return made.value.partyId
}

function linking(ref: CaseRef, partyId: string) {
  return () =>
    handle.db.transaction((tx) =>
      linkSubjectParty(tx, { case: ref, partyId, role: XX_PROVIDER_ROLE }, world.staff, signal),
    )
}

async function reviewBy(partyId: string, day: string): Promise<CaseRef> {
  const ref = await apps.reviewed(world.parcelId, day)
  expect(await linking(ref, partyId)()).toMatchObject({ ok: true })
  return ref
}

async function setStatus(partyId: string, status: PartyStatus) {
  return await handle.db.transaction((tx) =>
    setPartyStatus(tx, { partyId, status }, world.staff, signal),
  )
}

describe('the party registry (Vellmora Permit Act 42)', () => {
  it('lets an active provider with a current credential accept a review, and not once suspended', async () => {
    const partyId = await providerId()
    const review = await reviewBy(partyId, '2027-01-11')
    expect(await apps.onPanel(review, 'accept_private_review', {}, '2027-02-01')).toMatchObject({
      ok: true,
    })
    expect(await setStatus(partyId, 'suspended')).toMatchObject({ ok: true })
    expect(await apps.onPanel(review, 'accept_private_review', {}, '2027-02-01')).toEqual({
      ok: false,
      error: NOT_IN_GOOD_STANDING,
    })
    const actions = await handle.db
      .select({ action: auditLog.action })
      .from(auditLog)
      .where(
        inArray(auditLog.action, [
          'party.registered',
          'party.status_set',
          'case.subject_party_linked',
        ]),
      )
    expect(actions.map((a) => a.action).sort()).toEqual([
      'case.subject_party_linked',
      'party.registered',
      'party.status_set',
    ])
  })

  it('reads the credential on the date of the move', async () => {
    const review = await reviewBy(await providerId(), '2027-01-11')
    const later = at('2027-07-10')
    const on = (moveOn: string) =>
      holdsOn(handle.db, review, PROVIDER_CREDENTIAL_VALID, { moveOn, now: later })
    expect(await on('2027-06-30')).toBe(true)
    expect(await on('2027-07-01')).toBe(false)
  })

  it('judges the credential on the date the move carries, not the day it is recorded', async () => {
    const review = await reviewBy(await providerId(), '2027-01-11')
    const dated = (actedOn: string) =>
      apps.onPanel(review, 'accept_private_review', { acted_on: actedOn }, '2027-07-10')
    expect(await dated('2027-07-01')).toEqual({ ok: false, error: NOT_IN_GOOD_STANDING })
    expect(await dated('2027-06-30')).toMatchObject({ ok: true })
  })

  it('judges a linked case on the date the move carries, not the day it is recorded', async () => {
    const partyId = await providerId()
    const review = await reviewBy(partyId, '2027-01-11')
    for (const day of ['2027-02-01', '2027-03-01', '2027-05-03']) await reviewBy(partyId, day)
    const relying = await apps.reviewed(world.parcelId, '2027-01-12')
    await handle.db.transaction((tx) =>
      linkCases(tx, {
        linkKind: XX_RELIES_ON_REVIEW,
        from: relying,
        to: review,
        targetTransitionId: null,
        createdOn: '2027-01-12' as CivilDate,
      }),
    )
    const dated = (key: string, actedOn: string, recordedOn: string) =>
      apps.onPanel(relying, key, { acted_on: actedOn }, recordedOn)
    expect(await dated('rely_on_linked_review', '2027-06-30', '2027-07-10')).toMatchObject({
      ok: true,
    })
    expect(await dated('audit_linked_provider', '2027-12-20', '2028-01-05')).toMatchObject({
      ok: true,
    })
  })

  it("counts the provider's cases in the calendar year of the move", async () => {
    const partyId = await providerId()
    const subject = await reviewBy(partyId, '2027-02-01')
    for (const day of ['2026-11-02', '2027-01-11', '2027-03-01', '2027-05-03']) {
      await reviewBy(partyId, day)
    }
    await reviewBy(await providerId('Other Plan Review'), '2027-04-05')
    const now = at('2027-10-05')
    expect(
      await holdsOn(handle.db, subject, THREE_REVIEWS_THIS_YEAR, { moveOn: '2027-10-01', now }),
    ).toBe(true)
    expect(
      await holdsOn(handle.db, subject, THREE_REVIEWS_THIS_YEAR, { moveOn: '2027-04-01', now }),
    ).toBe(false)
  })

  it('refuses a party kind the pack does not declare', async () => {
    expect(await provider('Nobody', 'xx.unknown_kind')).toEqual({
      ok: false,
      error: 'unknown_party_kind',
    })
  })

  it('waits for an office closure edit before it links a subject party', async () => {
    const partyId = await providerId()
    const review = await apps.reviewed(world.parcelId, '2027-01-11')
    const { waited, free, result } = await closureLockFirst(
      handle.db,
      review,
      linking(review, partyId),
    )
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
    expect(result).toMatchObject({ ok: true })
  })
})
