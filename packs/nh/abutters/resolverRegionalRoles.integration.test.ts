import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications } from '@/db/schema'
import { type ResolverOutput, recipientResolver } from '@/features/abutters/resolution'
import type { AbuttersSpec } from '@/features/abutters/roles'
import { recordBoardRegionalImpact } from '@/features/boards/regionalImpact'
import { importScenario } from '@/test/abutterWorld'
import {
  type BoardWorld,
  publishRegionalContacts,
  setupBoardWorld,
  submitBoardApplication,
} from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import './resolver'

const signal = new AbortController().signal
const NOW = new Date('2027-03-24T16:00:00Z')
const REGIONAL = 'nh.regional_impact'
let handle: TestDb
let world: BoardWorld
let ids: Record<string, string>
let applicationId: string

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupBoardWorld(handle.db)
  await publishRegionalContacts(handle.db, world)
  ids = await importScenario(handle.db, world.staff)
  applicationId = await submitBoardApplication(handle.db, world, world.pbTypeKey, '2027-03-24')
  await handle.db
    .update(applications)
    .set({ values: { applicant_mailing_address: '12 Osprey Lane, Alder Pond NH 03999' } })
    .where(eq(applications.id, applicationId))
})
afterEach(async () => {
  await handle.drop()
})

async function recordRegionalYes() {
  await recordBoardRegionalImpact(
    handle.db,
    world.staff,
    { applicationId, determination: 'yes', municipalityKeys: ['pine_river'] },
    signal,
    NOW,
  )
}

async function resolveWith(
  conditionalRoles: AbuttersSpec['conditionalRoles'],
): Promise<ResolverOutput> {
  return await handle.db.transaction((tx) =>
    recipientResolver('nh.recipients.v1').resolve(
      tx,
      {
        applicationId,
        candidates: [{ parcelId: ids.SW ?? '', reasons: [{ kind: 'adjacent' as const }] }],
        roles: ['applicant'],
        conditionalRoles,
        now: NOW,
      },
      signal,
    ),
  )
}

const listed = (output: ResolverOutput) => ({
  recipients: output.recipients.map((r) => ({ name: r.name, roles: r.roles })),
  incomplete: output.incomplete.map((i) => i.code),
})

const APPLICANT = { name: expect.any(String), roles: ['applicant'] }
const OWNER = { name: 'Wren, Isolde', roles: ['abutter_owner'] }
const COMMISSION = {
  name: 'Alder Valley Regional Planning Commission',
  roles: ['regional_planning_commission'],
}
const PINE_RIVER = { name: 'Town of Pine River', roles: ['affected_municipality'] }
const only = (...recipients: { name: unknown; roles: string[] }[]) => ({
  recipients,
  incomplete: [],
})

describe('regional recipients follow the roles the classification asks for', () => {
  it('adds no regional recipient for another role conditional on the regional determination', async () => {
    const ownerOnRegional = [{ role: 'abutter_owner', when: REGIONAL }]
    expect(listed(await resolveWith(ownerOnRegional))).toEqual(only(APPLICANT))
    await recordRegionalYes()
    expect(listed(await resolveWith(ownerOnRegional))).toEqual(only(APPLICANT, OWNER))
  })

  it('lists only the commission when only the commission is asked for', async () => {
    await recordRegionalYes()
    const output = await resolveWith([{ role: 'regional_planning_commission', when: REGIONAL }])
    expect(listed(output)).toEqual(only(APPLICANT, COMMISSION))
  })

  it('lists only the affected municipalities when only they are asked for', async () => {
    await recordRegionalYes()
    const output = await resolveWith([{ role: 'affected_municipality', when: REGIONAL }])
    expect(listed(output)).toEqual(only(APPLICANT, PINE_RIVER))
  })

  it('lists both when both are asked for', async () => {
    await recordRegionalYes()
    const output = await resolveWith([
      { role: 'regional_planning_commission', when: REGIONAL },
      { role: 'affected_municipality', when: REGIONAL },
    ])
    expect(listed(output)).toEqual(only(APPLICANT, COMMISSION, PINE_RIVER))
  })
})
