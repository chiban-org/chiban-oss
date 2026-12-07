import '@/test/panelForm'
import { issuedNhBuildingPermit } from '@packs/nh/appealWorld.fixtures'
import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { appealNodes, applications, auditLog, clocks } from '@/db/schema'
import { recordAdministrativeDecision } from '@/features/appeals/adminAppeals'
import { addAppealNode } from '@/features/appeals/graph'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { recordDecision } from '@/features/decisions/recordDecision'
import { setActivePackForTest } from '@/features/packs/registry'
import type { AppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { type BoardWorld, setupBoardWorld } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { decidedZba, FIXTURE_VOTES, heldPbHearing } from '@/test/hearingFixtures'
import { blockedReasons, permitRow, staffStatusLabel } from '@/test/issuanceAppealWorld'
import { makeTestStore } from '@/test/objectStore'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const NOW = at('2027-12-30')

let handle: TestDb
let world: BoardWorld
let lifecycleWorld: AppLifecycleWorld

beforeEach(async () => {
  handle = await makeTestDb()
  setActivePackForTest(null)
  world = await setupBoardWorld(handle.db, { zbaMeetings: ['2027-04-15'] })
  lifecycleWorld = world as unknown as AppLifecycleWorld
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

type NodeKind =
  | 'rehearing_motion'
  | 'rehearing_outcome'
  | 'board_appeal'
  | 'appeals_decision'
  | 'court_petition'

async function addedNode(
  parentId: string,
  kind: NodeKind,
  occurredOn: string,
  extra: { outcome?: string; linkedComponent?: boolean } = {},
) {
  const added = await addAppealNode(
    handle.db,
    world.staff,
    {
      parentId,
      kind,
      occurredOn: occurredOn as CivilDate,
      ...extra,
    },
    signal,
    NOW,
  )
  if (!added.ok) throw new AppError(ErrorIds.DB_INVARIANT, `${kind}: ${added.error}`)
  return added.value.nodeId
}

describe('NH appeals that hold no permit', () => {
  it('closes an issued variance whose rehearing was denied', async () => {
    const store = (await makeTestStore()).store
    const variance = await decidedZba(handle.db, world, store, { documents: false })
    const [decision] = await handle.db
      .select({ id: appealNodes.id })
      .from(appealNodes)
      .where(
        and(
          eq(appealNodes.applicationId, variance.applicationId),
          eq(appealNodes.kind, 'appeals_decision'),
        ),
      )
    const motion = await addedNode(decision?.id ?? '', 'rehearing_motion', '2027-04-20')
    await addedNode(motion, 'rehearing_outcome', '2027-05-05', { outcome: 'denied' })
    await handle.db
      .update(applications)
      .set({ state: 'issued', stateCategory: 'active' })
      .where(eq(applications.id, variance.applicationId))
    const close = { permit: variance.applicationId, transitionKey: 'close', now: at('2027-05-12') }
    expect(await blockedReasons(handle.db, lifecycleWorld, close)).toEqual([])
  })
})

async function adminDecisionOn(permit: string): Promise<string> {
  const decision = await recordAdministrativeDecision(
    handle.db,
    world.staff,
    {
      applicationNumber: (await permitRow(handle.db, permit))?.number ?? '',
      occurredOn: '2027-03-20' as CivilDate,
      now: at('2027-03-20'),
    },
    signal,
  )
  if (!decision.ok) throw new AppError(ErrorIds.DB_INVARIANT, decision.error)
  return decision.value.nodeId
}

describe('a board appeal of an administrative decision on an issued permit', () => {
  it('suspends the permit with the RSA 676:6 status', async () => {
    const permit = await issuedNhBuildingPermit(handle.db, world)
    await addedNode(await adminDecisionOn(permit), 'board_appeal', '2027-04-05')
    expect(await staffStatusLabel(handle.db, lifecycleWorld, permit, at('2027-04-06'))).toBe(
      'Suspended by appeal (RSA 676:6)',
    )
  })

  it("records the filing in the permit's audit history, as the permit form does", async () => {
    const permit = await issuedNhBuildingPermit(handle.db, world)
    await addedNode(await adminDecisionOn(permit), 'board_appeal', '2027-04-05')
    const entries = await handle.db
      .select({ entityType: auditLog.entityType, after: auditLog.after })
      .from(auditLog)
      .where(and(eq(auditLog.entityId, permit), eq(auditLog.action, 'appeal.record')))
    expect(entries).toEqual([
      { entityType: 'application', after: { filedOn: '2027-04-05', appellantName: 'Appellant' } },
    ])
  })
})

async function decidedSitePlan() {
  const held = await heldPbHearing(handle.db, world)
  const decided = await recordDecision(
    handle.db,
    world.staff,
    {
      applicationId: held.applicationId,
      hearingId: held.hearingId,
      votedOn: '2027-06-09' as CivilDate,
      outcome: 'approved',
      motion: 'Approve.',
      votes: FIXTURE_VOTES,
      findings: 'Meets the regulations.',
    },
    signal,
    NOW,
  )
  if (!decided.ok) throw new AppError(ErrorIds.DB_INVARIANT, 'planning decision')
  return held
}

async function planningNode(applicationId: string): Promise<string> {
  const [node] = await handle.db
    .select({ id: appealNodes.id })
    .from(appealNodes)
    .where(eq(appealNodes.applicationId, applicationId))
  return node?.id ?? ''
}

async function clockStarts(applicationId: string): Promise<string[]> {
  return (await handle.db.select().from(clocks).where(clocksOfApplication(applicationId)))
    .map((c) => `${c.ruleKey} ${c.startDate} ${c.status}`)
    .sort()
}

describe('the board decision on an administrative appeal heard as a ZBA application', () => {
  it.each([
    'approved',
    'denied',
  ])('starts the rehearing window and decision filing on the heard-as appeal when the board decides %s', async (outcome) => {
    const permit = await issuedNhBuildingPermit(handle.db, world)
    const heardAs = (await makeApplication(handle.db, world, {}, at('2027-04-01'), 'VAR'))
      .applicationId
    const appeal = await addAppealNode(
      handle.db,
      world.staff,
      {
        parentId: await adminDecisionOn(permit),
        kind: 'board_appeal',
        occurredOn: '2027-04-05' as CivilDate,
        applicationId: heardAs,
      },
      signal,
      NOW,
    )
    if (!appeal.ok) throw new AppError(ErrorIds.DB_INVARIANT, appeal.error)
    await addedNode(appeal.value.nodeId, 'appeals_decision', '2027-05-10', { outcome })
    expect(await clockStarts(heardAs)).toEqual([
      'nh.appeal.zba_rehearing 2027-05-10 running',
      'nh.board.decision_filing 2027-05-10 running',
    ])
  })
})

describe('a zoning component appealed from a planning board decision', () => {
  it('starts no planning board court window on the board decision or a granted rehearing', async () => {
    const held = await decidedSitePlan()
    const windows = async () =>
      (await handle.db.select().from(clocks).where(clocksOfApplication(held.applicationId)))
        .map((c) => `${c.ruleKey} ${c.startDate}`)
        .sort()
    const before = await windows()
    const linked = await addedNode(
      await planningNode(held.applicationId),
      'board_appeal',
      '2027-06-20',
      {
        linkedComponent: true,
      },
    )
    const decision = await addedNode(linked, 'appeals_decision', '2027-07-15', {
      outcome: 'approved',
    })
    expect(await windows()).toEqual(before)
    const motion = await addedNode(decision, 'rehearing_motion', '2027-08-05')
    await addedNode(motion, 'rehearing_outcome', '2027-08-19', { outcome: 'granted' })
    expect(await windows()).toEqual(before)
  })

  it('leaves an issued site plan in force while its zoning component is appealed', async () => {
    const held = await decidedSitePlan()
    await handle.db
      .update(applications)
      .set({ state: 'issued', stateCategory: 'active' })
      .where(eq(applications.id, held.applicationId))
    await addedNode(await planningNode(held.applicationId), 'board_appeal', '2027-06-20', {
      linkedComponent: true,
    })
    expect(
      await staffStatusLabel(handle.db, lifecycleWorld, held.applicationId, at('2027-06-21')),
    ).toBe('Issued')
  })

  it('starts no planning board court window when a granted rehearing of the component is decided', async () => {
    const held = await decidedSitePlan()
    const pbNode = await planningNode(held.applicationId)
    await addedNode(pbNode, 'court_petition', '2027-06-15')
    const linked = await addedNode(pbNode, 'board_appeal', '2027-06-20', { linkedComponent: true })
    const decision = await addedNode(linked, 'appeals_decision', '2027-07-15', {
      outcome: 'approved',
    })
    const motion = await addedNode(decision, 'rehearing_motion', '2027-08-05')
    const granted = await addedNode(motion, 'rehearing_outcome', '2027-08-19', {
      outcome: 'granted',
    })
    const windows = async () =>
      (await handle.db.select().from(clocks).where(clocksOfApplication(held.applicationId)))
        .map((c) => `${c.ruleKey} ${c.startDate} ${c.status}`)
        .sort()
    const before = await windows()
    await addedNode(granted, 'appeals_decision', '2027-09-10', { outcome: 'denied' })
    expect(await windows()).toEqual(before)
  })
})

describe('an ordinary ZBA decision reheard', () => {
  it('starts a new rehearing window when the board decides again after granting the rehearing', async () => {
    const store = (await makeTestStore()).store
    const variance = await decidedZba(handle.db, world, store, { documents: false })
    const [decision] = await handle.db
      .select({ id: appealNodes.id })
      .from(appealNodes)
      .where(
        and(
          eq(appealNodes.applicationId, variance.applicationId),
          eq(appealNodes.kind, 'appeals_decision'),
        ),
      )
    const motion = await addedNode(decision?.id ?? '', 'rehearing_motion', '2027-04-20')
    const granted = await addedNode(motion, 'rehearing_outcome', '2027-05-05', {
      outcome: 'granted',
    })
    await addedNode(granted, 'appeals_decision', '2027-06-10', { outcome: 'denied' })
    expect(await clockStarts(variance.applicationId)).toContain(
      'nh.appeal.zba_rehearing 2027-06-10 running',
    )
  })
})
