import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { recordRestrictionAmendment } from '@/features/followUps/amendment'
import { recordFollowUpFiling } from '@/features/followUps/filings'
import { loadFollowUpsPanel } from '@/features/followUps/panelData'
import { setActivePackForTest } from '@/features/packs/registry'
import { clocksDailyJob } from '@/jobs/clocksDaily'
import { runJob } from '@/jobs/defineJob'
import type { BoardWorld } from '@/test/boardFixtures'
import type { TestDb } from '@/test/db'
import {
  decidedRezoningWithConditions,
  documentOnOtherApplication,
  filing,
  filingRows,
  RECORD_NOW,
  RECORD_NOW_LATER,
} from '@/test/followUpFilingFixtures'
import { decidedApp, followUpClocks, setupFollowUpWorld } from '@/test/followUpFixtures'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const NOW = RECORD_NOW
const NOW_LATER = RECORD_NOW_LATER
let handle: TestDb
let world: BoardWorld

beforeEach(async () => {
  ;({ handle, world } = await setupFollowUpWorld())
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function record(input: Parameters<typeof recordFollowUpFiling>[2], now: Date = NOW) {
  return await recordFollowUpFiling(handle.db, world.staff, input, signal, now)
}

describe('recording a follow-up filing', () => {
  it('records a certificate filing and meets the clock on the filing date', async () => {
    const id = await decidedApp('VARF', 'approved', d('2027-05-03'))
    const result = await record(
      await filing(id, 'restriction_certificate', '2027-05-20', 'Book 412 page 88'),
    )
    expect(result).toEqual({ ok: true, value: { filingId: expect.any(String), late: false } })
    expect((await followUpClocks(id))[0]).toMatchObject({ status: 'met', metOn: '2027-05-20' })
  })

  it('records a late filing as late and still meets the clock', async () => {
    const id = await decidedApp('VARF', 'approved', d('2027-05-03'))
    await runJob(handle.db, clocksDailyJob, { today: d('2027-06-10') }, signal)
    const result = await record(
      await filing(id, 'restriction_certificate', '2027-06-09', 'Inst. 2027-1182'),
    )
    expect(result.ok && result.value.late).toBe(true)
    expect((await followUpClocks(id))[0]).toMatchObject({ status: 'met', metOn: '2027-06-09' })
  })

  it('records the map update against the map update clock', async () => {
    const id = await decidedApp('REZ', 'approved', d('2027-05-03'))
    expect(
      (await record(await filing(id, 'map_update', '2027-05-10', 'Map revision 2027-04'))).ok,
    ).toBe(true)
    expect((await followUpClocks(id))[0]).toMatchObject({ status: 'met', metOn: '2027-05-10' })
  })

  it('refuses a kind with no open follow-up', async () => {
    const id = await decidedApp('REZ', 'approved', d('2027-05-03'))
    expect(await record(await filing(id, 'restriction_certificate', '2027-05-10', 'x'))).toEqual({
      ok: false,
      error: 'no_open_follow_up',
    })
  })

  it('refuses a filing dated before the final action, a blank reference, and a foreign document', async () => {
    const id = await decidedApp('VARF', 'approved', d('2027-05-03'))
    expect(await record(await filing(id, 'restriction_certificate', '2027-05-02', 'x'))).toEqual({
      ok: false,
      error: 'before_final_action',
    })
    expect(await record(await filing(id, 'restriction_certificate', '2027-05-10', '  '))).toEqual({
      ok: false,
      error: 'reference_required',
    })
    const foreign = {
      ...(await filing(id, 'restriction_certificate', '2027-05-10', 'x')),
      documentId: await documentOnOtherApplication(),
    }
    expect(await record(foreign)).toEqual({ ok: false, error: 'document_not_found' })
  })

  it('refuses a filing dated after today', async () => {
    const id = await decidedApp('VARF', 'approved', d('2027-05-03'))
    expect(await record(await filing(id, 'restriction_certificate', '2027-07-01', 'x'))).toEqual({
      ok: false,
      error: 'future_date',
    })
  })

  it('an amendment starts a new certificate follow-up from its date and the new filing must record the release', async () => {
    const id = await decidedApp('VARF', 'approved', d('2027-05-03'))
    await record(await filing(id, 'restriction_certificate', '2027-05-20', 'Book 412 page 88'))
    const amended = await recordRestrictionAmendment(
      handle.db,
      world.staff,
      {
        applicationId: id,
        amendedOn: d('2027-09-13'),
        description: 'Board removed the fence condition.',
      },
      signal,
      NOW_LATER,
    )
    expect(amended.ok).toBe(true)
    const open = (await followUpClocks(id)).find((c) => c.status === 'running')
    expect(open).toMatchObject({
      startEvent: 'restriction_amended',
      startDate: '2027-09-13',
      currentDue: '2027-10-13',
    })
    const second = await filing(id, 'restriction_certificate', '2027-09-30', 'Book 430 page 12')
    expect(await record(second, NOW_LATER)).toEqual({ ok: false, error: 'release_required' })
    const withRelease = await record(
      { ...second, release: { filedOn: d('2027-09-30'), reference: 'Book 430 page 13' } },
      NOW_LATER,
    )
    expect(withRelease.ok).toBe(true)
    const [first, latest] = await filingRows(id)
    expect(latest).toMatchObject({
      releasesFilingId: first?.id,
      releaseFiledOn: '2027-09-30',
      releaseReference: 'Book 430 page 13',
    })
  })

  it('refuses a release on a first certificate, and an amendment before any certificate is filed', async () => {
    const id = await decidedApp('VARF', 'approved', d('2027-05-03'))
    const withRelease = {
      ...(await filing(id, 'restriction_certificate', '2027-05-20', 'x')),
      release: { filedOn: d('2027-05-20'), reference: 'y' },
    }
    expect(await record(withRelease)).toEqual({ ok: false, error: 'release_not_expected' })
    expect(
      await recordRestrictionAmendment(
        handle.db,
        world.staff,
        { applicationId: id, amendedOn: d('2027-05-20'), description: 'x' },
        signal,
        NOW,
      ),
    ).toEqual({ ok: false, error: 'no_certificate_filed' })
  })

  it('refuses an amendment while a certificate follow-up is open', async () => {
    const id = await decidedApp('VARF', 'approved', d('2027-05-03'))
    await record(await filing(id, 'restriction_certificate', '2027-05-20', 'Book 412 page 88'))
    const first = await recordRestrictionAmendment(
      handle.db,
      world.staff,
      { applicationId: id, amendedOn: d('2027-06-01'), description: 'Changed.' },
      signal,
      NOW,
    )
    expect(first.ok).toBe(true)
    expect(
      await recordRestrictionAmendment(
        handle.db,
        world.staff,
        { applicationId: id, amendedOn: d('2027-06-02'), description: 'Changed again.' },
        signal,
        NOW,
      ),
    ).toEqual({ ok: false, error: 'certificate_open' })
  })

  it('the panel lists both follow-ups with due dates and the conditions in effect', async () => {
    const id = await decidedRezoningWithConditions(['Buffer of 25 feet along the north line.'])
    const panel = await loadFollowUpsPanel(handle.db, world.staff, id, signal)
    expect(panel?.items.map((i) => [i.kind, i.dueOn, i.status])).toEqual([
      ['restriction_certificate', '2027-05-17', 'running'],
      ['map_update', '2027-05-17', 'running'],
    ])
    expect(panel?.conditions).toEqual(['Buffer of 25 feet along the north line.'])
  })
})
