import { describe, expect, it } from 'vitest'
import { packById, withPackForTest } from '@/features/packs/registry'
import { XX_PACK } from '@/test/packs/xx'
import { boardMeetingRow } from './boardRequirements'
import type { PlanActionKind, PlanBoard } from './plan/planTypes'

const ZONING: PlanBoard = {
  boardKind: 'zba',
  acceptance: 'hearing_opens',
  boardName: 'Zoning Board',
  missingBoard: null,
  acceptanceMeetingId: null,
  acceptanceDate: null,
  acceptanceText: null,
  meetings: [],
  today: '2026-11-06',
}

const ABILITIES: ReadonlySet<PlanActionKind> = new Set(['set_board_meeting', 'record_board_vote'])

describe('the meeting row of a filed application', () => {
  it('stays open after an acceptance meeting was set on the older path', () => {
    const row = boardMeetingRow(
      { ...ZONING, acceptanceMeetingId: 'm1', acceptanceDate: '2026-11-25' },
      ABILITIES,
    )
    expect(row).toMatchObject({ done: false, action: { kind: 'set_board_meeting' } })
  })
})

describe('the meeting row of a board whose function is appeals', () => {
  it('is a one-step hearing on any pack', () => {
    const nhRow = withPackForTest(packById('nh'), () => boardMeetingRow(ZONING, ABILITIES))
    const xxRow = withPackForTest(XX_PACK, () =>
      boardMeetingRow({ ...ZONING, boardKind: 'review_panel' }, ABILITIES),
    )
    expect(xxRow.key).toBe(nhRow.key)
    expect(xxRow.task).toBe(nhRow.task)
  })
})
