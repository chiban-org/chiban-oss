import { describe, expect, it } from 'vitest'
import { caseRowAt } from '@/test/caseStates'
import { caseHistoryPanels, casePanelPriority } from './panelPriority'

describe('the case panel priority for each stage', () => {
  it.each([
    ['intake', ['notes', 'complaints', 'findings']],
    ['investigating', ['notes', 'complaints', 'findings']],
    ['violation_found', ['findings', 'documents']],
    ['order_issued', ['orders', 'documents']],
    ['in_court', ['orders', 'fines', 'counsel']],
    ['resolved', ['orders', 'documents']],
    ['closed', ['orders', 'documents']],
    ['no_violation', ['findings', 'notes', 'complaints']],
  ] as const)('leads a case in %s with %j', (status, order) => {
    expect(casePanelPriority(caseRowAt(status), false)).toEqual(order)
  })

  it('leads a stayed case with its appeals, then the stage order', () => {
    expect(casePanelPriority(caseRowAt('order_issued'), true)).toEqual([
      'appeals',
      'orders',
      'documents',
    ])
  })

  it('folds complaints and notes into the history group only after the order', () => {
    expect(caseHistoryPanels(caseRowAt('investigating'), false)).toEqual([])
    expect(caseHistoryPanels(caseRowAt('violation_found'), false)).toEqual([])
    expect(caseHistoryPanels(caseRowAt('order_issued'), false)).toEqual(['complaints', 'notes'])
    expect(caseHistoryPanels(caseRowAt('in_court'), false)).toEqual(['complaints', 'notes'])
    expect(caseHistoryPanels(caseRowAt('closed'), false)).toEqual(['complaints', 'notes'])
  })
})
