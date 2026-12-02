// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CsrfProvider } from '@/components/CsrfProvider'
import { determinationByKey } from '@/features/determinations/declared'
import { viewOf } from '@/features/determinations/panelView'
import { withPackForTest } from '@/features/packs/registry'
import {
  XX_BOARDLESS_DETERMINATION,
  XX_BOARDLESS_DETERMINATION_KEY,
} from '@/test/packs/xx/boardlessDetermination'

vi.mock('../../boards/determinationActions', () => ({ recordDeterminationAction: vi.fn() }))

const { DeterminationsPanel } = await import('./determinationsPanel')

afterEach(cleanup)

const wetland = withPackForTest(XX_BOARDLESS_DETERMINATION, () =>
  viewOf(determinationByKey(XX_BOARDLESS_DETERMINATION_KEY), null, null, []),
)

function show(canDetermine: boolean) {
  render(
    <CsrfProvider token="t">
      <DeterminationsPanel
        data={{ applicationId: 'a1', canDetermine, determinations: [wetland] }}
      />
    </CsrfProvider>,
  )
}

describe('the determinations panel of a boardless permit', () => {
  it('shows the missing answer and the form to record it', () => {
    show(true)
    expect(screen.getByRole('heading', { name: 'Determinations' })).toBeTruthy()
    expect(screen.getByText(wetland.missingText)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Record determination' })).toBeTruthy()
  })

  it('shows the missing answer without a form to staff who cannot record it', () => {
    show(false)
    expect(screen.getByText(wetland.missingText)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Record determination' })).toBeNull()
  })
})
