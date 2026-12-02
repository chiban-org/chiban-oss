import { describe, expect, it } from 'vitest'
import { recipientRoleLabel } from '@/features/abutters/recipientRoleLabels'
import { deliveryRuleFor, plannedRecipients } from '@/features/decisions/delivery'
import { loadPack } from '@/features/packs/loadPack'
import { packById, withPackForTest } from '@/features/packs/registry'
import { DELIVERY_RECIPIENTS } from '@/features/packs/schema'

const PARTIES = [
  { id: 'party-1', name: 'Ada Birch', role: 'applicant' },
  { id: 'party-2', name: 'Cole Fernald', role: 'agent' },
]

describe('town parties by function', () => {
  it('names the delivery recipients by function', () => {
    expect([...DELIVERY_RECIPIENTS]).toEqual([
      'applicant',
      'agent',
      'planning_body',
      'governing_body',
    ])
  })

  it('plans a Maine appeals decision for the applicant, agent, planning body and governing body', () =>
    withPackForTest(packById('me'), () => {
      const rule = deliveryRuleFor(loadPack(), 'zba')
      expect(rule).not.toBeNull()
      if (rule === null) return
      const planned = plannedRecipients(rule, PARTIES, {
        planningBody: 'Planning Board',
        governingBody: 'Municipal officers',
      })
      expect(planned.map((p) => [p.role, p.name])).toEqual([
        ['applicant', 'Ada Birch'],
        ['agent', 'Cole Fernald'],
        ['planning_body', 'Planning Board'],
        ['governing_body', 'Municipal officers'],
      ])
      expect(recipientRoleLabel('governing_body')).toBe('Municipal officers')
      expect(recipientRoleLabel('planning_body')).toBe('Planning Board')
    }))
})
