import { ME_PACK } from '@packs/me'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { answersFor } from '@/features/determinations/answers'
import { setActivePackForTest } from '@/features/packs/registry'
import { refuseField } from '@/server/formInput'
import {
  type BoardWorld,
  publishRegionalContacts,
  setupBoardWorld,
  submitBoardApplication,
} from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { ME_TEST_CONTACTS } from '@/test/maineAbutterWorld'
import { publishSubdivisionType, SUBDIVISION_TYPE } from '@/test/maineSubdivisionFixtures'
import { actionHarness } from '@/test/testHarness/actions'

vi.mock('@/db/client', () => import('@/test/testHarness/actions/mocks/dbClient'))
vi.mock('next/cache', () => import('@/test/testHarness/actions/mocks/nextCache'))
vi.mock('next/headers', () => import('@/test/testHarness/actions/mocks/nextHeaders'))
vi.mock('next/navigation', () => import('@/test/testHarness/actions/mocks/nextNavigation'))
vi.mock('@/server/getActor', () => import('@/test/testHarness/actions/mocks/getActor'))
vi.mock('@/features/mail/transport', () => import('@/test/testHarness/actions/mocks/mailTransport'))

const actions = await import('./determinationActions')

const h = actionHarness()
let world: BoardWorld
let applicationId: string

beforeAll(async () => {
  world = await setupBoardWorld(h.db)
  applicationId = await submitBoardApplication(h.db, world, world.pbTypeKey, '2027-03-25')
  await publishRegionalContacts(h.db, world)
  await saveAndPublish(h.db, world.admin, 'regional_contacts', 'default', ME_TEST_CONTACTS)
})
afterAll(() => {
  setActivePackForTest(null)
})

describe('recordDeterminationAction under the New Hampshire pack', () => {
  it('records the DES answer and says so in the pack wording', async () => {
    h.signIn(world.staff)
    expect(
      await actions.recordDeterminationAction(
        h.form({
          applicationId,
          determinationKey: 'nh.des_proximity',
          determination: 'within_500ft',
        }),
      ),
    ).toEqual({ ok: true, message: 'Determination recorded.' })
    expect(await answersFor(h.db, applicationId)).toMatchObject([{ answer: 'within_500ft' }])
  })

  it('refuses beside the Reason field when the answer needs one', async () => {
    h.signIn(world.staff)
    expect(
      await actions.recordDeterminationAction(
        h.form({
          applicationId,
          determinationKey: 'nh.des_proximity',
          determination: 'not_applicable',
        }),
      ),
    ).toEqual(refuseField('reason', 'Enter a reason of at least 10 characters.'))
  })

  it('refuses a determination the application classification never reads', async () => {
    const varianceId = await submitBoardApplication(h.db, world, world.zbaTypeKey, '2027-03-25')
    h.signIn(world.staff)
    expect(
      await actions.recordDeterminationAction(
        h.form({
          applicationId: varianceId,
          determinationKey: 'nh.des_proximity',
          determination: 'within_500ft',
        }),
      ),
    ).toEqual({ ok: false, error: 'This application does not use that determination.' })
    expect(await answersFor(h.db, varianceId)).toEqual([])
  })

  it('refuses a determination the pack does not declare', async () => {
    h.signIn(world.staff)
    expect(
      await actions.recordDeterminationAction(
        h.form({ applicationId, determinationKey: 'me.source_water', determination: 'within' }),
      ),
    ).toEqual({ ok: false, error: 'This jurisdiction does not record that determination.' })
  })
})

describe('recordDeterminationAction under the Maine pack', () => {
  it('records the source water answer with its supplier and the Maine wording', async () => {
    setActivePackForTest(ME_PACK)
    await publishSubdivisionType(h.db, world)
    const subdivisionId = await submitBoardApplication(h.db, world, SUBDIVISION_TYPE, '2027-03-25')
    h.signIn(world.staff)
    const form = {
      applicationId: subdivisionId,
      determinationKey: 'me.source_water',
      determination: 'within',
    }
    expect(await actions.recordDeterminationAction(h.form(form))).toEqual(
      refuseField('supplierKey', 'Choose the water supplier for the protection area.'),
    )
    expect(
      await actions.recordDeterminationAction(h.form({ ...form, supplierKey: 'fernhollow_water' })),
    ).toEqual({
      ok: true,
      message: 'Source water protection area determination recorded. Draw and issue a new list.',
    })
  })
})
