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
    fireEvent.change(screen.getByLabelText('Takes effect on'), {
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
    fireEvent.change(screen.getByLabelText('Takes effect on'), {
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

  it('asks for no effective date on a setting no case resolves', () => {
    renderEditor('payment_settings', () => Promise.resolve({ ok: true, message: 'Done.' }))
    expect(screen.queryByLabelText('Takes effect on')).toBeNull()
  })
})
