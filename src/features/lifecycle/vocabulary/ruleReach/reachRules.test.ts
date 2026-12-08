import { describe, expect, it } from 'vitest'
import type { HoldKind, Lifecycle, PackManifest } from '@/features/packs/schema'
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

function withoutReachRelease(lifecycle: Lifecycle): Lifecycle {
  return {
    ...lifecycle,
    transitions: lifecycle.transitions.map((t) => ({
      ...t,
      ...(t.effects === undefined
        ? {}
        : { effects: t.effects.filter((e) => e.type !== 'release_reached_holds') }),
    })),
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

  it('refuses releaseOn, which would release the petition without the later cases', () => {
    expect(issuesOf(withPetitionHold({ releaseOn: { events: ['xx.review_opened'] } }))).toContain(
      `holdKind ${XX_PETITION_HOLD}: a hold that reaches later cases at a parcel cannot declare releaseOn`,
    )
  })

  it('refuses a release of the petition hold that leaves the later cases held', () => {
    const manifest = { ...BASE, lifecycles: (BASE.lifecycles ?? []).map(withoutReachRelease) }
    expect(issuesOf(manifest)).toEqual(
      expect.arrayContaining([
        expect.stringContaining(`releases ${XX_PETITION_HOLD} without release_reached_holds`),
      ]),
    )
  })

  it('refuses release_reached_holds for a hold kind that reaches nothing', () => {
    expect(issuesOf(withPetitionHold({ reachesLaterCasesAtParcel: undefined }))).toEqual(
      expect.arrayContaining([
        expect.stringContaining(
          `release_reached_holds names ${XX_PETITION_HOLD}, which reaches no later case`,
        ),
      ]),
    )
  })
})
