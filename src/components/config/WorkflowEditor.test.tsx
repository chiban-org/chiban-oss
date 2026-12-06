// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CsrfProvider } from '@/components/CsrfProvider'
import { WorkflowEditor } from '@/components/config/WorkflowEditor'
import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import type { Lifecycle } from '@/features/packs/schema/lifecycle'
import { boardTypeBody } from '@/test/boardFixtures'
import { XX_OPTIONAL_LIFECYCLE } from '@/test/packs/xx/optionalStateLifecycle'
import { XX_PERMIT_LIFECYCLE } from '@/test/packs/xx/permitLifecycle'

afterEach(cleanup)

const BOARD = {
  label: 'Variance',
  directIssueAllowed: false,
  requiredSubsteps: [{ state: 'under_review' as const, key: 'hearing' }],
}
const PERMIT = { label: 'Building permit', directIssueAllowed: true, requiredSubsteps: [] }

const PACK_SWITCHES = [
  { key: 'xx.direct_issue', label: 'Issue at the counter', default: false },
  { key: 'xx.site_visit_skippable', label: 'Site visit may be skipped', default: false },
]

function renderEditor(
  body: ApplicationTypeBody,
  classification = BOARD,
  lifecycle: Lifecycle | null = null,
) {
  render(
    <CsrfProvider token="t1">
      <WorkflowEditor
        typeKey="VAR"
        initialBody={body}
        classification={classification}
        lifecycle={lifecycle}
        packSwitches={PACK_SWITCHES}
        previewDeterminations={[{ key: 'nh.regional_impact', label: 'Regional impact' }]}
        saveAction={vi.fn()}
        publishAction={vi.fn()}
        previewAction={vi.fn()}
      />
    </CsrfProvider>,
  )
}

const variance = () => boardTypeBody('nh.zba_variance', 'VAR', 'VAR')

function hiddenBody(): { workflow: ApplicationTypeBody['workflow'] } {
  const input = document.querySelector<HTMLInputElement>('input[name="body"]')
  return JSON.parse(input?.value ?? '{}') as { workflow: ApplicationTypeBody['workflow'] }
}

describe('WorkflowEditor', () => {
  it('shows the reviewer sign-off box checked when the field is absent and writes false when cleared', () => {
    renderEditor(boardTypeBody('nh.zba_variance', 'VAR', 'VAR'), PERMIT)
    const box = screen.getByLabelText('A reviewer must sign off before the decision')
    expect(box.getAttribute('aria-checked')).toBe('true')
    fireEvent.click(box)
    expect(hiddenBody().workflow.reviewRequired).toBe(false)
  })

  it('lists the steps under each state', () => {
    renderEditor(variance())
    expect(
      screen.getAllByLabelText('Step name').map((i) => (i as HTMLInputElement).value),
    ).toContain('Hearing')
  })

  it('hides the direct issue toggle for a board proceeding and says why', () => {
    renderEditor(variance())
    expect(screen.queryByLabelText('Staff may issue directly at the counter')).toBeNull()
    expect(screen.getByText('This kind of proceeding always goes through the board.')).toBeTruthy()
  })

  it('shows the direct issue toggle for a permit', () => {
    renderEditor(boardTypeBody('nh.zba_variance', 'VAR', 'VAR'), PERMIT)
    expect(screen.getByLabelText('Staff may issue directly at the counter')).toBeTruthy()
  })

  it('adding a step puts it in the posted body', () => {
    renderEditor(variance())
    const before = hiddenBody().workflow.substeps.length
    fireEvent.click(screen.getAllByRole('button', { name: 'Add a step' })[0] as HTMLElement)
    expect(hiddenBody().workflow.substeps.length).toBe(before + 1)
  })

  it('removing the hearing step shows the issue beside its state in words', () => {
    renderEditor(variance())
    const row = screen
      .getAllByLabelText('Step name')
      .findIndex((i) => (i as HTMLInputElement).value === 'Hearing')
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove' })[row] as HTMLElement)
    expect(screen.getByRole('alert').textContent).toBe(
      'Under review needs a Hearing step for this kind of proceeding.',
    )
  })

  it('renaming a step derives its key from the name', () => {
    renderEditor(variance())
    const input = screen
      .getAllByLabelText('Step name')
      .find((i) => (i as HTMLInputElement).value === 'Deliberation') as HTMLElement
    fireEvent.change(input, { target: { value: 'Site walk' } })
    expect(
      hiddenBody().workflow.substeps.some((s) => s.key === 'site_walk' && s.label === 'Site walk'),
    ).toBe(true)
  })

  it('moving a step down reorders it', () => {
    renderEditor(variance())
    const labels = () =>
      hiddenBody()
        .workflow.substeps.filter((s) => s.state === 'under_review')
        .map((s) => s.label)
    expect(labels()).toEqual(['Hearing', 'Deliberation'])
    const hearingRow = screen
      .getAllByLabelText('Step name')
      .findIndex((i) => (i as HTMLInputElement).value === 'Hearing')
    fireEvent.click(screen.getAllByRole('button', { name: 'Move down' })[hearingRow] as HTMLElement)
    expect(labels()).toEqual(['Deliberation', 'Hearing'])
  })

  it('offers publish, save draft, and preview with publish as the one filled action', () => {
    renderEditor(variance())
    const publish = screen.getByRole('button', { name: 'Put into use' })
    expect(publish.getAttribute('data-variant')).not.toBe('outline')
    expect(screen.getByRole('button', { name: 'Save draft' }).getAttribute('data-variant')).toBe(
      'outline',
    )
    expect(screen.getByRole('button', { name: 'Preview' }).getAttribute('data-variant')).toBe(
      'outline',
    )
  })

  describe('on a pack lifecycle', () => {
    const OPEN = { label: 'Optional states case', directIssueAllowed: false, requiredSubsteps: [] }
    const renderLifecycle = () => {
      const base = boardTypeBody('nh.zba_variance', 'OPT', 'OPT')
      renderEditor(
        { ...base, workflow: { ...base.workflow, substeps: [] } },
        OPEN,
        XX_OPTIONAL_LIFECYCLE,
      )
    }

    it('has a fieldset for each state that is not final, with its label', () => {
      renderLifecycle()
      const names = screen
        .getAllByRole('group')
        .map((g) => g.querySelector('legend')?.textContent ?? '')
      expect(names).toEqual(
        expect.arrayContaining(['Submitted', 'Staff review', 'Site visit', 'Under review']),
      )
      expect(names).not.toContain('Decided')
      expect(names).not.toContain('Withdrawn')
    })

    it('shows a toggle on an optional state and writes the choice into the body', () => {
      renderLifecycle()
      fireEvent.click(screen.getByLabelText('Use the Staff review state'))
      expect(hiddenBody().workflow.optionalStates).toEqual({ staff_review: false })
    })

    it('shows no toggle on a state the pack does not make optional', () => {
      renderLifecycle()
      expect(screen.queryByLabelText('Use the Under review state')).toBeNull()
    })

    it('writes the name the town uses for a state into the body', () => {
      renderLifecycle()
      fireEvent.change(screen.getByLabelText('Name for Staff review in this town'), {
        target: { value: 'Desk check' },
      })
      expect(hiddenBody().workflow.localNames).toEqual({ staff_review: 'Desk check' })
    })

    it('shows a switch the lifecycle uses with its pack label', () => {
      renderLifecycle()
      fireEvent.click(screen.getByLabelText('Site visit may be skipped'))
      expect(hiddenBody().workflow.switches).toEqual({ 'xx.site_visit_skippable': true })
    })

    it('shows no counter issue checkbox when the lifecycle has no direct issue switch', () => {
      renderLifecycle()
      expect(screen.queryByLabelText('Issue at the counter')).toBeNull()
      expect(screen.queryByLabelText('Staff may issue directly at the counter')).toBeNull()
    })

    it('offers the counter issue switch only where the kind of proceeding allows it', () => {
      const base = boardTypeBody('nh.zba_variance', 'CTR', 'CTR')
      const body = { ...base, workflow: { ...base.workflow, substeps: [] } }
      renderEditor(body, { ...PERMIT, directIssueAllowed: false }, XX_PERMIT_LIFECYCLE)
      expect(screen.queryByLabelText('Issue at the counter')).toBeNull()
      cleanup()
      renderEditor(body, PERMIT, XX_PERMIT_LIFECYCLE)
      fireEvent.click(screen.getByLabelText('Issue at the counter'))
      expect(hiddenBody().workflow).toMatchObject({
        allowsDirectIssue: true,
        switches: { 'xx.direct_issue': true },
      })
    })

    it('says why a switched-off state with no way around it cannot be published', () => {
      renderLifecycle()
      fireEvent.click(screen.getByLabelText('Use the Site visit state'))
      expect(screen.getByRole('alert').textContent).toBe(
        'Site visit cannot be switched off: the state pack declares no way around it.',
      )
    })
  })
})
