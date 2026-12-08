import { describe, expect, it } from 'vitest'
import { hearingParticipantsProblem } from '@/features/lifecycle/steps/hearingStep'
import { commentPeriodProblem } from '@/features/lifecycle/vocabulary/caseFacts/commentPeriodStep'
import { participantLines, sameParticipant } from './participantLines'

describe('participant lines', () => {
  it('reads a name with an optional address and how or when the person took part', () => {
    expect(
      participantLines(
        'Robin Vale | oral\n\nDana Holt | 12 Shore Road | WRITTEN\nCasey Lund | 2027-02-03',
      ),
    ).toEqual({
      ok: true,
      value: [
        { name: 'Robin Vale', address: null, mode: 'oral', on: null },
        { name: 'Dana Holt', address: '12 Shore Road', mode: 'written', on: null },
        { name: 'Casey Lund', address: null, mode: null, on: '2027-02-03' },
      ],
    })
  })

  it.each([
    ['a bare name', 'Robin Vale'],
    ['an unknown way of taking part', 'Robin Vale | shouted'],
    ['an impossible date', 'Robin Vale | 2027-02-30'],
    ['an empty name', ' | oral'],
    ['too many parts', 'Robin Vale | a | b | oral'],
  ])('refuses %s', (_name, text) => {
    expect(participantLines(text)).toEqual({ ok: false, error: 'participant_line_invalid' })
  })

  it('compares names trimmed and case-folded', () => {
    expect(sameParticipant('  casey LUND ', 'Casey Lund')).toBe(true)
    expect(sameParticipant('Casey Lunde', 'Casey Lund')).toBe(false)
  })

  it('asks a hearing for oral or written, and a comment period for dates inside it', () => {
    expect(hearingParticipantsProblem(undefined)).toBeNull()
    expect(hearingParticipantsProblem('Robin Vale | oral')).toBeNull()
    expect(hearingParticipantsProblem('Robin Vale | 2027-02-03')).toBe('participant_line_invalid')
    const period = { opened_on: '2027-01-27', closes_on: '2027-02-10' }
    expect(commentPeriodProblem({ ...period, comments: 'Casey Lund | 2027-02-10' })).toBeNull()
    expect(commentPeriodProblem({ ...period, comments: 'Casey Lund | 2027-01-26' })).toBe(
      'comment_outside_period',
    )
    expect(commentPeriodProblem({ ...period, comments: 'Casey Lund | oral' })).toBe(
      'participant_line_invalid',
    )
    expect(commentPeriodProblem({ opened_on: '2027-02-10', closes_on: '2027-01-27' })).toBe(
      'comment_period_reversed',
    )
  })
})
