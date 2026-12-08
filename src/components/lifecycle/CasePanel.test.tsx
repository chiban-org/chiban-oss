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

function show(panel: CasePanelView, ownPage = false) {
  render(
    <CsrfProvider token="t">
      <CasePanel panel={panel} action={vi.fn()} ownPage={ownPage} />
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

const RECORDS: CasePanelView = {
  ...PANEL,
  ref: { kind: 'records_request', id: 'r1' },
  clocks: [
    {
      label: 'Records request answered promptly',
      due: null,
      target: '2027-01-19' as CivilDate,
      status: 'running',
    },
    {
      label: 'Time the town stated it needs',
      due: '2027-02-01' as CivilDate,
      target: null,
      status: 'running',
    },
  ],
}

describe('the case panel of another case kind', () => {
  it('shows a clock with no due date with the town target', () => {
    show(RECORDS)
    const list = screen.getByRole('list', { name: 'Clocks' })
    expect(list.textContent).toContain(
      'Records request answered promptly: No fixed date. Town target January 19, 2027',
    )
    expect(list.textContent).toContain('Time the town stated it needs: February 1, 2027')
  })

  it('shows an owned move as a pointer with no form', () => {
    show({
      ...RECORDS,
      moves: [{ ...RECOMMEND, ownedBy: 'Record the response from the request page.' }],
    })
    expect(screen.getByText('Record the response from the request page.')).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('leaves an owned move out on the page that records it', () => {
    show(
      {
        ...RECORDS,
        moves: [{ ...RECOMMEND, ownedBy: 'Record the response from the request page.' }],
      },
      true,
    )
    expect(screen.queryByText('Record the response from the request page.')).toBeNull()
    expect(screen.queryByRole('region', { name: RECOMMEND.label })).toBeNull()
  })

  it('leaves the clocks of an application to the application page', () => {
    show({ ...PANEL, clocks: RECORDS.clocks })
    expect(screen.queryByRole('list', { name: 'Clocks' })).toBeNull()
  })

  it('names the board a case fact sets to decide the case', () => {
    show({ ...PANEL, authority: { key: 'review_panel', label: 'Vellmora Review Panel' } })
    expect(screen.getByText('Decided by Vellmora Review Panel')).toBeTruthy()
  })

  it('names no deciding board when the state sets none by a case fact', () => {
    show(PANEL)
    expect(screen.queryByText(/^Decided by/)).toBeNull()
  })
})
