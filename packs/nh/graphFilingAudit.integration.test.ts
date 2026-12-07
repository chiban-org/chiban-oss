import '@/test/panelForm'
import { issuedNhBuildingPermit } from '@packs/nh/appealWorld.fixtures'
import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { auditLog } from '@/db/schema'
import { recordAdministrativeDecision } from '@/features/appeals/adminAppeals'
import { resolveAppeal } from '@/features/appeals/appeals'
import { addAppealNode } from '@/features/appeals/graph'
import { setActivePackForTest } from '@/features/packs/registry'
import { at } from '@/test/applicationMoveWorld'
import { type BoardWorld, setupBoardWorld } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { permitRow } from '@/test/issuanceAppealWorld'
import { blockedOrSettled, heldBeforeCommit } from '@/test/lockWait'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
let handle: TestDb
let world: BoardWorld

beforeEach(async () => {
  handle = await makeTestDb()
  setActivePackForTest(null)
  world = await setupBoardWorld(handle.db, { zbaMeetings: ['2027-04-15'] })
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function adminDecisionOn(permit: string, on: string): Promise<string> {
  const decision = await recordAdministrativeDecision(
    handle.db,
    world.staff,
    {
      applicationNumber: (await permitRow(handle.db, permit))?.number ?? '',
      occurredOn: on as CivilDate,
      now: at(on),
    },
    signal,
  )
  if (!decision.ok) throw new AppError(ErrorIds.DB_INVARIANT, decision.error)
  return decision.value.nodeId
}

const boardAppeal = (db: typeof handle.db, parentId: string, on: string) =>
  addAppealNode(
    db,
    world.staff,
    { parentId, kind: 'board_appeal', occurredOn: on as CivilDate },
    signal,
    at(on),
  )

describe('a board appeal filed through the graph while the permit is being reinstated', () => {
  it('decides the permit audit entry after the reinstatement commits', async () => {
    const permit = await issuedNhBuildingPermit(handle.db, world)
    const first = await boardAppeal(
      handle.db,
      await adminDecisionOn(permit, '2027-03-20'),
      '2027-04-05',
    )
    expect(first.ok).toBe(true)
    const second = await adminDecisionOn(permit, '2027-04-10')
    const gate = heldBeforeCommit(handle.db)
    const resolving = resolveAppeal(
      gate.db,
      world.staff,
      { applicationId: permit, resolvedOn: '2027-04-20' as CivilDate, outcome: 'permit_upheld' },
      signal,
      at('2027-04-20'),
    )
    await gate.written
    const filing = boardAppeal(handle.db, second, '2027-04-25')
    const waited = await blockedOrSettled(handle.db, filing)
    gate.commit()
    expect(await resolving).toEqual({ ok: true, value: undefined })
    expect((await filing).ok).toBe(true)
    expect(waited).toBe('blocked')
    const entries = await handle.db
      .select({ after: auditLog.after })
      .from(auditLog)
      .where(and(eq(auditLog.entityId, permit), eq(auditLog.action, 'appeal.record')))
    expect(entries.map((e) => (e.after as { filedOn: string }).filedOn).sort()).toEqual([
      '2027-04-05',
      '2027-04-25',
    ])
  })
})
