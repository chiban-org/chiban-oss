// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { DecisionFields } from './DecisionFields'

afterEach(cleanup)

function outcomes(): string[] {
  return within(screen.getByLabelText(/^Outcome/))
    .getAllByRole('option')
    .map((o) => o.textContent)
}

describe('the decision outcome', () => {
  it('offers the three decisions by default', () => {
    render(<DecisionFields seated={[]} today="2027-04-14" />)
    expect(outcomes()).toEqual(['Approved', 'Approved with conditions', 'Denied'])
  })

  it('offers no majority and says what the vote needs when the move allows it', () => {
    render(
      <DecisionFields
        seated={[]}
        today="2027-04-14"
        vote={{
          noMajority: true,
          votesNeeded: 'three quarters of the body',
          directedConditions: [],
        }}
      />,
    )
    expect(outcomes()).toEqual(['Approved', 'Approved with conditions', 'Denied', 'No majority'])
    expect(screen.getByText(/This vote needs three quarters of the body\./)).toBeTruthy()
  })

  it('lists the conditions a linked decision directs the vote to adopt', () => {
    render(
      <DecisionFields
        seated={[]}
        today="2027-04-14"
        vote={{
          noMajority: false,
          votesNeeded: null,
          directedConditions: ['Submit a drainage plan.', 'Keep a buffer.'],
        }}
      />,
    )
    expect(
      screen.getByText(
        /The linked decision sets these conditions, which this vote must adopt: Submit a drainage plan\. Keep a buffer\./,
      ),
    ).toBeTruthy()
  })
})
