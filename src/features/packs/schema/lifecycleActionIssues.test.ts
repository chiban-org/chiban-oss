import { describe, expect, it } from 'vitest'
import { packById } from '@/features/packs/registry'
import {
  type Lifecycle,
  type OperationOfLawSpec,
  PackManifestSchema,
} from '@/features/packs/schema'
import { XX_LIFECYCLE, XX_REVIEW_PROCESS } from '@/test/packs/xx/lifecycle'
import { mapTransition, REQUEST_GRANT, xxLifecycleWith } from '@/test/packs/xx/lifecycleVariants'

function issuesOf(manifest: unknown): string[] {
  const parsed = PackManifestSchema.safeParse(manifest)
  return parsed.success ? [] : parsed.error.issues.map((i) => i.message)
}

const L = 'lifecycle xx.review_process@1:'

function grantBySilence() {
  const found = XX_REVIEW_PROCESS.transitions.find((t) => t.key === 'grant_by_silence')
  if (found === undefined) throw new Error('missing grant_by_silence')
  return found
}

const law = (patch: Partial<OperationOfLawSpec>) =>
  mapTransition('grant_by_silence', {
    operationOfLaw: { ...grantBySilence().operationOfLaw!, ...patch },
  })

const withDecisionRule = (patch: Record<string, unknown>) =>
  XX_LIFECYCLE.manifest.rules.map((r) => (r.key === 'xx.sr.decision' ? { ...r, ...patch } : r))

describe('lifecycle action checks', () => {
  it('accepts the xx lifecycle', () => expect(issuesOf(XX_LIFECYCLE.manifest)).toEqual([]))

  it.each(['nh', 'me', 'ky'])('adds no issue to the %s pack', (id) =>
    expect(issuesOf(packById(id).manifest)).toEqual([]))

  it.each([
    [
      mapTransition('decide', { action: { type: 'body_vote', outcomes: [] } }),
      `${L} transition decide action body_vote params are invalid at outcomes`,
    ],
    [
      mapTransition('decide', {
        action: { type: 'body_vote', outcomes: ['grant', 'deny'], denominator: 'eligible' },
      }),
      `${L} transition decide action body_vote params are invalid at denominator`,
    ],
    [
      mapTransition('decide', { to: { grant: 'land_board_granted', approve: 'turned_down' } }),
      `${L} transition decide maps outcome approve, which body_vote does not return`,
    ],
    [
      mapTransition('decide', { to: { grant: 'land_board_granted' } }),
      `${L} transition decide does not map outcome deny`,
    ],
    [
      mapTransition('take_up', { to: { grant: 'before_land_board' } }),
      `${L} transition take_up maps outcomes but staff_action returns none here`,
    ],
    [
      law({ clock: 'xx.nope' }),
      `${L} transition grant_by_silence fires on xx.nope, which is not a clock rule`,
    ],
    [
      law({ trigger: 'on_finality', select: undefined }),
      `${L} transition grant_by_silence trigger on_finality needs a select`,
    ],
    [
      law({ effectiveOn: 'request_on' }),
      `${L} transition grant_by_silence effectiveOn request_on needs trigger on_request_after_elapse`,
    ],
    [
      law({ trigger: 'on_request_after_elapse' }),
      `${L} transition grant_by_silence trigger on_request_after_elapse needs a review_request transition naming xx.sr.decision`,
    ],
    [
      law({
        select: [
          { when: { fact: 'switch', key: 'xx.silence_grants', is: true }, outcome: 'approve' },
        ],
      }),
      `${L} transition grant_by_silence selects outcome approve, which staff_action does not return`,
    ],
    [
      mapTransition('extend_review', {
        effects: [
          {
            type: 'adjust_clock',
            clock: 'xx.sr.decision',
            kind: 'extension',
            days: 0,
            reason: 'x',
          },
        ],
      }),
      `${L} transition extend_review effect adjust_clock params are invalid at days`,
    ],
    [
      mapTransition('extend_review', {
        effects: [
          { type: 'adjust_clock', clock: 'xx.nope', kind: 'extension', days: 14, reason: 'x' },
        ],
      }),
      `${L} transition extend_review effect adjust_clock names xx.nope, which is not a clock rule`,
    ],
    [
      mapTransition('decide', { effects: [{ type: 'emit_on_parent', event: 'xx.nope' }] }),
      `${L} transition decide effect emit_on_parent emits undeclared event xx.nope`,
    ],
    [
      mapTransition('decide', { outcomeEmits: { approve: ['xx.review_opened'] } }),
      `${L} transition decide emits on outcome approve, which body_vote does not return`,
    ],
    [
      mapTransition('decide', {
        effects: [{ type: 'emit_on_parent', event: 'board_vote', outcomes: ['grant', 'approve'] }],
      }),
      `${L} transition decide effect emit_on_parent names outcome approve, which body_vote does not return`,
    ],
    [
      mapTransition('take_up', {
        effects: [{ type: 'emit_on_parent', event: 'board_vote', outcomes: ['grant'] }],
      }),
      `${L} transition take_up effect emit_on_parent names outcome grant, which staff_action does not return`,
    ],
    [
      mapTransition('decide', {
        effects: [{ type: 'emit_on_parent', event: 'board_vote', outcomes: [] }],
      }),
      `${L} transition decide effect emit_on_parent params are invalid at outcomes`,
    ],
    [
      mapTransition('decide', {
        effects: [{ type: 'emit_on_parent', event: 'board_vote', link: 'xx.nope' }],
      }),
      `${L} transition decide effect emit_on_parent names link xx.nope, which the pack does not declare`,
    ],
  ] as [(l: Lifecycle) => Lifecycle, string][])('refuses %#', (change, message) =>
    expect(issuesOf(xxLifecycleWith(change).manifest)).toContain(message))

  it('lets a child move emit a legacy engine event on its parent', () =>
    expect(
      issuesOf(
        xxLifecycleWith(
          mapTransition('decide', { effects: [{ type: 'emit_on_parent', event: 'board_vote' }] }),
        ).manifest,
      ),
    ).not.toContain(
      `${L} transition decide effect emit_on_parent emits undeclared event board_vote`,
    ))

  it('accepts an emit limited to outcomes the step returns and sent through a declared link', () =>
    expect(
      issuesOf(
        xxLifecycleWith(
          mapTransition('decide', {
            effects: [
              {
                type: 'emit_on_parent',
                event: 'board_vote',
                outcomes: ['deny'],
                link: 'xx.related',
              },
            ],
          }),
        ).manifest,
      ),
    ).toEqual([]))

  it('refuses an extension the clock does not allow', () => {
    const rules = withDecisionRule({ allowedAdjustments: ['waiver'] })
    expect(issuesOf(xxLifecycleWith((l) => l, { rules }).manifest)).toContain(
      `${L} transition extend_review effect adjust_clock kind extension is refused by xx.sr.decision: adjustment_not_allowed`,
    )
  })

  it('refuses an extension of a clock that cannot be extended', () => {
    const rules = withDecisionRule({ extension: { allowed: false, note: 'None.' } })
    expect(issuesOf(xxLifecycleWith((l) => l, { rules }).manifest)).toContain(
      `${L} transition extend_review effect adjust_clock kind extension is refused by xx.sr.decision: not_extendable`,
    )
  })

  it('refuses an operation-of-law clock whose consequence is not the lifecycle outcome', () => {
    const rules = withDecisionRule({ consequence: { kind: 'lapse', text: 'Lapses.' } })
    expect(issuesOf(xxLifecycleWith((l) => l, { rules }).manifest)).toContain(
      `${L} transition grant_by_silence operationOfLaw clock xx.sr.decision needs consequence lifecycle_outcome`,
    )
  })

  it('accepts on_request_after_elapse with its request move', () => {
    const onRequest = law({ trigger: 'on_request_after_elapse', effectiveOn: 'request_on' })
    const pack = xxLifecycleWith((l) => {
      const next = onRequest(l)
      return { ...next, transitions: [...next.transitions, REQUEST_GRANT] }
    })
    expect(issuesOf(pack.manifest)).toEqual([])
  })
})
