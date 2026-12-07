import { describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { attestationHash, submitApplication } from '@/features/applications/submitApplication'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { makeApplication } from '@/test/applicationFixtures'
import { boardTypeBody, submitBoardApplication } from '@/test/boardFixtures'
import type { TestDb } from '@/test/db'
import { blockedOrSettled, heldBeforeCommit } from '@/test/lockWait'
import { XX_MEMBER_DECISION, XX_SEQRA_PACK } from '@/test/packs/xx/projectCase'
import { submitPanelForm } from '@/test/panelForm'
import {
  clocksOf,
  dropAfterEach,
  finalityWorld as fw,
  projectCaseRef,
  SUB_TYPE_KEY,
  signal,
  underPack,
  underReview,
} from '@/test/projectFinalityFixtures'

const db = (): TestDb['db'] => fw.handle.db
const COMPLETE_ON = '2027-04-01'
const at = (s: string) => new Date(`${s}T16:00:00Z`)

async function seqra(): Promise<CaseRef> {
  const ref = await projectCaseRef()
  if (ref === null) throw new AppError(ErrorIds.DB_INVARIANT, 'no project case')
  return ref
}

function completeReview(on: Db, project: CaseRef) {
  return submitPanelForm(
    on,
    fw.world.staff,
    project,
    'complete_review',
    { acted_on: COMPLETE_ON },
    at(COMPLETE_ON),
  )
}

async function submitDraft(on: Db, applicationId: string): Promise<void> {
  const type = boardTypeBody('nh.pb_site_plan', SUB_TYPE_KEY, SUB_TYPE_KEY)
  const submitted = await submitApplication(
    on,
    fw.world.applicant,
    {
      applicationId,
      values: { classification: 'residential' },
      attestation: { statementSha256: attestationHash(type.attestationText) },
    },
    signal,
    at('2027-03-20'),
  )
  if (!submitted.ok) throw new AppError(ErrorIds.DB_INVARIANT, 'the member was not filed')
}

async function decisionStarts(applicationId: string): Promise<string[]> {
  return (await clocksOf(applicationId, XX_MEMBER_DECISION)).map((c) => c.startDate)
}

dropAfterEach()

describe('a member filed while its project case moves', () => {
  underPack(XX_SEQRA_PACK)

  it('waits for a project move in flight and then receives its event', async () => {
    await underReview(fw.world.zbaTypeKey)
    const project = await seqra()
    const held = heldBeforeCommit(db())
    const moving = completeReview(held.db, project)
    await held.written
    const filing = submitBoardApplication(db(), fw.world, SUB_TYPE_KEY, '2027-04-02')
    const waited = await blockedOrSettled(db(), filing)
    held.commit()
    expect(await moving).toMatchObject({ ok: true })
    const member = await filing
    expect({ waited, starts: await decisionStarts(member) }).toEqual({
      waited: 'blocked',
      starts: [COMPLETE_ON],
    })
  })

  it('makes a project move wait for a filing in flight, then delivers to the new member', async () => {
    await underReview(fw.world.zbaTypeKey)
    const project = await seqra()
    const draft = (await makeApplication(db(), fw.world, {}, at('2027-03-20'), SUB_TYPE_KEY))
      .applicationId
    const held = heldBeforeCommit(db())
    const filing = submitDraft(held.db, draft)
    await held.written
    const moving = completeReview(db(), project)
    const waited = await blockedOrSettled(db(), moving)
    held.commit()
    await filing
    expect(await moving).toMatchObject({ ok: true })
    expect({ waited, starts: await decisionStarts(draft) }).toEqual({
      waited: 'blocked',
      starts: [COMPLETE_ON],
    })
  })
})
