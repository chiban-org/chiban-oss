import { describe, expect, it } from 'vitest'
import type { LifecycleTransition, PackManifest } from '@/features/packs/schema'
import { issuesOf } from './helpers'
import { XX_ITEMISED } from './stepsItemised'

const manifest = XX_ITEMISED.manifest
const where = 'Lifecycle xx.review_process@1 move respond'

function withRespond(patch: Partial<LifecycleTransition>): PackManifest {
  return {
    ...manifest,
    lifecycles: (manifest.lifecycles ?? []).map((l) => ({
      ...l,
      transitions: l.transitions.map((t) => (t.key === 'respond' ? { ...t, ...patch } : t)),
    })),
  }
}

describe('the steps vocabulary checks', () => {
  it('accepts the itemised fixture', () => expect(issuesOf(manifest)).toEqual([]))

  it('needs the cover effect beside coversEmits, and coversEmits beside the effect', () => {
    expect(issuesOf(withRespond({ effects: [] }))).toContain(
      `${where} declares coversEmits without the emit_if_covered effect.`,
    )
    expect(
      issuesOf(
        withRespond({
          itemised: [
            {
              field: 'addressed',
              label: 'Items addressed',
              from: { transition: 'disapprove', field: 'reasons', mode: 'subset' },
            },
          ],
        }),
      ),
    ).toContain(`${where} runs emit_if_covered but no itemised field declares coversEmits.`)
  })

  it('refuses an itemised field the move does not hold, and an unknown earlier move', () => {
    const itemised = (field: string, transition: string) => [
      { field, label: 'Items', from: { transition, field: 'reasons', mode: 'subset' as const } },
    ]
    expect(
      issuesOf(withRespond({ effects: [], itemised: itemised('missing', 'disapprove') })),
    ).toContain(`${where} itemises missing, which is not a textarea field of the move.`)
    expect(
      issuesOf(withRespond({ effects: [], itemised: itemised('addressed', 'nowhere') })),
    ).toContain(`${where} itemises against move nowhere, which the lifecycle does not declare.`)
  })
})
