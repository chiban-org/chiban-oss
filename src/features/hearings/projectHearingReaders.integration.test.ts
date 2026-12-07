import { describe, expect, it } from 'vitest'
import { loadHearingView } from '@/features/hearings/views'
import {
  consolidatedWorld,
  cw,
  HEARING_ON,
  meetingOn,
  scheduleHearing,
  scheduleProjectHearing,
} from '@/test/consolidatedHearingFixtures'
import type { TestDb } from '@/test/db'

const signal = new AbortController().signal
const db = (): TestDb['db'] => cw.handle.db

async function numberOf(id: string): Promise<string> {
  const app = await db().query.applications.findFirst({ where: (a, o) => o.eq(a.id, id) })
  return app?.number ?? 'missing'
}

consolidatedWorld()

describe('staff readers of a project hearing', () => {
  it('shows the hearing page for a project hearing with every member', async () => {
    const hearing = await scheduleProjectHearing(cw.project, await meetingOn(HEARING_ON))
    const view = await loadHearingView(db(), cw.world.staff, hearing, signal)
    const members = [cw.variance, cw.subdivision].sort()
    expect(view?.members.map((m) => m.applicationId)).toEqual(members)
    expect(view?.decisionChoices.map((c) => c.applicationId)).toEqual(members)
    for (const id of members) expect(view?.subject).toContain(await numberOf(id))
  })

  it('keeps the hearing page of an application hearing deciding there', async () => {
    const hearing = await scheduleHearing(cw.variance, await meetingOn(HEARING_ON))
    const view = await loadHearingView(db(), cw.world.staff, hearing, signal)
    expect(view?.decisionChoices.map((c) => c.applicationId)).toEqual([cw.variance])
    expect(view?.applicationId).toBe(cw.variance)
    expect(view?.subject).toBe(`Public hearing: ${view?.typeLabel} ${view?.applicationNumber}`)
  })
})
