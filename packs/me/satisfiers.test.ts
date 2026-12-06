import { describe, expect, it } from 'vitest'
import { decisionDeadlineKeys } from '@/features/decisions/decisionClocks'
import { withPackForTest } from '@/features/packs/registry'
import type { ClockRule } from '@/features/packs/schema'
import { ME_PACK } from './index'

const SATISFIER_FLAGS = ['satisfiedByDecision', 'satisfiedByInspection', 'satisfiedByCompletion']

const EXPECTED_SATISFIERS: Record<string, string[]> = {
  'town.slz.decision': ['decided', 'issued'],
  'me.pb.decision_no_hearing': ['decided', 'issued'],
  'me.pb.decision_after_hearing': ['decided', 'issued'],
  'town.sp.decision': ['decided', 'issued'],
  'town.slz.expiration': ['inspection_recorded'],
  'me.plumbing.validity': ['inspection_recorded'],
  'me.ssw.completeness': ['application_completed', 'incomplete_notice_sent'],
  'me.bp.decision': ['decision_notice_sent'],
}

const CLOCKS = ME_PACK.manifest.rules.filter((r): r is ClockRule => r.kind === 'clock')

describe('the Maine clocks met by events', () => {
  it('uses no satisfier flag', () =>
    expect(CLOCKS.filter((r) => SATISFIER_FLAGS.some((f) => f in r)).map((r) => r.key)).toEqual([]))

  it('meets each converted clock by the events the old flag stood for', () =>
    expect(
      Object.fromEntries(
        Object.keys(EXPECTED_SATISFIERS).map((key) => [
          key,
          CLOCKS.find((r) => r.key === key)?.satisfiedBy,
        ]),
      ),
    ).toEqual(EXPECTED_SATISFIERS))

  it('gives the building permit decision clock its lifecycle outcome consequence', () =>
    expect(CLOCKS.find((r) => r.key === 'me.bp.decision')?.consequence).toEqual({
      kind: 'lifecycle_outcome',
      text: 'Under 30-A MRSA §4103(3), no written decision to the applicant within 30 days of filing is a refusal of the permit.',
    }))

  it('reads every clock a decision meets as a decision date', () =>
    expect(withPackForTest(ME_PACK, () => decisionDeadlineKeys())).toEqual(
      expect.arrayContaining([
        'town.slz.decision',
        'me.pb.decision_no_hearing',
        'me.pb.decision_after_hearing',
        'town.sp.decision',
        'me.bp.decision',
      ]),
    ))
})
