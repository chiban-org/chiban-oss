import { describe, expect, it } from 'vitest'
import { loadHearingView } from '@/features/hearings/views'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { refsBelongTo } from '@/features/lifecycle/store/refs'
import {
  consolidatedWorld,
  cw,
  HEARING_ON,
  LATER_ON,
  meetingOn,
  noticeSetOf,
  scheduleHearing,
  scheduleProjectHearing,
} from '@/test/consolidatedHearingFixtures'
import type { TestDb } from '@/test/db'

const signal = new AbortController().signal

const db = (): TestDb['db'] => cw.handle.db
const ref = (id: string): CaseRef => ({ kind: 'application', id })

function noticeRefs(noticeSetIds: string[]) {
  return { documentIds: [], hearingIds: [], noticeSetIds, legislativeHearingIds: [] }
}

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

  it("lets a member move cite the project's notice set, but not another application's", async () => {
    const project = await scheduleProjectHearing(cw.project, await meetingOn(HEARING_ON))
    const others = await scheduleHearing(cw.variance, await meetingOn(LATER_ON))
    const subdivision = ref(cw.subdivision)
    const projectSet = (await noticeSetOf(project)).setId
    const othersSet = (await noticeSetOf(others)).setId
    expect(await refsBelongTo(db(), subdivision, noticeRefs([projectSet]))).toBe(true)
    expect(await refsBelongTo(db(), subdivision, noticeRefs([othersSet]))).toBe(false)
  })
})
