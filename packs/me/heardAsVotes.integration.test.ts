import '@/test/panelForm'
import { sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { addAppealNodeAction } from '@/app/(staff)/staff/boards/hearings/decisionActions'
import type { Db } from '@/db/client'
import { setActivePackForTest } from '@/features/packs/registry'
import type { AppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { blockedOrSettled } from '@/test/lockWait'
import { BOA_ADMIN_TYPE } from '@/test/maineBoardOfAppealsFixtures'
import { postAction } from '@/test/panelForm'
import { boardAppealOfAdministrativeDecisionOn, setupMaineAppealWorld } from './appeals.fixtures'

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

function sharedThenUpdated(db: Db, applicationId: string) {
  let shared: () => void = () => undefined
  const holdsShare = new Promise<void>((resolve) => {
    shared = resolve
  })
  let upgrade: () => void = () => undefined
  const upgraded = new Promise<void>((resolve) => {
    upgrade = resolve
  })
  const done = db.transaction(async (tx) => {
    await tx.execute(sql`select id from applications where id = ${applicationId} for key share`)
    shared()
    await upgraded
    await tx.execute(sql`select id from applications where id = ${applicationId} for update`)
  })
  return {
    holdsShare,
    upgrade: () => {
      upgrade()
      return done
    },
  }
}

describe('two Board of Appeals votes on appeals heard under one application', () => {
  it('takes no share of the heard-as application before it locks it for the vote', async () => {
    const heardAs = (await makeApplication(handle.db, world, {}, at('2027-04-18'), BOA_ADMIN_TYPE))
      .applicationId
    const on = { permit, heardAsApplicationId: heardAs }
    await boardAppealOfAdministrativeDecisionOn(handle.db, world, on)
    const second = await boardAppealOfAdministrativeDecisionOn(handle.db, world, on)
    const otherVote = sharedThenUpdated(handle.db, heardAs)
    await otherVote.holdsShare
    const entries = {
      parentId: second.nodeId ?? '',
      kind: 'appeals_decision',
      outcome: 'denied',
      linked: 'no',
      occurredOn: '2027-05-06',
    }
    const vote = postAction(handle.db, world.staff, addAppealNodeAction, entries, at('2027-05-06'))
    const waited = await blockedOrSettled(handle.db, vote)
    const settled = await Promise.allSettled([otherVote.upgrade(), vote])
    const failure = settled.find((s) => s.status === 'rejected')
    expect(
      settled.map((s) => s.status),
      String(failure?.reason),
    ).toEqual(['fulfilled', 'fulfilled'])
    expect(waited).toBe('blocked')
    expect(settled[1]).toMatchObject({ value: { ok: true } })
  })
})
