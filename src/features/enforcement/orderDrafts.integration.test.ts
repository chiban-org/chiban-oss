import { NH_ORDER_TEXTS } from '@packs/nh/starters/enforcementTemplates'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  auditLog,
  documents,
  documentVersions,
  enforcementCases,
  enforcementDesignations,
  enforcementOrders,
  files,
  violationNotices,
} from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { moveEnforcementCase, openEnforcementCase } from '@/features/enforcement/cases'
import {
  designateEnforcementOfficer,
  endEnforcementDesignation,
} from '@/features/enforcement/designations'
import { recordFinding } from '@/features/enforcement/findings'
import { recordNoticeReceipt, sendViolationNotice } from '@/features/enforcement/notices'
import {
  discardDraftOrder,
  draftOrder,
  issueOrder,
  reviseDraftOrder,
} from '@/features/enforcement/orders'
import type { ObjectStore } from '@/features/storage/objectStore'
import { makeTestDb, type TestDb } from '@/test/db'
import { sendFixtureNotice } from '@/test/enforcementNoticeFixture'
import { makeTestStore } from '@/test/objectStore'
import { seedParcelWorld, staffActor } from '@/test/parcels'
import { pdfText } from '@/test/pdfText'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const NOW = new Date('2027-03-02T15:00:00Z')
const d = (s: string) => s as CivilDate
let handle: TestDb
let store: ObjectStore
let staff: Actor
let admin: Actor

beforeEach(async () => {
  handle = await makeTestDb()
  await seedParcelWorld(handle.db)
  store = (await makeTestStore()).store
  staff = await staffActor(handle.db, 'staff')
  admin = await staffActor(handle.db, 'admin')
})
afterEach(async () => {
  await handle.drop()
})

async function caseWithFinding(kind: 'zoning_ordinance' | 'building_code' = 'zoning_ordinance') {
  const opened = await openEnforcementCase(
    handle.db,
    staff,
    { locationText: '14 Birch Lane' },
    signal,
    NOW,
  )
  if (!opened.ok) throw new Error(opened.error)
  const { caseId } = opened.value
  await moveEnforcementCase(
    handle.db,
    staff,
    { caseId, purpose: 'investigate', expectedRowVersion: 1 },
    signal,
  )
  const finding = await recordFinding(
    handle.db,
    staff,
    {
      caseId,
      provisionKind: kind,
      provisionRef: kind === 'building_code' ? 'IRC R105.1' : 'Zoning Ordinance Section 4.2',
      facts: 'A garage was built without a permit.',
      inspectionDate: d('2027-02-26'),
    },
    signal,
    NOW,
  )
  if (!finding.ok) throw new Error(JSON.stringify(finding.error))
  return { caseId, findingId: finding.value.findingId }
}

async function designate(actor: Actor = staff, adoptedOn = '2027-01-05') {
  const result = await designateEnforcementOfficer(
    handle.db,
    admin,
    {
      userId: actor.userId,
      title: 'Code Enforcement Officer',
      adoptingAuthority: 'Select Board',
      adoptedOn: d(adoptedOn),
    },
    signal,
  )
  if (!result.ok) throw new Error(result.error)
}

async function draft(
  caseId: string,
  findingIds: string[],
  overrides: Partial<Parameters<typeof draftOrder>[2]> = {},
) {
  await sendFixtureNotice(handle.db, store, staff, {
    caseId,
    findingId: findingIds[0] ?? '',
    sentOn: '2027-02-27',
  })
  return await draftOrder(
    handle.db,
    staff,
    {
      caseId,
      findingIds,
      correctiveAction: 'Remove the garage or apply for a permit.',
      correctiveDeadline: d('2027-04-15'),
      ceaseImmediately: false,
      ...overrides,
    },
    signal,
    NOW,
  )
}

async function documentText(documentId: string): Promise<string> {
  const [version] = await handle.db
    .select()
    .from(documentVersions)
    .where(eq(documentVersions.documentId, documentId))
  const [file] = await handle.db
    .select()
    .from(files)
    .where(eq(files.sha256, version?.fileSha256 ?? ''))
  const stream = await store.getStream(file?.storageKey ?? '', signal)
  if (!stream.ok) throw new Error('bytes')
  const text = await pdfText(new Uint8Array(await new Response(stream.value).arrayBuffer()))
  return text.replace(/\n/g, ' ')
}

describe('cease and desist order drafts and issuing', () => {
  it('order missing corrective action lists correctiveAction in missingContent', async () => {
    const { caseId, findingId } = await caseWithFinding()
    await designate()
    const drafted = await draft(caseId, [findingId], { correctiveAction: '' })
    if (!drafted.ok) throw new Error('draft')
    const result = await issueOrder(
      handle.db,
      store,
      staff,
      { orderId: drafted.value.orderId, issuedOn: d('2027-03-02'), expectedRowVersion: 1 },
      signal,
      NOW,
    )
    expect(result).toEqual({ ok: false, error: { missingContent: ['correctiveAction'] } })
  })

  it('a draft missing its deadline can be given one and then issued', async () => {
    const { caseId, findingId } = await caseWithFinding()
    await designate()
    const drafted = await draft(caseId, [findingId], { correctiveDeadline: null })
    if (!drafted.ok) throw new Error('draft')
    const issue = (expectedRowVersion: number) =>
      issueOrder(
        handle.db,
        store,
        staff,
        { orderId: drafted.value.orderId, issuedOn: d('2027-03-02'), expectedRowVersion },
        signal,
        NOW,
      )
    expect(await issue(1)).toEqual({
      ok: false,
      error: { missingContent: ['correctiveDeadline'] },
    })
    const revised = await reviseDraftOrder(
      handle.db,
      staff,
      {
        orderId: drafted.value.orderId,
        expectedRowVersion: 1,
        correctiveAction: 'Remove the garage or apply for a permit.',
        correctiveDeadline: d('2027-04-15'),
        ceaseImmediately: false,
      },
      signal,
    )
    expect(revised.ok).toBe(true)
    expect((await issue(2)).ok).toBe(true)
  })

  it('a discarded draft is withdrawn and can no longer be issued or changed', async () => {
    const { caseId, findingId } = await caseWithFinding()
    await designate()
    const drafted = await draft(caseId, [findingId], { correctiveDeadline: null })
    if (!drafted.ok) throw new Error('draft')
    const input = { orderId: drafted.value.orderId, expectedRowVersion: 1 }
    expect((await discardDraftOrder(handle.db, staff, input, signal)).ok).toBe(true)
    const [row] = await handle.db
      .select()
      .from(enforcementOrders)
      .where(eq(enforcementOrders.id, drafted.value.orderId))
    expect(row?.state).toBe('withdrawn')
    expect(
      await discardDraftOrder(handle.db, staff, { ...input, expectedRowVersion: 2 }, signal),
    ).toEqual({
      ok: false,
      error: 'not_a_draft',
    })
  })

  it('a deadline before the issue date is deadline_before_issue', async () => {
    const { caseId, findingId } = await caseWithFinding()
    await designate()
    const drafted = await draft(caseId, [findingId], { correctiveDeadline: d('2027-03-01') })
    if (!drafted.ok) throw new Error('draft')
    const result = await issueOrder(
      handle.db,
      store,
      staff,
      { orderId: drafted.value.orderId, issuedOn: d('2027-03-02'), expectedRowVersion: 1 },
      signal,
      NOW,
    )
    expect(result).toEqual({ ok: false, error: 'deadline_before_issue' })
  })

  it('finance without enforcement.issue_order is forbidden', async () => {
    const { caseId, findingId } = await caseWithFinding()
    const drafted = await draft(caseId, [findingId])
    if (!drafted.ok) throw new Error('draft')
    const finance = await staffActor(handle.db, 'finance')
    const result = await issueOrder(
      handle.db,
      store,
      finance,
      { orderId: drafted.value.orderId, issuedOn: d('2027-03-02'), expectedRowVersion: 1 },
      signal,
      NOW,
    )
    expect(result).toEqual({ ok: false, error: 'forbidden' })
  })

  it('issued order pdf text contains the motion notice and the inspection date', async () => {
    const { caseId, findingId } = await caseWithFinding()
    await designate()
    const drafted = await draft(caseId, [findingId], { ceaseImmediately: true })
    if (!drafted.ok) throw new Error('draft')
    const result = await issueOrder(
      handle.db,
      store,
      staff,
      { orderId: drafted.value.orderId, issuedOn: d('2027-03-02'), expectedRowVersion: 1 },
      signal,
      NOW,
    )
    if (!result.ok) throw new Error(JSON.stringify(result.error))
    const text = await documentText(result.value.documentId)
    expect(text).toContain('CD-2027-0001')
    expect(text).toContain('February 26, 2027')
    expect(text).toContain(NH_ORDER_TEXTS.motionNotice)
    expect(text).toContain(
      'Unless the corrective action is taken within the time this order provides',
    )
    expect(NH_ORDER_TEXTS.lienWarning).toContain(
      'If you do not take the corrective action or file an answer',
    )
    expect(text).toContain(NH_ORDER_TEXTS.lienWarning)
    expect(text).toContain(NH_ORDER_TEXTS.ceaseSentence)
    expect(text).toContain('April 15, 2027')
    expect(text).not.toMatch(/\d{4}-\d{2}-\d{2}/)
    const [doc] = await handle.db
      .select()
      .from(documents)
      .where(eq(documents.id, result.value.documentId))
    expect(doc).toMatchObject({ docKind: 'enforcement_letter', isPublic: false })
    const [order] = await handle.db
      .select()
      .from(enforcementOrders)
      .where(eq(enforcementOrders.id, drafted.value.orderId))
    expect(order).toMatchObject({
      status: 'issued',
      issuedOn: '2027-03-02',
      issuedBy: staff.userId,
    })
    const [row] = await handle.db
      .select()
      .from(enforcementCases)
      .where(eq(enforcementCases.id, caseId))
    expect(row?.state).toBe('order_issued')
  })
})
