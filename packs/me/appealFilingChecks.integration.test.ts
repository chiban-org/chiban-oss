import '@/test/panelForm'
import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { addAppealNodeAction } from '@/app/(staff)/staff/boards/hearings/decisionActions'
import { appealNodes } from '@/db/schema'
import { resolveAppeal } from '@/features/appeals/appeals'
import { setActivePackForTest } from '@/features/packs/registry'
import type { AppLifecycleWorld } from '@/test/appLifecycleWorld'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { postAction } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'
import {
  boardAppealOfAdministrativeDecisionOn,
  fileBoardAppealOfAdministrativeDecision,
  setupMaineAppealWorld,
} from './appeals.fixtures'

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

async function postNode(entries: Record<string, string>, on: string) {
  return await postAction(handle.db, world.staff, addAppealNodeAction, entries, at(on))
}

async function deniedAndUpheld(): Promise<string> {
  const opened = await boardAppealOfAdministrativeDecisionOn(handle.db, world, { permit })
  const decision = {
    parentId: opened.nodeId ?? '',
    kind: 'appeals_decision',
    outcome: 'denied',
    linked: 'no',
    occurredOn: '2027-05-01',
  }
  expect(await postNode(decision, '2027-05-01')).toMatchObject({ ok: true })
  const upheld = await resolveAppeal(
    handle.db,
    world.staff,
    { applicationId: permit, resolvedOn: '2027-05-20' as CivilDate, outcome: 'permit_upheld' },
    signal,
    at('2027-05-20'),
  )
  expect(upheld).toEqual({ ok: true, value: undefined })
  const [node] = await handle.db
    .select({ id: appealNodes.id })
    .from(appealNodes)
    .where(and(eq(appealNodes.applicationId, permit), eq(appealNodes.kind, 'appeals_decision')))
  return node?.id ?? ''
}

describe('the permit filing-date check on Maine appeal routes', () => {
  it("admits a court petition on the board's decision filed before the permit was upheld", async () => {
    const decisionId = await deniedAndUpheld()
    const petition = {
      parentId: decisionId,
      kind: 'court_petition',
      outcome: '',
      linked: 'no',
      occurredOn: '2027-05-05',
    }
    const filed = await postNode(petition, '2027-05-25')
    expect(filed, JSON.stringify(filed)).toMatchObject({ ok: true })
  })

  it('still refuses a board appeal against the permit filed before it was upheld', async () => {
    await deniedAndUpheld()
    const filed = await fileBoardAppealOfAdministrativeDecision(handle.db, world, {
      permit,
      filedOn: '2027-05-15',
    })
    expect(filed).toEqual({ ok: false, error: 'before_reinstatement' })
  })
})
