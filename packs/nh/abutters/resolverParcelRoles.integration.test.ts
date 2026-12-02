import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications } from '@/db/schema'
import { type ResolverOutput, recipientResolver } from '@/features/abutters/resolution'
import type { AbuttersSpec } from '@/features/abutters/roles'
import { recordDetermination } from '@/features/determinations/record'
import { importScenario } from '@/test/abutterWorld'
import { type BoardWorld, setupBoardWorld, submitBoardApplication } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import './resolver'

const signal = new AbortController().signal
const NOW = new Date('2027-03-24T16:00:00Z')
let handle: TestDb
let world: BoardWorld
let ids: Record<string, string>
let applicationId: string

const conditionalOwner: Pick<AbuttersSpec, 'resolverKey' | 'roles' | 'conditionalRoles'> = {
  resolverKey: 'nh.recipients.v1',
  roles: ['applicant'],
  conditionalRoles: [{ role: 'abutter_owner', when: 'nh.des_proximity' }],
}

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupBoardWorld(handle.db)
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

async function resolveWith(spec: typeof conditionalOwner): Promise<ResolverOutput> {
  return await handle.db.transaction((tx) =>
    recipientResolver(spec.resolverKey).resolve(
      tx,
      {
        applicationId,
        candidates: [{ parcelId: ids.SW ?? '', reasons: [{ kind: 'adjacent' as const }] }],
        roles: spec.roles,
        conditionalRoles: spec.conditionalRoles,
        now: NOW,
      },
      signal,
    ),
  )
}

const ownerNames = (output: ResolverOutput) =>
  output.recipients.filter((r) => r.roles.includes('abutter_owner')).map((r) => r.name)

async function recordDesAnswer(answer: string) {
  await recordDetermination(
    handle.db,
    world.staff,
    {
      applicationId,
      key: 'nh.des_proximity',
      answer,
      reason: 'Recorded for the parcel roles test',
      supplierKey: null,
    },
    signal,
    NOW,
  )
}

describe('parcel roles follow the classification', () => {
  it('lists no owner before the conditional owner determination is recorded', async () => {
    expect(ownerNames(await resolveWith(conditionalOwner))).toEqual([])
  })

  it('lists no owner while the determination is not satisfied', async () => {
    await recordDesAnswer('not_applicable')
    expect(ownerNames(await resolveWith(conditionalOwner))).toEqual([])
  })

  it('lists the owner once the determination is satisfied', async () => {
    await recordDesAnswer('within_500ft')
    expect(ownerNames(await resolveWith(conditionalOwner))).toEqual(['Wren, Isolde'])
  })

  it('lists no owner when the classification has no owner role', async () => {
    await recordDesAnswer('within_500ft')
    const output = await resolveWith({ ...conditionalOwner, conditionalRoles: [] })
    expect(ownerNames(output)).toEqual([])
  })
})
