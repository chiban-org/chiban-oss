import { describe, expect, it } from 'vitest'
import {
  CORE_STATES,
  CORE_TRANSITIONS,
  coreEquivalentOf,
  isTransitionAllowed,
  STATE_LABELS,
  TERMINAL_STATES,
} from '@/features/applications/states'

describe('core states', () => {
  it('transitions table has no path out of a terminal state', () => {
    for (const s of TERMINAL_STATES) expect(CORE_TRANSITIONS[s]).toEqual([])
  })

  it('every state has a label', () => {
    for (const s of CORE_STATES) expect(STATE_LABELS[s].length).toBeGreaterThan(0)
  })

  it('draft is never a target', () => {
    for (const s of CORE_STATES) expect(CORE_TRANSITIONS[s]).not.toContain('draft')
  })

  it('submitted to issued needs the direct-issue workflow flag', () => {
    expect(isTransitionAllowed('submitted', 'issued', { allowsDirectIssue: false })).toBe(false)
    expect(isTransitionAllowed('submitted', 'issued', { allowsDirectIssue: true })).toBe(true)
    expect(isTransitionAllowed('under_review', 'decided', { allowsDirectIssue: false })).toBe(true)
  })

  it('a workflow that closes on final action issues nothing after the decision', () => {
    const finalAction = { allowsDirectIssue: false, closesOn: 'final_action' }
    expect(isTransitionAllowed('decided', 'issued', finalAction)).toBe(false)
    expect(isTransitionAllowed('decided', 'closed', finalAction)).toBe(true)
    expect(isTransitionAllowed('decided', 'issued', { allowsDirectIssue: false })).toBe(true)
  })

  it('a decided board approval can lapse when unexercised', () => {
    expect(CORE_TRANSITIONS.decided).toContain('expired')
  })

  it('issued can be suspended and a suspended permit can return to issued or close', () => {
    expect(CORE_TRANSITIONS.issued).toEqual(['closed', 'expired', 'suspended'])
    expect(CORE_TRANSITIONS.suspended).toEqual(['issued', 'closed'])
  })
})

describe('coreEquivalentOf for a pinned case', () => {
  it('keeps a pinned core-named state as itself', () => {
    expect(coreEquivalentOf('suspended', 'active', true)).toBe('suspended')
    expect(coreEquivalentOf('expired', 'closed_other', true)).toBe('expired')
  })

  it('maps a pinned pack-named state by its category', () =>
    expect(coreEquivalentOf('open', 'open', true)).toBe('under_review'))

  it('does not trust a core name carrying another category', () =>
    expect(coreEquivalentOf('closed', 'closed_other', true)).toBe('withdrawn'))
})
