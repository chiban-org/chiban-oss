import { describe, expect, it } from 'vitest'
import type { ClockRule, NoticeRequirementRule } from '@/features/packs/schema'
import { clockShapeIssues } from '@/features/packs/schema/clockShapeIssues'
import { XX_PACK } from '@/test/packs/xx'

function rule<K extends 'clock' | 'notice_requirement'>(key: string, kind: K) {
  const found = XX_PACK.manifest.rules.find((r) => r.key === key)
  if (found?.kind !== kind) throw new Error(`missing ${key}`)
  return found as K extends 'clock' ? ClockRule : NoticeRequirementRule
}

const lead = rule('xx.zba.notice_lead', 'clock')
const mail = rule('xx.zba.notice.mail', 'notice_requirement')

describe('earliestBefore manifest checks', () => {
  it('accepts a window longer than a fixed lead on a before_hearing notice', () => {
    expect(
      clockShapeIssues([lead, { ...mail, earliestBefore: { unit: 'days', value: 21 } }]),
    ).toEqual([])
  })

  it('refuses a window on a notice that is not before the hearing', () => {
    expect(
      clockShapeIssues([
        lead,
        { ...mail, stage: 'on_receipt', earliestBefore: { unit: 'days', value: 21 } },
      ]),
    ).toEqual([`notice_requirement ${mail.key} earliestBefore needs a before_hearing stage`])
  })

  it('refuses a window no longer than its fixed lead', () => {
    expect(
      clockShapeIssues([lead, { ...mail, earliestBefore: { unit: 'days', value: 10 } }]),
    ).toEqual([`notice_requirement ${mail.key} earliestBefore must be longer than its lead`])
  })
})
