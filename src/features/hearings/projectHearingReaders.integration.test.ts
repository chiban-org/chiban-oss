import { describe, expect, it } from 'vitest'
import { loadHearingView } from '@/features/hearings/views'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadCasePanel } from '@/features/lifecycle/panel/casePanelView'
import { BOARD_DECISION_ROUTE } from '@/features/lifecycle/panel/moveRoutes'
import { refsBelongTo } from '@/features/lifecycle/store/refs'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import {
  at,
  consolidatedWorld,
  cw,
  HEARING_ON,
  LATER_ON,
  markHeld,
  meetingOn,
  noticeSetOf,
  scheduleHearing,
  scheduleProjectHearing,
} from '@/test/consolidatedHearingFixtures'
import type { TestDb } from '@/test/db'
import { postAction, submitPanelForm } from '@/test/panelForm'

const signal = new AbortController().signal

const PANEL_VOTE = {
  outcome: 'approved',
  voted_on: HEARING_ON,
  motion: 'Approve the variance as heard together with the subdivision',
  votes_for: '4',
  votes_against: '1',
  votes_abstain: '0',
  votes_recused: '0',
}

const DECISION = {
  votedOn: HEARING_ON,
  outcome: 'approved',
  motion: 'Move to approve the variance as heard together with the subdivision.',
  votes: [
    'Avery Stone: for',
    'Robin Vale: for',
    'Morgan Reed: for',
    'Casey Lund: for',
    'Drew Hale: against',
  ].join('\n'),
  findings: 'The proposal meets each criterion of the ordinance.',
}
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

  it("records a member's board decision citing the held project hearing", async () => {
    const hearing = await scheduleProjectHearing(cw.project, await meetingOn(HEARING_ON))
    await markHeld(hearing, HEARING_ON)
    const panel = await loadCasePanel(
      db(),
      ref(cw.variance),
      cw.world.staff,
      signal,
      at(HEARING_ON),
    )
    const decide = panel?.moves.find((m) => m.transitionKey === 'decide')
    const offered = decide?.fields.find((f) => f.key === 'hearing_id')
    expect(offered?.options?.map((o) => o.value)).toEqual([hearing])
    const generic = await submitPanelForm(
      db(),
      cw.world.staff,
      ref(cw.variance),
      'decide',
      { ...PANEL_VOTE, hearing_id: hearing },
      at(HEARING_ON),
    )
    expect(generic).toEqual({ ok: false, error: BOARD_DECISION_ROUTE })
    const { recordDecisionAction } = await import(
      '@/app/(staff)/staff/boards/hearings/decisionActions'
    )
    const recorded = await postAction(
      db(),
      cw.world.staff,
      recordDecisionAction,
      { ...DECISION, applicationId: cw.variance, hearingId: hearing },
      at(HEARING_ON),
    )
    expect(recorded).toMatchObject({ ok: true })
    const moves = await caseTransitionsFor(db(), ref(cw.variance))
    expect(moves.at(-1)?.payload).toMatchObject({ hearing_id: hearing })
    const view = await loadHearingView(db(), cw.world.staff, hearing, signal)
    expect(view?.decisionChoices.map((c) => c.applicationId)).toEqual([cw.subdivision])
  })
})
