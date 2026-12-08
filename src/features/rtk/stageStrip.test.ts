import { describe, expect, it } from 'vitest'
import { type RequestStageInput, requestStages } from '@/features/rtk/stageStrip'
import type { CivilDate } from '@/types/civilDate'

const ON = '2026-11-03' as CivilDate
const STATED = { due: '2026-11-30' } as unknown as RequestStageInput['statedDue']

function input(patch: Partial<RequestStageInput>): RequestStageInput {
  return { stage: 'unanswered', statedDue: null, firstResponseOn: null, current: null, ...patch }
}

function summary(patch: Partial<RequestStageInput>): string[] {
  return requestStages(input(patch)).map(
    (s) => `${s.label}:${s.status}${s.overdue ? ':overdue' : ''}`,
  )
}

describe('request stage strip', () => {
  it('an open request is at Received with no time stated stage', () => {
    expect(summary({})).toEqual(['Received:current', 'Responded:upcoming', 'Closed:upcoming'])
  })

  it('an open request past its first response deadline is overdue at Received', () => {
    const current = { kind: 'overdue', dueOn: '2026-10-30', daysOverdue: 9 } as const
    expect(summary({ current: current as RequestStageInput['current'] })).toEqual([
      'Received:current:overdue',
      'Responded:upcoming',
      'Closed:upcoming',
    ])
  })

  it('a request due today is not overdue', () => {
    const current = { kind: 'due_today', dueOn: '2026-11-08' } as const
    expect(summary({ current: current as RequestStageInput['current'] })[0]).toBe(
      'Received:current',
    )
  })

  it('a time statement inserts Time stated as the current stage', () => {
    expect(summary({ stage: 'time_stated', statedDue: STATED, firstResponseOn: ON })).toEqual([
      'Received:done',
      'Time stated:current',
      'Responded:upcoming',
      'Closed:upcoming',
    ])
  })

  it('a responded request after a time statement keeps Time stated as done', () => {
    expect(summary({ stage: 'answered', statedDue: STATED, firstResponseOn: ON })).toEqual([
      'Received:done',
      'Time stated:done',
      'Responded:current',
      'Closed:upcoming',
    ])
  })

  it('a closed request is done throughout', () => {
    expect(summary({ stage: 'town_closed', firstResponseOn: ON })).toEqual([
      'Received:done',
      'Responded:done',
      'Closed:done',
    ])
  })

  it('a request closed without a response drops Responded', () => {
    expect(summary({ stage: 'town_closed' })).toEqual(['Received:done', 'Closed:done'])
  })

  it('withdrawn replaces the stages not reached', () => {
    expect(summary({ stage: 'requester_withdrew' })).toEqual(['Received:done', 'Withdrawn:current'])
    expect(
      summary({ stage: 'requester_withdrew', statedDue: STATED, firstResponseOn: ON }),
    ).toEqual(['Received:done', 'Time stated:done', 'Responded:done', 'Withdrawn:current'])
  })

  it('a request answered and then withdrawn keeps Responded before Withdrawn', () => {
    expect(summary({ stage: 'requester_withdrew', firstResponseOn: ON })).toEqual([
      'Received:done',
      'Responded:done',
      'Withdrawn:current',
    ])
  })

  it('a request with only an acknowledgement is at Acknowledged until a substantive response', () => {
    expect(
      summary({ stage: 'acknowledged', firstResponseOn: ON, firstResponseKind: 'acknowledged' }),
    ).toEqual(['Received:done', 'Acknowledged:current', 'Responded:upcoming', 'Closed:upcoming'])
    expect(
      summary({ stage: 'answered', firstResponseOn: ON, firstResponseKind: 'made_available' }),
    ).toEqual(['Received:done', 'Responded:current', 'Closed:upcoming'])
  })

  describe('after an acknowledgement', () => {
    const ACK = { acknowledgedOn: ON, firstResponseOn: ON }
    const LATER = '2026-11-10' as CivilDate

    it('a request acknowledged and then withdrawn ends at Acknowledged and Withdrawn', () => {
      expect(
        summary({ ...ACK, stage: 'requester_withdrew', firstResponseKind: 'acknowledged' }),
      ).toEqual(['Received:done', 'Acknowledged:done', 'Withdrawn:current'])
    })

    it('a request acknowledged and then closed ends at Acknowledged and Closed', () => {
      expect(summary({ ...ACK, stage: 'town_closed', firstResponseKind: 'acknowledged' })).toEqual([
        'Received:done',
        'Acknowledged:done',
        'Closed:done',
      ])
    })

    it('a time statement after the acknowledgement comes after Acknowledged', () => {
      expect(
        summary({
          ...ACK,
          stage: 'time_stated',
          statedDue: STATED,
          followUpOn: LATER,
          firstResponseKind: 'time_statement',
        }),
      ).toEqual([
        'Received:done',
        'Acknowledged:done',
        'Time stated:current',
        'Responded:upcoming',
        'Closed:upcoming',
      ])
    })

    it('a later response keeps Acknowledged and Time stated before Responded', () => {
      expect(
        summary({
          ...ACK,
          stage: 'answered',
          statedDue: STATED,
          followUpOn: LATER,
          firstResponseKind: 'made_available',
        }),
      ).toEqual([
        'Received:done',
        'Acknowledged:done',
        'Time stated:done',
        'Responded:current',
        'Closed:upcoming',
      ])
    })

    it('a request answered after the acknowledgement and withdrawn shows every step', () => {
      expect(
        summary({
          ...ACK,
          stage: 'requester_withdrew',
          followUpOn: LATER,
          firstResponseKind: 'denied',
        }),
      ).toEqual(['Received:done', 'Acknowledged:done', 'Responded:done', 'Withdrawn:current'])
    })
  })
})
