import { describe, expect, it } from 'vitest'
import { stageOfKey } from '@/test/stageOfKey'
import { historyPanels as historyOf, panelPriority as priorityOf } from './panelPriority'

const panelPriority = (key: string, board: boolean, hasNotice?: boolean) =>
  priorityOf(stageOfKey(key), board, hasNotice)
const historyPanels = (key: string, board: boolean) => historyOf(stageOfKey(key), board)

describe('the panel priority for each stage', () => {
  it.each([
    ['submitted', ['reviewers', 'completeness', 'clocks', 'fees']],
    ['under_review', ['reviewers', 'completeness', 'clocks', 'fees']],
    ['decided', ['conditions', 'fees', 'edition', 'regional']],
    ['issued', ['inspections', 'conditions', 'fees', 'appeals']],
    ['suspended', ['appeals', 'inspections', 'conditions', 'fees']],
    ['closed', ['documents', 'inspections']],
    ['denied', ['documents', 'inspections']],
    ['withdrawn', ['documents', 'inspections']],
    ['expired', ['documents', 'inspections']],
    ['draft', ['parties', 'fees', 'documents']],
  ] as const)('leads a permit in %s with %j', (state, order) => {
    expect(panelPriority(state, false)).toEqual(order)
  })

  it.each([
    ['submitted', ['board', 'hearings', 'clocks']],
    ['under_review', ['board', 'hearings', 'clocks']],
    ['decided', ['board', 'conditions', 'fees', 'hearings']],
    ['denied', ['documents', 'hearings']],
  ] as const)('leads a board application in %s with %j', (state, order) => {
    expect(panelPriority(state, true)).toEqual(order)
  })

  it('folds activity, records and parties into the history group unless the stage leads with them', () => {
    expect(historyPanels('under_review', false)).toEqual(['activity', 'records', 'parties'])
    expect(historyPanels('draft', false)).toEqual(['activity', 'records'])
  })
})

describe('the decision notice panel', () => {
  it('joins a lead list only when the application has a decision notice', () => {
    expect(panelPriority('decided', false)).not.toContain('decisionNotice')
    expect(panelPriority('decided', false, true)).toContain('decisionNotice')
    expect(panelPriority('under_review', false, true)).toContain('decisionNotice')
    expect(panelPriority('issued', true, true)).toContain('decisionNotice')
  })
})
