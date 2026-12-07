// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ConfigEditorForm } from '@/components/config/ConfigEditorForm'
import type { ConfigKind } from '@/features/config/kindNames'
import { skeletonBody } from '@/features/config/skeletons'
import type { ActionResult } from '@/server/actionRunner'

afterEach(cleanup)

vi.mock('@/features/auth/csrfRefresh', () => ({ ensureCsrfAction: () => Promise.resolve('tok') }))

const context = {
  packRules: [],
  classifications: [],
  mergeFields: [],
  boards: [],
  reviewers: [],
  townRules: {},
}

function renderEditor(kind: ConfigKind, publish: (formData: FormData) => Promise<ActionResult>) {
  const key = kind === 'payment_settings' ? 'default' : 'fees'
  render(
    <ConfigEditorForm
      kind={kind}
      configKey={key}
      initialBody={skeletonBody(kind, key)}
      resetKey="v1"
      context={context}
      saveAction={publish}
      publishAction={publish}
    />,
  )
}

describe('the effective date on the settings publish form', () => {
  it('posts the date a fee schedule takes effect with the version', async () => {
    const posted: FormData[] = []
    renderEditor('fee_schedule', (formData) => {
      posted.push(formData)
      return Promise.resolve({ ok: true, message: 'Put version 1 into use.' })
    })
    fireEvent.change(screen.getByLabelText('Effective date'), {
      target: { value: '2027-05-01' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Put into use' }))
    fireEvent.click(screen.getByRole('button', { name: 'Put into use now' }))
    await waitFor(() => expect(posted).toHaveLength(1))
    expect(posted[0]?.get('effectiveOn')).toBe('2027-05-01')
  })

  it('keeps the effective date after a refused publish', async () => {
    const posted: FormData[] = []
    renderEditor('fee_schedule', (formData) => {
      posted.push(formData)
      return Promise.resolve(
        posted.length === 1
          ? { ok: false, error: 'This version cannot be put into use yet.' }
          : { ok: true, message: 'Put version 1 into use.' },
      )
    })
    fireEvent.change(screen.getByLabelText('Effective date'), {
      target: { value: '2027-05-01' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Put into use' }))
    fireEvent.click(screen.getByRole('button', { name: 'Put into use now' }))
    await waitFor(() => expect(posted).toHaveLength(1))
    await waitFor(() =>
      expect(screen.getByText('This version cannot be put into use yet.')).toBeTruthy(),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Put into use' }))
    fireEvent.click(screen.getByRole('button', { name: 'Put into use now' }))
    await waitFor(() => expect(posted).toHaveLength(2))
    expect(posted[1]?.get('effectiveOn')).toBe('2027-05-01')
  })

  it('keeps the effective date when saving the first draft reloads the versions', async () => {
    const posted: FormData[] = []
    const post = (formData: FormData) => {
      posted.push(formData)
      return Promise.resolve({ ok: true as const, message: 'Done.' })
    }
    const editor = (resetKey: string) => (
      <ConfigEditorForm
        kind="fee_schedule"
        configKey="fees"
        initialBody={skeletonBody('fee_schedule', 'fees')}
        resetKey={resetKey}
        context={context}
        saveAction={post}
        publishAction={post}
      />
    )
    const view = render(editor('v1:published'))
    fireEvent.change(screen.getByLabelText('Effective date'), { target: { value: '2027-05-01' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }))
    await waitFor(() => expect(posted).toHaveLength(1))
    view.rerender(editor('v1:published,v2:draft'))
    expect(screen.getByLabelText<HTMLInputElement>('Effective date').value).toBe('2027-05-01')
  })

  it('clears the effective date once the version is in use', async () => {
    renderEditor('fee_schedule', () =>
      Promise.resolve({ ok: true, message: 'Put version 2 into use.' }),
    )
    fireEvent.change(screen.getByLabelText('Effective date'), { target: { value: '2027-05-01' } })
    fireEvent.click(screen.getByRole('button', { name: 'Put into use' }))
    fireEvent.click(screen.getByRole('button', { name: 'Put into use now' }))
    await waitFor(() =>
      expect(screen.getByLabelText<HTMLInputElement>('Effective date').value).toBe(''),
    )
  })

  it('asks for no effective date on a setting no case resolves', () => {
    renderEditor('payment_settings', () => Promise.resolve({ ok: true, message: 'Done.' }))
    expect(screen.queryByLabelText('Effective date')).toBeNull()
  })
})
