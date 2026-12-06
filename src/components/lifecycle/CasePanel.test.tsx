// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CsrfProvider } from '@/components/CsrfProvider'
import type { CasePanelView } from '@/features/lifecycle/panel/casePanelView'
import type { PanelMove } from '@/features/lifecycle/panel/panelMoves'
import type { CivilDate } from '@/types/civilDate'
import { CasePanel } from './CasePanel'

afterEach(cleanup)

const TODAY = '2027-03-10' as CivilDate

const RECOMMEND: PanelMove = {
  transitionKey: 'recommend',
  form: 'generic',
  label: 'Commission recommendation',
  dateKey: 'voted_on',
  outcomes: [
    { key: 'approved', label: 'Approval' },
    { key: 'denied', label: 'Disapproval' },
  ],
  fields: [
    { key: 'voted_on', label: 'Date of vote', type: 'date', required: true },
    {
      key: 'outcome',
      label: 'Outcome',
      type: 'select',
      required: true,
      options: [
        { value: 'approved', label: 'Approval' },
        { value: 'denied', label: 'Disapproval' },
      ],
    },
  ],
  defaults: { voted_on: TODAY },
  earliestOn: '2027-01-14' as CivilDate,
  latestOn: TODAY,
  hints: [],
  deciders: [],
}

const LATE: PanelMove = {
  ...RECOMMEND,
  transitionKey: 'final_action_late',
  label: 'Legislative body final action',
  hints: ['This replaces the outcome that became final by operation of law on June 8, 2027.'],
  deciders: [],
}

const PANEL: CasePanelView = {
  ref: { kind: 'application', id: 'a1' },
  rowVersion: 7,
  state: {
    key: 'commission_review',
    label: 'Commission review',
    localName: null,
    category: 'open',
  },
  substep: null,
  holds: [],
  clocks: [],
  links: [],
  moves: [RECOMMEND],
  history: [
    {
      id: 't1',
      text: 'Application complete, January 14, 2027.',
      effectiveOn: '2027-01-14' as CivilDate,
      superseded: false,
    },
  ],
  today: TODAY,
}

function show(panel: CasePanelView) {
  render(
    <CsrfProvider token="t">
      <CasePanel panel={panel} action={vi.fn()} />
    </CsrfProvider>,
  )
}

describe('the case panel', () => {
  it('offers a form for each listed move with its outcome choice', () => {
    show(PANEL)
    expect(screen.getByRole('button', { name: 'Record: Commission recommendation' })).toBeTruthy()
    expect(screen.getByRole('combobox', { name: /Outcome/ })).toBeTruthy()
    expect(screen.getByText('Application complete, January 14, 2027.')).toBeTruthy()
  })

  it('carries the row version it rendered in each form', () => {
    const { container } = render(
      <CsrfProvider token="t">
        <CasePanel panel={PANEL} action={vi.fn()} />
      </CsrfProvider>,
    )
    const sent = container.querySelector<HTMLInputElement>('input[name="expectedRowVersion"]')
    expect(sent?.value).toBe('7')
  })

  it('limits the date of the move to its range', () => {
    show(PANEL)
    const date = screen.getByLabelText<HTMLInputElement>(/Date of vote/)
    expect(date.min).toBe('2027-01-14')
    expect(date.max).toBe('2027-03-10')
    expect(date.value).toBe('2027-03-10')
  })

  it('shows only the state and history to a viewer who cannot record', () => {
    show({ ...PANEL, moves: [] })
    expect(screen.getByText('Commission review')).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('heads the panel with the name the town gave the state', () => {
    show({ ...PANEL, state: { ...PANEL.state, localName: 'Planning desk review' } })
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Planning desk review')
  })

  it('lists a late council vote with the hint that it replaces the outcome', () => {
    show({ ...PANEL, moves: [LATE] })
    expect(
      screen.getByRole('button', { name: 'Record: Legislative body final action' }),
    ).toBeTruthy()
    expect(
      screen.getByText(
        'This replaces the outcome that became final by operation of law on June 8, 2027.',
      ),
    ).toBeTruthy()
  })
})
