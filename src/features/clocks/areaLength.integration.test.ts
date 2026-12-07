import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { clocks } from '@/db/schema'
import { loadApplicationContext } from '@/features/applications/context'
import { createClock } from '@/features/clocks/createClock'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import { setActivePackForTest } from '@/features/packs/registry'
import { at } from '@/test/applicationMoveWorld'
import {
  type AreaWorld,
  ATTESTATION,
  draftOn,
  FORM_VALUES,
  PLAT_TYPE,
  setupAreaWorld,
} from '@/test/areaWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_ETJ, XX_PLAT_DECISION } from '@/test/packs/xx/areas'
import { postAction } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
let handle: TestDb
let world: AreaWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAreaWorld(handle.db)
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function filedPlatInEtj(day: string): Promise<string> {
  const { assignAreaAction } = await import('@/app/(staff)/staff/settings/areas/actions')
  const assigned = await postAction(
    handle.db,
    world.admin,
    assignAreaAction,
    { parcelId: world.etjParcel, areaKind: XX_ETJ, validFrom: '2027-03-10' },
    at('2027-03-10'),
  )
  expect(assigned).toMatchObject({ ok: true })
  const applicationId = await draftOn(handle.db, world, PLAT_TYPE, day)
  const { submitApplicationAction } = await import(
    '@/app/(public)/portal/applications/[applicationId]/actions'
  )
  const filed = await postAction(
    handle.db,
    world.applicant,
    submitApplicationAction,
    { applicationId, ...FORM_VALUES, attest: 'true', attestationSha256: ATTESTATION },
    at(day),
  )
  expect(filed).toMatchObject({ ok: true })
  return applicationId
}

describe('a clock created outside the clock step', () => {
  it('reads the parcel area in an area-based length', async () => {
    const applicationId = await filedPlatInEtj('2027-03-15')
    const rule = ruleByKey(loadPack(), XX_PLAT_DECISION)
    const app = await loadApplicationContext(handle.db, applicationId, signal)
    if (rule.kind !== 'clock' || app === null) {
      throw new AppError(ErrorIds.DB_INVARIANT, 'fixture missing')
    }
    const id = await handle.db.transaction((tx) =>
      createClock(
        tx,
        {
          owner: { kind: 'application', id: applicationId },
          rule,
          facts: app.facts,
          event: rule.startEvent,
          onDate: '2027-03-20' as CivilDate,
          pack: loadPack(),
        },
        signal,
      ),
    )
    const [row] = await handle.db.select().from(clocks).where(eq(clocks.id, id))
    expect(row?.lengthValue).toBe(30)
  })
})
