import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { boardMemberships, users } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { setActivePackForTest } from '@/features/packs/registry'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { openHookCase } from '@/test/hookWorld'
import { at16, type LifecycleWorld, move, setupLifecycleWorld } from '@/test/lifecycleFixtures'
import {
  XX_DISQUALIFICATION,
  XX_DQ_BOARD_DECIDE,
  XX_DQ_TYPE,
  XX_DQ_TYPE_KEY,
} from '@/test/packs/xx/disqualification'
import { submitPanelForm } from '@/test/panelForm'
import { staffActor } from '@/test/parcels'
import type { CivilDate } from '@/types/civilDate'
import { recordDisqualification } from './store'

const signal = new AbortController().signal
let handle: TestDb
let world: LifecycleWorld
let ref: CaseRef

async function disqualifySeatedMembers(count: number, on: string): Promise<void> {
  for (let i = 0; i < count; i += 1) await staffActor(handle.db, 'staff')
  const people = (await handle.db.select({ id: users.id }).from(users)).slice(-count)
  for (const { id } of people) {
    await handle.db.insert(boardMemberships).values({
      userId: id,
      boardId: world.landBoardId,
      title: 'member',
      termStart: '2026-01-01',
      createdBy: world.admin.userId,
    })
    const made = await handle.db.transaction((tx) =>
      recordDisqualification(
        tx,
        world.staff,
        {
          case: ref,
          userId: id,
          ground: 'Related to the applicant',
          kind: 'recused',
          recordedOn: on as CivilDate,
        },
        signal,
      ),
    )
    if (!made.ok) throw new AppError(ErrorIds.DB_INVARIANT, `not recorded: ${made.error}`)
  }
}

function voteThroughForm(counts: { votesFor: number; votesAgainst: number; abstain: number }) {
  return submitPanelForm(
    handle.db,
    world.staff,
    ref,
    XX_DQ_BOARD_DECIDE,
    {
      outcome: 'approve',
      voted_on: '2027-04-10',
      motion: 'Approve the review',
      votes_for: String(counts.votesFor),
      votes_against: String(counts.votesAgainst),
      votes_abstain: String(counts.abstain),
      votes_recused: '0',
      body_size: '7',
    },
    at16('2027-04-10'),
  )
}

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupLifecycleWorld(handle.db, XX_DISQUALIFICATION)
  await saveAndPublish(handle.db, world.admin, 'application_type', XX_DQ_TYPE_KEY, XX_DQ_TYPE)
  ref = await openHookCase(handle.db, world, '2027-03-02', XX_DQ_TYPE_KEY)
  await move(handle.db, world, ref, 'take_up', {}, '2027-03-05')
  await disqualifySeatedMembers(3, '2027-04-01')
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('ballots on a vote counted against eligible members', () => {
  it('refuses more ballots than the board has eligible members', async () => {
    const sent = await voteThroughForm({ votesFor: 5, votesAgainst: 1, abstain: 0 })
    expect(sent).toMatchObject({ ok: false })
    expect(await loadCaseRow(handle.db, ref)).toMatchObject({ state: 'in_review' })
  })

  it('counts abstentions among the ballots', async () => {
    const sent = await voteThroughForm({ votesFor: 3, votesAgainst: 1, abstain: 1 })
    expect(sent).toMatchObject({ ok: false })
  })

  it('records a vote cast by every eligible member', async () => {
    const sent = await voteThroughForm({ votesFor: 3, votesAgainst: 1, abstain: 0 })
    expect(sent).toMatchObject({ ok: true })
    expect(await loadCaseRow(handle.db, ref)).toMatchObject({ state: 'approved' })
  })
})
