import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Actor } from '@/features/auth/actor'
import { createMemoryTransport } from '@/features/mail/memoryTransport'
import { receiptNextWithoutDate } from '@/features/notifications/wording/wordingStandard'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { acknowledgementEnabled } from '@/features/packs/vocabulary'
import { resetOnlineRequestLimits, submitOnlineRequest } from '@/features/rtk/onlineRequest'
import { logRequest, rtkRequestView } from '@/features/rtk/requests'
import { firstResponseDetail } from '@/features/rtk/workPlanRequirements'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_PROMPTLY_PACK } from '@/test/packs/xx/promptlyRules'
import { seedParcelWorld, staffActor } from '@/test/parcels'
import { promptlyFixture } from '@/test/promptlyFixtures'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const RECEIVED = '2027-01-05' as CivilDate
const NOW = new Date('2027-01-05T16:00:00Z')

const PROMPTLY_ONLY: StatePack = {
  ...XX_PROMPTLY_PACK,
  manifest: {
    ...XX_PROMPTLY_PACK.manifest,
    lifecycles: (XX_PROMPTLY_PACK.manifest.lifecycles ?? []).filter(
      (l) => l.caseKind !== 'records_request' || l.key === promptlyFixture.key,
    ),
  },
}

let handle: TestDb
let custodian: Actor

beforeEach(async () => {
  setActivePackForTest(PROMPTLY_ONLY)
  handle = await makeTestDb()
  await seedParcelWorld(handle.db)
  custodian = await staffActor(handle.db, 'records_custodian')
  resetOnlineRequestLimits()
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function logged(): Promise<string> {
  const request = await logRequest(
    handle.db,
    custodian,
    { receivedOn: RECEIVED, receivedVia: 'email', description: 'Harbour survey' },
    signal,
    NOW,
  )
  if (!request.ok) throw new AppError(ErrorIds.DB_INVARIANT, request.error)
  expect(request.value.due).toBeNull()
  return request.value.requestId
}

describe('a records request whose response clock has no due date', () => {
  it('is logged by staff and shows no fixed date with the town target', async () => {
    const view = await rtkRequestView(handle.db, custodian, await logged(), RECEIVED, signal)
    if (!view.ok) throw new AppError(ErrorIds.DB_INVARIANT, view.error)
    expect(view.value.responseDue).toBeNull()
    expect(view.value.timeliness).toEqual({ kind: 'no_fixed_date', targetDue: '2027-01-19' })
    expect(firstResponseDetail(view.value)).toBe('No fixed date. Town target January 19, 2027.')
  })

  it('is filed online with a receipt that promises no date', async () => {
    const mail = createMemoryTransport()
    const filed = await submitOnlineRequest(
      { db: handle.db, mail, signal, now: NOW },
      {
        requesterName: 'Jordan Reyes',
        email: 'jordan@example.test',
        description: 'Harbour survey',
        clientKey: 'client-1',
      },
    )
    if (!filed.ok) throw new AppError(ErrorIds.DB_INVARIANT, filed.error)
    expect(filed.value.due).toBeNull()
    const [receipt] = mail.sent
    expect(receipt?.text).toContain(receiptNextWithoutDate(acknowledgementEnabled()))
    expect(receipt?.text).not.toContain(' by ')
  })
})
