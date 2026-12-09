import { describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { activeHolds } from '@/features/lifecycle/holds/caseHolds'
import { submitBoardApplication } from '@/test/boardFixtures'
import type { TestDb } from '@/test/db'
import {
  XX_MEMBER_DECISION,
  XX_SEQRA_PACK,
  XX_SEQRA_REVIEW_HOLD,
} from '@/test/packs/xx/projectCase'
import { XX_SEQRA_KEYED_PACK } from '@/test/packs/xx/projectCaseKeyed'
import { submitPanelForm } from '@/test/panelForm'
import {
  clocksOf,
  dropAfterEach,
  finalityWorld as fw,
  projectCaseRef,
  SUB_TYPE_KEY,
  underPack,
  underReview,
} from '@/test/projectFinalityFixtures'

const db = (): TestDb['db'] => fw.handle.db

const at = (s: string) => new Date(`${s}T16:00:00Z`)

async function seqra() {
  const ref = await projectCaseRef()
  if (ref === null) throw new AppError(ErrorIds.DB_INVARIANT, 'no project case')
  return ref
}

async function moveWith(transitionKey: string, on: string, entries: Record<string, string>) {
  expect(
    await submitPanelForm(
      db(),
      fw.world.staff,
      await seqra(),
      transitionKey,
      { acted_on: on, ...entries },
      at(on),
    ),
  ).toMatchObject({ ok: true })
}

const move = (transitionKey: string, on: string) => moveWith(transitionKey, on, {})

async function heldKinds(applicationId: string) {
  return (await activeHolds(db(), { kind: 'application', id: applicationId })).map(
    (h) => h.holdKind,
  )
}

dropAfterEach()

describe('a coordinated review that reaches the applications of its project', () => {
  underPack(XX_SEQRA_PACK)

  it('starts the member decision clock when the review completes', async () => {
    const variance = await underReview(fw.world.zbaTypeKey)
    await move('complete_review', '2027-04-01')
    expect(await clocksOf(variance, XX_MEMBER_DECISION)).toEqual([
      expect.objectContaining({ startDate: '2027-04-01', status: 'running' }),
    ])
  })

  it('cancels member clocks when the project review is withdrawn', async () => {
    const variance = await underReview(fw.world.zbaTypeKey)
    await move('complete_review', '2027-04-01')
    await move('withdraw_review', '2027-04-10')
    expect(await clocksOf(variance, XX_MEMBER_DECISION)).toEqual([
      expect.objectContaining({ status: 'superseded' }),
    ])
  })

  it('holds every member while the review runs and releases them when it completes', async () => {
    const variance = await underReview(fw.world.zbaTypeKey)
    const plan = await underReview(SUB_TYPE_KEY)
    const permit = await submitBoardApplication(db(), fw.world, 'BP', '2027-03-02')
    await move('start_review', '2027-03-20')
    expect([await heldKinds(variance), await heldKinds(plan), await heldKinds(permit)]).toEqual([
      [XX_SEQRA_REVIEW_HOLD],
      [XX_SEQRA_REVIEW_HOLD],
      [],
    ])
    await move('complete_review', '2027-04-01')
    expect([await heldKinds(variance), await heldKinds(plan)]).toEqual([[], []])
  })
})

describe('a keyed event a project delivers to its members', () => {
  underPack(XX_SEQRA_KEYED_PACK)

  it('starts one member clock for each instance key', async () => {
    const variance = await underReview(fw.world.zbaTypeKey)
    await move('complete_review', '2027-04-01')
    await moveWith('note_milestone', '2027-04-02', { milestone: 'A' })
    await moveWith('note_milestone', '2027-04-03', { milestone: 'B' })
    const started = await clocksOf(variance, XX_MEMBER_DECISION)
    expect(started.map((c) => [c.instanceKey, c.startDate]).sort()).toEqual([
      ['A', '2027-04-02'],
      ['B', '2027-04-03'],
    ])
  })
})
