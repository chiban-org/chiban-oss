import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { setActivePackForTest } from '@/features/packs/registry'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import { XX_MA_TYPE } from '@/test/packs/xx/mapAmendmentRules'
import type { CivilDate } from '@/types/civilDate'
import { meetingDeadline } from './meetingDeadline'
import { type PlanView, planWork } from './workPlan'
import type { PlanBoard } from './workPlanTypes'

const COMMISSION = {
  ruleKey: 'xx.ma.commission',
  ruleLabel: 'Commission recommendation',
  status: 'running' as const,
  daysRemaining: 40,
  currentDue: { value: '2027-03-15' as CivilDate },
}

const LAND_BOARD: PlanBoard = {
  boardKind: 'land_board',
  acceptance: 'staff',
  boardName: 'Land Board',
  missingBoard: null,
  acceptanceMeetingId: null,
  acceptanceDate: null,
  acceptanceText: null,
  meetings: [],
  today: '2027-01-20',
}

function filed(): PlanView {
  return {
    state: 'submitted',
    isBuildingPermit: false,
    classification: XX_MA_TYPE.classification,
    completedDate: null,
    nextTransitions: ['withdrawn'],
    allowedMoves: ['withdrawn'],
    gates: [],
    gatesAhead: [],
    allowsDirectIssue: false,
    clocks: [COMMISSION],
    regionalImpact: { applies: false, answer: null, notices: [] },
  } as unknown as PlanView
}

beforeAll(() => setActivePackForTest(XX_MAP_AMENDMENT))
afterAll(() => setActivePackForTest(null))

describe('the work plan of a filed application staff accept as complete', () => {
  it('asks for the completeness step and no hearing meeting', () => {
    const plan = planWork(filed(), LAND_BOARD, {
      reviewers: 0,
      abilities: new Set(['mark_complete', 'set_board_meeting']),
      responsible: 'Sam Clerk',
    })
    const keys = plan.groups.flatMap((g) => g.rows.map((r) => r.key))
    expect(keys).toContain('completeness')
    expect(keys).not.toContain('board.meeting')
    expect(plan.now?.action).toEqual({ kind: 'mark_complete' })
  })

  it('holds the meeting picker to no vote deadline', () =>
    expect(meetingDeadline([COMMISSION as never], LAND_BOARD)).toBeNull())
})
