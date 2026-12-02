import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  addFineEntry,
  endFineEntry,
  entriesOfferedFor,
  type FineEntryInput,
  listFineEntries,
} from '@/features/citations/fineSchedule'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { type EnforcementWorld, setupEnforcementWorld } from '@/test/enforcementFixtures'
import { publishLocalOptions } from '@/test/localOptionFixtures'
import { XX_PACK } from '@/test/packs/xx'
import { XX_CITATION, XX_CITATION_OPTIONS_ON } from '@/test/packs/xx/citation'
import type { CivilDate } from '@/types/civilDate'
import { err } from '@/types/result'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb
let world: EnforcementWorld

const ENTRY: FineEntryInput = {
  offerKey: 'zoning',
  ordinanceSection: 'Vellmora Zoning Code 7.2',
  label: 'Parking in a front yard',
  fine: { kind: 'two_fines', uncontestedFineCents: 5000, contestedMaxCents: 25000 },
  effectiveFrom: d('2027-01-01'),
  civilOffenseConfirmed: true,
}

beforeEach(async () => {
  setActivePackForTest(XX_CITATION)
  handle = await makeTestDb()
  world = await setupEnforcementWorld(handle.db)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function offered(
  provisionKind: 'permit_condition' | 'building_code' | 'zoning_ordinance',
  on: string,
) {
  return await entriesOfferedFor(
    handle.db,
    { caseCreatedAt: new Date(), provisionKind, on: d(on) },
    signal,
  )
}

describe('the citation fine schedule', () => {
  it('adds a two-fine entry and offers it for a matching finding while the options are open', async () => {
    await publishLocalOptions(handle.db, world.admin, XX_CITATION_OPTIONS_ON)
    const added = await addFineEntry(handle.db, world.admin, ENTRY, signal)
    expect(added.ok).toBe(true)
    expect(
      (await offered('permit_condition', '2027-03-05')).map((e) => e.ordinanceSection),
    ).toEqual(['Vellmora Zoning Code 7.2'])
    expect(await offered('building_code', '2027-03-05')).toEqual([])
    expect(await offered('permit_condition', '2026-12-31')).toEqual([])
  })

  it('refuses an unconfirmed civil offense and a maximum not above the uncontested fine', async () => {
    expect(
      await addFineEntry(
        handle.db,
        world.admin,
        { ...ENTRY, civilOffenseConfirmed: false },
        signal,
      ),
    ).toEqual(err('not_confirmed'))
    expect(
      await addFineEntry(
        handle.db,
        world.admin,
        {
          ...ENTRY,
          fine: { kind: 'two_fines', uncontestedFineCents: 5000, contestedMaxCents: 5000 },
        },
        signal,
      ),
    ).toEqual(err('invalid_fine'))
    expect(
      await addFineEntry(
        handle.db,
        world.admin,
        { ...ENTRY, fine: { kind: 'single', fineCents: 0 } },
        signal,
      ),
    ).toEqual(err('invalid_fine'))
    expect(
      await addFineEntry(handle.db, world.admin, { ...ENTRY, offerKey: 'parking' }, signal),
    ).toEqual(err('unknown_offer'))
    expect(await addFineEntry(handle.db, world.staff, ENTRY, signal)).toEqual(err('forbidden'))
  })

  it('offers no zoning entry while only the board option is on', async () => {
    await publishLocalOptions(handle.db, world.admin, { 'xx.code_board': true })
    await addFineEntry(handle.db, world.admin, ENTRY, signal)
    expect(await offered('zoning_ordinance', '2027-03-05')).toEqual([])
    const [listed] = await listFineEntries(handle.db, signal)
    expect(listed).toMatchObject({ offerLabel: 'Zoning', offerOpenNow: false })
  })

  it('stops offering an entry from its end date', async () => {
    await publishLocalOptions(handle.db, world.admin, XX_CITATION_OPTIONS_ON)
    const added = await addFineEntry(handle.db, world.admin, ENTRY, signal)
    if (!added.ok) throw new Error(added.error)
    const end = { entryId: added.value.entryId, effectiveTo: d('2027-03-01') }
    expect((await endFineEntry(handle.db, world.admin, end, signal)).ok).toBe(true)
    expect(await offered('zoning_ordinance', '2027-03-05')).toEqual([])
    expect((await offered('zoning_ordinance', '2027-02-28')).map((e) => e.id)).toEqual([
      added.value.entryId,
    ])
    expect(await endFineEntry(handle.db, world.admin, end, signal)).toEqual(err('already_ended'))
  })

  it('refuses an end date on or before the start', async () => {
    const added = await addFineEntry(handle.db, world.admin, ENTRY, signal)
    if (!added.ok) throw new Error(added.error)
    expect(
      await endFineEntry(
        handle.db,
        world.admin,
        { entryId: added.value.entryId, effectiveTo: d('2027-01-01') },
        signal,
      ),
    ).toEqual(err('before_start'))
  })

  it('refuses everything without a citation rule', async () => {
    setActivePackForTest(XX_PACK)
    expect(await addFineEntry(handle.db, world.admin, ENTRY, signal)).toEqual(
      err('no_citation_rule'),
    )
  })
})
