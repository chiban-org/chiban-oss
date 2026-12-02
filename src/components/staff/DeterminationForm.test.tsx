// @vitest-environment jsdom
import { ME_PACK } from '@packs/me'
import { NH_PACK } from '@packs/nh'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CsrfProvider } from '@/components/CsrfProvider'
import type { DeterminationAnswerRow } from '@/features/determinations/answers'
import { determinationByKey } from '@/features/determinations/declared'
import { viewOf } from '@/features/determinations/panelView'
import { withPackForTest } from '@/features/packs/registry'

vi.mock('@/app/(staff)/staff/boards/determinationActions', () => ({
  recordDeterminationAction: vi.fn(),
}))

const { DeterminationForm } = await import('./DeterminationForm')

afterEach(cleanup)

const nhDesView = withPackForTest(NH_PACK, () =>
  viewOf(determinationByKey('nh.des_proximity'), null, null, []),
)
const maineWaterView = withPackForTest(ME_PACK, () =>
  viewOf(determinationByKey('me.source_water'), null, null, [
    { key: 'fernhollow_water', name: 'Fernhollow Water District' },
  ]),
)

function recorded(determinationKey: string, answer: string): DeterminationAnswerRow {
  return {
    applicationId: 'a1',
    determinationKey,
    answer,
    reference: null,
    suggested: null,
    reason: null,
    supplierKey: null,
    determinedOn: '2027-03-25',
    determinedBy: 'u1',
  }
}

function show(view: typeof nhDesView) {
  render(
    <CsrfProvider token="t">
      <DeterminationForm applicationId="a1" view={view} />
    </CsrfProvider>,
  )
}

function optionTexts(select: HTMLElement): string[] {
  return Array.from((select as HTMLSelectElement).options).map((o) => o.text)
}

describe('DeterminationForm', () => {
  it('renders the NH DES determination with today options and reason hint', () => {
    show(nhDesView)
    expect(screen.getByText('Record the NH DES determination')).toBeTruthy()
    expect(optionTexts(screen.getByLabelText(/^Determination( \*)?$/))).toEqual([
      'Choose a determination',
      'Within the distance, send notice to NH DES',
      'Not within the distance',
      'The notice does not apply',
    ])
    expect(
      screen.getByText(
        'Required when the answer differs from the map or does not apply. The map measures from the parcel, not the building site.',
      ),
    ).toBeTruthy()
    expect(screen.queryByLabelText('Water supplier')).toBeNull()
  })

  it('renders the Maine source water determination with its supplier field and no summary', () => {
    show(maineWaterView)
    expect(optionTexts(screen.getByLabelText(/^Source water protection area( \*)?$/))).toEqual([
      'Choose a determination',
      'Within a source water protection area',
      'Not within a source water protection area',
    ])
    expect(optionTexts(screen.getByLabelText('Water supplier'))).toEqual([
      'No supplier',
      'Fernhollow Water District',
    ])
    expect(screen.getByText('Needed when the project is within the area.')).toBeTruthy()
    expect(screen.queryByText('Record the NH DES determination')).toBeNull()
    expect(screen.queryByLabelText('Reason')).toBeNull()
  })

  it('starts on the answer the map suggests', () => {
    const suggested = withPackForTest(NH_PACK, () =>
      viewOf(
        determinationByKey('nh.des_proximity'),
        null,
        { text: 'The map suggests x.', distanceText: '', answer: 'not_within' },
        [],
      ),
    )
    show(suggested)
    expect(screen.getByLabelText<HTMLSelectElement>(/^Determination( \*)?$/).value).toBe(
      'not_within',
    )
  })

  it('keeps the map suggestion over a recorded NH answer', () => {
    const view = withPackForTest(NH_PACK, () =>
      viewOf(
        determinationByKey('nh.des_proximity'),
        recorded('nh.des_proximity', 'within_500ft'),
        { text: 'The map suggests x.', distanceText: '', answer: 'not_within' },
        [],
      ),
    )
    show(view)
    expect(screen.getByLabelText<HTMLSelectElement>(/^Determination( \*)?$/).value).toBe(
      'not_within',
    )
  })

  it('starts a Maine determination on the recorded answer', () => {
    const view = withPackForTest(ME_PACK, () =>
      viewOf(
        determinationByKey('me.source_water'),
        recorded('me.source_water', 'not_within'),
        null,
        [],
      ),
    )
    show(view)
    expect(
      screen.getByLabelText<HTMLSelectElement>(/^Source water protection area( \*)?$/).value,
    ).toBe('not_within')
  })
})
