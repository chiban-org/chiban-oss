// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { BoardSettingsEditor } from '@/components/config/BoardSettingsEditor'
import type { BoardSettingsBody, BoardSettingsEntry } from '@/features/boards/boardSettings'

afterEach(cleanup)

const LAND_ID = '33333333-3333-4333-8333-333333333333'
const PANEL_ID = '44444444-4444-4444-8444-444444444444'

const boards = [
  {
    id: LAND_ID,
    kind: 'land_board',
    name: 'Vellmora Land Board',
    shortName: 'Land Board',
    hasFilingLead: true,
  },
  {
    id: PANEL_ID,
    kind: 'review_panel',
    name: 'Vellmora Review Panel',
    shortName: 'Review Panel',
    hasFilingLead: false,
  },
]

function entry(boardId: string): BoardSettingsEntry {
  return {
    boardId,
    publicNotice: {
      posting: true,
      publication: false,
      newspaper: null,
      bulletinBoards: [],
      websiteUrl: null,
    },
    filingLeadDays: null,
    filingLeadAdoption: null,
  }
}

const body: BoardSettingsBody = {
  key: 'default',
  boards: [entry(LAND_ID), entry(PANEL_ID)],
  abutters: {
    projectionEnabled: false,
    layersConfirmedBy: null,
    layersConfirmedOn: null,
    assumedRightOfWayFt: 50,
  },
}

describe('board settings for board kinds the default pack does not declare', () => {
  it('renders from the server-supplied board facts without reading the pack', () => {
    render(
      <BoardSettingsEditor
        body={body}
        boards={boards}
        filingLeadPackDays={30}
        onChange={() => undefined}
        errors={{}}
      />,
    )
    const land = screen.getByRole('group', { name: 'Vellmora Land Board' })
    const panel = screen.getByRole('group', { name: 'Vellmora Review Panel' })
    expect(within(land).queryByLabelText('Filing deadline, days before the meeting')).not.toBeNull()
    expect(within(panel).queryByLabelText('Filing deadline, days before the meeting')).toBeNull()
  })
})
