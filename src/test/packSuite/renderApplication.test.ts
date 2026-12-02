import { describe, expect, it } from 'vitest'
import { panelRows } from '@/test/packSuite/renderApplication'

const view = {
  key: 'nh.des_proximity',
  label: 'Determination',
  recordPrompt: null,
  answers: [],
  recordedText: null,
  missingText: '',
  current: { answer: '', supplierKey: '', reference: '' },
  suggestion: null,
  suppliers: [],
}

const panel = (shown: { regional: boolean; waterBodies: boolean }) => ({
  boardName: 'Fernhollow Board of Appeals',
  acceptanceText: null,
  regional: {
    applies: shown.regional,
    text: null,
    summary: 'Regional impact has not been determined.',
    options: [],
    chosen: [],
  },
  determinations: shown.waterBodies ? [view] : [],
  certification: { offered: false, history: [] },
  exerciseText: null,
})

const titles = (rows: string[][]) => rows.map(([title]) => title)

describe('board panel rows', () => {
  it('shows the regional impact summary only where the screen shows it', () => {
    expect(panelRows(panel({ regional: true, waterBodies: false }))).toContainEqual([
      'Regional impact',
      'Regional impact has not been determined.',
    ])
    expect(titles(panelRows(panel({ regional: false, waterBodies: true })))).not.toContain(
      'Regional impact',
    )
  })

  it('shows the water body determination only where the screen shows it', () => {
    expect(panelRows(panel({ regional: false, waterBodies: true }))).toContainEqual([
      'Determination',
      'none',
    ])
    expect(titles(panelRows(panel({ regional: true, waterBodies: false })))).not.toContain(
      'Determination',
    )
    expect(titles(panelRows(panel({ regional: false, waterBodies: false })))).toEqual([
      'Board',
      'Acceptance',
      'Certification offered',
      'Exercise',
    ])
  })
})
