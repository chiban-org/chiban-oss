import { describe, expect, it } from 'vitest'
import type { CaseCitationView } from '@/features/citations/citationPlan'
import { stagedView } from '@/test/citationViews'
import { citationActionsFor } from './citationPanelActions'

function view(hearing: Record<string, unknown> | null): CaseCitationView {
  return stagedView({
    citation: { id: 'ct1', status: 'hearing_requested' },
    hearing:
      hearing === null
        ? null
        : {
            id: 'h1',
            status: 'scheduled',
            noticeSentOn: null,
            noticeDue: { due: '2027-04-06' },
            meetingDate: '2027-04-13',
            meetingStatus: 'scheduled',
            ...hearing,
          },
    finalOrder: null,
  }) as unknown as CaseCitationView
}

const MOVE = { kind: 'schedule_citation_hearing', citationId: 'ct1' }

describe('the citation panel forms', () => {
  it('offers to move a scheduled hearing whose notice went out late', () => {
    expect(citationActionsFor(view({ noticeSentOn: '2027-04-08' }))).toContainEqual(MOVE)
  })

  it('offers to move a scheduled hearing before its notice is sent', () => {
    expect(citationActionsFor(view({}))).toContainEqual(MOVE)
  })

  it('offers to schedule when no hearing is set', () => {
    expect(citationActionsFor(view(null))).toContainEqual(MOVE)
  })
})
