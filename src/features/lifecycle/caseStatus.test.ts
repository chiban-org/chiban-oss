import { describe, expect, it } from 'vitest'
import { applicationStatusText } from '@/features/applications/statusText'
import { applicationStatusOf } from '@/features/lifecycle/caseStatus'
import { setActivePackForTest } from '@/features/packs/registry'
import { XX_HOOK_PACK } from '@/test/packs/xx/hookLifecycle'

const UNREAD = { recordedEntry: null, suspended: false }
const UNPINNED = { lifecycleKey: null, lifecycleVersion: null, ...UNREAD }
const HOOK = { lifecycleKey: 'xx.hook', lifecycleVersion: 1, ...UNREAD }

describe('applicationStatusOf', () => {
  it('refuses an application with no lifecycle', () =>
    expect(() =>
      applicationStatusOf({ state: 'under_review', stateCategory: 'open', ...UNPINNED }),
    ).toThrow('has no lifecycle'))

  it('reads a pinned draft with the engine label', () =>
    expect(applicationStatusOf({ state: 'draft', stateCategory: 'intake', ...HOOK })).toEqual({
      label: 'Draft',
      portalLabel: 'Draft',
      category: 'intake',
      terminal: false,
      entered: null,
      suspended: false,
    }))

  describe('on the hook lifecycle', () => {
    it('resolves a runner state by its label and category', () => {
      setActivePackForTest(XX_HOOK_PACK)
      expect(applicationStatusOf({ state: 'granted', stateCategory: 'decided', ...HOOK })).toEqual({
        label: 'Granted',
        portalLabel: 'Decided',
        category: 'decided',
        terminal: false,
        entered: null,
        suspended: false,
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

    it('shows a hold status in place of the state labels, keeping the category', () => {
      setActivePackForTest(XX_HOOK_PACK)
      const hold = { label: 'Paused for review', portalLabel: 'Paused', suspends: false }
      expect(
        applicationStatusOf({ state: 'granted', stateCategory: 'decided', ...HOOK }, hold),
      ).toEqual({
        label: 'Paused for review',
        portalLabel: 'Paused',
        category: 'decided',
        terminal: false,
        entered: null,
        suspended: false,
      })
    })

    it('writes the status text with the substep', () => {
      setActivePackForTest(XX_HOOK_PACK)
      const status = applicationStatusOf({ state: 'open', stateCategory: 'open', ...HOOK })
      expect(applicationStatusText(status, 'intake', [{ key: 'intake', label: 'Intake' }])).toBe(
        'Open, intake',
      )
    })
  })
})
