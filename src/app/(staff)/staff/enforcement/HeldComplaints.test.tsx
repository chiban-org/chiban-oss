// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { HeldComplaintRow } from '@/features/enforcement/heldComplaints'
import { renderForm } from '@/test/enforcementRender'

vi.mock('./actions', () => ({ openHeldComplaintAction: vi.fn() }))

const { HeldComplaints } = await import('./HeldComplaints')
const { openHeldComplaintAction } = await import('./actions')

afterEach(cleanup)

const ROW: HeldComplaintRow = {
  id: '00000000-0000-4000-8000-000000000011',
  number: 'CP-2027-0004',
  channel: 'public_named',
  receivedOn: '2027-03-01',
  locationText: '9 Ridge Rd',
  parcelId: '00000000-0000-4000-8000-000000000012',
  areaKey: 'xx.etj',
  description: 'A shed went up on the ridge',
  complainantName: 'Dana Whitlock',
  complainantEmail: null,
  complainantPhone: null,
  photoSha256s: ['a'.repeat(64)],
  createdBy: null,
  caseId: null,
  complaintId: null,
  openedOn: null,
  createdAt: new Date('2027-03-01T16:00:00Z'),
}

describe('complaints held for staff', () => {
  it('lists nothing when no complaint is held', () => {
    renderForm(<HeldComplaints rows={[]} />)
    expect(screen.queryByRole('heading', { name: 'Complaints held for staff' })).toBeNull()
  })

  it('lists a held complaint and opens a case from it', async () => {
    vi.mocked(openHeldComplaintAction).mockResolvedValue({ ok: true, message: 'Case opened.' })
    renderForm(<HeldComplaints rows={[ROW]} />)
    expect(screen.getByText('CP-2027-0004')).toBeTruthy()
    expect(screen.getByText('A shed went up on the ridge')).toBeTruthy()
    expect(screen.getByText(/1 photo\./)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Open a case' }))
    await waitFor(() => expect(openHeldComplaintAction).toHaveBeenCalled())
    const sent = vi.mocked(openHeldComplaintAction).mock.calls[0]?.[0]
    expect(sent?.get('heldComplaintId')).toBe(ROW.id)
  })
})
