import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mayUploadTo } from '@/features/documents/uploadAccess'
import { setActivePackForTest } from '@/features/packs/registry'
import { getPortalApplicationView } from '@/features/portal/portalView'
import { submitBoardApplication } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  type MapAmendmentWorld,
  setupMapAmendmentWorld,
  stateOf,
} from '@/test/mapAmendmentFixtures'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import { XX_MA_TYPE_KEY } from '@/test/packs/xx/mapAmendmentRules'

const signal = new AbortController().signal
const NOW = new Date('2027-01-05T16:00:00Z')

let handle: TestDb
let world: MapAmendmentWorld

beforeEach(async () => {
  setActivePackForTest(XX_MAP_AMENDMENT)
  handle = await makeTestDb()
  world = await setupMapAmendmentWorld(handle.db)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('an applicant attaching a file to a filed map amendment', () => {
  it('is offered the upload and allowed it on the application and on its project', async () => {
    const applicationId = await submitBoardApplication(
      handle.db,
      world,
      XX_MA_TYPE_KEY,
      '2027-01-04',
    )
    const view = await getPortalApplicationView(
      handle.db,
      world.applicant,
      applicationId,
      signal,
      NOW,
    )
    expect({
      state: (await stateOf(handle.db, applicationId)).state,
      offered: view.ok && view.value.canUpload,
      application: await mayUploadTo(
        handle.db,
        world.applicant,
        { kind: 'application', id: applicationId },
        signal,
        NOW,
      ),
      project: await mayUploadTo(
        handle.db,
        world.applicant,
        { kind: 'project', id: world.projectId },
        signal,
        NOW,
      ),
    }).toEqual({ state: 'filed', offered: true, application: true, project: true })
  })
})
