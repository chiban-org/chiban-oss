import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { rtkRequests } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { createMemoryTransport } from '@/features/mail/memoryTransport'
import { packById, setActivePackForTest } from '@/features/packs/registry'
import { resetOnlineRequestLimits, submitOnlineRequest } from '@/features/rtk/onlineRequest'
import { logRequest } from '@/features/rtk/requests'
import { setResidencyStatementRequired } from '@/features/rtk/residencySetting'
import { getTownSettings } from '@/features/town/settings'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_RESIDENCY } from '@/test/packs/xx/residency'
import { seedParcelWorld, staffActor } from '@/test/parcels'
import { err, type Result } from '@/types/result'

const signal = new AbortController().signal
const NOW = new Date('2027-07-14T15:00:00Z')
let handle: TestDb
let admin: Actor
let custodian: Actor

beforeEach(async () => {
  handle = await makeTestDb()
  await seedParcelWorld(handle.db)
  admin = await staffActor(handle.db, 'admin')
  custodian = await staffActor(handle.db, 'records_custodian')
  resetOnlineRequestLimits()
  setActivePackForTest(XX_RESIDENCY)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

const portalSubmit = (residencyCategory: string | undefined) =>
  submitOnlineRequest(
    { db: handle.db, mail: createMemoryTransport(), signal, now: NOW },
    {
      email: 'jordan@example.test',
      description: 'Septic plans',
      clientKey: `client-${Math.random()}`,
      ...(residencyCategory === undefined ? {} : { residencyCategory }),
    },
  )

const staffLog = (residencyCategory?: string) =>
  logRequest(
    handle.db,
    custodian,
    {
      receivedOn: '2027-07-14',
      receivedVia: 'mail',
      description: 'Septic plans',
      ...(residencyCategory === undefined ? {} : { residencyCategory }),
    },
    signal,
    NOW,
  )

const setRequired = (required: boolean) =>
  setResidencyStatementRequired(handle.db, admin, required, signal)

async function rowOf(result: Result<{ requestId: string }, string>) {
  if (!result.ok) throw new Error(result.error)
  const [row] = await handle.db
    .select()
    .from(rtkRequests)
    .where(eq(rtkRequests.id, result.value.requestId))
  if (row === undefined) throw new Error('no row')
  return row
}

describe('residency statement at intake', () => {
  it('requires a statement on the portal only when the town turns it on', async () => {
    expect((await portalSubmit(undefined)).ok).toBe(true)
    expect(await setRequired(true)).toEqual({ ok: true, value: undefined })
    expect(await portalSubmit(undefined)).toEqual(err('residency_required'))
    expect(await portalSubmit('nope')).toEqual(err('unknown_residency'))
    expect((await rowOf(await portalSubmit('none'))).residencyCategory).toBe('none')
    expect((await rowOf(await portalSubmit('resident'))).residencyCategory).toBe('resident')
  })

  it('reads the setting back through the town settings', async () => {
    await setRequired(true)
    const settings = await getTownSettings(handle.db, signal)
    expect(settings.ok && settings.value.records.requireResidencyStatement).toBe(true)
  })

  it('lets staff log a request with no statement and records a stated one', async () => {
    expect((await rowOf(await staffLog())).residencyCategory).toBeNull()
    expect((await rowOf(await staffLog('news_gathering'))).residencyCategory).toBe('news_gathering')
    expect(await staffLog('nope')).toEqual(err('unknown_residency'))
  })

  it('refuses the setting without config.edit', async () => {
    expect(await setResidencyStatementRequired(handle.db, custodian, true, signal)).toEqual(
      err('forbidden'),
    )
  })

  it('under NH there is no residency rule, the setting is refused and no category is stored', async () => {
    setActivePackForTest(packById('nh'))
    expect(await setRequired(true)).toEqual(err('no_residency_rule'))
    expect((await rowOf(await staffLog('resident'))).residencyCategory).toBeNull()
    expect((await portalSubmit(undefined)).ok).toBe(true)
  })
})
