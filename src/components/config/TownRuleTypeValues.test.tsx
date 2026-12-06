// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TownRuleEditor } from '@/components/config/TownRuleEditor'

afterEach(cleanup)

const RULE = {
  label: 'Days to review a building permit',
  policy: 'The town chooses. Default 30.',
  unit: 'days',
  min: 5,
  max: 90,
  citation: { label: 'Vellmora Permit Act 22', url: null },
}
const TYPES = [
  { key: 'XB', label: 'New build' },
  { key: 'XT', label: 'Tenant fit-out' },
]

describe('TownRuleEditor value per application type', () => {
  it('offers a value for each application type when a rule is scoped by type', () => {
    render(
      <TownRuleEditor
        body={{ ruleKey: 'xx.bp.review_days', value: 30, byApplicationType: { XT: 45 } }}
        onChange={vi.fn()}
        errors={{}}
        rule={{ ...RULE, scopedByType: true }}
        applicationTypes={TYPES}
      />,
    )
    expect(screen.getByLabelText<HTMLInputElement>('Tenant fit-out, in days').value).toBe('45')
    expect(screen.getByLabelText<HTMLInputElement>('New build, in days').value).toBe('')
  })

  it('records a typed value by type key and drops it when emptied', () => {
    const onChange = vi.fn()
    render(
      <TownRuleEditor
        body={{ ruleKey: 'xx.bp.review_days', value: 30, byApplicationType: { XT: 45 } }}
        onChange={onChange}
        errors={{}}
        rule={{ ...RULE, scopedByType: true }}
        applicationTypes={TYPES}
      />,
    )
    fireEvent.change(screen.getByLabelText('New build, in days'), { target: { value: '20' } })
    expect(onChange).toHaveBeenLastCalledWith({
      ruleKey: 'xx.bp.review_days',
      value: 30,
      byApplicationType: { XT: 45, XB: 20 },
    })
    fireEvent.change(screen.getByLabelText('Tenant fit-out, in days'), { target: { value: '' } })
    expect(onChange).toHaveBeenLastCalledWith({ ruleKey: 'xx.bp.review_days', value: 30 })
  })

  it('shows no per-type values for a rule no clock scopes', () => {
    render(
      <TownRuleEditor
        body={{ ruleKey: 'xx.bp.review_days', value: 30 }}
        onChange={vi.fn()}
        errors={{}}
        rule={RULE}
        applicationTypes={TYPES}
      />,
    )
    expect(screen.queryByText('Value for an application type')).toBeNull()
  })
})
