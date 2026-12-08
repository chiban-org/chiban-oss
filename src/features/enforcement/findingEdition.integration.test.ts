import { KY_PACK } from '@packs/ky'
import { KY_KBC_EDITION_KEY, KY_KRC_EDITION_KEY } from '@packs/ky/codeEditions'
import { ME_PACK } from '@packs/me'
import { ME_2015_EDITION_KEY, ME_2021_EDITION_KEY } from '@packs/me/codeEditions'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Actor } from '@/features/auth/actor'
import { loadCaseDetail } from '@/features/enforcement/caseDetail'
import { moveEnforcementCase, openEnforcementCase } from '@/features/enforcement/cases'
import { recordFinding } from '@/features/enforcement/findings'
import { suggestedEditions } from '@/features/enforcement/sections/suggestionInputs'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { publishLocalOptions } from '@/test/localOptionFixtures'
import { seedParcelWorld, staffActor } from '@/test/parcels'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const NOW = new Date('2027-03-02T15:00:00Z')
const d = (s: string) => s as CivilDate
let handle: TestDb
let staff: Actor
let admin: Actor

beforeEach(async () => {
  setActivePackForTest(ME_PACK)
  handle = await makeTestDb()
  await seedParcelWorld(handle.db)
  staff = await staffActor(handle.db, 'staff')
  admin = await staffActor(handle.db, 'admin')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function publishProgram(codeChoice: string | null) {
  await publishLocalOptions(handle.db, admin, { building_code_choice: codeChoice })
}

async function caseWith(
  kind: 'building_code' | 'zoning_ordinance',
  inspectionDate: string,
): Promise<string> {
  const opened = await openEnforcementCase(
    handle.db,
    staff,
    { locationText: '6 Alder Pond Road' },
    signal,
  )
  if (!opened.ok) throw new Error(opened.error)
  const { caseId } = opened.value
  await moveEnforcementCase(
    handle.db,
    staff,
    { caseId, purpose: 'investigate', expectedRowVersion: 1 },
    signal,
  )
  const found = await recordFinding(
    handle.db,
    staff,
    {
      caseId,
      provisionKind: kind,
      provisionRef: kind === 'building_code' ? 'IRC R105.1' : 'Zoning Ordinance Section 4.2',
      facts: 'A deck was built with no permit.',
      inspectionDate,
    },
    signal,
    NOW,
  )
  if (!found.ok) throw new Error(found.error)
  return caseId
}

async function editions(caseId: string) {
  const detail = await loadCaseDetail(handle.db, staff, caseId, d('2027-03-02'), signal)
  if (!detail.ok) throw new Error(detail.error)
  return detail.value.findings.map((f) => f.editionsInForce ?? null)
}

describe('the code edition in force on a finding', () => {
  it('names the edition in force on the inspection date of a building code finding', async () => {
    await publishProgram('me.code.mubec')
    const caseId = await caseWith('building_code', '2027-02-26')
    const label = ME_PACK.manifest.codeEditions.find((e) => e.key === ME_2021_EDITION_KEY)?.label
    expect(label).toBeDefined()
    expect(await editions(caseId)).toEqual([[label]])
  })

  it('names the earlier edition for an inspection before the later edition took effect', async () => {
    await publishProgram('me.code.mubec')
    const caseId = await caseWith('building_code', '2024-06-01')
    const label = ME_PACK.manifest.codeEditions.find((e) => e.key === ME_2015_EDITION_KEY)?.label
    expect(label).toBeDefined()
    expect(await editions(caseId)).toEqual([[label]])
  })

  it('names no edition on a zoning finding', async () => {
    await publishProgram('me.code.mubec')
    const caseId = await caseWith('zoning_ordinance', '2027-02-26')
    expect(await editions(caseId)).toEqual([null])
  })

  it('names both Kentucky codes on a building code finding with no permit', async () => {
    setActivePackForTest(KY_PACK)
    const caseId = await caseWith('building_code', '2027-02-26')
    const labels = [KY_KBC_EDITION_KEY, KY_KRC_EDITION_KEY].map(
      (key) => KY_PACK.manifest.codeEditions.find((e) => e.key === key)?.label,
    )
    expect(await editions(caseId)).toEqual([labels])
    expect(
      (
        await suggestedEditions(handle.db, { parcelId: null, today: d('2027-02-26') }, signal)
      ).sort(),
    ).toEqual([KY_KBC_EDITION_KEY, KY_KRC_EDITION_KEY])
  })
})
