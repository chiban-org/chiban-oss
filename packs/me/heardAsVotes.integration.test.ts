import '@/test/panelForm'
import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { addAppealNodeAction } from '@/app/(staff)/staff/boards/hearings/decisionActions'
import { appealNodes } from '@/db/schema'
import { setActivePackForTest } from '@/features/packs/registry'
import type { AppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { voteBesideKeyShare } from '@/test/keyShareRace'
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

describe('two Board of Appeals votes on appeals heard under one application', () => {
  it('takes no share of the heard-as application before it locks it for the vote', async () => {
    const heardAs = (await makeApplication(handle.db, world, {}, at('2027-04-18'), BOA_ADMIN_TYPE))
      .applicationId
    const on = { permit, heardAsApplicationId: heardAs }
    await boardAppealOfAdministrativeDecisionOn(handle.db, world, on)
    const second = await boardAppealOfAdministrativeDecisionOn(handle.db, world, on)
    const entries = {
      parentId: second.nodeId ?? '',
      kind: 'appeals_decision',
      outcome: 'denied',
      linked: 'no',
      occurredOn: '2027-05-06',
    }
    const race = await voteBesideKeyShare(handle.db, heardAs, () =>
      postAction(handle.db, world.staff, addAppealNodeAction, entries, at('2027-05-06')),
    )
    expect(race.statuses, race.failure).toEqual(['fulfilled', 'fulfilled'])
    expect(race.waited).toBe('blocked')
    expect(race.voted).toMatchObject({ ok: true })
  })
})

async function nodeOfKind(kind: 'appeals_decision' | 'rehearing_motion'): Promise<string> {
  const [node] = await handle.db
    .select({ id: appealNodes.id })
    .from(appealNodes)
    .where(and(eq(appealNodes.applicationId, permit), eq(appealNodes.kind, kind)))
  return node?.id ?? ''
}

const postNode = (entries: Record<string, string>) =>
  postAction(handle.db, world.staff, addAppealNodeAction, entries, at(entries.occurredOn ?? ''))

describe('a Board of Appeals vote on reconsideration', () => {
  it('takes no share of the decided application before it locks it for the vote', async () => {
    const opened = await boardAppealOfAdministrativeDecisionOn(handle.db, world, { permit })
    const base = { outcome: '', linked: 'no' }
    const decide = {
      parentId: opened.nodeId ?? '',
      kind: 'appeals_decision',
      occurredOn: '2027-05-06',
    }
    expect(await postNode({ ...base, ...decide, outcome: 'denied' })).toMatchObject({ ok: true })
    const motion = { parentId: await nodeOfKind('appeals_decision'), kind: 'rehearing_motion' }
    expect(await postNode({ ...base, ...motion, occurredOn: '2027-05-10' })).toMatchObject({
      ok: true,
    })
    const rule = {
      ...base,
      parentId: await nodeOfKind('rehearing_motion'),
      kind: 'rehearing_outcome',
      outcome: 'denied',
      occurredOn: '2027-05-20',
    }
    const race = await voteBesideKeyShare(handle.db, permit, () => postNode(rule))
    expect(race.statuses, race.failure).toEqual(['fulfilled', 'fulfilled'])
    expect(race.waited).toBe('blocked')
    expect(race.voted).toMatchObject({ ok: true })
  })
})
