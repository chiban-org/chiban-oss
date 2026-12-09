import { describe, expect, it } from 'vitest'
import { packById } from '@/features/packs/registry'
import { XX_APPEAL_CASES, XX_APPEAL_OF } from '@/test/packs/xx/appealLifecycles'
import { XX_PERMIT_KEY } from '@/test/packs/xx/permitLifecycle'
import type { LinkedMatch } from './factConditions'
import { type PackManifest, PackManifestSchema } from './manifest'

function issuesOf(manifest: PackManifest): string[] {
  const parsed = PackManifestSchema.safeParse(manifest)
  return parsed.success ? [] : parsed.error.issues.map((i) => i.message)
}

const base = XX_APPEAL_CASES.manifest

function closeGuardedBy(match: LinkedMatch): PackManifest {
  return {
    ...base,
    lifecycles: (base.lifecycles ?? []).map((l) =>
      l.key !== XX_PERMIT_KEY
        ? l
        : {
            ...l,
            transitions: l.transitions.map((t) =>
              t.key === 'close'
                ? { ...t, when: { fact: 'linked', link: XX_APPEAL_OF, quantifier: 'none', match } }
                : t,
            ),
          },
    ),
  }
}

const AT = `lifecycle ${XX_PERMIT_KEY}@1: transition close`

describe('the states and moves a linked condition names', () => {
  it('accepts a state of the appeal at the other end and a move of the permit it targets', () =>
    expect(
      issuesOf(
        closeGuardedBy({ direction: 'incoming', inState: ['filed'], targetsTransition: ['issue'] }),
      ),
    ).toEqual([]))

  it('refuses a state no lifecycle at the other end of the link declares', () =>
    expect(issuesOf(closeGuardedBy({ direction: 'incoming', inState: ['nowhere'] }))).toEqual([
      expect.stringContaining(
        `names state nowhere, which no appeal lifecycle at the other end of link kind ${XX_APPEAL_OF} declares`,
      ),
    ]))

  it('refuses a state of the case holding the condition rather than the other end', () =>
    expect(issuesOf(closeGuardedBy({ direction: 'incoming', inState: ['under_review'] }))).toEqual([
      expect.stringContaining('names state under_review'),
    ]))

  it('refuses a targeted move the linked-to lifecycles do not declare', () =>
    expect(issuesOf(closeGuardedBy({ targetsTransition: ['nope'] }))).toEqual([
      expect.stringContaining(
        `names targeted move nope, which no application lifecycle at the target of link kind ${XX_APPEAL_OF} declares`,
      ),
    ]))

  it('keeps the condition text naming where it sits', () =>
    expect(issuesOf(closeGuardedBy({ inState: ['nowhere'] }))[0]).toContain(AT))

  it('accepts a qualifies clause on the linked case itself', () =>
    expect(
      issuesOf(
        closeGuardedBy({ direction: 'incoming', qualifies: { fact: 'category', in: ['open'] } }),
      ),
    ).toEqual([]))

  it('refuses a qualifies clause inside the qualifies clause of another link', () =>
    expect(
      issuesOf(
        closeGuardedBy({
          direction: 'incoming',
          qualifies: {
            fact: 'linked',
            link: XX_APPEAL_OF,
            quantifier: 'any',
            match: { qualifies: { fact: 'category', in: ['active'] } },
          },
        }),
      ),
    ).toEqual([
      `${AT} condition names link kind ${XX_APPEAL_OF} with match.qualifies inside the match.qualifies of link kind ${XX_APPEAL_OF}; only one linked case is read`,
    ]))

  it('accepts the NH, Maine and Kentucky manifests', () => {
    for (const id of ['nh', 'me', 'ky']) expect(issuesOf(packById(id).manifest)).toEqual([])
  })
})
