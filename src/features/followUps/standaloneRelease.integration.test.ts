import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { recordRestrictionAmendment } from '@/features/followUps/amendment'
import { loadFollowUpsPanel } from '@/features/followUps/panelData'
import { recordCertificateRelease } from '@/features/followUps/release'
import { setActivePackForTest } from '@/features/packs/registry'
import type { BoardWorld } from '@/test/boardFixtures'
import type { TestDb } from '@/test/db'
import { evidenceDocument, RECORD_NOW, RECORD_NOW_LATER } from '@/test/followUpFilingFixtures'
import { decidedApp, setupFollowUpWorld } from '@/test/followUpFixtures'
import { amendedCertificate, filedCertificate } from '@/test/followUpReleaseFixtures'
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

async function release(applicationId: string, releasedOn: string, now: Date = RECORD_NOW_LATER) {
  return await recordCertificateRelease(
    handle.db,
    world.staff,
    {
      applicationId,
      releasedOn: d(releasedOn),
      reference: 'Book 431 page 2',
      documentId: await evidenceDocument(applicationId, 'Recorded release'),
    },
    signal,
    now,
  )
}

describe('releasing a restriction certificate outright', () => {
  it('records the release linked to the certificate and ends the amendment and release offers', async () => {
    const id = await filedCertificate()
    expect((await loadFollowUpsPanel(handle.db, world.staff, id, signal))?.mayRelease).toBe(true)
    expect(await release(id, '2027-09-20')).toEqual({
      ok: true,
      value: { releaseId: expect.any(String) },
    })
    const panel = await loadFollowUpsPanel(handle.db, world.staff, id, signal)
    expect(panel?.items[0]?.filing?.released).toEqual({
      filedOn: '2027-09-20',
      reference: 'Book 431 page 2',
    })
    expect(panel?.mayRelease).toBe(false)
    expect(panel?.mayAmend).toBe(false)
    expect(await release(id, '2027-09-21')).toEqual({ ok: false, error: 'nothing_to_release' })
    const amended = await recordRestrictionAmendment(
      handle.db,
      world.staff,
      { applicationId: id, amendedOn: d('2027-09-25'), description: 'Changed.' },
      signal,
      RECORD_NOW_LATER,
    )
    expect(amended).toEqual({ ok: false, error: 'no_certificate_filed' })
  })

  it('validates its date against the certificate and refuses a future date', async () => {
    const id = await filedCertificate()
    expect(await release(id, '2027-05-01')).toEqual({
      ok: false,
      error: 'release_before_certificate',
    })
    expect(await release(id, '2027-10-20')).toEqual({ ok: false, error: 'release_future_date' })
  })

  it('waits for the replacement certificate while an amendment is pending', async () => {
    const id = await amendedCertificate()
    expect(await release(id, '2027-09-20')).toEqual({ ok: false, error: 'certificate_open' })
    expect((await loadFollowUpsPanel(handle.db, world.staff, id, signal))?.mayRelease).toBe(false)
  })

  it('refuses a release without a reference and one with no certificate filed', async () => {
    const id = await filedCertificate()
    const blank = await recordCertificateRelease(
      handle.db,
      world.staff,
      {
        applicationId: id,
        releasedOn: d('2027-09-20'),
        reference: ' ',
        documentId: await evidenceDocument(id, 'Recorded release'),
      },
      signal,
      RECORD_NOW_LATER,
    )
    expect(blank).toEqual({ ok: false, error: 'reference_required' })
    const unfiled = await decidedApp('VARF', 'approved', d('2027-05-03'))
    expect(await release(unfiled, '2027-06-01', RECORD_NOW)).toEqual({
      ok: false,
      error: 'nothing_to_release',
    })
  })
})
