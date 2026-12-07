import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { appealNodes, caseTransitions } from '@/db/schema'
import { setActivePackForTest } from '@/features/packs/registry'
import type { LifecycleTransition, StatePack } from '@/features/packs/schema'
import {
  type AppealCaseWorld,
  appealsOf,
  linksTo,
  setupAppealCaseWorld,
  unwrap,
} from '@/test/appealCaseSteps'
import { applicationMover, at, SYSTEM_ACTOR } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_APPEAL_CASES } from '@/test/packs/xx/appealLifecycles'
import { postAction } from '@/test/panelForm'

const { addAppealNodeAction } = await import('@/app/(staff)/staff/boards/hearings/decisionActions')

function issueDecides(t: LifecycleTransition): LifecycleTransition {
  if (t.key !== 'issue') return t
  return {
    ...t,
    effects: [...(t.effects ?? []), { type: 'add_decision_node', kind: 'administrative_decision' }],
  }
}

const ISSUE_DECIDES: StatePack = {
  ...XX_APPEAL_CASES,
  manifest: {
    ...XX_APPEAL_CASES.manifest,
    lifecycles: (XX_APPEAL_CASES.manifest.lifecycles ?? []).map((l) => ({
      ...l,
      transitions: l.transitions.map(issueDecides),
    })),
  },
}

let handle: TestDb
let w: AppealCaseWorld

beforeEach(async () => {
  handle = await makeTestDb()
  w = await setupAppealCaseWorld(handle.db, ISSUE_DECIDES)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function issuedPermit(): Promise<{ permit: string; moveId: string; nodeId: string }> {
  const mover = applicationMover(handle.db, w.world, '2027-04-10')
  const permit = await mover.made('decided')
  unwrap(await mover.move(permit, w.world.staff, { purpose: 'issue' }, '2027-04-12'))
  const [row] = await handle.db
    .select({ moveId: caseTransitions.id, nodeId: appealNodes.id })
    .from(caseTransitions)
    .innerJoin(appealNodes, eq(appealNodes.caseTransitionId, caseTransitions.id))
    .where(and(eq(caseTransitions.caseId, permit), eq(caseTransitions.transitionKey, 'issue')))
  if (row === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'the issue wrote no node')
  return { permit, ...row }
}

describe('a board appeal of an administrative decision made by issuing', () => {
  it('opens the appeal on the issuance route the selector chose, against the issuing move', async () => {
    const { permit, moveId, nodeId } = await issuedPermit()
    const posted = await postAction(
      handle.db,
      w.world.staff,
      addAppealNodeAction,
      {
        parentId: nodeId,
        kind: 'board_appeal',
        outcome: '',
        occurredOn: '2027-04-20',
        linked: 'no',
      },
      at('2027-04-20'),
    )
    expect(posted).toMatchObject({ ok: true })
    const [appeal] = await appealsOf(handle.db, permit)
    expect(appeal).toMatchObject({ routeKey: 'xx.issuance_appeal' })
    expect(await linksTo(handle.db, permit)).toEqual([
      expect.objectContaining({ fromId: appeal?.id, targetTransitionId: moveId }),
    ])
  })

  it.each([
    ['revoked', { purpose: 'revoke', closureReason: 'revoked_on_review' }],
    ['expired', { purpose: 'expire' }],
  ] as const)('refuses a board appeal of the issuing decision once the permit is %s', async (_ended, ending) => {
    const { permit, nodeId } = await issuedPermit()
    const mover = applicationMover(handle.db, w.world, '2027-04-15')
    const actor = ending.purpose === 'expire' ? SYSTEM_ACTOR : w.world.staff
    unwrap(await mover.move(permit, actor, ending, '2027-04-15'))
    const posted = await postAction(
      handle.db,
      w.world.staff,
      addAppealNodeAction,
      {
        parentId: nodeId,
        kind: 'board_appeal',
        outcome: '',
        occurredOn: '2027-04-20',
        linked: 'no',
      },
      at('2027-04-20'),
    )
    expect(posted).toMatchObject({ ok: false, error: 'The permit is not issued.' })
    expect(await appealsOf(handle.db, permit)).toEqual([])
  })
})
