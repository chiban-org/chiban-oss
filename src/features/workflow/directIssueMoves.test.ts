import { NH_DIRECT_ISSUE_SWITCH } from '@packs/nh/lifecycles/shared'
import { describe, expect, it } from 'vitest'
import { lifecycleForClassification } from '@/features/lifecycle/pinnedLifecycle'
import { loadPack } from '@/features/packs/loadPack'
import { classificationOf } from '@/features/packs/probes/probe'
import type { Lifecycle, LifecycleTransition } from '@/features/packs/schema/lifecycle'
import { issuesDirectlyOn } from '@/features/workflow/lifecycleSwitches'
import { validateWorkflow } from '@/features/workflow/validateWorkflow'

const REFUSING = { ...classificationOf('nh.building_permit'), directIssueAllowed: false }
const SECOND_SWITCH = 'nh.second_direct_issue'

function shippedPermit(): Lifecycle {
  const lifecycle = lifecycleForClassification(loadPack(), 'nh.building_permit')
  if (lifecycle === null) throw new TypeError('no building permit lifecycle')
  return lifecycle
}

function withCounterIssue(change: (t: LifecycleTransition) => LifecycleTransition[]): Lifecycle {
  const lifecycle = shippedPermit()
  return {
    ...lifecycle,
    transitions: lifecycle.transitions.flatMap((t) =>
      t.key === 'issue_at_counter' ? change(t) : [t],
    ),
  }
}

const unconditional = withCounterIssue(({ requiresSwitch: _, ...t }) => [t])
const secondSwitched = withCounterIssue((t) => [
  t,
  { ...t, key: 'issue_at_counter_second', requiresSwitch: SECOND_SWITCH },
])
const whenSwitched = withCounterIssue(({ requiresSwitch: _, ...t }) => [
  { ...t, when: { fact: 'switch', key: SECOND_SWITCH, is: true } },
])

function workflow(switches: Record<string, boolean>) {
  return { switches, substeps: [], closesOn: 'staff_closes' as const }
}

function directIssueRefusals(lifecycle: Lifecycle, switches: Record<string, boolean>) {
  return validateWorkflow(workflow(switches), REFUSING, lifecycle, {
    [NH_DIRECT_ISSUE_SWITCH]: false,
  }).filter((i) => i.code === 'direct_issue_not_allowed')
}

describe('direct issue where the classification forbids it', () => {
  it('is refused for an unconditional issue move from intake', () => {
    expect(directIssueRefusals(unconditional, {})).toEqual([{ code: 'direct_issue_not_allowed' }])
    expect(issuesDirectlyOn({}, unconditional, {})).toBe(true)
  })

  it('is refused when a second switched issue move from intake is on', () => {
    const switches = { [NH_DIRECT_ISSUE_SWITCH]: false, [SECOND_SWITCH]: true }
    expect(directIssueRefusals(secondSwitched, switches)).toEqual([
      { code: 'direct_issue_not_allowed' },
    ])
    expect(issuesDirectlyOn(switches, secondSwitched, {})).toBe(true)
  })

  it('is refused when a switch condition admits the issue move, and not when it rules it out', () => {
    expect(directIssueRefusals(whenSwitched, { [SECOND_SWITCH]: true })).toEqual([
      { code: 'direct_issue_not_allowed' },
    ])
    expect(directIssueRefusals(whenSwitched, { [SECOND_SWITCH]: false })).toEqual([])
  })

  it('is not refused for the shipped lifecycle with its switch off', () => {
    expect(directIssueRefusals(shippedPermit(), { [NH_DIRECT_ISSUE_SWITCH]: false })).toEqual([])
    expect(issuesDirectlyOn({ [NH_DIRECT_ISSUE_SWITCH]: false }, shippedPermit(), {})).toBe(false)
  })
})
