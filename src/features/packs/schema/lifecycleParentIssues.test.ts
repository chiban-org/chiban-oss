import { describe, expect, it } from 'vitest'
import { PackManifestSchema } from '@/features/packs/schema'
import { XX_HOOK_PACK } from '@/test/packs/xx/hookLifecycle'
import { xxLifecycleWith } from '@/test/packs/xx/lifecycleVariants'

function issuesOf(manifest: unknown): string[] {
  const parsed = PackManifestSchema.safeParse(manifest)
  return parsed.success ? [] : parsed.error.issues.map((i) => i.message)
}

const CHALLENGE = 'lifecycle xx.challenge@1: transition'

function withChallengeEffect(effect: Record<string, unknown>) {
  const lifecycles = (XX_HOOK_PACK.manifest.lifecycles ?? []).map((l) =>
    l.key === 'xx.challenge'
      ? {
          ...l,
          transitions: l.transitions.map((t) =>
            t.key === 'remand' ? { ...t, effects: [effect] } : t,
          ),
        }
      : l,
  )
  return { ...XX_HOOK_PACK.manifest, lifecycles }
}

describe('parent effect checks', () => {
  it('accepts the hook pack', () => expect(issuesOf(XX_HOOK_PACK.manifest)).toEqual([]))

  it('refuses a link kind the pack does not declare', () =>
    expect(
      issuesOf(
        withChallengeEffect({
          type: 'remand_parent',
          link: 'xx.nowhere',
          transition: 'court_remand',
        }),
      ),
    ).toContain(
      `${CHALLENGE} remand effect remand_parent names link xx.nowhere, which the pack does not declare`,
    ))

  it('refuses a parent transition no lifecycle declares', () =>
    expect(
      issuesOf(
        withChallengeEffect({
          type: 'remand_parent',
          link: 'xx.challenge_of',
          transition: 'nowhere',
        }),
      ),
    ).toContain(
      `${CHALLENGE} remand effect remand_parent names transition nowhere, which no lifecycle of kind application declares`,
    ))

  it('refuses a hold kind the pack does not declare', () =>
    expect(
      issuesOf(
        withChallengeEffect({
          type: 'suspend_parent',
          link: 'xx.challenge_of',
          holdKind: 'xx.nowhere',
        }),
      ),
    ).toContain(
      `${CHALLENGE} remand effect suspend_parent names holdKind xx.nowhere, which the pack does not declare`,
    ))

  it('refuses a parent move whose step type no child effect can fill', () =>
    expect(
      issuesOf(
        withChallengeEffect({
          type: 'remand_parent',
          link: 'xx.challenge_of',
          transition: 'grant_with_conditions',
        }),
      ),
    ).toContain(
      'lifecycle xx.hook@1: transition grant_with_conditions is fired by a child effect but its step type is body_vote',
    ))

  it('accepts a parent move that records a court ruling', () =>
    expect(
      issuesOf(
        withChallengeEffect({
          type: 'remand_parent',
          link: 'xx.challenge_of',
          transition: 'court_ruled',
        }),
      ),
    ).toEqual([]))

  it('keeps the base xx pack free of parent effects', () =>
    expect(issuesOf(xxLifecycleWith((l) => l).manifest)).toEqual([]))
})
