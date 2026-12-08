import { describe, expect, it } from 'vitest'
import { APPLICATION_EVENTS } from '@/features/lifecycle/events/applicationEvents'
import { ENGINE_EVENT_ALIASES, ENGINE_EVENTS } from '@/features/lifecycle/events/engineEvents'
import { withAliases } from '@/features/lifecycle/runner/reservedEvents'
import { type Lifecycle, type PackManifest, PackManifestSchema } from '@/features/packs/schema'
import { XX_PACK } from '@/test/packs/xx'

function issuesOf(manifest: PackManifest): string[] {
  const parsed = PackManifestSchema.safeParse(manifest)
  return parsed.success ? [] : parsed.error.issues.map((i) => i.message)
}

function withLifecycle(lifecycle: Lifecycle): PackManifest {
  const m = XX_PACK.manifest
  return { ...m, lifecycles: [...(m.lifecycles ?? []), lifecycle] }
}

function twoStateFixture(key: string, caseKind: Lifecycle['caseKind']): Lifecycle {
  return {
    key,
    version: 1,
    caseKind,
    initial: 'a',
    states: [
      { key: 'a', label: 'A', category: 'open' },
      { key: 'b', label: 'B', category: 'closed_other', terminal: true },
    ],
    transitions: [],
  }
}

function step(key: string): Lifecycle['transitions'][number] {
  return {
    key,
    label: key,
    from: 'a',
    to: 'b',
    action: { type: 'staff_action' },
    actors: ['official'],
  }
}

const orderFixture = twoStateFixture('xx.order_fixture', 'enforcement_order')
const recordsFixture = twoStateFixture('xx.records_fixture', 'records_request')
const inspectionFixture = twoStateFixture('xx.inspection_fixture', 'inspection')
const serveFixture = step('serve')
const respondFixture = step('respond')
const passFixture = step('pass')

const FORMER_LEGACY_WITH_EMITTER = [
  'regional_impact_notice_mailed',
  'acceptance_meeting_set',
  'hearing_held',
  'final_approval',
  'final_written_approval',
  'board_vote',
  'decision_filed',
  'rehearing_vote',
  'project_final_approval',
  'administrative_decision',
  'order_served',
  'cure_notice_sent',
  'judgment_entered',
  'citation_issued',
  'citation_hearing_scheduled',
  'final_order_entered',
  'rtk_request_received',
  'rtk_time_statement',
  'final_action_taken',
  'review_hearing_scheduled',
]

describe('engine events by kind', () => {
  it('accepts a kind engine event only in a lifecycle of that kind', () => {
    expect(
      issuesOf(
        withLifecycle({
          ...orderFixture,
          transitions: [{ ...serveFixture, emits: ['order_served'] }],
        }),
      ),
    ).toEqual([])
    expect(
      issuesOf(
        withLifecycle({
          ...recordsFixture,
          transitions: [{ ...respondFixture, emits: ['order_served'] }],
        }),
      ),
    ).toContain(
      'lifecycle xx.records_fixture@1: transition respond: order_served is an engine event of enforcement_order',
    )
  })

  it('accepts an application event emitted on the parent of an inspection', () =>
    expect(
      issuesOf(
        withLifecycle({
          ...inspectionFixture,
          transitions: [
            { ...passFixture, effects: [{ type: 'emit_on_parent', event: 'inspection_passed' }] },
          ],
        }),
      ),
    ).toEqual([]))

  it('keeps the application event names as re-exports', () =>
    expect(APPLICATION_EVENTS).toEqual(
      ENGINE_EVENTS.application.filter((e) =>
        (APPLICATION_EVENTS as readonly string[]).includes(e),
      ),
    ))

  it('gives every former legacy key with an emitter a kind, and drops the three with none', () => {
    const listed = new Set(Object.values(ENGINE_EVENTS).flat())
    expect(FORMER_LEGACY_WITH_EMITTER.filter((key) => !listed.has(key))).toEqual([])
    expect(
      ['recommendation_made', 'commission_tie_vote', 'legislative_review_requested'].filter((key) =>
        listed.has(key),
      ),
    ).toEqual([])
  })

  it('writes the kind alias beside received for every non-application kind', () => {
    expect(ENGINE_EVENT_ALIASES.records_request).toEqual({ received: 'rtk_request_received' })
    expect(withAliases({ kind: 'citation', id: 'c' }, inspectionFixture, ['received'])).toEqual([
      'received',
      'citation_issued',
    ])
    expect(withAliases({ kind: 'inspection', id: 'i' }, inspectionFixture, ['received'])).toEqual([
      'received',
    ])
  })
})
