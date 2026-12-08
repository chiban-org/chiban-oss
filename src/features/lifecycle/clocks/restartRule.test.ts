import { describe, expect, it } from 'vitest'
import { packById } from '@/features/packs/registry'
import { XX_ACTIVITY_KEY, XX_ACTIVITY_RESTART } from '@/test/packs/xx/vocabulary/clockEventsRestart'
import { issuesOf, withRuleField } from '@/test/packs/xx/vocabulary/helpers'

describe('restartOn in a pack', () => {
  it('keeps NH, Maine and Kentucky valid', () => {
    for (const id of ['nh', 'me', 'ky']) expect(issuesOf(packById(id).manifest)).toEqual([])
  })

  it('accepts a declared event and an engine event', () => {
    expect(issuesOf(XX_ACTIVITY_RESTART.manifest)).toEqual([])
    const engine = withRuleField(XX_ACTIVITY_RESTART.manifest, XX_ACTIVITY_KEY, {
      restartOn: ['xx.work_inspected', 'inspection_passed'],
    })
    expect(issuesOf(engine)).toEqual([])
  })

  it('accepts a reserved event', () => {
    const reserved = withRuleField(XX_ACTIVITY_RESTART.manifest, XX_ACTIVITY_KEY, {
      restartOn: ['xx.work_inspected', 'decided'],
    })
    expect(issuesOf(reserved)).toEqual([])
  })

  it('refuses an event the pack does not declare', () => {
    const typo = withRuleField(XX_ACTIVITY_RESTART.manifest, XX_ACTIVITY_KEY, {
      restartOn: ['xx.work_inspected', 'xx.work_inspectd'],
    })
    expect(issuesOf(typo)).toContain(
      'clock xx.permit.activity restarts on event xx.work_inspectd, which the pack does not declare',
    )
  })
})
