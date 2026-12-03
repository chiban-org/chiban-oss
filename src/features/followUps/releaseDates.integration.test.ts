import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { recordFollowUpFiling } from '@/features/followUps/filings'
import { setActivePackForTest } from '@/features/packs/registry'
import type { BoardWorld } from '@/test/boardFixtures'
import type { TestDb } from '@/test/db'
import { filing, RECORD_NOW_LATER } from '@/test/followUpFilingFixtures'
import { setupFollowUpWorld } from '@/test/followUpFixtures'
import { amendedCertificate } from '@/test/followUpReleaseFixtures'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb
let world: BoardWorld

beforeEach(async () => {
  ;({ handle, world } = await setupFollowUpWorld())
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function replacementWithRelease(releasedOn: string) {
  const id = await amendedCertificate()
  const second = await filing(id, 'restriction_certificate', '2027-09-30', 'Book 430 page 12')
  return await recordFollowUpFiling(
    handle.db,
    world.staff,
    { ...second, release: { filedOn: d(releasedOn), reference: 'Book 430 page 13' } },
    signal,
    RECORD_NOW_LATER,
  )
}

describe('the release date on a replacement certificate', () => {
  it('refuses a release dated before the certificate it releases was filed', async () => {
    expect(await replacementWithRelease('2027-04-01')).toEqual({
      ok: false,
      error: 'release_before_certificate',
    })
  })

  it('refuses a release dated before the amendment', async () => {
    expect(await replacementWithRelease('2027-06-01')).toEqual({
      ok: false,
      error: 'release_before_amendment',
    })
  })

  it('refuses a release dated in the future on its own field', async () => {
    expect(await replacementWithRelease('2027-10-20')).toEqual({
      ok: false,
      error: 'release_future_date',
    })
  })

  it('accepts a release dated on the amendment', async () => {
    expect((await replacementWithRelease('2027-09-13')).ok).toBe(true)
  })
})
