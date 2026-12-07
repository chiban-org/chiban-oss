import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { caseTransitions } from '@/db/schema'
import { finality } from '@/features/appeals/finality'
import { openAppeal } from '@/features/appeals/openAppeal'
import { setActivePackForTest } from '@/features/packs/registry'
import {
  type AppealCaseWorld,
  appealCaseSteps,
  childNodes,
  setupAppealCaseWorld,
  unwrap,
} from '@/test/appealCaseSteps'
import { applicationMover, at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { postAction } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

const { addAppealNodeAction } = await import('@/app/(staff)/staff/boards/hearings/decisionActions')

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb
let w: AppealCaseWorld
let steps: ReturnType<typeof appealCaseSteps>

beforeEach(async () => {
  handle = await makeTestDb()
  w = await setupAppealCaseWorld(handle.db)
  steps = appealCaseSteps(handle.db, w)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function nodeAction(input: {
  parentId: string
  kind: string
  outcome: string
  occurredOn: string
}) {
  const posted = await postAction(
    handle.db,
    w.world.staff,
    addAppealNodeAction,
    { ...input, linked: 'no' },
    at(input.occurredOn),
  )
  expect(posted).toMatchObject({ ok: true })
}

async function outcomeNodeOf(nodeId: string): Promise<string> {
  const [outcome] = await childNodes(handle.db, nodeId)
  return outcome?.id ?? ''
}

const finalityOf = (applicationId: string, on: string) =>
  finality(handle.db, applicationId, d(on), signal)

describe('finality read from appeal cases', () => {
  it('is not final while an appeal case against the application is open', async () => {
    await steps.open('xx.zba_rehearing', '2027-04-20')
    expect(await finalityOf(w.app, '2027-06-30')).toMatchObject({
      final: false,
      open: [expect.objectContaining({ kind: 'rehearing_motion' })],
    })
  })

  it('is final once the appeal case is ruled and its windows have run', async () => {
    const { nodeId } = unwrap(await steps.open('xx.zba_rehearing', '2027-04-20'))
    await nodeAction({
      parentId: nodeId ?? '',
      kind: 'rehearing_outcome',
      outcome: 'granted',
      occurredOn: '2027-05-05',
    })
    await nodeAction({
      parentId: await outcomeNodeOf(nodeId ?? ''),
      kind: 'appeals_decision',
      outcome: 'approved',
      occurredOn: '2027-05-20',
    })
    expect(await finalityOf(w.app, '2027-08-01')).toMatchObject({
      final: true,
      finalOn: '2027-05-20',
    })
  })

  it('is not final while a granted rehearing waits for the new decision', async () => {
    const { nodeId } = unwrap(await steps.open('xx.zba_rehearing', '2027-04-20'))
    await nodeAction({
      parentId: nodeId ?? '',
      kind: 'rehearing_outcome',
      outcome: 'granted',
      occurredOn: '2027-05-05',
    })
    expect(await finalityOf(w.app, '2027-08-01')).toMatchObject({ final: false, finalOn: null })
  })

  it('counts an appeal heard as another application against the one it challenges', async () => {
    await steps.open('xx.zba_rehearing', '2027-04-20', { heardAsApplicationId: w.appealApp })
    expect(await finalityOf(w.app, '2027-08-01')).toMatchObject({ final: false })
  })

  it('counts an open appeal that writes no node', async () => {
    const mover = applicationMover(handle.db, w.world, '2027-04-10')
    const permit = await mover.made('decided')
    unwrap(await mover.move(permit, w.world.staff, { purpose: 'issue' }, '2027-04-12'))
    const [move] = await handle.db
      .select({ id: caseTransitions.id })
      .from(caseTransitions)
      .where(and(eq(caseTransitions.caseId, permit), eq(caseTransitions.transitionKey, 'issue')))
    const { appealId } = unwrap(
      await handle.db.transaction((tx) =>
        openAppeal(
          tx,
          w.world.staff,
          {
            routeKey: 'xx.issuance_appeal',
            parent: { moveId: move?.id ?? '' },
            filedOn: d('2027-04-20'),
            appellantName: 'Abutter',
          },
          signal,
          at('2027-04-20'),
        ),
      ),
    )
    expect(await finalityOf(permit, '2027-08-01')).toMatchObject({
      final: false,
      open: [expect.objectContaining({ appealId })],
    })
  })
})
