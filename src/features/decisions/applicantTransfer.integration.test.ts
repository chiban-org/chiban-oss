import { eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { boardDecisions, documents } from '@/db/schema'
import { resolveApplicant } from '@/features/abutters/parcelOwners'
import type { IncompleteReason } from '@/features/abutters/types'
import { deliverDecisionLetter, lettersToMail } from '@/features/decisions/letterDelivery'
import { recordDecision } from '@/features/decisions/recordDecision'
import { setActivePackForTest } from '@/features/packs/registry'
import { TRANSFER_APPLICATION, TRANSFER_PACK } from '@/test/applicantTransferFixtures'
import { BOARD_FIXTURE_NOW, type BoardWorld, setupBoardWorld } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { deliveriesOf, HEARING_DATE, heldXxHearing, VOTES } from '@/test/deliveryFixtures'
import { submitPanelForm } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const NOW = new Date(`${HEARING_DATE}T17:00:00Z`)
let handle: TestDb
let world: BoardWorld

beforeAll(() => {
  setActivePackForTest(TRANSFER_PACK)
})
afterAll(() => {
  setActivePackForTest(null)
})
beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupBoardWorld(handle.db, {
    zbaMeetings: [HEARING_DATE],
    pack: TRANSFER_PACK,
    classificationKey: 'xx.board_variance',
  })
})
afterEach(async () => {
  await handle.drop()
})

async function transferred(entries: Record<string, string>) {
  const held = await heldXxHearing(handle.db, world)
  const moved = await submitPanelForm(
    handle.db,
    world.staff,
    { kind: 'application', id: held.applicationId },
    TRANSFER_APPLICATION,
    { acted_on: HEARING_DATE, transferred_on: HEARING_DATE, ...entries },
    NOW,
  )
  expect(moved).toMatchObject({ ok: true })
  return held
}

async function applicantMailing(applicationId: string) {
  const incomplete: IncompleteReason[] = []
  const [recipient] = await handle.db.transaction((tx) =>
    resolveApplicant(
      tx,
      { applicationId, candidates: [], roles: ['applicant'], conditionalRoles: [], now: NOW },
      incomplete,
      signal,
    ),
  )
  return { recipient, incomplete }
}

describe('notices to an applicant substituted mid-case', () => {
  it('mails the new applicant at the address the transfer gives', async () => {
    const held = await transferred({
      new_party_name: 'Harbor Lane Holdings',
      new_party_address: '9 Quay Street, Vellmora',
    })
    const { recipient } = await applicantMailing(held.applicationId)
    expect(recipient).toMatchObject({
      name: 'Harbor Lane Holdings',
      mailingAddress: '9 Quay Street, Vellmora',
    })
  })

  it("does not send the new applicant's notice to the former applicant's address", async () => {
    const held = await transferred({ new_party_name: 'Harbor Lane Holdings' })
    const { recipient, incomplete } = await applicantMailing(held.applicationId)
    expect(recipient).toMatchObject({ name: 'Harbor Lane Holdings', mailingAddress: null })
    expect(incomplete.map((i) => i.code)).toEqual(['address_missing'])
  })

  async function decided(held: { applicationId: string; hearingId: string }) {
    const made = await recordDecision(
      handle.db,
      world.staff,
      {
        ...held,
        votedOn: HEARING_DATE as CivilDate,
        outcome: 'approved',
        motion: 'Move to approve as presented.',
        votes: VOTES,
        findings: 'The proposal meets each criterion.',
      },
      signal,
      BOARD_FIXTURE_NOW,
    )
    if (!made.ok) throw new AppError(ErrorIds.DB_INVARIANT, JSON.stringify(made.error))
    return made.value.decisionId
  }

  it('plans the decision delivery to the new applicant', async () => {
    const held = await transferred({ new_party_name: 'Harbor Lane Holdings' })
    await decided(held)
    const rows = await deliveriesOf(handle.db, held.applicationId)
    expect(rows.filter((r) => r.recipientRole === 'applicant').map((r) => r.recipientName)).toEqual(
      ['Harbor Lane Holdings'],
    )
  })

  it('lists the paper decision letter for the applicant current on the decision date', async () => {
    const held = await transferred({
      new_party_name: 'Harbor Lane Holdings',
      new_party_address: '9 Quay Street, Vellmora',
    })
    const decisionId = await decided(held)
    const [letter] = await handle.db
      .insert(documents)
      .values({
        recordKind: 'application',
        recordId: held.applicationId,
        title: 'Decision letter',
        docKind: 'attachment',
        createdByKind: 'system',
      })
      .returning({ id: documents.id })
    const [decision] = await handle.db
      .update(boardDecisions)
      .set({ letterDocumentId: letter?.id ?? '' })
      .where(eq(boardDecisions.id, decisionId))
      .returning()
    if (decision === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'no decision')
    await handle.db.transaction((tx) =>
      deliverDecisionLetter(tx, { ...decision, filedOn: '2027-04-20' }, signal),
    )
    const listed = await lettersToMail(handle.db, held.applicationId, signal)
    expect(listed.map((l) => [l.partyRole, l.partyName, l.partyAddress])).toEqual([
      ['applicant', 'Harbor Lane Holdings', '9 Quay Street, Vellmora'],
    ])
  })
})
