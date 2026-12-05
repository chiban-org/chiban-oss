import { describe, expect, it } from 'vitest'
import { packById } from '@/features/packs/registry'
import { type ClockRule, PackManifestSchema } from '@/features/packs/schema'
import { XX_LIFECYCLE } from '@/test/packs/xx/lifecycle'
import { xxLifecycleWith } from '@/test/packs/xx/lifecycleVariants'

function issuesOf(manifest: unknown): string[] {
  const parsed = PackManifestSchema.safeParse(manifest)
  return parsed.success ? [] : parsed.error.issues.map((i) => i.message)
}

const withRule = (key: string, patch: Partial<ClockRule>) =>
  xxLifecycleWith((l) => l, {
    rules: XX_LIFECYCLE.manifest.rules.map((r) =>
      r.key === key && r.kind === 'clock' ? { ...r, ...patch } : r,
    ),
  })
const withClock = (patch: Partial<ClockRule>) => withRule('xx.sr.decision', patch)

const ENGINE_ONLY_FACT =
  'clock xx.sr.decision uses an event, clock, eventDate or switch fact and starts on application_completed, which only engine code emits'

describe('event key checks on clocks', () => {
  it('accepts the xx lifecycle', () => expect(issuesOf(XX_LIFECYCLE.manifest)).toEqual([]))

  it.each(['nh', 'me', 'ky'])('adds no issue to the %s pack', (id) =>
    expect(issuesOf(packById(id).manifest)).toEqual([]))

  it.each([
    [
      { startEvent: 'xx.nope' },
      'clock xx.sr.decision starts on event xx.nope, which nothing emits',
    ],
    [
      { cancelledBy: 'xx.nope' },
      'clock xx.sr.decision is cancelled by event xx.nope, which nothing emits',
    ],
    [
      { satisfiedBy: ['xx.nope'] },
      'clock xx.sr.decision is satisfied by event xx.nope, which nothing emits',
    ],
    [
      { satisfiedBy: { allOf: ['decided', 'xx.nope'] } },
      'clock xx.sr.decision is satisfied by event xx.nope, which nothing emits',
    ],
    [
      { satisfiedByDecision: true },
      'clock xx.sr.decision uses satisfiedBy and satisfiedByDecision; use one form',
    ],
    [
      { onlyWhen: { fact: 'switch', key: 'xx.nope', is: true } },
      'clock xx.sr.decision condition names undeclared switch xx.nope',
    ],
  ] as [Partial<ClockRule>, string][])('refuses %#', (patch, message) =>
    expect(issuesOf(withClock(patch).manifest)).toContain(message))

  it('refuses a runner fact on a clock that only engine code starts', () =>
    expect(
      issuesOf(
        withClock({
          startEvent: 'application_completed',
          onlyWhen: { fact: 'event', event: 'xx.review_opened', occurred: true },
        }).manifest,
      ),
    ).toContain(ENGINE_ONLY_FACT))

  it('finds a runner fact nested in atLeast', () =>
    expect(
      issuesOf(
        withClock({
          startEvent: 'application_completed',
          onlyWhen: {
            fact: 'atLeast',
            n: 1,
            of: [{ fact: 'switch', key: 'xx.silence_grants', is: true }],
          },
        }).manifest,
      ),
    ).toContain(ENGINE_ONLY_FACT))

  it('accepts reserved and legacy start events', () => {
    expect(issuesOf(withRule('xx.sr.record_grant', { startEvent: 'completed' }).manifest)).toEqual(
      [],
    )
    expect(
      issuesOf(withRule('xx.sr.record_grant', { startEvent: 'application_completed' }).manifest),
    ).toEqual([])
  })
})
