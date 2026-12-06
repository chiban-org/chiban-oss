// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CsrfProvider } from '@/components/CsrfProvider'
import type { PanelMove } from '@/features/lifecycle/panel/panelMoves'
import type { PlanFormInput } from './planActionForm'

vi.mock('./actions', () => ({ transitionAction: vi.fn(), setSubstepAction: vi.fn() }))
vi.mock('./caseMoveActions', () => ({
  recordMoveAction: vi.fn(() => Promise.resolve({ ok: true, message: '' })),
  staffDecisionAction: vi.fn(),
}))
vi.mock('./buildingActions', () => ({}))
vi.mock('./clockFeeActions', () => ({}))
vi.mock('../../boards/actions', () => ({}))
vi.mock('../../reviews/actions', () => ({}))
vi.mock('@/app/(staff)/staff/payments/actions', () => ({}))

const { PlanActionForm } = await import('./planActionForm')

afterEach(cleanup)

const CLOSE: PanelMove = {
  transitionKey: 'close',
  form: 'generic',
  label: 'Close',
  dateKey: 'acted_on',
  outcomes: [],
  fields: [],
  defaults: {},
  earliestOn: null,
  latestOn: '2027-04-20',
  hints: [],
  deciders: [],
} as unknown as PanelMove

function show() {
  const input = {
    view: { id: 'a1', number: 'BX-2027-0001' },
    caseSections: {
      panel: { ref: { kind: 'application', id: 'a1' }, rowVersion: 5, moves: [CLOSE] },
    },
  } as unknown as PlanFormInput
  render(
    <CsrfProvider token="t">
      <PlanActionForm
        action={{ kind: 'move', transitionKey: 'close', ends: true }}
        input={input}
        primary
        task="Close the permit"
      />
    </CsrfProvider>,
  )
}

describe('a move that ends the case, hosted in Do this now', () => {
  it('asks before it ends the application', async () => {
    show()
    fireEvent.click(screen.getByRole('button', { name: 'Close the permit' }))
    const dialog = await screen.findByRole('dialog', { name: 'Close BX-2027-0001?' })
    expect(dialog.textContent).toContain('This ends the application. It cannot be undone.')
  })
})
