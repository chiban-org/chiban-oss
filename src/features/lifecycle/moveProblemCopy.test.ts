import { describe, expect, it } from 'vitest'
import { moveProblemCopy } from './moveProblemCopy'

describe('the refusal wording of an election', () => {
  it.each([
    [
      'election_version_out_of_range',
      'Choose a version in force between the vesting date and the decision.',
    ],
    ['election_not_opted_in', 'This vesting right does not allow a later version.'],
    ['election_not_vested', 'Nothing on this application vests that setting.'],
    ['election_record_not_active', 'Choose a vesting right that is still in force.'],
    ['election_choice_invalid', 'Choose one version for each setting.'],
    [
      'election_fees_incomplete',
      'The fee under that version cannot be worked out yet. Issue the abutter list or enter what the fee needs first.',
    ],
  ])('words %s for the staff panel', (code, copy) => {
    expect(moveProblemCopy(code)).toBe(copy)
  })
})
