import { describe, expect, it } from 'vitest'
import type { StatePack } from '@/features/packs/schema'
import { XX_PACK } from '@/test/packs/xx/index'
import { XX_PERMIT_SUSPENSION_KIND } from '@/test/packs/xx/suspensionHold'
import { xxPackWith } from '@/test/packs/xx/variants'
import { stateRows } from './labelPin'

function packWithout(pack: StatePack, stateKey: string): StatePack {
  return {
    ...pack,
    manifest: {
      ...pack.manifest,
      lifecycles: (pack.manifest.lifecycles ?? []).map((l) => ({
        ...l,
        states: l.states.filter((s) => s.key !== stateKey),
      })),
    },
  }
}

const NH_LIKE_XX = xxPackWith({
  roles: { holds: { appealSuspension: XX_PERMIT_SUSPENSION_KIND.key } },
  manifest: {
    holdKinds: [{ ...XX_PERMIT_SUSPENSION_KIND, statusLabel: 'Suspended by appeal (xx)' }],
  },
})

describe('the suspended row of the labels pin', () => {
  it('keeps the suspended row from the appeal suspension hold kind', () =>
    expect(stateRows(packWithout(NH_LIKE_XX, 'suspended'))).toContainEqual([
      'state',
      'Suspended by appeal (xx)',
    ]))

  it('falls back to Suspended for a pack with no suspending hold kind', () =>
    expect(stateRows(packWithout(XX_PACK, 'suspended'))).toContainEqual(['state', 'Suspended']))

  it('renders any other undeclared state as its key', () =>
    expect(stateRows(packWithout(NH_LIKE_XX, 'expired'))).toContainEqual(['state', 'expired']))
})
