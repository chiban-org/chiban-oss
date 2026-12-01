import { describe, expect, it } from 'vitest'
import { packById } from '@/features/packs/registry'
import { PackManifestSchema } from '@/features/packs/schema'
import { regionalImpactWorkflowIssues } from '@/features/packs/schema/manifestReferences'

describe('regional impact workflow check', () => {
  it('accepts the New Hampshire regional impact determination', () => {
    expect(regionalImpactWorkflowIssues(packById('nh').manifest)).toEqual([])
  })

  it('accepts a pack without a regional impact role', () => {
    expect(regionalImpactWorkflowIssues(packById('me').manifest)).toEqual([])
  })

  it('refuses a regional impact role on a determination without the three workflow answers', () => {
    const data = packById('nh').manifest
    const roles = { ...data.roles, determinations: { regionalImpact: 'nh.des_proximity' } }
    expect(
      PackManifestSchema.safeParse({ ...data, roles }).error?.issues.map((i) => i.message),
    ).toContain(
      'the regional impact workflow needs answers yes, no and previously_determined on nh.des_proximity',
    )
  })

  it('refuses the three answers when the reference moves to another answer', () => {
    const data = packById('nh').manifest
    const determinations = data.determinations.map((d) =>
      d.key === 'nh.regional_impact'
        ? {
            ...d,
            answers: d.answers.map((a) => ({
              ...a,
              requires: a.key === 'no' ? ('reference' as const) : null,
            })),
          }
        : d,
    )
    expect(regionalImpactWorkflowIssues({ ...data, determinations })).toEqual([
      'the regional impact workflow needs answers yes, no and previously_determined on nh.regional_impact',
    ])
  })
})
