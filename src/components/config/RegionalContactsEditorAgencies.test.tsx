// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RegionalContactsEditor } from '@/components/config/RegionalContactsEditor'
import { PackTextProvider } from '@/components/PackTextProvider'
import { EMPTY_REGIONAL_CONTACTS } from '@/features/boards/regionalContactsSchema'
import { NEUTRAL_PACK_TEXT } from '@/features/packs/neutralPackText'
import { packById } from '@/features/packs/registry'

afterEach(cleanup)

const MAINE_AGENCIES = packById('me').manifest.agencyRecipients.map((a) => ({
  key: a.key,
  label: a.label,
  scope: 'regional' as const,
}))

const stored = {
  ...EMPTY_REGIONAL_CONTACTS,
  agencies: {
    me_dep: { name: 'Fictional Regional Office', mailingAddress: '17 Example Lane' },
  },
}

describe('regional contacts editor with server-supplied agencies', () => {
  it('shows and edits the agencies it is given under the default pack selection', () => {
    const onChange = vi.fn()
    render(
      <PackTextProvider value={NEUTRAL_PACK_TEXT}>
        <RegionalContactsEditor body={stored} agencies={MAINE_AGENCIES} onChange={onChange} />
      </PackTextProvider>,
    )
    expect(screen.queryByText('NH Department of Environmental Services')).toBeNull()
    const maine = screen.getByRole('group', {
      name: 'Maine Department of Environmental Protection',
    })
    const name = within(maine).getByLabelText('Name')
    expect((name as HTMLInputElement).value).toBe('Fictional Regional Office')
    fireEvent.change(name, { target: { value: 'Fictional Field Office' } })
    expect(onChange.mock.calls[0]?.[0].agencies).toEqual({
      me_dep: { name: 'Fictional Field Office', mailingAddress: '17 Example Lane' },
    })
  })

  it('puts a local official in its own group with neutral wording', () => {
    render(
      <PackTextProvider value={NEUTRAL_PACK_TEXT}>
        <RegionalContactsEditor
          body={EMPTY_REGIONAL_CONTACTS}
          agencies={[
            ...MAINE_AGENCIES,
            { key: 'administrative_official', label: 'Administrative official', scope: 'local' },
          ]}
          onChange={vi.fn()}
        />
      </PackTextProvider>,
    )
    const local = screen.getByRole('region', { name: 'Local officials' })
    expect(within(local).getByRole('group', { name: 'Administrative official' })).toBeTruthy()
    expect(local.textContent).toContain(
      'Chiban sends notice to each of these whenever a notice names them.',
    )
    expect(local.textContent).not.toContain('beyond the town')
    expect(
      within(local).queryByRole('group', { name: 'Maine Department of Environmental Protection' }),
    ).toBeNull()
  })

  it('shows no local officials group when the pack has none', () => {
    render(
      <PackTextProvider value={NEUTRAL_PACK_TEXT}>
        <RegionalContactsEditor body={stored} agencies={MAINE_AGENCIES} onChange={vi.fn()} />
      </PackTextProvider>,
    )
    expect(screen.queryByRole('region', { name: 'Local officials' })).toBeNull()
  })
})
