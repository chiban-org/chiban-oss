import { sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { createApplication } from '@/features/applications/createApplication'
import { lockClosuresExclusive } from '@/features/officeClosures/closureLock'
import { setActivePackForTest } from '@/features/packs/registry'
import { createProject } from '@/features/projects/projects'
import { linkVesting } from '@/features/vesting/records'
import { at } from '@/test/applicationMoveWorld'
import { fileApplication } from '@/test/applicationParity'
import { makeTestDb, type TestDb } from '@/test/db'
import { blockedOrSettled, holdOpen } from '@/test/lockWait'
import { XX_VESTING_KEYS as K, XX_VESTING_PACK } from '@/test/packs/xx/vesting'
import { setupVestingWorld, VESTING_TYPE } from '@/test/vestingWorld'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
let handle: TestDb
let v: Awaited<ReturnType<typeof setupVestingWorld>>

beforeEach(async () => {
  handle = await makeTestDb()
  v = await setupVestingWorld(handle.db, XX_VESTING_PACK)
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function rowIsFree(id: string): Promise<boolean> {
  try {
    await handle.db.transaction((tx) =>
      tx.execute(sql`select id from applications where id = ${id} for update nowait`),
    )
    return true
  } catch {
    return false
  }
}

async function lowIdDraft(day: string): Promise<string> {
  let id = await v.draft(day)
  for (let tries = 0; id >= '4' && tries < 24; tries += 1) {
    id = await v.draft(day)
  }
  return id
}

async function draftOnTheParcel(): Promise<string> {
  const project = await createProject(
    handle.db,
    v.world.applicant,
    { parcelId: v.world.parcelId, title: 'Another addition' },
    signal,
  )
  if (!project.ok) throw new AppError(ErrorIds.DB_INVARIANT, 'project failed')
  const made = await createApplication(
    handle.db,
    v.world.applicant,
    { projectId: project.value.projectId, applicationTypeKey: VESTING_TYPE },
    signal,
    at('2027-05-03'),
  )
  if (!made.ok) throw new AppError(ErrorIds.DB_INVARIANT, 'draft failed')
  return made.value.applicationId
}

function linkInOwnTransaction(from: string, to: string) {
  return handle.db.transaction((tx) =>
    linkVesting(tx, {
      linkKind: K.seriesOf,
      from: { kind: 'application', id: from },
      to: { kind: 'application', id: to },
      on: '2027-05-03' as CivilDate,
    }),
  )
}

describe('linking two cases so vesting passes', () => {
  it('waits for an office closure edit before it locks either case', async () => {
    const first = await v.fileFirstPermit('2027-03-01')
    const later = await v.draft('2027-05-03')
    const closure = await holdOpen(handle.db, (tx) => lockClosuresExclusive(tx))
    const running = linkInOwnTransaction(first, later)
    const waited = await blockedOrSettled(handle.db, running)
    const free = await rowIsFree(first)
    await closure.commit()
    await running
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
  })

  it('locks the two cases in id order, whichever side holds the lower id', async () => {
    const one = await v.fileFirstPermit('2027-03-01')
    const two = await v.fileFirstPermit('2027-03-02')
    const [lower = '', higher = ''] = [one, two].sort()
    const seen: { waited: string; lowerFree: boolean }[] = []
    for (const [from, to] of [
      [lower, higher],
      [higher, lower],
    ] as const) {
      const held = await holdOpen(handle.db, (tx) =>
        tx.execute(sql`select id from applications where id = ${higher} for update`),
      )
      const running = linkInOwnTransaction(from, to)
      const waited = await blockedOrSettled(handle.db, running)
      const lowerFree = await rowIsFree(lower)
      await held.commit()
      await running
      seen.push({ waited, lowerFree })
    }
    expect(seen).toEqual([
      { waited: 'blocked', lowerFree: false },
      { waited: 'blocked', lowerFree: false },
    ])
  })

  it('locks both linked permits in id order before a move fixes vesting through the link', async () => {
    const first = await v.fileFirstPermit('2027-03-01')
    const second = await v.fileLaterPermit('2027-05-03', { seriesOf: first })
    const [lower = '', higher = ''] = [first, second].sort()
    const seen: { waited: string; moverFree: boolean }[] = []
    for (const [mover, held] of [
      [higher, lower],
      [lower, higher],
    ] as const) {
      const holder = await holdOpen(handle.db, (tx) =>
        tx.execute(sql`select id from applications where id = ${held} for update`),
      )
      const running = v.moveEmitting(mover, K.planApproved, '2027-05-10')
      const waited = await blockedOrSettled(handle.db, running)
      const moverFree = await rowIsFree(mover)
      await holder.commit()
      await running
      seen.push({ waited, moverFree })
    }
    expect(seen).toEqual([
      { waited: 'blocked', moverFree: true },
      { waited: 'blocked', moverFree: false },
    ])
  })

  it('locks an earlier agreement case before the filing permit on the same parcel', async () => {
    const agreement = await lowIdDraft('2027-02-01')
    await fileApplication(handle.db, v.world, agreement, '2027-02-01')
    await v.moveEmitting(agreement, K.agreementRecorded, '2027-02-01')
    let draft = await draftOnTheParcel()
    for (let tries = 0; draft < agreement && tries < 12; tries += 1) {
      draft = await draftOnTheParcel()
    }
    expect(draft > agreement).toBe(true)
    const holder = await holdOpen(handle.db, (tx) =>
      tx.execute(sql`select id from applications where id = ${agreement} for update`),
    )
    const running = fileApplication(handle.db, v.world, draft, '2027-05-03')
    const waited = await blockedOrSettled(handle.db, running)
    const draftFree = await rowIsFree(draft)
    await holder.commit()
    await running
    expect({ waited, draftFree }).toEqual({ waited: 'blocked', draftFree: true })
  })

  it('locks a series partner and an earlier agreement case in one id order when a permit is filed', async () => {
    const one = await v.fileFirstPermit('2027-02-01')
    const two = await v.fileFirstPermit('2027-02-02')
    const [partner = '', agreement = ''] = [one, two].sort()
    await v.moveEmitting(agreement, K.agreementRecorded, '2027-02-03')
    const draft = await v.draft('2027-05-03')
    await linkInOwnTransaction(partner, draft)
    const holder = await holdOpen(handle.db, (tx) =>
      tx.execute(sql`select id from applications where id = ${partner} for update`),
    )
    const running = fileApplication(handle.db, v.world, draft, '2027-05-03')
    const waited = await blockedOrSettled(handle.db, running)
    const agreementFree = await rowIsFree(agreement)
    await holder.commit()
    await running
    expect({ waited, agreementFree }).toEqual({ waited: 'blocked', agreementFree: true })
  })
})
