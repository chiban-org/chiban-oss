import { ME_PACK } from '@packs/me'
import { VARIANCE_STARTER } from '@packs/me/starters/boards/variance'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { parcels } from '@/db/schema'
import { adoptStarter } from '@/features/config/adoptStarter'
import { recordPropertyLocation } from '@/features/notices/propertyLocation'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ObjectStore } from '@/features/storage/objectStore'
import { printLetter } from '@/features/templates/printLetter'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { downloadObject } from '@/test/objectBytes'
import { makeTestStore } from '@/test/objectStore'
import { pdfText } from '@/test/pdfText'

const signal = new AbortController().signal
const NOW = new Date('2027-03-02T17:00:00Z')
const SIGN_KEY = 'var-sign'
let handle: TestDb
let world: PermitWorld
let store: ObjectStore
let variance: string

beforeAll(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db)
  store = (await makeTestStore()).store
  setActivePackForTest(ME_PACK)
  const adopted = await adoptStarter(handle.db, world.admin, 'me.starter.boa_variance', signal)
  expect(adopted.ok ? 'ok' : adopted.error).toBe('ok')
  await saveAndPublish(handle.db, world.admin, 'template', SIGN_KEY, {
    key: SIGN_KEY,
    label: 'Variance sign',
    kind: 'letter',
    body: 'Hearing sign for {{application.number}} at {{notice.propertyLocation}}.',
  })
  const type = VARIANCE_STARTER.applicationType
  await saveAndPublish(handle.db, world.admin, 'application_type', type.key, {
    ...type,
    templateKeys: [...type.templateKeys, SIGN_KEY],
  })
  variance = (await makeApplication(handle.db, world, { state: 'under_review' }, NOW, 'VAR'))
    .applicationId
})
afterAll(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('a letter that names the property location', () => {
  it('prints the recorded location with its cross streets', async () => {
    const recorded = await recordPropertyLocation(
      handle.db,
      world.staff,
      {
        applicationId: variance,
        geographicDescription: 'The lot behind the grange hall',
        crossStreets: 'Mill Street and Ferry Road',
        atIntersection: false,
      },
      signal,
    )
    expect(recorded.ok).toBe(true)
    const printed = await printLetter(
      handle.db,
      world.staff,
      { applicationId: variance, templateKey: SIGN_KEY },
      store,
      signal,
    )
    if (!printed.ok) throw new Error(printed.error)
    const text = (await pdfText(await downloadObject(handle.db, store, printed.value.documentId)))
      .replace(/\s+/g, ' ')
      .trim()
    expect(text).toContain('The lot behind the grange hall, between Mill Street and Ferry Road.')
  })

  it('prints the parcel site address when no location is recorded', async () => {
    await handle.db.update(parcels).set({ siteAddress: '9 Birch Lane' })
    const bare = (await makeApplication(handle.db, world, { state: 'under_review' }, NOW, 'VAR'))
      .applicationId
    const printed = await printLetter(
      handle.db,
      world.staff,
      { applicationId: bare, templateKey: SIGN_KEY },
      store,
      signal,
    )
    if (!printed.ok) throw new Error(printed.error)
    const text = (await pdfText(await downloadObject(handle.db, store, printed.value.documentId)))
      .replace(/\s+/g, ' ')
      .trim()
    expect(text).toContain('at 9 Birch Lane.')
  })
})
