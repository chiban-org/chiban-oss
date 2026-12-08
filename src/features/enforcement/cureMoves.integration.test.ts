import { ME_PACK } from '@packs/me'
import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { caseEvents, cureNotices } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { moveEnforcementCase } from '@/features/enforcement/cases'
import { civilActionsOf, recordCivilAction } from '@/features/enforcement/civilActions'
import { applyCureProcedure } from '@/features/enforcement/cureNotices'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { ENFORCEMENT_CASE_OWNERS } from '@/features/lifecycle/kinds/enforcementCase'
import type { MovePurpose } from '@/features/lifecycle/purposes'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { setActivePackForTest } from '@/features/packs/registry'
import { closureLockFirst } from '@/test/caseLockRace'
import { CURE_OWNER, type CureHelpers, cureHelpers } from '@/test/cureFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { at, caseRowOf, lastMoveOf } from '@/test/enforcementCaseFixtures'
import { setupEnforcementWorld } from '@/test/enforcementFixtures'
import { makeTestStore } from '@/test/objectStore'
import { postAction, postMoveForm } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

const { sendCureNoticeAction } = await import('@/app/(staff)/staff/enforcement/cureActions')
const { recordCivilActionAction } = await import('@/app/(staff)/staff/enforcement/holdActions')

const signal = new AbortController().signal
const COURT = 'Fernhollow District Court'
const NOT_OFFERED = 'That step is not available from the current status.'
const OUT_OF_RANGE =
  'The date must be on or after the last step recorded on this case, and not in the future.'
let handle: TestDb
let officer: Actor
let cure: CureHelpers

beforeEach(async () => {
  setActivePackForTest(ME_PACK)
  handle = await makeTestDb()
  const world = await setupEnforcementWorld(handle.db)
  officer = world.staff
  cure = cureHelpers(handle.db, world, (await makeTestStore()).store)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function meCase(): Promise<{ ref: CaseRef; findingId: string }> {
  const { caseId, findingIds } = await cure.foundCase()
  const applied = await applyCureProcedure(
    handle.db,
    officer,
    { caseId, ruleKey: 'me.enf.cure' },
    signal,
  )
  if (!applied.ok) throw new Error(applied.error)
  return { ref: { kind: 'enforcement_case', id: caseId }, findingId: findingIds[0] ?? '' }
}

function sendOn(ref: CaseRef, findingId: string, sentOn: string) {
  const form = {
    caseId: ref.id,
    findingIds: findingId,
    ownerName: CURE_OWNER.name,
    ownerAddress: CURE_OWNER.mailingAddress,
    occupantName: '',
    occupantAddress: '',
    sentOn,
  }
  return postAction(handle.db, officer, sendCureNoticeAction, form, at('2027-03-02'))
}

async function noticedCase(): Promise<CaseRef> {
  const { ref, findingId } = await meCase()
  const sent = await sendOn(ref, findingId, '2027-03-01')
  if (!sent.ok) throw new Error(sent.error)
  return ref
}

async function eventKeysOf(ref: CaseRef): Promise<string[]> {
  const rows = await handle.db
    .select({ key: caseEvents.eventKey })
    .from(caseEvents)
    .where(and(eq(caseEvents.caseKind, ref.kind), eq(caseEvents.caseId, ref.id)))
  return rows.map((r) => r.key)
}

async function cureNoticeRows(ref: CaseRef) {
  return await handle.db.select().from(cureNotices).where(eq(cureNotices.caseId, ref.id))
}

function ownedCopy(purpose: MovePurpose): string {
  const copy = ENFORCEMENT_CASE_OWNERS.get(purpose)
  if (copy === undefined) throw new Error('no owner copy')
  return copy
}

async function genericPost(ref: CaseRef, transitionKey: string, actedOn: string) {
  return await postMoveForm(handle.db, officer, {
    ref,
    transitionKey,
    rowVersion: (await caseRowOf(handle.db, ref)).rowVersion,
    values: { acted_on: actedOn, sent_on: actedOn },
    now: at(actedOn),
  })
}

describe('the cure notice as a case move', () => {
  it('records the cure notice through its action as a move that emits cure_notice_sent', async () => {
    const ref = await noticedCase()
    const [row] = await cureNoticeRows(ref)
    expect(await lastMoveOf(handle.db, ref)).toMatchObject({
      transitionKey: 'send_cure_notice',
      toState: null,
      effectiveOn: '2027-03-01',
      payload: { sent_on: '2027-03-01', document_id: row?.documentId },
    })
    expect(await eventKeysOf(ref)).toContain('cure_notice_sent')
    expect((await clocksForCase(handle.db, ref)).map((c) => c.instanceKey)).toEqual([row?.id])
    expect(row).toMatchObject({ caseTransitionId: (await lastMoveOf(handle.db, ref)).id })
    expect(await caseRowOf(handle.db, ref)).toMatchObject({ state: 'violation_found' })
  })

  it('refuses a cure notice dated before the last move on the case', async () => {
    const { ref, findingId } = await meCase()
    expect(await sendOn(ref, findingId, '2027-02-20')).toEqual({
      ok: false,
      error: OUT_OF_RANGE,
      fieldErrors: { sentOn: OUT_OF_RANGE },
    })
    expect(await cureNoticeRows(ref)).toEqual([])
  })

  it('refuses a cure notice where the case offers none', async () => {
    const { ref, findingId } = await meCase()
    const resolved = await moveEnforcementCase(
      handle.db,
      officer,
      { caseId: ref.id, purpose: 'resolve', expectedRowVersion: 3 },
      signal,
      at('2027-02-27'),
    )
    if (!resolved.ok) throw new Error(resolved.error)
    expect(await sendOn(ref, findingId, '2027-03-01')).toEqual({ ok: false, error: NOT_OFFERED })
    expect(await cureNoticeRows(ref)).toEqual([])
  })
})

describe('the civil action as a case move', () => {
  it('records a civil action filing as a move and reads it back', async () => {
    const ref = await noticedCase()
    const form = { caseId: ref.id, filedOn: '2027-04-01', court: COURT, docket: 'CV-27-014' }
    expect(
      await postAction(handle.db, officer, recordCivilActionAction, form, at('2027-04-01')),
    ).toMatchObject({ ok: true })
    expect(await lastMoveOf(handle.db, ref)).toMatchObject({
      transitionKey: 'file_civil_action',
      toState: null,
      effectiveOn: '2027-04-01',
      payload: { ruled_on: '2027-04-01', outcome: 'filed', court: COURT, docket: 'CV-27-014' },
    })
    expect(await civilActionsOf(handle.db, ref.id)).toEqual([
      expect.objectContaining({ filedOn: '2027-04-01', court: COURT, docket: 'CV-27-014' }),
    ])
  })

  it('keeps a court name that reads like a docket whole, with no docket', async () => {
    const ref = await noticedCase()
    const court = `${COURT}, docket pending`
    const form = { caseId: ref.id, filedOn: '2027-04-01', court, docket: '' }
    expect(
      await postAction(handle.db, officer, recordCivilActionAction, form, at('2027-04-01')),
    ).toMatchObject({ ok: true })
    expect(await civilActionsOf(handle.db, ref.id)).toEqual([
      expect.objectContaining({ court, docket: null }),
    ])
  })

  it('waits for an office closure edit before it records the civil action', async () => {
    const ref = await noticedCase()
    const input = {
      caseId: ref.id,
      filedOn: '2027-04-01' as CivilDate,
      court: COURT,
      docket: null,
    }
    const { waited, free, result } = await closureLockFirst(handle.db, ref, () =>
      recordCivilAction(handle.db, officer, input, signal, at('2027-04-01')),
    )
    expect(result).toMatchObject({ ok: true })
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
  })
})

describe('the generic move action', () => {
  it('refuses both moves', async () => {
    const ref = await noticedCase()
    expect(await genericPost(ref, 'send_cure_notice', '2027-03-02')).toMatchObject({
      ok: false,
      error: ownedCopy('send_cure_notice'),
    })
    expect(await genericPost(ref, 'file_civil_action', '2027-04-01')).toMatchObject({
      ok: false,
      error: ownedCopy('file_civil_action'),
    })
  })
})
