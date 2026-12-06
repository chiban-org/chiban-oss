import { describe, expect, it } from 'vitest'
import type { Lifecycle } from '@/features/packs/schema/lifecycle'
import { workflowIssueText } from '@/features/workflow/issueText'
import { validateWorkflow } from '@/features/workflow/validateWorkflow'
import { XX_OPTIONAL_LIFECYCLE } from '@/test/packs/xx/optionalStateLifecycle'
import { effectiveGraph, effectiveGraphIssues } from './effectiveGraph'

const WORKFLOW = { allowsDirectIssue: false, substeps: [], closesOn: 'staff_closes' as const }
const NO_REQUIRED = { requiredSubsteps: [], directIssueAllowed: false }

const STRAIGHT_IN: Lifecycle['transitions'][number] = {
  key: 'straight_in',
  label: 'Straight in',
  from: 'submitted',
  to: 'under_review',
  action: { type: 'staff_action' },
  actors: ['official'],
}

function lifecycleWith(transitions: Lifecycle['transitions']): Lifecycle {
  return { ...XX_OPTIONAL_LIFECYCLE, transitions: [...transitions, STRAIGHT_IN] }
}

describe('effective graph', () => {
  it('refuses switching off an optional state that has no bypass, naming it', () =>
    expect(
      effectiveGraphIssues(XX_OPTIONAL_LIFECYCLE, { optionalStates: { site_visit: false } }),
    ).toEqual([{ code: 'optional_state_without_bypass', state: 'site_visit' }]))

  it('accepts switching off a state with a bypass, and the bypass joins the graph', () => {
    expect(
      effectiveGraphIssues(XX_OPTIONAL_LIFECYCLE, { optionalStates: { staff_review: false } }),
    ).toEqual([])
    expect(
      effectiveGraph(XX_OPTIONAL_LIFECYCLE, {
        optionalStates: { staff_review: false },
      }).transitions.map((t) => t.key),
    ).toContain('skip_staff_review')
  })

  it('leaves the bypass out of the graph while its state is on', () =>
    expect(effectiveGraph(XX_OPTIONAL_LIFECYCLE, {}).transitions.map((t) => t.key)).not.toContain(
      'skip_staff_review',
    ))

  it('drops a switched-off state and every transition into it', () => {
    const graph = effectiveGraph(XX_OPTIONAL_LIFECYCLE, { optionalStates: { staff_review: false } })
    expect(graph.states).not.toContain('staff_review')
    expect(graph.transitions.map((t) => t.key)).not.toContain('to_staff_review')
  })

  it('refuses switching off a state the pack does not make optional', () =>
    expect(
      effectiveGraphIssues(XX_OPTIONAL_LIFECYCLE, { optionalStates: { under_review: false } }),
    ).toEqual([{ code: 'state_not_optional', state: 'under_review' }]))

  it('reports a state no case could reach', () =>
    expect(
      effectiveGraphIssues(
        lifecycleWith(XX_OPTIONAL_LIFECYCLE.transitions.filter((t) => t.key !== 'to_site_visit')),
        {},
      ),
    ).toEqual([{ code: 'unreachable_state', state: 'site_visit' }]))

  it('reports a state with no way to a final state', () =>
    expect(
      effectiveGraphIssues(
        lifecycleWith(
          XX_OPTIONAL_LIFECYCLE.transitions
            .filter((t) => t.key !== 'visit_done')
            .map((t) =>
              t.key === 'withdraw'
                ? { ...t, from: ['submitted', 'staff_review', 'under_review'] }
                : t,
            ),
        ),
        {},
      ),
    ).toEqual([{ code: 'no_way_out', state: 'site_visit' }]))

  it('reports a substep on a state the lifecycle lacks', () =>
    expect(
      validateWorkflow(
        { ...WORKFLOW, substeps: [{ state: 'hearing_room', key: 'filed', label: 'Filed' }] },
        NO_REQUIRED,
        XX_OPTIONAL_LIFECYCLE,
      ),
    ).toContainEqual({ code: 'unknown_state', state: 'hearing_room', key: 'filed' }))

  it('reports a local name on a state the lifecycle lacks', () =>
    expect(
      validateWorkflow(
        { ...WORKFLOW, localNames: { hearing_room: 'Hearing room' } },
        NO_REQUIRED,
        XX_OPTIONAL_LIFECYCLE,
      ),
    ).toContainEqual({ code: 'unknown_local_name', state: 'hearing_room' }))

  it('reports a switch the pack does not declare', () =>
    expect(
      validateWorkflow(
        { ...WORKFLOW, switches: { 'xx.nothing': true } },
        NO_REQUIRED,
        XX_OPTIONAL_LIFECYCLE,
      ),
    ).toContainEqual({ code: 'unknown_switch', key: 'xx.nothing' }))

  it('carries the effective graph issues into the workflow check', () =>
    expect(
      validateWorkflow(
        { ...WORKFLOW, optionalStates: { site_visit: false } },
        NO_REQUIRED,
        XX_OPTIONAL_LIFECYCLE,
      ),
    ).toEqual([{ code: 'optional_state_without_bypass', state: 'site_visit' }]))

  it('words the refusal with the state label', () =>
    expect(
      workflowIssueText(
        { code: 'optional_state_without_bypass', state: 'site_visit' },
        XX_OPTIONAL_LIFECYCLE,
      ),
    ).toBe('Site visit cannot be switched off: the state pack declares no way around it.'))
})
