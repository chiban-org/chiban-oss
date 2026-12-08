import { describe, expect, it } from 'vitest'
import { XX_PACK } from '@/test/packs/xx/index'
import { XX_PERMIT_SUSPENSION_KIND } from '@/test/packs/xx/suspensionHold'
import { xxPackWith } from '@/test/packs/xx/variants'
import { stateRows } from './labelPin'

const NH_LIKE_XX = xxPackWith({
  roles: { holds: { appealSuspension: XX_PERMIT_SUSPENSION_KIND.key } },
  manifest: {
    holdKinds: [{ ...XX_PERMIT_SUSPENSION_KIND, statusLabel: 'Suspended by appeal (xx)' }],
  },
})

describe('the state rows of the labels pin', () => {
  it('lists the status label of each hold kind', () =>
    expect(stateRows(NH_LIKE_XX)).toContainEqual(['state', 'Suspended by appeal (xx)']))

  it('lists every state the pack declares once, after the engine draft', () => {
    const rows = stateRows(XX_PACK)
    const declared = (XX_PACK.manifest.lifecycles ?? []).flatMap((l) =>
      l.states.map((s) => s.label),
    )
    expect(rows[0]).toEqual(['state', 'Draft'])
    for (const label of declared) expect(rows).toContainEqual(['state', label])
    expect(new Set(rows.map((r) => r[1])).size).toBe(rows.length)
  })
})
