import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { complaints } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { clearedFieldsOf } from '@/features/disclosure/clearedFields'
import { disclosureOf } from '@/features/disclosure/disclosureOf'
import { heldByPrivateCase, publicSettingMessage } from '@/features/documents/publicSettingMessage'
import { moveEnforcementCase } from '@/features/enforcement/cases'
import { recordComplaint } from '@/features/enforcement/complaints'
import { setComplaintPublicText } from '@/features/enforcement/publicText'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { pdfBytes, uploadAs } from '@/test/documentFixtures'
import { at } from '@/test/enforcementCaseFixtures'
import { setupEnforcementWorld } from '@/test/enforcementFixtures'
import { makeTestStore } from '@/test/objectStore'
import { XX_DISCLOSURE_PACK } from '@/test/packs/xx/disclosure'
import { postAction, submitPanelForm } from '@/test/panelForm'

const { publishCaseAction, unpublishCaseAction } = await import(
  '@/app/(staff)/staff/enforcement/publishActions'
)
const signal = new AbortController().signal
const TODAY_PUBLIC_SETTING_MESSAGE =
  'Saved. It shows on the public site once the case is shown there.'
const UNREVIEWED_COPY =
  'Write the public text for every complaint before showing the case on the public site.'
let handle: TestDb
let officer: Actor

beforeEach(async () => {
  handle = await makeTestDb()
  officer = (await setupEnforcementWorld(handle.db)).staff
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function complaintCase(day: string): Promise<CaseRef> {
  const made = await recordComplaint(
    handle.db,
    officer,
    {
      channel: 'staff_entry',
      locationText: '14 Birch Lane',
      description: 'A shed went up next to the fence.',
      name: 'Pat Neighbor',
    },
    signal,
    at(day),
  )
  if (!made.ok) throw new Error(made.error)
  return { kind: 'enforcement_case', id: made.value.caseId }
}

async function investigating(day: string): Promise<CaseRef> {
  const ref = await complaintCase(day)
  const moved = await moveEnforcementCase(
    handle.db,
    officer,
    { caseId: ref.id, purpose: 'investigate', expectedRowVersion: 1 },
    signal,
    at(day),
  )
  if (!moved.ok) throw new Error(moved.error)
  return ref
}

async function publicCaseView(ref: CaseRef) {
  if (!(await disclosureOf(handle.db, ref, signal)).disclosable) return null
  return await clearedFieldsOf(handle.db, ref, 'public', signal)
}

async function reviewAllComplaints(ref: CaseRef) {
  const rows = await handle.db.select().from(complaints).where(eq(complaints.caseId, ref.id))
  for (const row of rows) {
    await setComplaintPublicText(
      handle.db,
      officer,
      { complaintId: row.id, text: 'A shed is reported near the lot line.' },
      signal,
    )
  }
}

describe('disclosure of enforcement cases on a pack with a disclosure rule', () => {
  let ref: CaseRef
  beforeEach(async () => {
    setActivePackForTest(XX_DISCLOSURE_PACK)
    ref = await investigating('2027-02-01')
  })

  it('shows a rule-disclosed case with only cleared fields', async () => {
    await submitPanelForm(
      handle.db,
      officer,
      ref,
      'close_not_pursued',
      { acted_on: '2027-03-01' },
      at('2027-03-01'),
    )
    expect(await publicCaseView(ref)).toEqual({
      number: 'EC-2027-0001',
      location: '14 Birch Lane',
      status: 'Closed',
      summary: null,
      complaints: [],
      provisions: [],
      orders: [],
    })
  })

  it('still refuses a staff override to disclose before review, through the publish action', async () =>
    expect(
      await postAction(
        handle.db,
        officer,
        publishCaseAction,
        { caseId: ref.id, summary: 'A shed built without a permit.' },
        at('2027-03-02'),
      ),
    ).toMatchObject({ ok: false, error: UNREVIEWED_COPY }))

  it('lets an override withhold a case the rule would disclose', async () => {
    await submitPanelForm(
      handle.db,
      officer,
      ref,
      'close_not_pursued',
      { acted_on: '2027-03-01' },
      at('2027-03-01'),
    )
    expect(
      await postAction(
        handle.db,
        officer,
        unpublishCaseAction,
        { caseId: ref.id, ground: 'Pending referral' },
        at('2027-03-02'),
      ),
    ).toMatchObject({ ok: true })
    expect(await publicCaseView(ref)).toBeNull()
  })
})

describe('disclosure of enforcement cases in New Hampshire', () => {
  it('keeps NH behaviour: hidden until published, then shown', async () => {
    const nhRef = await investigating('2027-02-01')
    expect(await publicCaseView(nhRef)).toBeNull()
    await reviewAllComplaints(nhRef)
    expect(
      await postAction(
        handle.db,
        officer,
        publishCaseAction,
        { caseId: nhRef.id, summary: 'A shed built without a permit.' },
        at('2027-03-02'),
      ),
    ).toMatchObject({ ok: true })
    expect(await publicCaseView(nhRef)).toMatchObject({
      summary: 'A shed built without a permit.',
      complaints: ['A shed is reported near the lot line.'],
    })
  })

  it('keeps the private-case document message', async () => {
    const nhRef = await investigating('2027-02-01')
    const { store } = await makeTestStore()
    const up = await uploadAs(
      handle.db,
      store,
      officer,
      { kind: 'enforcement_case', id: nhRef.id },
      pdfBytes('site photo'),
      {
        title: 'Site photo',
        docKind: 'enforcement_photo',
      },
    )
    expect(
      publicSettingMessage({
        isPublic: true,
        heldByPrivateCase: await heldByPrivateCase(handle.db, up.documentId),
      }),
    ).toBe(TODAY_PUBLIC_SETTING_MESSAGE)
  })
})
