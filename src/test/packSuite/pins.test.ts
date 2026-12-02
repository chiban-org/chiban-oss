import { describe, expect, it } from 'vitest'
import {
  caseSlug,
  pendingPinIssues,
  pinGuardMessage,
  pinPath,
  pinSetIssues,
  renderPin,
} from '@/test/packSuite/pins'

describe('pin text', () => {
  it('sorts rows, writes none for empty fields and ends in one newline', () => {
    expect(
      renderPin([
        {
          title: 'Clocks',
          rows: [
            ['Zoning decision', '2027-04-15', null],
            ['Appeal window', '2027-05-17', '2027-05-15'],
          ],
        },
      ]),
    ).toBe(
      '## Clocks\nAppeal window | 2027-05-17 | 2027-05-15\nZoning decision | 2027-04-15 | none\n',
    )
  })

  it('renders an unordered section identically for two different input orders', () => {
    const rows = [
      ['Zoning decision', '2027-04-15'],
      ['Appeal window', '2027-05-17'],
      ['Appeal window', '2027-05-15'],
    ]
    const forward = renderPin([{ title: 'Clocks', rows }])
    const backward = renderPin([{ title: 'Clocks', rows: [...rows].reverse() }])
    expect(backward).toBe(forward)
  })

  it('keeps ordered sections in the given order', () => {
    expect(
      renderPin([
        { title: 'Letter', ordered: true, rows: [['Town of Alder Pond'], ['Dear Applicant:']] },
      ]),
    ).toBe('## Letter\nTown of Alder Pond\nDear Applicant:\n')
  })

  it('names pin files by pack, scenario and case', () => {
    expect(pinPath('nh', 'decisions', 'Variance denied')).toMatch(
      /src\/test\/packSuite\/pins\/nh\/decisions--variance-denied\.txt$/,
    )
    expect(pinPath('nh', 'intake')).toMatch(/src\/test\/packSuite\/pins\/nh\/intake\.txt$/)
    expect(caseSlug('Subdivision denied, significant, filed')).toBe(
      'subdivision-denied-significant-filed',
    )
  })

  it('refuses a missing pin unless recording, and an oversized one always', () => {
    expect(pinGuardMessage('p.txt', false, false, 10)).toBe(
      'No pin at p.txt. Record pins on unmodified engine code with PACK_SUITE_RECORD=1.',
    )
    expect(pinGuardMessage('p.txt', true, false, 10)).toBeNull()
    expect(pinGuardMessage('p.txt', false, true, 251)).toBe(
      'p.txt would have 251 lines. Split this case.',
    )
    expect(pinGuardMessage('p.txt', true, false, 251)).toBe(
      'p.txt would have 251 lines. Split this case.',
    )
    expect(pinGuardMessage('p.txt', false, true, 250)).toBeNull()
  })

  it('names every recorded pin of a scenario that nothing rendered', () => {
    const files = [
      'dueDates--action-due.txt',
      'dueDates--exercise-by.txt',
      'dueDates--notice-lead.txt',
      'intake.txt',
      'notices--variance.txt',
    ]
    expect(pinSetIssues('dueDates', files, ['action due', 'notice lead'])).toEqual([
      'dueDates--exercise-by.txt is recorded but nothing rendered it.',
    ])
    expect(pinSetIssues('dueDates', files, ['action due', 'exercise by', 'notice lead'])).toEqual(
      [],
    )
    expect(pinSetIssues('intake', files, [undefined])).toEqual([])
  })

  it('refuses an empty rendered set', () => {
    expect(pinSetIssues('notices', ['notices--variance.txt'], [])).toEqual([
      'Nothing rendered a notices pin.',
      'notices--variance.txt is recorded but nothing rendered it.',
    ])
    expect(pinSetIssues('records', [], [])).toEqual(['Nothing rendered a records pin.'])
  })
})

describe('pending scenarios', () => {
  it('accepts an empty pending scenario only when no pin is recorded', () => {
    expect(pendingPinIssues('enforcement', ['labels.txt'], [])).toEqual([])
    expect(pendingPinIssues('enforcement', ['enforcement--x.txt'], [])).toEqual([
      'enforcement--x.txt is recorded but the scenario is pending.',
    ])
    expect(pendingPinIssues('enforcement', [], ['a case'])).toEqual([
      'enforcement is pending but names cases: a case.',
    ])
  })
})
