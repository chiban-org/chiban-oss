import { describe, expect, it } from 'vitest'
import { hearingsServing } from '@/features/hearings/caseOwner'
import { loadHearingView } from '@/features/hearings/views'
import {
  at,
  consolidatedWorld,
  cw,
  HEARING_ON,
  meetingOn,
  scheduleProjectHearing,
} from '@/test/consolidatedHearingFixtures'
import type { TestDb } from '@/test/db'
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
})
