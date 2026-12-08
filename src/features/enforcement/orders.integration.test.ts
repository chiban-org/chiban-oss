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
import { withState } from '@/test/caseStates'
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

async function _documentText(documentId: string): Promise<string> {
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

describe('cease and desist orders', () => {
  it('all building code findings select nh.enf.cd_building', async () => {
    const { caseId, findingId } = await caseWithFinding('building_code')
    const drafted = await draft(caseId, [findingId])
    if (!drafted.ok) throw new Error(JSON.stringify(drafted.error))
    expect(drafted.value.ruleKey).toBe('nh.enf.cd_building')
    expect(drafted.value.number).toBe('CD-2027-0001')
  })

  it('zoning findings select nh.enf.cd_zoning', async () => {
    const { caseId, findingId } = await caseWithFinding('zoning_ordinance')
    const drafted = await draft(caseId, [findingId])
    if (!drafted.ok) throw new Error(JSON.stringify(drafted.error))
    expect(drafted.value.ruleKey).toBe('nh.enf.cd_zoning')
  })

  it('mixed building and zoning findings are split_required', async () => {
    const { caseId, findingId } = await caseWithFinding('zoning_ordinance')
    const second = await recordFinding(
      handle.db,
      staff,
      {
        caseId,
        provisionKind: 'building_code',
        provisionRef: 'IRC R105.1',
        facts: 'No permit',
        inspectionDate: d('2027-02-26'),
      },
      signal,
    )
    if (!second.ok) throw new Error('finding')
    expect(await draft(caseId, [findingId, second.value.findingId])).toEqual({
      ok: false,
      error: 'split_required',
    })
  })

  it('a split pair of zoning and building orders can both be issued on one case', async () => {
    const { caseId, findingId } = await caseWithFinding('zoning_ordinance')
    const building = await recordFinding(
      handle.db,
      staff,
      {
        caseId,
        provisionKind: 'building_code',
        provisionRef: 'IRC R105.1',
        facts: 'No permit',
        inspectionDate: d('2027-02-26'),
      },
      signal,
      NOW,
    )
    if (!building.ok) throw new Error('finding')
    await designate()
    const zoningOrder = await draft(caseId, [findingId])
    const buildingOrder = await draft(caseId, [building.value.findingId])
    if (!zoningOrder.ok || !buildingOrder.ok) throw new Error('draft')
    for (const drafted of [zoningOrder, buildingOrder]) {
      const result = await issueOrder(
        handle.db,
        store,
        staff,
        { orderId: drafted.value.orderId, issuedOn: d('2027-03-02'), expectedRowVersion: 1 },
        signal,
        NOW,
      )
      expect(result.ok).toBe(true)
    }
    const rows = await handle.db
      .select()
      .from(enforcementOrders)
      .where(eq(enforcementOrders.caseId, caseId))
    expect(rows.map((r) => r.ruleKey).sort()).toEqual(['nh.enf.cd_building', 'nh.enf.cd_zoning'])
    const [kase] = await handle.db
      .select()
      .from(enforcementCases)
      .where(eq(enforcementCases.id, caseId))
    expect(kase?.state).toBe('order_issued')
  })

  it('issue without a designation covering the issue date is not_designated', async () => {
    const { caseId, findingId } = await caseWithFinding()
    const drafted = await draft(caseId, [findingId])
    if (!drafted.ok) throw new Error('draft')
    await designate(staff, '2027-03-10')
    const result = await issueOrder(
      handle.db,
      store,
      staff,
      { orderId: drafted.value.orderId, issuedOn: d('2027-03-02'), expectedRowVersion: 1 },
      signal,
      NOW,
    )
    expect(result).toEqual({ ok: false, error: 'not_designated' })
  })

  it('a draft on a case already in court is refused as past orders, not as missing a finding', async () => {
    const { caseId, findingId } = await caseWithFinding()
    await designate()
    const drafted = await draft(caseId, [findingId])
    if (!drafted.ok) throw new Error('draft')
    await handle.db
      .update(enforcementCases)
      .set(withState('enforcement_case', 'in_court'))
      .where(eq(enforcementCases.id, caseId))
    const result = await issueOrder(
      handle.db,
      store,
      staff,
      { orderId: drafted.value.orderId, issuedOn: d('2027-03-02'), expectedRowVersion: 1 },
      signal,
      NOW,
    )
    expect(result).toEqual({ ok: false, error: 'case_past_orders' })
  })

  it('an officer whose designation ended before the issue date cannot issue', async () => {
    const { caseId, findingId } = await caseWithFinding()
    const drafted = await draft(caseId, [findingId])
    if (!drafted.ok) throw new Error('draft')
    await designate()
    const [designation] = await handle.db.select().from(enforcementDesignations)
    const ended = await endEnforcementDesignation(
      handle.db,
      admin,
      { designationId: designation?.id ?? '', endedOn: d('2027-02-28') },
      signal,
    )
    expect(ended.ok).toBe(true)
    const result = await issueOrder(
      handle.db,
      store,
      staff,
      { orderId: drafted.value.orderId, issuedOn: d('2027-03-02'), expectedRowVersion: 1 },
      signal,
      NOW,
    )
    expect(result).toEqual({ ok: false, error: 'not_designated' })
  })
})
