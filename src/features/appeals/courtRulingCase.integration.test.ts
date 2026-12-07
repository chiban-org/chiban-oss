import { sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { recordCourtRuling } from '@/features/appeals/courtRuling'
import { lockClosuresExclusive } from '@/features/officeClosures/closureLock'
import { setActivePackForTest } from '@/features/packs/registry'
import {
  type AppealCaseWorld,
  appealCaseSteps,
  appealRow,
  linksFrom,
  nodeRow,
  setupAppealCaseWorld,
  unwrap,
} from '@/test/appealCaseSteps'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { blockedOrSettled, holdOpen } from '@/test/lockWait'
import { postAction, postMoveForm } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

const { recordCourtRulingAction } = await import(
  '@/app/(staff)/staff/applications/[applicationId]/courtRulingActions'
)

const signal = new AbortController().signal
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

async function petition() {
  const opened = unwrap(await steps.open('xx.zba_court', '2027-05-01'))
  return { appealId: opened.appealId, nodeId: opened.nodeId ?? '' }
}

async function caseRowIsFree(applicationId: string): Promise<boolean> {
  try {
    await handle.db.transaction((tx) =>
      tx.execute(sql`select id from applications where id = ${applicationId} for update nowait`),
    )
    return true
  } catch {
    return false
  }
}

describe("a court petition case's ruling", () => {
  it('refuses the ruling posted to the generic case form, naming the court rulings section', async () => {
    const { appealId } = await petition()
    expect(
      await postMoveForm(handle.db, w.world.staff, {
        ref: { kind: 'appeal', id: appealId },
        transitionKey: 'rule',
        rowVersion: 2,
        values: { outcome: 'affirmed', ruled_on: '2027-06-01', court: 'Superior court' },
        now: at('2027-06-01'),
      }),
    ).toEqual({ ok: false, error: "Record the court's ruling in the Court rulings section." })
  })

  it('records the ruling as the case move through the court rulings action', async () => {
    const { appealId, nodeId } = await petition()
    expect(
      await postAction(
        handle.db,
        w.world.staff,
        recordCourtRulingAction,
        { petitionId: nodeId, ruledOn: '2027-06-01', outcome: 'affirmed', documentId: '' },
        at('2027-06-01'),
      ),
    ).toMatchObject({ ok: true })
    expect(await appealRow(handle.db, appealId)).toMatchObject({ state: 'ruled' })
    expect(await nodeRow(handle.db, nodeId)).toMatchObject({
      status: 'resolved',
      outcome: 'affirmed',
      ruledOn: '2027-06-01',
    })
    expect(await linksFrom(handle.db, appealId)).toEqual([
      expect.objectContaining({ endedOn: '2027-06-01' }),
    ])
  })

  it('waits for an office closure edit before it locks the challenged case', async () => {
    const { nodeId } = await petition()
    const closure = await holdOpen(handle.db, (tx) => lockClosuresExclusive(tx))
    const running = recordCourtRuling(
      handle.db,
      w.world.staff,
      { petitionId: nodeId, ruledOn: '2027-06-01' as CivilDate, outcome: 'affirmed' },
      signal,
      at('2027-06-01'),
    )
    const waited = await blockedOrSettled(handle.db, running)
    const free = await caseRowIsFree(w.app)
    await closure.commit()
    expect(await running).toMatchObject({ ok: true })
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
  })
})
