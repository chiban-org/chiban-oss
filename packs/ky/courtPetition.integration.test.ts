import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { recordCourtRuling } from '@/features/appeals/courtRuling'
import { blockedMoves } from '@/features/lifecycle/blockedMoves'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { adopted, setupKyFollowUps } from '@/test/kyFollowUpFixtures'
import type { SuiteWorld } from '@/test/packSuite/world'
import { postAction, submitPanelForm } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'
import { appealsOn, at, newestNode } from './appealCase.fixtures'

const { addAppealNodeAction } = await import('@/app/(staff)/staff/boards/hearings/decisionActions')

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const PENDING = "A court petition is pending. Record the court's ruling first."
let handle: TestDb
let world: SuiteWorld
let mapAmendment: string

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupKyFollowUps(handle.db)
  mapAmendment = await adopted({ votedOn: d('2027-05-03') })
  const adoption = await newestNode(handle.db, 'legislative_decision')
  const filed = await postAction(
    handle.db,
    world.staff,
    addAppealNodeAction,
    {
      parentId: adoption?.id ?? '',
      kind: 'court_petition',
      occurredOn: '2027-05-20',
      linked: 'no',
    },
    at('2027-05-20'),
  )
  expect(filed).toMatchObject({ ok: true })
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

const closeReasons = async (on: string) =>
  (
    await blockedMoves(
      handle.db,
      { kind: 'application', id: mapAmendment },
      world.staff,
      signal,
      at(on),
    )
  ).find((m) => m.transitionKey === 'close')?.reasons ?? []

describe('closing a Kentucky map amendment with a court petition', () => {
  it('names the pending petition', async () => {
    expect(await closeReasons('2027-05-21')).toContain(PENDING)
  })

  it('stops naming the petition once the court rules', async () => {
    const petition = await newestNode(handle.db, 'court_petition')
    const ruled = await recordCourtRuling(
      handle.db,
      world.staff,
      { petitionId: petition?.id ?? '', ruledOn: d('2027-06-01'), outcome: 'dismissed' },
      signal,
      at('2027-06-01'),
    )
    expect(ruled).toMatchObject({ ok: true })
    expect(await closeReasons('2027-06-02')).not.toContain(PENDING)
  })

  it('stops naming the petition once it is withdrawn', async () => {
    const [appeal] = await appealsOn(handle.db, mapAmendment)
    const withdrawn = await submitPanelForm(
      handle.db,
      world.staff,
      { kind: 'appeal', id: appeal?.id ?? '' },
      'withdraw',
      { acted_on: '2027-06-01' },
      at('2027-06-01'),
    )
    expect(withdrawn).toMatchObject({ ok: true })
    expect(await closeReasons('2027-06-02')).not.toContain(PENDING)
  })
})
