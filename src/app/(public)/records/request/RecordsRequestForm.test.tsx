// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CsrfProvider } from '@/components/CsrfProvider'
import { packById, setActivePackForTest } from '@/features/packs/registry'
import { residencyQuestion } from '@/features/rtk/residency'
import { XX_RESIDENCY } from '@/test/packs/xx/residency'
import { RecordsRequestForm } from './RecordsRequestForm'

vi.mock('./actions', () => ({ submitRecordsRequestAction: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }))

afterEach(cleanup)

function emailField(): HTMLInputElement {
  return screen.getByLabelText<HTMLInputElement>(/Your email/)
}

describe('the public records request form', () => {
  it('fills in the email of a signed-in resident', () => {
    render(
      <CsrfProvider token="t1">
        <RecordsRequestForm email="wren.ashby@fernhollow.example" />
      </CsrfProvider>,
    )
    expect(emailField().value).toBe('wren.ashby@fernhollow.example')
  })

  it('leaves the email empty for a visitor who is not signed in', () => {
    render(
      <CsrfProvider token="t1">
        <RecordsRequestForm email={null} />
      </CsrfProvider>,
    )
    expect(emailField().value).toBe('')
  })
})

describe('the residency question on the public form', () => {
  afterEach(() => setActivePackForTest(null))

  const renderWith = (residency: Parameters<typeof RecordsRequestForm>[0]['residency']) =>
    render(
      <CsrfProvider token="t1">
        <RecordsRequestForm email={null} residency={residency} />
      </CsrfProvider>,
    )

  it('shows no residency question under a pack with no rule', () => {
    setActivePackForTest(packById('nh'))
    const question = residencyQuestion()
    renderWith(question === null ? null : { question, required: false })
    expect(screen.queryByLabelText(/Which of these describes you/)).toBeNull()
  })

  it('asks the cited question with None of these last and marks it required when the town does', () => {
    setActivePackForTest(XX_RESIDENCY)
    const question = residencyQuestion()
    if (question === null) throw new Error('no question')
    renderWith({ question, required: true })
    const select = screen.getByLabelText<HTMLSelectElement>(
      /Which of these describes you\? \(Vellmora Records Act 8\)/,
    )
    expect(select.required).toBe(true)
    expect([...select.options].map((o) => o.text).at(-1)).toBe('None of these')
  })
})
