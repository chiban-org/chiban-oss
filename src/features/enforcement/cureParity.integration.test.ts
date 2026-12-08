import { ME_PACK } from '@packs/me'
import { asc, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { auditLog, cureNotices } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { loadCaseDetail } from '@/features/enforcement/caseDetail'
import { applyCureProcedure } from '@/features/enforcement/cureNotices'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { setActivePackForTest } from '@/features/packs/registry'
import { CURE_OWNER, type CureHelpers, cureHelpers } from '@/test/cureFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { at } from '@/test/enforcementCaseFixtures'
import { setupEnforcementWorld } from '@/test/enforcementFixtures'
import { makeTestStore } from '@/test/objectStore'
import { postAction } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

const { sendCureNoticeAction, recordCureReceiptAction } = await import(
  '@/app/(staff)/staff/enforcement/cureActions'
)
const { recordCivilActionAction } = await import('@/app/(staff)/staff/enforcement/holdActions')

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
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

async function shorelandCase(): Promise<{ caseId: string; findingIds: string[] }> {
  const found = await cure.foundCase()
  const applied = await applyCureProcedure(
    handle.db,
    officer,
    { caseId: found.caseId, ruleKey: 'me.enf.cure' },
    signal,
  )
  if (!applied.ok) throw new Error(applied.error)
  return found
}

function noticeForm(caseId: string, findingIds: string[], sentOn: string) {
  return {
    caseId,
    findingIds: findingIds[0] ?? '',
    ownerName: CURE_OWNER.name,
    ownerAddress: CURE_OWNER.mailingAddress,
    occupantName: '',
    occupantAddress: '',
    sentOn,
  }
}

async function noticeRows(caseId: string) {
  const rows = await handle.db
    .select()
    .from(cureNotices)
    .where(eq(cureNotices.caseId, caseId))
    .orderBy(asc(cureNotices.recipientRole))
  return rows.map((r) => ({
    role: r.recipientRole,
    name: r.recipientName,
    sentOn: r.sentOn,
    due: r.cureDue.due,
    startEvent: r.cureDue.startEvent,
    letter: r.documentId !== null,
    receipt: r.returnReceiptOn,
  }))
}

const CURE_ACTIONS = [
  'enforcement.cure_notice_sent',
  'enforcement.cure_receipt_recorded',
  'enforcement.civil_action_recorded',
]

async function auditOf(caseId: string) {
  const rows = await handle.db
    .select({ action: auditLog.action, after: auditLog.after })
    .from(auditLog)
    .where(eq(auditLog.entityId, caseId))
    .orderBy(asc(auditLog.at))
  return rows.filter((r) => CURE_ACTIONS.includes(r.action))
}

async function remediesOn(caseId: string, today: string) {
  const detail = await loadCaseDetail(handle.db, officer, caseId, d(today), signal)
  if (!detail.ok) throw new Error(detail.error)
  const plan = await cure.planOn(caseId, d(today))
  return {
    filed: (detail.value.remedies?.civilActions ?? []).map((c) => ({
      filedOn: c.filedOn,
      court: c.court,
      docket: c.docket,
    })),
    offered: plan.remedies.map((r) => r.kind),
    due: plan.due,
  }
}

function send(caseId: string, findingIds: string[], sentOn: string) {
  const form = noticeForm(caseId, findingIds, sentOn)
  return postAction(handle.db, officer, sendCureNoticeAction, form, at('2027-03-02'))
}

function fileCivil(caseId: string, filedOn: string, docket: string) {
  const form = { caseId, filedOn, court: 'Fernhollow District Court', docket }
  return postAction(handle.db, officer, recordCivilActionAction, form, at(filedOn))
}

async function noticedCase(): Promise<string> {
  const { caseId, findingIds } = await shorelandCase()
  const sent = await send(caseId, findingIds, '2027-03-01')
  if (!sent.ok) throw new Error(sent.error)
  return caseId
}

const LAPSE_COPY =
  'The cure period has not run out on that date, or every noticed violation was corrected.'
const NOT_OPEN_COPY = 'That finding was already withdrawn or marked corrected.'
const LATE_COPY = 'Enter the date mailed between January 1, 1900 and March 2, 2027.'

describe('the cure notice, through its form', () => {
  it('writes one row per recipient with the due copied from its cure clock', async () => {
    const { caseId, findingIds } = await shorelandCase()
    expect(await send(caseId, findingIds, '2027-03-01')).toEqual({
      ok: true,
      message: 'Cure notice recorded.',
    })
    expect(await noticeRows(caseId)).toEqual([
      {
        role: 'owner',
        name: 'Larkspur Family Trust',
        sentOn: '2027-03-01',
        due: '2027-03-11',
        startEvent: 'cure_notice_sent',
        letter: true,
        receipt: null,
      },
    ])
    expect(await auditOf(caseId)).toEqual([
      {
        action: 'enforcement.cure_notice_sent',
        after: {
          ruleKey: 'me.enf.cure',
          findingIds,
          recipients: ['owner'],
          sentOn: '2027-03-01',
          due: '2027-03-11',
        },
      },
    ])
    const cureClocks = await clocksForCase(handle.db, { kind: 'enforcement_case', id: caseId })
    expect(cureClocks.map((c) => [c.ruleKey, c.currentDue])).toEqual([
      ['me.enf.cure_period', '2027-03-11'],
    ])
    expect((await remediesOn(caseId, '2027-03-02')).due).toEqual({
      key: 'cure',
      label: 'Cure period ends',
      date: '2027-03-11',
      daysLeft: 9,
    })
  })

  it('refuses without a procedure, with a future date and with a finding not on the case', async () => {
    const found = await cure.foundCase()
    expect(await send(found.caseId, found.findingIds, '2027-03-01')).toEqual({
      ok: false,
      error: 'Choose the cure procedure for this case before sending a cure notice.',
    })
    const { caseId, findingIds } = await shorelandCase()
    expect(await send(caseId, findingIds, '2027-03-03')).toEqual({
      ok: false,
      error: LATE_COPY,
      fieldErrors: { sentOn: LATE_COPY },
    })
    expect(await send(caseId, found.findingIds, '2027-03-01')).toEqual({
      ok: false,
      error: NOT_OPEN_COPY,
      fieldErrors: { findingIds: NOT_OPEN_COPY },
    })
    expect(await noticeRows(caseId)).toEqual([])
  })

  it('records the return receipt on the notice', async () => {
    const caseId = await noticedCase()
    const [row] = await handle.db
      .select({ id: cureNotices.id })
      .from(cureNotices)
      .where(eq(cureNotices.caseId, caseId))
    const form = { cureNoticeId: row?.id ?? '', receivedOn: '2027-03-04' }
    expect(
      await postAction(handle.db, officer, recordCureReceiptAction, form, at('2027-03-05')),
    ).toEqual({ ok: true, message: 'Return receipt recorded.' })
    expect((await noticeRows(caseId)).map((r) => r.receipt)).toEqual(['2027-03-04'])
    expect(await auditOf(row?.id ?? '')).toEqual([
      {
        action: 'enforcement.cure_receipt_recorded',
        after: { returnReceiptOn: '2027-03-04' },
      },
    ])
  })
})

describe('the civil action, through its form', () => {
  it('is refused while the cure period runs', async () => {
    const caseId = await noticedCase()
    expect(await fileCivil(caseId, '2027-03-11', '')).toEqual({
      ok: false,
      error: LAPSE_COPY,
      fieldErrors: { filedOn: LAPSE_COPY },
    })
    expect(await remediesOn(caseId, '2027-03-11')).toEqual({
      filed: [],
      offered: [],
      due: { key: 'cure', label: 'Cure period ends', date: '2027-03-11', daysLeft: 0 },
    })
  })

  it('is recorded after the cure period, shown on the case and no longer offered', async () => {
    const caseId = await noticedCase()
    expect(await remediesOn(caseId, '2027-04-01')).toEqual({
      filed: [],
      offered: ['place_hold', 'file_civil_action'],
      due: null,
    })
    expect(await fileCivil(caseId, '2027-04-01', 'CV-27-014')).toEqual({
      ok: true,
      message: 'Civil action recorded.',
    })
    expect(await remediesOn(caseId, '2027-04-02')).toEqual({
      filed: [{ filedOn: '2027-04-01', court: 'Fernhollow District Court', docket: 'CV-27-014' }],
      offered: ['place_hold'],
      due: null,
    })
    expect((await auditOf(caseId)).at(-1)).toEqual({
      action: 'enforcement.civil_action_recorded',
      after: {
        civilActionId: expect.any(String),
        filedOn: '2027-04-01',
        court: 'Fernhollow District Court',
      },
    })
  })

  it('keeps a filing with no docket number', async () => {
    const caseId = await noticedCase()
    expect((await fileCivil(caseId, '2027-04-01', '')).ok).toBe(true)
    expect((await remediesOn(caseId, '2027-04-02')).filed).toEqual([
      { filedOn: '2027-04-01', court: 'Fernhollow District Court', docket: null },
    ])
  })
})
