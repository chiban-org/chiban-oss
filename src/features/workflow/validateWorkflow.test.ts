import { NH_DIRECT_ISSUE_SWITCH } from '@packs/nh/lifecycles/shared'
import { describe, expect, it } from 'vitest'
import { lifecycleForClassification } from '@/features/lifecycle/pinnedLifecycle'
import { loadPack } from '@/features/packs/loadPack'
import { classificationOf } from '@/features/packs/probes/probe'
import { validateWorkflow } from '@/features/workflow/validateWorkflow'

const SPR = classificationOf('nh.pb_site_plan')
const VAR = classificationOf('nh.zba_variance')
const PERMIT = classificationOf('nh.building_permit')
const lifecycleOf = (key: string) => lifecycleForClassification(loadPack(), key)

const base = (substeps: { state: never; key: string; label: string }[], direct = false) => ({
  ...(direct ? { switches: { [NH_DIRECT_ISSUE_SWITCH]: true } } : {}),
  substeps,
  closesOn: 'staff_closes' as const,
})
const step = (state: string, key: string) => ({ state: state as never, key, label: key })

describe('validateWorkflow', () => {
  it('removing the hearing substep from VAR is missing_required_substep', () => {
    expect(validateWorkflow(base([]), VAR, lifecycleOf(VAR.key))).toEqual([
      { code: 'missing_required_substep', state: 'under_review', key: 'hearing' },
    ])
  })

  it('a variance with the hearing substep has no issues', () => {
    expect(
      validateWorkflow(base([step('under_review', 'hearing')]), VAR, lifecycleOf(VAR.key)),
    ).toEqual([])
  })

  it('SPR needs both filed and hearing', () => {
    expect(
      validateWorkflow(base([step('under_review', 'hearing')]), SPR, lifecycleOf(SPR.key)),
    ).toEqual([{ code: 'missing_required_substep', state: 'submitted', key: 'filed' }])
  })

  it('switching on direct issue where the classification refuses it is direct_issue_not_allowed', () => {
    const refusing = { ...PERMIT, directIssueAllowed: false }
    expect(validateWorkflow(base([], true), refusing, lifecycleOf(PERMIT.key))).toEqual([
      { code: 'direct_issue_not_allowed' },
    ])
  })

  it('direct issue stays allowed for a building permit', () => {
    expect(validateWorkflow(base([], true), PERMIT, lifecycleOf(PERMIT.key))).toEqual([])
  })

  it('a substep on closed is terminal_state_substep', () => {
    expect(
      validateWorkflow(base([step('closed', 'archive')]), PERMIT, lifecycleOf(PERMIT.key)),
    ).toEqual([{ code: 'terminal_state_substep', state: 'closed', key: 'archive' }])
  })

  it('a repeated key within a state is duplicate_substep', () => {
    const workflow = base([step('submitted', 'intake'), step('submitted', 'intake')])
    expect(validateWorkflow(workflow, PERMIT, lifecycleOf(PERMIT.key))).toEqual([
      { code: 'duplicate_substep', state: 'submitted', key: 'intake' },
    ])
  })

  it('an unknown state is unknown_state', () => {
    expect(validateWorkflow(base([step('limbo', 'x')]), PERMIT, lifecycleOf(PERMIT.key))).toEqual([
      { code: 'unknown_state', state: 'limbo', key: 'x' },
    ])
  })
})
