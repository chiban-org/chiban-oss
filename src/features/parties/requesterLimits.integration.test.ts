import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Actor } from '@/features/auth/actor'
import { REQUESTER_LIMIT_COPY, recordRequesterLimit } from '@/features/parties/requesterLimits'
import { resetOnlineRequestLimits } from '@/features/rtk/onlineRequest'
import { logRequest } from '@/features/rtk/requests'
import { closureLockFirst } from '@/test/caseLockRace'
import { seedParcelWorld } from '@/test/parcels'
import { actionHarness } from '@/test/testHarness/actions'
import type { CivilDate } from '@/types/civilDate'

vi.mock('@/db/client', () => import('@/test/testHarness/actions/mocks/dbClient'))
vi.mock('next/cache', () => import('@/test/testHarness/actions/mocks/nextCache'))
vi.mock('next/headers', () => import('@/test/testHarness/actions/mocks/nextHeaders'))
vi.mock('next/navigation', () => import('@/test/testHarness/actions/mocks/nextNavigation'))
vi.mock('@/server/getActor', () => import('@/test/testHarness/actions/mocks/getActor'))
vi.mock('@/features/mail/transport', () => import('@/test/testHarness/actions/mocks/mailTransport'))

const staff = await import('@/app/(staff)/staff/records/requests/actions')
const online = await import('@/app/(public)/records/request/actions')

const signal = new AbortController().signal
const h = actionHarness()
let custodian: Actor

beforeAll(async () => {
  await seedParcelWorld(h.db)
  custodian = await h.actorFor('records_custodian')
  const limited = await recordRequesterLimit(
    h.db,
    custodian,
    {
      requesterContact: 'Pat@Example.test',
      maxOpen: 2,
      orderedOn: '2027-01-04' as CivilDate,
      expiresOn: '2027-03-31' as CivilDate,
      court: 'Vellmora Superior Court',
      docket: 'VSC-27-0012',
    },
    signal,
  )
  expect(limited.ok).toBe(true)
})
afterEach(() => {
  vi.useRealTimers()
  resetOnlineRequestLimits()
})
afterAll(() => {
  vi.useRealTimers()
})

function onDay(day: string) {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${day}T16:00:00Z`) })
}

async function logByStaff(day: string, contact: string) {
  onDay(day)
  h.signIn(custodian)
  return await staff.logRequestAction(
    h.form({
      receivedOn: day,
      receivedVia: 'email',
      requesterName: 'Pat Doe',
      requesterContact: contact,
      description: 'Every septic plan on Vellmora Lane',
    }),
  )
}

async function fileOnline(day: string) {
  onDay(day)
  h.signOut()
  return await online.submitRecordsRequestAction(
    h.form({
      email: 'pat@example.test',
      requesterName: 'Pat Doe',
      description: 'Every septic plan on Vellmora Lane',
    }),
  )
}

describe('a requester limit set by court order', () => {
  it('refuses a request past the limit through either intake while the order holds', async () => {
    expect(await logByStaff('2027-01-11', 'pat@example.test')).toMatchObject({ ok: true })
    expect(await logByStaff('2027-01-11', ' PAT@example.test ')).toMatchObject({ ok: true })
    expect(await logByStaff('2027-01-12', 'pat@example.test')).toEqual({
      ok: false,
      error: REQUESTER_LIMIT_COPY,
    })
    expect(await fileOnline('2027-01-12')).toEqual({ ok: false, error: REQUESTER_LIMIT_COPY })
    expect(await logByStaff('2027-01-12', 'someone@example.test')).toMatchObject({ ok: true })
  })

  it('accepts the requester again once the order has expired', async () => {
    expect(await logByStaff('2027-04-01', 'pat@example.test')).toMatchObject({ ok: true })
  })

  it('checks the limit under the closure lock the intake takes', async () => {
    onDay('2027-04-02')
    const race = await closureLockFirst(h.db, null, () =>
      logRequest(
        h.db,
        custodian,
        {
          receivedOn: '2027-04-02',
          receivedVia: 'email',
          requesterContact: 'pat@example.test',
          description: 'Every septic plan on Vellmora Lane',
        },
        signal,
        new Date('2027-04-02T16:00:00Z'),
      ),
    )
    expect(race.waited).toBe('blocked')
    expect(race.result.ok).toBe(true)
  })
})
