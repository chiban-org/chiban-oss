// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EditorContextProvider } from '@/components/config/EditorContextProvider'
import { LocalOptionsEditor } from '@/components/config/LocalOptionsEditor'
import type { EditorContext } from '@/features/config/editorContext'
import { fieldErrorsFor } from '@/features/config/publishErrors'
import { localOptionEditorModel } from '@/features/localOptions/editorModel'
import { normaliseLocalOptions } from '@/features/localOptions/evaluate'
import type { LocalOptionsBody } from '@/features/localOptions/schema'
import { packById } from '@/features/packs/registry'
import type { LocalOptionValue } from '@/features/packs/schema'
import { XX_CODE_OPTION } from '@/test/packs/xx/localOptions'

afterEach(cleanup)

const NH = localOptionEditorModel(packById('nh').manifest.localOptions)
const ME = localOptionEditorModel(packById('me').manifest.localOptions)

function renderEditor(
  model: ReturnType<typeof localOptionEditorModel>,
  values: Record<string, LocalOptionValue>,
  facts: Record<string, number | string | null>,
  errors: Record<string, string> = {},
  onChange: (body: LocalOptionsBody) => void = vi.fn(),
) {
  const context: EditorContext = {
    packRules: [],
    classifications: [],
    mergeFields: [],
    boards: [],
    reviewers: [],
    townRules: {},
    localOptions: model,
  }
  render(
    <EditorContextProvider value={context}>
      <LocalOptionsEditor
        body={{ key: 'default', values, facts }}
        onChange={onChange}
        errors={errors}
      />
    </EditorContextProvider>,
  )
}

describe('LocalOptionsEditor', () => {
  it('shows the NH permits switch and the fixed state code, worded as before', () => {
    renderEditor(NH, { building_permits: true, building_code_choice: 'state_code' }, {})
    expect(
      screen.getByLabelText('The town issues building permits').getAttribute('aria-checked'),
    ).toBe('true')
    expect(screen.getByText('Building code the town enforces:', { exact: false })).toBeTruthy()
    expect(screen.getByText('State building code')).toBeTruthy()
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(screen.queryByLabelText('Residents')).toBeNull()
  })

  it('shows No building code when the NH choice is null', () => {
    renderEditor(NH, { building_permits: true, building_code_choice: null }, {})
    expect(screen.getByText('No building code')).toBeTruthy()
    expect(screen.queryByText('State building code')).toBeNull()
  })

  it('offers Maine the three codes after No building code, and the residents field', () => {
    renderEditor(
      ME,
      { building_permits: true, building_code_choice: 'me.code.mubec' },
      { residents: 5200 },
    )
    const select = screen.getByLabelText('Building code the town enforces')
    expect([...select.querySelectorAll('option')].map((o) => o.textContent)).toEqual([
      'No building code',
      'Maine Uniform Building Code',
      'Maine Uniform Energy Code',
      'Maine Uniform Building and Energy Code',
    ])
    expect(screen.getByLabelText<HTMLInputElement>('Residents').value).toBe('5200')
  })

  it('shows each option citation', () => {
    renderEditor(
      ME,
      { building_permits: true, building_code_choice: 'me.code.mubec' },
      { residents: 5200 },
    )
    expect(screen.getAllByText('10 MRSA §9724')).toHaveLength(2)
  })

  it('shows a field error under the option it names', () => {
    renderEditor(
      ME,
      { building_permits: true, building_code_choice: 'me.code.mubc' },
      { residents: 5200 },
      fieldErrorsFor({
        invalid: [
          {
            path: 'values.building_code_choice',
            message:
              'towns over 4000 residents must enforce Maine Uniform Building and Energy Code',
          },
        ],
      }),
    )
    expect(screen.getByRole('alert').textContent).toBe(
      'towns over 4000 residents must enforce Maine Uniform Building and Energy Code',
    )
  })

  it('shows the NH defaults for a stored body with empty values', () => {
    const filled = normaliseLocalOptions(
      { key: 'default', values: {}, facts: {} },
      packById('nh').manifest.localOptions,
    )
    renderEditor(NH, filled.values, filled.facts)
    expect(
      screen.getByLabelText('The town issues building permits').getAttribute('aria-checked'),
    ).toBe('true')
    expect(screen.getByText('State building code')).toBeTruthy()
  })

  it('offers a single named choice beside its none label when the default is none', () => {
    const single = localOptionEditorModel({
      options: [
        {
          ...XX_CODE_OPTION,
          choices: [{ key: 'xx.code.a', label: 'Vellmora Code A' }],
          default: null,
        },
      ],
      townFacts: [],
      constraints: [],
    })
    renderEditor(single, { 'xx.code': null }, {})
    const select = screen.getByLabelText('Vellmora code the town enforces')
    expect([...select.querySelectorAll('option')].map((o) => o.textContent)).toEqual([
      'No Vellmora code',
      'Vellmora Code A',
    ])
  })

  it('shows a categorical town fact as a choice and writes the chosen key', () => {
    const model = localOptionEditorModel({
      options: [],
      townFacts: [
        {
          key: 'xx.procedure',
          label: 'Procedure',
          choices: [
            { key: 'county', label: 'County procedure' },
            { key: 'city', label: 'City procedure' },
          ],
        },
      ],
      constraints: [],
    })
    const onChange = vi.fn()
    renderEditor(model, {}, { 'xx.procedure': 'county' }, {}, onChange)
    const select = screen.getByLabelText('Procedure') as HTMLSelectElement
    expect(select.value).toBe('county')
    fireEvent.change(select, { target: { value: 'city' } })
    expect(onChange).toHaveBeenCalledWith({
      key: 'default',
      values: {},
      facts: { 'xx.procedure': 'city' },
    })
  })
})
