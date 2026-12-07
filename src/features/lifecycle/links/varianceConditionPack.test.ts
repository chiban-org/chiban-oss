import { afterEach, describe, expect, it } from 'vitest'
import { setActivePackForTest } from '@/features/packs/registry'
import { PackManifestSchema } from '@/features/packs/schema'
import {
  XX_RELIES_ON_VARIANCE,
  XX_VARIANCE_GATE,
  XX_VARIANCE_GATE_KEY,
} from '@/test/packs/xx/varianceGate'

afterEach(() => setActivePackForTest(null))

describe('the declared variance gate', () => {
  it('accepts the condition gate pack, its approval event and the recording event', () => {
    const parsed = PackManifestSchema.safeParse(XX_VARIANCE_GATE.manifest)
    expect(parsed.success ? [] : parsed.error.issues.map((i) => i.message)).toEqual([])
  })

  it('refuses an event inside a qualifying match that nothing emits', () => {
    const rules = XX_VARIANCE_GATE.manifest.rules.map((r) =>
      r.kind === 'gate' && r.condition !== undefined
        ? {
            ...r,
            condition: {
              fact: 'linked' as const,
              link: XX_RELIES_ON_VARIANCE,
              quantifier: 'none' as const,
              match: { qualifies: { fact: 'event' as const, event: 'xx.nope', occurred: true } },
            },
          }
        : r,
    )
    const parsed = PackManifestSchema.safeParse({ ...XX_VARIANCE_GATE.manifest, rules })
    expect(parsed.success ? [] : parsed.error.issues.map((i) => i.message)).toContain(
      `gate ${XX_VARIANCE_GATE_KEY} condition names event xx.nope, which nothing emits`,
    )
  })
})
