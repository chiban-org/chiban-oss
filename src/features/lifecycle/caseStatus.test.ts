import { describe, expect, it } from 'vitest'
import { applicationStatusText } from '@/features/applications/statusText'
import { applicationStatusOf, coreStatusOf } from '@/features/lifecycle/caseStatus'
import { setActivePackForTest } from '@/features/packs/registry'
import { XX_HOOK_PACK } from '@/test/packs/xx/hookLifecycle'

const CORE = { lifecycleKey: null, lifecycleVersion: null }
const HOOK = { lifecycleKey: 'xx.hook', lifecycleVersion: 1 }

describe('applicationStatusOf', () => {
  it('resolves a core case as today', () =>
    expect(applicationStatusOf({ state: 'under_review', stateCategory: 'open', ...CORE })).toEqual({
      label: 'Under review',
      portalLabel: 'Under review',
      category: 'open',
      terminal: false,
      core: 'under_review',
    }))

  it('resolves a pinned draft as a core draft', () =>
    expect(applicationStatusOf({ state: 'draft', stateCategory: 'intake', ...HOOK })).toEqual({
      label: 'Draft',
      portalLabel: 'Draft',
      category: 'intake',
      terminal: false,
      core: 'draft',
    }))

  describe('on the hook lifecycle', () => {
    it('resolves a runner state by its label and category', () => {
      setActivePackForTest(XX_HOOK_PACK)
      expect(applicationStatusOf({ state: 'granted', stateCategory: 'decided', ...HOOK })).toEqual({
        label: 'Granted',
        portalLabel: 'Decided',
        category: 'decided',
        terminal: false,
        core: null,
      })
    })

    it('uses a state portal label', () => {
      setActivePackForTest(XX_HOOK_PACK)
      expect(
        applicationStatusOf({ state: 'granted_by_law', stateCategory: 'decided', ...HOOK })
          .portalLabel,
      ).toBe('Granted by operation of law')
    })

    it('marks a terminal state', () => {
      setActivePackForTest(XX_HOOK_PACK)
      expect(
        applicationStatusOf({ state: 'refused', stateCategory: 'closed_denied', ...HOOK }),
      ).toMatchObject({ terminal: true, category: 'closed_denied' })
    })

    it('throws on a key the pinned lifecycle lacks', () => {
      setActivePackForTest(XX_HOOK_PACK)
      expect(() =>
        applicationStatusOf({ state: 'nowhere', stateCategory: 'open', ...HOOK }),
      ).toThrow('nowhere')
    })

    it('writes the status text with the substep', () => {
      setActivePackForTest(XX_HOOK_PACK)
      const status = applicationStatusOf({ state: 'open', stateCategory: 'open', ...HOOK })
      expect(applicationStatusText(status, 'intake', [{ key: 'intake', label: 'Intake' }])).toBe(
        'Open, intake',
      )
    })
  })

  it('reads a core state through coreStatusOf', () =>
    expect(coreStatusOf('closed')).toMatchObject({ category: 'closed_approved', terminal: true }))
})
