import { NH_PACK } from '@packs/nh'
import { describe, expect, it } from 'vitest'
import { PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import { withPackForTest } from '@/features/packs/registry'
import { type PackManifest, PackManifestSchema, type StatePack } from '@/features/packs/schema'
import { STATE_CATEGORIES } from '@/features/packs/schema/stateCategories'
import { ANSWER_DUE, OPEN_FINDING, planInput, planOrder } from '@/test/casePlan'
import { orderIsLive } from './orderStanding'
import { caseDue } from './workPlan'

function servedOpen(manifest: PackManifest): PackManifest {
  return {
    ...manifest,
    lifecycles: (manifest.lifecycles ?? []).map((l) =>
      l.caseKind !== 'enforcement_order'
        ? l
        : {
            ...l,
            states: l.states.map((s) => (s.key === 'served' ? { ...s, category: 'open' } : s)),
          },
    ),
  }
}

const SERVED_OPEN: StatePack = { ...NH_PACK, manifest: servedOpen(NH_PACK.manifest) }

function servedCategory() {
  const state = (SERVED_OPEN.manifest.lifecycles ?? [])
    .filter((l) => l.caseKind === 'enforcement_order')
    .flatMap((l) => l.states)
    .find((s) => s.key === 'served')
  return state?.category ?? 'active'
}

describe('order standing', () => {
  it('validates the NH variant whose served order state is open', () =>
    expect(PackManifestSchema.safeParse(SERVED_OPEN.manifest).success).toBe(true))

  it('keeps the answer due of a served order whose pack puts served in the open category', () => {
    const due = withPackForTest(SERVED_OPEN, () =>
      caseDue(
        planInput('order_issued', {
          findings: OPEN_FINDING,
          orders: [
            planOrder(
              { answerDues: ANSWER_DUE },
              { state: 'served', stateCategory: servedCategory() },
            ),
          ],
        }),
      ),
    )
    expect(servedCategory()).toBe('open')
    expect(due).toMatchObject({ key: 'answer', label: 'Answer due', date: '2026-11-20' })
  })

  it('counts an order live by lifecycle meaning: past intake and not ended', () => {
    const live = STATE_CATEGORIES.filter((stateCategory) => orderIsLive({ stateCategory }))
    expect(live).toEqual(['open', 'decided', 'active'])
  })

  it('does not count a draft order live', () => {
    const draft = { state: PRE_FILING_STATE, stateCategory: 'intake' as const }
    expect(orderIsLive(draft)).toBe(false)
  })
})
