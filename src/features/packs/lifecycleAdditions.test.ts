import { describe, expect, expectTypeOf, it } from 'vitest'
import { STEP_PAYLOAD_KEYS } from '@/features/lifecycle/steps/payloads'
import { STEP_TYPES } from '@/features/lifecycle/steps/registry'
import { packById } from '@/features/packs/registry'
import {
  type PackManifest,
  PackManifestSchema,
  type ScenarioRunOutCase,
} from '@/features/packs/schema'
import { XX_PACK } from '@/test/packs/xx'
import { XX_LIFECYCLE } from '@/test/packs/xx/lifecycle'
import { XX_SR_DECISION_KEY } from '@/test/packs/xx/lifecycleRules'
import { mapTransition, xxLifecycleWith } from '@/test/packs/xx/lifecycleVariants'

function issuesOf(manifest: unknown): string[] {
  const parsed = PackManifestSchema.safeParse(manifest)
  return parsed.success ? [] : parsed.error.issues.map((i) => i.message)
}

const L = 'lifecycle xx.review_process@1:'
const BASE = XX_LIFECYCLE.manifest

function withRule(key: string, patch: Record<string, unknown>): PackManifest {
  return {
    ...BASE,
    rules: BASE.rules.map((r) => (r.key === key ? { ...r, ...patch } : r)),
  }
}

const LATE_NOTE = {
  key: 'late_note',
  label: 'Late note',
  from: 'granted_by_silence',
  action: { type: 'staff_action' as const },
  actors: ['official'],
  lateEntry: true as const,
}

const WRAP_UP = {
  key: 'wrap_up',
  label: 'Wrap up',
  from: 'granted_by_silence',
  to: 'abandoned',
  action: { type: 'staff_action' as const },
  actors: ['official'],
}

const VOTE = {
  outcome: 'approved',
  voted_on: '2027-03-10',
  motion: 'Move to approve.',
  votes_for: 5,
  votes_against: 1,
  votes_abstain: 0,
  votes_recused: 0,
}

describe('phase 2 lifecycle additions', () => {
  it('accepts the xx base pack', () => expect(issuesOf(BASE)).toEqual([]))

  it('accepts the additions on the xx base pack', () => {
    const pack = xxLifecycleWith(
      (l) => ({
        ...l,
        states: l.states.map((s) =>
          s.key === 'granted_by_silence'
            ? {
                key: s.key,
                label: s.label,
                category: 'decided' as const,
                portalLabel: 'Granted by silence',
              }
            : s,
        ),
        transitions: [
          ...l.transitions.map((t) =>
            t.key === 'decide'
              ? {
                  ...t,
                  outcomeLabels: { grant: 'Granted' },
                  letterText: { '*': 'The board acted on {on}.' },
                  publicText: { grant: '{actor} granted it.' },
                }
              : t,
          ),
          LATE_NOTE,
          WRAP_UP,
        ],
      }),
      {
        holdKinds: [
          {
            key: 'xx.stay',
            label: 'Stay',
            pausesClocks: [XX_SR_DECISION_KEY],
            blocksMoves: ['decide'],
          },
        ],
        linkKinds: [
          { key: 'xx.related', label: 'Related', from: 'application', to: 'application' },
        ],
        rules: BASE.rules.map((r) =>
          r.key === 'xx.sr.court_window'
            ? { ...r, anchorEvent: 'xx.review_opened', letterText: { open: 'By {due}.' } }
            : r,
        ),
      },
    )
    expect(issuesOf(pack.manifest)).toEqual([])
  })

  it('refuses select text on an entry that names an outcome', () => {
    const t = BASE.lifecycles?.[0]?.transitions.find((x) => x.key === 'grant_by_silence')
    const spec = {
      ...t?.operationOfLaw,
      select: [
        {
          when: [{ fact: 'switch', key: 'xx.silence_grants', is: true }],
          outcome: 'grant',
          text: 'Why.',
        },
      ],
    }
    const pack = xxLifecycleWith(
      mapTransition('grant_by_silence', { operationOfLaw: spec as never }),
    )
    expect(issuesOf(pack.manifest)).toContain(
      `${L} transition grant_by_silence select text needs outcome null`,
    )
  })

  it('refuses lateEntry from a state no by-law move enters', () => {
    const pack = xxLifecycleWith(mapTransition('abandon', { lateEntry: true }))
    expect(issuesOf(pack.manifest)).toContain(
      `${L} transition abandon lateEntry needs a from state entered by an operation-of-law transition`,
    )
  })

  it('refuses an anchorEvent nobody declares', () =>
    expect(issuesOf(withRule('xx.sr.court_window', { anchorEvent: 'xx.nowhere' }))).toContain(
      'clock xx.sr.court_window: anchorEvent xx.nowhere is not declared',
    ))

  it('refuses a lifecycle_outcome clock no transition fires on', () =>
    expect(
      issuesOf(
        withRule('xx.sr.court_window', { consequence: { kind: 'lifecycle_outcome', text: 'T.' } }),
      ),
    ).toContain(
      'clock xx.sr.court_window: lifecycle_outcome needs exactly one operationOfLaw transition naming it',
    ))

  it('refuses a by-law clock whose consequence is not lifecycle_outcome', () =>
    expect(
      issuesOf(withRule(XX_SR_DECISION_KEY, { consequence: { kind: 'none_stated', text: 'T.' } })),
    ).toContain(
      `${L} transition grant_by_silence operationOfLaw clock xx.sr.decision needs consequence lifecycle_outcome`,
    ))

  it('refuses a hold kind pausing an undeclared clock or blocking an undeclared move', () => {
    const issues = issuesOf({
      ...BASE,
      holdKinds: [
        { key: 'xx.stay', label: 'Stay', pausesClocks: ['xx.nope'], blocksMoves: ['nope'] },
      ],
    })
    expect(issues).toContain(
      'holdKind xx.stay: pausesClocks names xx.nope, which is not a clock rule',
    )
    expect(issues).toContain(
      'holdKind xx.stay: blocksMoves names nope, which no lifecycle declares',
    )
  })

  it('refuses a link kind between things that are not case kinds', () =>
    expect(
      issuesOf({
        ...BASE,
        linkKinds: [{ key: 'xx.related', label: 'R', from: 'thing', to: 'application' }],
      }),
    ).toContain('linkKind xx.related: from is not a case kind'))

  it('refuses a substep on a state the lifecycle lacks', () => {
    const classifications = BASE.classifications.map((c) =>
      c.lifecycleKey === undefined
        ? c
        : { ...c, requiredSubsteps: [{ state: 'nowhere', key: 's' }] },
    )
    expect(issuesOf({ ...BASE, classifications })).toContain(
      'classification xx.site_review: substep s names state nowhere, which is neither a core state nor a state of lifecycle xx.review_process',
    )
  })

  it('refuses an extra field that collides with a payload key', () => {
    const action = {
      type: 'body_vote' as const,
      outcomes: ['grant', 'deny'],
      extraFields: [{ key: 'motion', label: 'M', type: 'text', required: true }],
    }
    expect(issuesOf(xxLifecycleWith(mapTransition('decide', { action })).manifest)).toContain(
      `${L} transition decide extraFields key motion collides with a payload key`,
    )
  })

  it('appends the phase 2 body_vote keys after the frozen ones', () =>
    expect(STEP_PAYLOAD_KEYS.body_vote).toEqual([
      'outcome',
      'voted_on',
      'motion',
      'votes_for',
      'votes_against',
      'votes_abstain',
      'votes_recused',
      'findings',
      'conditions',
      'hearing_id',
      'meeting_id',
      'body_size',
      'basis',
      'legislative_hearing_id',
      'vote_override',
      'vote_tie_adoption',
      'vote_late',
    ]))

  it('accepts a declared extra field and refuses an undeclared one', () => {
    const field = {
      key: 'plan_finding',
      label: 'Plan finding',
      type: 'select' as const,
      required: false,
      options: [{ value: 'agrees_with_plan', label: 'Agrees' }],
    }
    const schema = STEP_TYPES.body_vote.payloadSchema({
      type: 'body_vote',
      outcomes: ['approved'],
      extraFields: [field],
    })
    expect(schema.safeParse({ ...VOTE, plan_finding: 'agrees_with_plan' }).success).toBe(true)
    expect(schema.safeParse({ ...VOTE, evidence_summary: 'x' }).success).toBe(false)
  })

  it('freezes the record_lapse payload', () => {
    expect(STEP_PAYLOAD_KEYS.record_lapse).toEqual(['lapsed_on', 'note'])
    expect(STEP_TYPES.record_lapse.dateKey).toBe('lapsed_on')
  })

  it('takes a pack state key in a run-out scenario', () =>
    expectTypeOf<ScenarioRunOutCase['state']>().toEqualTypeOf<string>())

  it('bumps every pack to 0.14.0', () =>
    expect(
      [packById('nh'), packById('me'), packById('ky'), XX_PACK].map((p) => p.manifest.version),
    ).toEqual(['0.14.0', '0.14.0', '0.14.0', '0.14.0']))
})
