import { describe, expect, it } from 'vitest'
import { decisionNodeKind } from '@/features/appeals/decisionNodes'
import { packById, withPackForTest } from '@/features/packs/registry'

describe('decision node kinds', () => {
  it.each([
    ['zba', 'appeals_decision'],
    ['planning_board', 'planning_decision'],
    ['conservation_commission', 'planning_decision'],
    [null, 'administrative_decision'],
  ])('records an NH %s decision as %s', (boardKind, kind) =>
    withPackForTest(packById('nh'), () => expect(decisionNodeKind(boardKind)).toBe(kind)))
})
