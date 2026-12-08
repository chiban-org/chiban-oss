import '@/test/panelForm'
import { and, asc, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Db } from '@/db/client'
import { caseCertificates } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeApplication } from '@/test/applicationFixtures'
import { boardIdOf, setupBoardWorld } from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  type LifecycleWorld,
  runClocksDaily,
  submitAsApplicant,
  transitionRows,
} from '@/test/lifecycleFixtures'
import { bindSlot, clockDue, clockRows, move, staff, vote } from '@/test/packSuite/fitCheckMoves'
import { lifecyclePinText } from '@/test/packSuite/lifecycles'
import { expectPin } from '@/test/packSuite/pins'
import {
  XX_MA_CLASSIFICATION_KEY,
  XX_MA_GRANTING_AUTHORITY,
  XX_MA_PACK,
  XX_MA_TYPE,
  XX_MA_TYPE_KEY,
} from '@/test/packs/xx/fitCheck/massachusetts'

let handle: TestDb
let db: Db
let world: LifecycleWorld
let ref: CaseRef

const clerk = staff

beforeEach(async () => {
  handle = await makeTestDb()
  db = handle.db
  setActivePackForTest(XX_MA_PACK)
  const board = await setupBoardWorld(db, {
    pack: XX_MA_PACK,
    classificationKey: XX_MA_CLASSIFICATION_KEY,
  })
  await saveAndPublish(db, board.admin, 'application_type', XX_MA_TYPE_KEY, XX_MA_TYPE)
  world = {
    ...board,
    landBoardId: await boardIdOf(db, 'land_board'),
    reviewPanelId: await boardIdOf(db, 'review_panel'),
  }
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function openWithSlot(boardKind: string, receivedOn: string): Promise<void> {
  expect(
    await bindSlot(db, world, { [XX_MA_GRANTING_AUTHORITY]: boardKind }, '2026-12-01'),
  ).toEqual({ error: null })
  const now = new Date(`${receivedOn}T12:00:00Z`)
  const { applicationId } = await makeApplication(db, world, {}, now, XX_MA_TYPE_KEY)
  expect(await submitAsApplicant(db, world, applicationId, now)).toMatchObject({ ok: true })
  ref = { kind: 'application', id: applicationId }
  expect(await move(db, world, ref, 'take_up', staff(), receivedOn)).toEqual({ error: null })
}

async function reachDeemedGrant(): Promise<void> {
  await openWithSlot('land_board', '2027-01-04')
  await move(db, world, ref, 'close_hearing', staff(), '2027-01-20')
  await move(db, world, ref, 'vote', vote('grant'), '2027-04-15')
  await runClocksDaily(db, '2027-04-21')
}

async function certificatesOf(target: CaseRef) {
  const rows = await db
    .select()
    .from(caseCertificates)
    .where(and(eq(caseCertificates.caseKind, target.kind), eq(caseCertificates.caseId, target.id)))
    .orderBy(asc(caseCertificates.number))
  return rows.map((c) => [c.certificateKind, c.issuedOn])
}

async function pin(label: string): Promise<void> {
  await expectPin('xx', 'fitCheck', await lifecyclePinText(db, ref, { holds: true }), label)
}

describe('a Massachusetts deemed grant with clerk notice and certificate', () => {
  it('grants by law when the vote is not filed in time, then certifies on notice', async () => {
    await openWithSlot('land_board', '2027-01-04')
    await move(db, world, ref, 'close_hearing', staff(), '2027-01-20')
    expect(await move(db, world, ref, 'vote', vote('grant'), '2027-04-15')).toEqual({ error: null })
    expect((await clockRows(db, ref))[0]).toEqual([
      'xx.sp.decision',
      '2027-01-20',
      '2027-04-20',
      null,
      '2027-04-20',
      'running',
      null,
    ])
    await runClocksDaily(db, '2027-04-21')
    expect((await transitionRows(db, ref)).at(-1)).toEqual([
      'deemed_grant',
      'granted_unfiled',
      'deemed_granted',
      'grant',
      'staff_action',
      '2027-04-20',
    ])
    expect((await move(db, world, ref, 'file_grant', clerk(), '2027-04-22')).error).toBe(
      'not_offered',
    )
    expect(await move(db, world, ref, 'notify_clerk', staff(), '2027-04-26')).toEqual({
      error: null,
    })
    expect(await move(db, world, ref, 'certify', clerk(), '2027-04-28')).toEqual({ error: null })
    expect(await certificatesOf(ref)).toEqual([['xx.deemed_grant_certificate', '2027-04-28']])
    expect((await clockRows(db, ref)).map((r) => [r[0], r[2], r[5]])).toEqual([
      ['xx.sp.decision', '2027-04-20', 'lapsed'],
      ['xx.sp.clerk_notice', '2027-05-04', 'met'],
      ['xx.sp.court_window', '2027-05-18', 'running'],
    ])
    await pin('ma deemed grant')
  })

  it('meets the clock when the vote is filed in time', async () => {
    await openWithSlot('land_board', '2027-01-04')
    await move(db, world, ref, 'close_hearing', staff(), '2027-01-20')
    const slotVote = vote('grant', { decider: { slot: XX_MA_GRANTING_AUTHORITY } })
    expect(await move(db, world, ref, 'vote', slotVote, '2027-04-15')).toEqual({ error: null })
    expect(await move(db, world, ref, 'file_grant', clerk(), '2027-04-19')).toEqual({ error: null })
    expect((await clockRows(db, ref))[0]?.[5]).toBe('met')
    expect(await loadCaseRow(db, ref)).toMatchObject({ state: 'granted' })
    await pin('ma filed in time')
  })

  it('leaves a deemed grant uncertified when the notice is missed', async () => {
    await reachDeemedGrant()
    await runClocksDaily(db, '2027-05-05')
    expect(await clockDue(db, ref, 'xx.sp.clerk_notice')).toBe('2027-05-04')
    expect(await loadCaseRow(db, ref)).toMatchObject({ state: 'deemed_granted' })
    expect((await move(db, world, ref, 'certify', clerk(), '2027-05-06')).error).toBe(
      'condition_unmet',
    )
    expect(await certificatesOf(ref)).toEqual([])
    await pin('ma notice missed')
  })
})
