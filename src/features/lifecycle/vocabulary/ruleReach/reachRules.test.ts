import { describe, expect, it } from 'vitest'
import type { HoldKind, PackManifest } from '@/features/packs/schema'
import { issuesOf } from '@/test/packs/xx/vocabulary/helpers'
import { XX_PETITION_HOLD, XX_PETITION_REACH } from '@/test/packs/xx/vocabulary/ruleReach'

const BASE = XX_PETITION_REACH.manifest

function withPetitionHold(patch: Partial<HoldKind>): PackManifest {
  return {
    ...BASE,
    holdKinds: (BASE.holdKinds ?? []).map((k) =>
      k.key === XX_PETITION_HOLD ? { ...k, ...patch } : k,
    ),
  }
}

describe('hold kinds that reach later cases at a parcel', () => {
  it('accepts the petition fixture', () => {
    expect(issuesOf(BASE)).toEqual([])
  })

  it('refuses a case kind with no parcel', () => {
    expect(
      issuesOf(withPetitionHold({ reachesLaterCasesAtParcel: { kinds: ['records_request'] } })),
    ).toContain(
      `holdKind ${XX_PETITION_HOLD}: reachesLaterCasesAtParcel names records_request, which has no parcel`,
    )
  })
})
