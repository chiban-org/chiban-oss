import '@/test/panelForm'
import { and, asc, eq, isNull } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { recordAppealAction } from '@/app/(staff)/staff/applications/[applicationId]/buildingActions'
import type { Db } from '@/db/client'
import { appeals, caseHolds } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadCasePanel } from '@/features/lifecycle/panel/casePanelView'
import { setActivePackForTest } from '@/features/packs/registry'
import { errorCopy } from '@/server/actionRunner'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { fileApplication } from '@/test/applicationParity'
import { boardIdOf } from '@/test/boardFixtures'
import { addBoard } from '@/test/boardReviewFixtures'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { at16, type LifecycleWorld } from '@/test/lifecycleFixtures'
import {
  bindSlot,
  clockDue,
  type MoveOutcome,
  move,
  staff,
  vote,
} from '@/test/packSuite/fitCheckMoves'
import { lifecyclePinText } from '@/test/packSuite/lifecycles'
import { expectPin } from '@/test/packSuite/pins'
import {
  XX_VT_APPEAL_BODY,
  XX_VT_APPEAL_WINDOW,
  XX_VT_PACK,
  XX_VT_PERMIT_KEY,
  XX_VT_PERMIT_START,
  XX_VT_TYPE_KEY,
} from '@/test/packs/xx/fitCheck/vermont'
import { postAction } from '@/test/panelForm'

let handle: TestDb
let db: Db
let world: LifecycleWorld & AppLifecycleWorld
let permit: CaseRef

const LATE_APPEAL_ERROR = errorCopy('filed_late')
const drb = { slot: XX_VT_APPEAL_BODY }
const withoutTheSlot = { value: '' }
const signal = new AbortController().signal

beforeEach(async () => {
  handle = await makeTestDb()
  db = handle.db
  const app = await setupAppLifecycleWorld(db, XX_VT_PACK)
  await saveAndPublish(
    db,
    app.admin,
    'application_type',
    XX_VT_TYPE_KEY,
    appTypeBody({
      key: XX_VT_TYPE_KEY,
      label: 'Zoning permit',
      prefix: XX_VT_TYPE_KEY,
      classification: XX_VT_PERMIT_KEY,
      bindings: [XX_VT_APPEAL_WINDOW, XX_VT_PERMIT_START],
      workflow: { substeps: [], closesOn: 'staff_closes', reviewRequired: false },
    }),
  )
  await addBoard(db, { kind: 'drb', name: 'Development Review Board', shortName: 'DRB' })
  await addBoard(db, { kind: 'zoning_board', name: 'Zoning Board', shortName: 'ZB' })
  world = { ...app, landBoardId: await boardIdOf(db, 'land_board') }
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function issuePermit(issuedOn: string): Promise<void> {
  const { applicationId } = await makeApplication(db, world, {}, at16('2027-01-15'), XX_VT_TYPE_KEY)
  await fileApplication(db, world, applicationId, '2027-01-15')
  permit = { kind: 'application', id: applicationId }
  expect(await move(db, world, permit, 'issue', staff(), issuedOn)).toEqual({ error: null })
}

async function fileAppealResult(
  on: CaseRef,
  appellantName: string,
  filedOn: string,
): Promise<MoveOutcome> {
  const entries = { applicationId: on.id, filedOn, appellantName }
  const posted = await postAction(db, world.staff, recordAppealAction, entries, at16(filedOn))
  return { error: posted.ok ? null : posted.error }
}

async function fileAppeal(on: CaseRef, appellantName: string, filedOn: string): Promise<CaseRef> {
  expect(await fileAppealResult(on, appellantName, filedOn)).toEqual({ error: null })
  const [row] = await db
    .select({ id: appeals.id })
    .from(appeals)
    .where(and(eq(appeals.applicationId, on.id), eq(appeals.appellantName, appellantName)))
  return { kind: 'appeal', id: row?.id ?? '' }
}

async function decidersOn(appeal: CaseRef, transitionKey: string, on: string): Promise<string[]> {
  const panel = await loadCasePanel(db, appeal, world.staff, signal, at16(on))
  const offered = panel?.moves.find((m) => m.transitionKey === transitionKey)
  return (offered?.deciders ?? []).map((d) => d.name)
}

async function activeHolds(on: CaseRef): Promise<string[][]> {
  const rows = await db
    .select()
    .from(caseHolds)
    .where(
      and(
        eq(caseHolds.caseKind, on.kind),
        eq(caseHolds.caseId, on.id),
        isNull(caseHolds.releasedOn),
      ),
    )
    .orderBy(asc(caseHolds.placedOn))
  return rows.map((h) => [h.holdKind, h.sourceKind, h.sourceId])
}

describe('a Vermont DRB bound through a slot with two appeals holding one permit', () => {
  it('holds the permit while either appeal is open and extends by the union of spans', async () => {
    expect(await bindSlot(db, world, { [XX_VT_APPEAL_BODY]: 'drb' }, '2026-12-01')).toEqual({
      error: null,
    })
    await issuePermit('2027-02-01')
    expect(await clockDue(db, permit, XX_VT_APPEAL_WINDOW)).toBe('2027-02-16')
    expect(await clockDue(db, permit, XX_VT_PERMIT_START)).toBe('2028-02-01')
    const a = await fileAppeal(permit, 'Neighbour A', '2027-02-05')
    const b = await fileAppeal(permit, 'Neighbour B', '2027-02-10')
    expect((await fileAppealResult(permit, 'Neighbour C', '2027-02-17')).error).toBe(
      LATE_APPEAL_ERROR,
    )
    expect(await activeHolds(permit)).toEqual([
      ['xx.appeal_stay', 'appeal', a.id],
      ['xx.appeal_stay', 'appeal', b.id],
    ])
    expect(await decidersOn(a, 'decide', '2027-04-05')).toEqual([
      'Appeal body: Development Review Board',
    ])
    expect(
      (
        await move(
          db,
          world,
          a,
          'decide',
          vote('affirm', { decider: withoutTheSlot }),
          '2027-04-05',
        )
      ).error,
    ).toBe('forbidden')
    expect(
      await move(db, world, a, 'decide', vote('affirm', { decider: drb }), '2027-04-05'),
    ).toEqual({ error: null })
    expect(await activeHolds(permit)).toEqual([['xx.appeal_stay', 'appeal', b.id]])
    expect(
      await move(db, world, b, 'dismiss', vote('dismiss', { decider: drb }), '2027-05-10'),
    ).toEqual({ error: null })
    expect(await activeHolds(permit)).toEqual([])
    expect(await clockDue(db, permit, XX_VT_PERMIT_START)).toBe('2028-05-05')
    const text = [
      '# Permit',
      await lifecyclePinText(db, permit, { holds: true }),
      '# Appeal A',
      await lifecyclePinText(db, a),
      '# Appeal B',
      await lifecyclePinText(db, b),
    ].join('\n')
    await expectPin('xx', 'fitCheck', text, 'vt two appeals')
  })
})
