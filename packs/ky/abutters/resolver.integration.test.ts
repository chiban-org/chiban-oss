import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applicationMunicipalities } from '@/db/schema'
import { type ResolverOutput, recipientResolver } from '@/features/abutters/resolution'
import type { RecipientRole } from '@/features/abutters/roles'
import { saveAnswer } from '@/features/determinations/answers'
import { setActivePackForTest } from '@/features/packs/registry'
import '@/features/packs/registryAbutters'
import { upsertAssociation } from '@/features/rosters/associations'
import { importScenario } from '@/test/abutterWorld'
import { type BoardWorld, setupBoardWorld, submitBoardApplication } from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import type { CivilDate } from '@/types/civilDate'
import { KY_PACK } from '../index'

const signal = new AbortController().signal
const NOW = new Date('2027-03-24T16:00:00Z')
const ADJOINS = 'ky.adjoins_other_jurisdiction'
let handle: TestDb
let world: BoardWorld
let ids: Record<string, string>
let applicationId: string

const KY_TEST_CONTACTS = {
  key: 'default',
  commission: null,
  agencies: {},
  municipalities: [
    {
      key: 'tessaly_county',
      name: 'Tessaly County',
      mailingAddress: '1 Courthouse Square, Tessaly County',
      clerk: { name: 'Tessaly County Clerk', mailingAddress: '1 Courthouse Square' },
      reviewingAuthority: {
        name: 'Tessaly County Judge/Executive',
        mailingAddress: '2 Courthouse Square, Tessaly County',
      },
    },
    {
      key: 'brennock',
      name: 'City of Brennock',
      mailingAddress: '5 Main Street, Brennock',
      reviewingAuthority: {
        name: 'Brennock Planning Commission',
        mailingAddress: '7 Main Street, Brennock',
      },
    },
  ],
  waterSuppliers: [],
}

function idOf(name: string): string {
  return new Map(Object.entries(ids)).get(name) ?? ''
}

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupBoardWorld(handle.db)
  ids = await importScenario(handle.db, world.staff)
  await saveAndPublish(handle.db, world.admin, 'regional_contacts', 'default', KY_TEST_CONTACTS)
  applicationId = await submitBoardApplication(handle.db, world, world.pbTypeKey, '2027-03-24')
  await handle.db.insert(applicationMunicipalities).values([
    { applicationId, municipalityKey: 'tessaly_county', relation: 'abutting' },
    { applicationId, municipalityKey: 'brennock', relation: 'includes' },
  ])
  setActivePackForTest(KY_PACK)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function condominium(officers: { name: string; title: string }[]) {
  await upsertAssociation(
    handle.db,
    world.staff,
    {
      parcelId: idOf('SE'),
      associationName: 'Larkhaven Commons Condominium',
      officers: officers.map((o) => ({ ...o, mailingAddress: 'PO Box 40, Larkhaven KY' })),
      asOf: '2027-02-01' as CivilDate,
    },
    signal,
  )
}

async function determine(answer: 'yes' | 'no') {
  await handle.db.transaction(async (tx) => {
    await saveAnswer(tx, {
      applicationId,
      determinationKey: ADJOINS,
      answer,
      supplierKey: null,
      determinedBy: world.staff.userId,
      determinedOn: '2027-03-24',
    })
  })
}

async function resolve(): Promise<ResolverOutput> {
  return await handle.db.transaction((tx) =>
    recipientResolver('ky.recipients.v1').resolve(
      tx,
      {
        applicationId,
        candidates: ['SW', 'SE', 'R'].map((n) => ({
          parcelId: idOf(n),
          reasons: [{ kind: 'adjacent' as const }],
        })),
        roles: ['abutter_owner', 'condo_association_officer'],
        conditionalRoles: [{ role: 'municipal_reviewing_authority', when: ADJOINS }],
        now: NOW,
      },
      signal,
    ),
  )
}

const namesWithRole = (output: ResolverOutput, role: RecipientRole) =>
  output.recipients.filter((r) => r.roles.includes(role)).map((r) => r.name)

const PRESIDENT = { name: 'Ada Brook', title: 'President' }
const TREASURER = { name: 'Omar Vance', title: 'Treasurer' }

describe('the Kentucky recipient resolver', () => {
  it('mails the condominium president, not the unit owners', async () => {
    await condominium([PRESIDENT, TREASURER])
    const output = await resolve()
    expect(namesWithRole(output, 'condo_association_officer')).toEqual(['Ada Brook'])
    expect(
      output.recipients.filter((r) => r.parcelIds.includes(idOf('SE'))).map((r) => r.roles),
    ).toEqual([['condo_association_officer']])
    expect(namesWithRole(output, 'abutter_owner')).toHaveLength(2)
  })

  it('lists the neighbouring jurisdiction when the determination says it adjoins', async () => {
    await determine('yes')
    expect(namesWithRole(await resolve(), 'municipal_reviewing_authority')).toEqual([
      'Tessaly County Judge/Executive',
    ])
  })

  it('reports the neighboring authority missing when the property adjoins another jurisdiction and none is recorded', async () => {
    await handle.db.delete(applicationMunicipalities)
    await determine('yes')
    const output = await resolve()
    expect(namesWithRole(output, 'municipal_reviewing_authority')).toEqual([])
    expect(output.incomplete).toEqual([
      {
        code: 'neighboring_authority_missing',
        detail:
          'The property adjoins another planning unit, city or county, but no abutting jurisdiction is recorded. Record it under Neighboring municipalities so its planning commission, mayor or county judge/executive is mailed.',
        role: 'municipal_reviewing_authority',
      },
    ])
  })

  it('reports nothing missing when the property adjoins no other jurisdiction and none is recorded', async () => {
    await handle.db.delete(applicationMunicipalities)
    await determine('no')
    expect((await resolve()).incomplete).toEqual([])
  })

  it('reports a condominium with no president or chair as incomplete', async () => {
    await condominium([TREASURER])
    const output = await resolve()
    expect(output.incomplete).toMatchObject([
      { code: 'condo_representative_missing', parcelId: idOf('SE') },
    ])
    expect(namesWithRole(output, 'condo_association_officer')).toEqual([])
  })

  it('lists no jurisdiction when the determination says no', async () => {
    await determine('no')
    expect(namesWithRole(await resolve(), 'municipal_reviewing_authority')).toEqual([])
  })

  it('lists no jurisdiction and reports nothing while the determination is unanswered', async () => {
    const output = await resolve()
    expect(namesWithRole(output, 'municipal_reviewing_authority')).toEqual([])
    expect(output.incomplete).toEqual([])
  })

  it('mails a board chair when the roster has no president', async () => {
    await condominium([TREASURER, { name: 'Lena Ostrow', title: 'Board Chair' }])
    expect(namesWithRole(await resolve(), 'condo_association_officer')).toEqual(['Lena Ostrow'])
  })

  it('mails the president when a vice president is listed first', async () => {
    await condominium([{ name: 'Rhea Dunmore', title: 'Vice President' }, PRESIDENT])
    expect(namesWithRole(await resolve(), 'condo_association_officer')).toEqual(['Ada Brook'])
  })

  it('reports a roster with only a vice chair and a past president as incomplete', async () => {
    await condominium([
      { name: 'Rhea Dunmore', title: 'Vice Chair' },
      { name: 'Ivo Marsh', title: 'Past President' },
    ])
    const output = await resolve()
    expect(namesWithRole(output, 'condo_association_officer')).toEqual([])
    expect(output.incomplete).toMatchObject([
      { code: 'condo_representative_missing', parcelId: idOf('SE') },
    ])
  })
})
