import { describe, expect, it } from 'vitest'
import { type Lifecycle, PackManifestSchema } from '@/features/packs/schema'
import { XX_LIFECYCLE } from '@/test/packs/xx/lifecycle'
import {
  mapState,
  mapTransition,
  REQUEST_GRANT,
  xxLifecycleWith,
} from '@/test/packs/xx/lifecycleVariants'

function issuesOf(manifest: unknown): string[] {
  const parsed = PackManifestSchema.safeParse(manifest)
  return parsed.success ? [] : parsed.error.issues.map((i) => i.message)
}

const L = 'lifecycle xx.review_process@1:'

const decisionRule = () => {
  const found = XX_LIFECYCLE.manifest.rules.find((r) => r.key === 'xx.sr.decision')
  if (found === undefined) throw new Error('missing xx.sr.decision')
  return found
}

const withRuleVersions = (versions: Record<string, unknown>[]) => [
  ...XX_LIFECYCLE.manifest.rules.filter((r) => r.key !== 'xx.sr.decision'),
  ...versions.map((patch) => ({ ...decisionRule(), ...patch })),
]

const nonExtendable = { version: 2, extension: { allowed: false, note: 'None.' } }
const extendable = { version: 1 }

describe('reopening actors', () => {
  it('refuses a reopening whose own stay outcome supplies the deciding authority', () => {
    const change = mapTransition('reconsider', {
      to: { stay: 'land_board_granted', reopen: 'before_land_board' },
      action: { type: 'body_vote', outcomes: ['stay', 'reopen'] },
      actors: ['applicant'],
    })
    expect(issuesOf(xxLifecycleWith(change).manifest)).toContain(
      `${L} transition reconsider reopens land_board_granted and its actors are neither operation_of_law nor the body that decided it`,
    )
  })
})

describe('outcome-keyed by-law targets', () => {
  it('refuses a by-law move with an outcome-keyed target and no select', () => {
    const change = (l: Lifecycle) =>
      mapTransition('grant_by_silence', {
        operationOfLaw: {
          clock: 'xx.sr.decision',
          trigger: 'on_elapse',
          effectiveOn: 'original_due',
        },
      })(l)
    expect(issuesOf(xxLifecycleWith(change).manifest)).toContain(
      `${L} transition grant_by_silence maps outcomes and needs a select that names an outcome`,
    )
  })

  it('refuses a select entry with no outcome on an outcome-keyed target', () => {
    const change = mapTransition('grant_by_silence', {
      operationOfLaw: {
        clock: 'xx.sr.decision',
        trigger: 'on_elapse',
        effectiveOn: 'original_due',
        select: [{ when: { fact: 'switch', key: 'xx.silence_grants', is: true }, outcome: null }],
      },
    })
    expect(issuesOf(xxLifecycleWith(change).manifest)).toContain(
      `${L} transition grant_by_silence maps outcomes and needs a select that names an outcome`,
    )
  })
})

describe('clock rule version selection', () => {
  it.each([
    ['non-extendable v2 declared first', [nonExtendable, extendable]],
    ['non-extendable v2 declared last', [extendable, nonExtendable]],
  ])('judges an extension against the latest version, %s', (_name, versions) => {
    const pack = xxLifecycleWith((l) => l, { rules: withRuleVersions(versions) })
    expect(issuesOf(pack.manifest)).toContain(
      `${L} transition extend_review effect adjust_clock kind extension is refused by xx.sr.decision: not_extendable`,
    )
  })

  it.each([
    [
      'extendable v2 declared first',
      [{ version: 2 }, { version: 1, extension: { allowed: false, note: 'None.' } }],
    ],
    [
      'extendable v2 declared last',
      [{ version: 1, extension: { allowed: false, note: 'None.' } }, { version: 2 }],
    ],
  ])('accepts an extension when the latest version allows it, %s', (_name, versions) => {
    const pack = xxLifecycleWith((l) => l, { rules: withRuleVersions(versions) })
    expect(issuesOf(pack.manifest)).toEqual([])
  })
})

describe('transition condition references', () => {
  const guarded = (when: unknown) => mapTransition('take_up', { when: when as never })

  it('refuses a guard on an undeclared determination', () => {
    const change = guarded({ fact: 'determination', key: 'nope', is: false })
    expect(issuesOf(xxLifecycleWith(change).manifest)).toContain(
      `${L} transition take_up condition names determination nope, which the pack does not declare`,
    )
  })

  it('refuses a deadline guard on an undeclared clock', () => {
    const change = guarded({ fact: 'clockDeadline', clock: 'xx.sr.nope', passed: false })
    expect(issuesOf(xxLifecycleWith(change).manifest)).toContain(
      `${L} transition take_up condition names clock xx.sr.nope, which is not a clock rule`,
    )
  })

  it('refuses a link guard on an undeclared link kind, nested in atLeast', () => {
    const change = guarded({
      fact: 'atLeast',
      n: 1,
      of: [{ fact: 'linked', link: 'xx.nope', quantifier: 'none', match: { open: true } }],
    })
    expect(issuesOf(xxLifecycleWith(change).manifest)).toContain(
      `${L} transition take_up condition names link kind xx.nope, which the pack does not declare`,
    )
  })

  it('accepts a link guard on a declared link kind', () => {
    const change = guarded({ fact: 'linked', link: 'xx.related', quantifier: 'none', match: {} })
    expect(issuesOf(xxLifecycleWith(change).manifest)).toEqual([])
  })

  it('refuses a precondition on an undeclared determination', () => {
    const change = mapTransition('grant_by_silence', {
      operationOfLaw: {
        clock: 'xx.sr.decision',
        trigger: 'on_elapse',
        effectiveOn: 'original_due',
        select: [
          { when: { fact: 'switch', key: 'xx.silence_grants', is: true }, outcome: 'grant' },
        ],
        precondition: { fact: 'determination', key: 'nope', is: true },
      },
    })
    expect(issuesOf(xxLifecycleWith(change).manifest)).toContain(
      `${L} transition grant_by_silence condition names determination nope, which the pack does not declare`,
    )
  })

  it('refuses a select on an undeclared local option', () => {
    const change = mapTransition('grant_by_silence', {
      operationOfLaw: {
        clock: 'xx.sr.decision',
        trigger: 'on_elapse',
        effectiveOn: 'original_due',
        select: [{ when: { fact: 'localOption', option: 'nope', is: true }, outcome: 'grant' }],
      },
    })
    expect(issuesOf(xxLifecycleWith(change).manifest)).toContain(
      `${L} transition grant_by_silence localOption names unknown option nope`,
    )
  })

  it('refuses a guard on a value the option does not offer', () => {
    const option = XX_LIFECYCLE.manifest.localOptions.options.find((o) => o.kind === 'choice')
    if (option === undefined) throw new Error('xx declares no choice option')
    const change = guarded({ fact: 'localOption', option: option.key, is: 'not_a_choice' })
    expect(issuesOf(xxLifecycleWith(change).manifest)).toContain(
      `${L} transition take_up localOption value not_a_choice is not a choice of ${option.key}`,
    )
  })

  it('refuses a review_request naming a clock that is not a rule', () => {
    const change = (l: Lifecycle) => ({
      ...l,
      transitions: [
        ...l.transitions,
        { ...REQUEST_GRANT, action: { type: 'review_request' as const, clock: 'xx.nope' } },
      ],
    })
    expect(issuesOf(xxLifecycleWith(change).manifest)).toContain(
      `${L} transition request_grant review_request names xx.nope, which is not a clock rule`,
    )
  })

  it('accepts a review_request naming a clock rule', () => {
    const change = (l: Lifecycle) => ({ ...l, transitions: [...l.transitions, REQUEST_GRANT] })
    expect(issuesOf(xxLifecycleWith(change).manifest)).toEqual([])
  })
})

describe('optional state bypass', () => {
  it('refuses a bypass that starts inside the state it skips and has no target', () => {
    const change = mapState('before_land_board', { optional: { bypass: 'extend_review' } })
    expect(issuesOf(xxLifecycleWith(change).manifest)).toContain(
      `${L} optional state before_land_board bypass extend_review cannot be taken on the way into the state it skips`,
    )
  })

  it('accepts a bypass that leaves an entering state for another state', () => {
    const change = mapState('before_land_board', { optional: { bypass: 'abandon' } })
    expect(issuesOf(xxLifecycleWith(change).manifest)).toEqual([])
  })
})
