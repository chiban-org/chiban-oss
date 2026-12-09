import { describe, expect, it } from 'vitest'
import { offersCompleteness } from '@/features/applications/completenessStep'
import { withPackForTest } from '@/features/packs/registry'
import { KY_PACK } from './index'

const PLATS = [
  ['ky.plat_preliminary', 'ky.plat.preliminary_decision'],
  ['ky.plat_final', 'ky.plat.final_decision'],
] as const

const COMMISSION_RIGHTS =
  "A person or entity claiming to be injured or aggrieved by this decision who owns real property in the same zone as the property may appeal this decision to the Circuit Court of the county where the property lies within 30 days after the Planning Commission's vote. The Planning Commission, the owner of the property and the applicants must be made parties (KRS 100.347(2), (4), (5))."

function classificationOf(key: string) {
  const found = KY_PACK.manifest.classifications.find((c) => c.key === key)
  if (found === undefined) throw new Error(`no classification ${key}`)
  return found
}

function clockOf(key: string) {
  const rule = KY_PACK.manifest.rules.find((r) => r.key === key)
  if (rule === undefined || rule.kind !== 'clock') throw new Error(`no clock ${key}`)
  return rule
}

describe('Kentucky plats', () => {
  it.each(PLATS)('gives %s its own 90-day decision clock %s', (classification, clock) => {
    const rule = clockOf(clock)
    expect(rule.length).toEqual({ unit: 'days', value: 90 })
    expect(rule.startEvent).toBe('application_received')
    expect(rule.clockType).toBe('action_due')
    expect(rule.whose).toBe('board')
    expect(rule.satisfiedBy).toEqual(['decided', 'issued'])
    expect(rule.citation).toEqual({
      label: 'KRS 100.281(1)',
      url: 'https://apps.legislature.ky.gov/law/statutes/statute.aspx?id=26759',
    })
    expect(classificationOf(classification).mandatoryRuleKeys).toContain(clock)
    const other = PLATS.find(([c]) => c !== classification)?.[1] ?? ''
    expect(classificationOf(classification).mandatoryRuleKeys).not.toContain(other)
  })

  it('states no deemed consequence', () => {
    for (const [, clock] of PLATS)
      expect(clockOf(clock).consequence).toEqual({
        kind: 'none_stated',
        text: 'KRS 100.281(1) requires every plat to be approved or disapproved within 90 days and states no consequence for a missed deadline. The plat shows as overdue.',
      })
  })

  it('lets staff accept a plat before the Planning Commission', () => {
    for (const [key] of PLATS) {
      const c = classificationOf(key)
      expect(c.acceptance).toBe('staff')
      expect(c.boardKind).toBe('planning_commission')
      expect(c.hearing).toBe('optional')
      expect(c.abutters).toBeNull()
      expect(c.noticeRequirementKeys).toEqual([])
    }
  })

  it('routes a plat decision to Circuit Court', () => {
    for (const [key] of PLATS) {
      expect(classificationOf(key).mandatoryRuleKeys).toContain('ky.appeal.court')
      expect(classificationOf(key).appealRights).toBe(COMMISSION_RIGHTS)
    }
  })

  it('records a land use restriction only on the preliminary plat', () => {
    expect(classificationOf('ky.plat_preliminary').landUseRestriction).toBe('on_approval')
    expect(classificationOf('ky.plat_final').landUseRestriction).toBeUndefined()
  })

  it.each(PLATS)('offers staff the mark complete step on %s', (classification) => {
    expect(
      withPackForTest(KY_PACK, () =>
        offersCompleteness({ isBuildingPermit: false, classification }),
      ),
    ).toBe(true)
  })

  it.each(PLATS)('declares %s hearing notice without an abutter list', (classification) => {
    expect(classificationOf(classification).hearingNoticeWithoutAbutters).toBe(true)
  })
})
