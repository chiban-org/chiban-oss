import { describe, expect, it } from 'vitest'
import { deliveryRuleFor } from '@/features/decisions/delivery'
import { packById } from '@/features/packs/registry'
import {
  type DecisionDeliveryRule,
  type PackManifest,
  PackManifestSchema,
} from '@/features/packs/schema'

const DELIVERY_KEY = 'me.boa.delivery'

function withVersions(...versions: Partial<DecisionDeliveryRule>[]) {
  const manifest: PackManifest = packById('me').manifest
  const base = manifest.rules.find((r) => r.key === DELIVERY_KEY)
  if (base?.kind !== 'decision_delivery') throw new TypeError(DELIVERY_KEY)
  const rules = [
    ...versions.map((v, i) => ({ ...base, version: i + 1, ...v })),
    ...manifest.rules.filter((r) => r.key !== DELIVERY_KEY),
  ]
  return PackManifestSchema.parse({ ...manifest, rules })
}

describe('the decision delivery rule for a board', () => {
  it('reads the highest version of the rule, not the first in the manifest', () => {
    const pack = withVersions(
      { recipients: ['applicant'] },
      { recipients: ['applicant', 'agent', 'planning_body', 'governing_body'] },
    )
    expect(deliveryRuleFor(pack, 'zba')).toMatchObject({
      version: 2,
      recipients: ['applicant', 'agent', 'planning_body', 'governing_body'],
    })
  })

  it('finds no rule when the highest version no longer covers the board', () => {
    const pack = withVersions({ boardTypes: ['zba'] }, { boardTypes: ['planning_board'] })
    expect(deliveryRuleFor(pack, 'zba')).toBeNull()
    expect(deliveryRuleFor(pack, 'planning_board')).toMatchObject({ version: 2 })
  })
})
