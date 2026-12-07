import { sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { type AddNodeInput, addAppealNode } from '@/features/appeals/graph'
import { setActivePackForTest } from '@/features/packs/registry'
import type { AppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { blockedOrSettled, holdOpen } from '@/test/lockWait'
import { BOA_ADMIN_TYPE } from '@/test/maineBoardOfAppealsFixtures'
import type { CivilDate } from '@/types/civilDate'
import { boardAppealOfAdministrativeDecisionOn, setupMaineAppealWorld } from './appeals.fixtures'

const signal = new AbortController().signal
let handle: TestDb
let world: AppLifecycleWorld
let permit: string

beforeEach(async () => {
  handle = await makeTestDb()
  ;({ world, permit } = await setupMaineAppealWorld(handle.db))
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

type NodeInput = Omit<AddNodeInput, 'occurredOn'> & { occurredOn: string }

function addNode(input: NodeInput) {
  const on = input.occurredOn
  return addAppealNode(
    handle.db,
    world.staff,
    { ...input, occurredOn: on as CivilDate },
    signal,
    at(on),
  )
}

async function added(input: NodeInput): Promise<string> {
  const result = await addNode(input)
  if (!result.ok) throw new AppError(ErrorIds.DB_INVARIANT, `${input.kind}: ${result.error}`)
  return result.value.nodeId
}

async function rowIsFree(db: Db, applicationId: string): Promise<boolean> {
  try {
    await db.transaction((tx) =>
      tx.execute(sql`select id from applications where id = ${applicationId} for update nowait`),
    )
    return true
  } catch {
    return false
  }
}

async function twoApplications(): Promise<{ lower: string; higher: string }> {
  const made = async () =>
    (await makeApplication(handle.db, world, {}, at('2027-04-18'), BOA_ADMIN_TYPE)).applicationId
  const [first, second] = [await made(), await made()].sort()
  return { lower: first ?? '', higher: second ?? '' }
}

async function deniedHeardAs(heardAs: string): Promise<string> {
  const opened = await boardAppealOfAdministrativeDecisionOn(handle.db, world, {
    permit,
    heardAsApplicationId: heardAs,
  })
  return await added({
    parentId: opened.nodeId ?? '',
    kind: 'appeals_decision',
    outcome: 'denied',
    occurredOn: '2027-05-06',
  })
}

async function takesLowerFirst(lower: string, higher: string, work: () => Promise<unknown>) {
  const holder = await holdOpen(handle.db, (tx) =>
    tx.execute(sql`select id from applications where id = ${higher} for update`),
  )
  const running = work()
  const waited = await blockedOrSettled(handle.db, running)
  const lowerFree = await rowIsFree(handle.db, lower)
  await holder.commit()
  return { waited, lowerFree, result: await running }
}

describe('Board of Appeals moves across two applications', () => {
  it('a reconsideration vote heard under the higher application locks the lower one first', async () => {
    const { lower, higher } = await twoApplications()
    const decision = await deniedHeardAs(lower)
    const motion = await added({
      parentId: decision,
      kind: 'rehearing_motion',
      occurredOn: '2027-05-10',
      applicationId: higher,
    })
    const vote = () =>
      addNode({
        parentId: motion,
        kind: 'rehearing_outcome',
        outcome: 'denied',
        occurredOn: '2027-05-20',
      })
    const race = await takesLowerFirst(lower, higher, vote)
    expect(race).toMatchObject({ waited: 'blocked', lowerFree: false, result: { ok: true } })
  })

  it('a filing on the higher application heard under the lower one locks the lower one first', async () => {
    const { lower, higher } = await twoApplications()
    const decision = await deniedHeardAs(higher)
    const filing = () =>
      addNode({
        parentId: decision,
        kind: 'rehearing_motion',
        occurredOn: '2027-05-10',
        applicationId: lower,
      })
    const race = await takesLowerFirst(lower, higher, filing)
    expect(race).toMatchObject({ waited: 'blocked', lowerFree: false, result: { ok: true } })
  })
})
