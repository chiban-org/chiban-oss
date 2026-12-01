import { describe, expect, it } from 'vitest'
import { panelRows } from '@/test/packSuite/renderApplication'

const panel = (regionalApplies: boolean) => ({
  boardName: 'Fernhollow Board of Appeals',
  acceptanceText: null,
  regional: {
    applies: regionalApplies,
    text: null,
    summary: 'Regional impact has not been determined.',
    options: [],
    chosen: [],
  },
  des: {
    applies: false,
    suggestion: '',
    determinationText: null,
    distanceText: '',
    suggestedDetermination: null,
  },
  certification: { offered: false, history: [] },
  exerciseText: null,
})

describe('board panel rows', () => {
  it('shows the regional impact summary only where the screen shows it', () => {
    expect(panelRows(panel(true))).toContainEqual([
      'Regional impact',
      'Regional impact has not been determined.',
    ])
    expect(panelRows(panel(false)).map(([title]) => title)).not.toContain('Regional impact')
  })
})
