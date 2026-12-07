import { describe, expect, it } from 'vitest'
import { hearingsServing } from '@/features/hearings/caseOwner'
import { loadHearingView } from '@/features/hearings/views'
import {
  at,
  clockOf,
  consolidatedWorld,
  cw,
  HEARING_ON,
  markHeld,
  meetingOn,
  scheduleProjectHearing,
  underReview,
} from '@/test/consolidatedHearingFixtures'
import type { TestDb } from '@/test/db'
import { XX_AFTER_HEARING } from '@/test/packs/xx/consolidatedHearing'
import { submitPanelForm } from '@/test/panelForm'

const signal = new AbortController().signal
const db = (): TestDb['db'] => cw.handle.db

async function withdraw(applicationId: string) {
  expect(
    await submitPanelForm(
      db(),
      cw.world.staff,
      { kind: 'application', id: applicationId },
      'withdraw',
      { acted_on: '2027-04-02' },
      at('2027-04-02'),
    ),
  ).toMatchObject({ ok: true })
}

consolidatedWorld()

describe('the members a project hearing serves', () => {
  it('stops serving a member that has been withdrawn', async () => {
    const hearing = await scheduleProjectHearing(cw.project, await meetingOn(HEARING_ON))
    await withdraw(cw.variance)
    expect(await hearingsServing(db(), cw.variance)).toEqual([])
    const view = await loadHearingView(db(), cw.world.staff, hearing, signal)
    expect(view?.members.map((m) => m.applicationId)).toEqual([cw.subdivision])
  })

  it('does not count for a member filed after its notice was given', async () => {
    const hearing = await scheduleProjectHearing(cw.project, await meetingOn(HEARING_ON))
    const late = await underReview(cw.world.zbaTypeKey)
    expect(await hearingsServing(db(), late)).toEqual([])
    await markHeld(hearing, HEARING_ON)
    expect(await clockOf(late, XX_AFTER_HEARING)).toBeUndefined()
    expect(await clockOf(cw.variance, XX_AFTER_HEARING)).toMatchObject({ startDate: HEARING_ON })
  })
})
