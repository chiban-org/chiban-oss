import { AppError, ErrorIds } from '@/constants/errorIds'
import type { ClockRule, NoticeRequirementRule, PackRule, StatePack } from '@/features/packs/schema'
import { XX_PACK } from './index'
import {
  XX_PB_SUBDIVISION_KEY,
  XX_RECEIPT_LEAD_KEY,
  XX_RECEIPT_MAIL_KEY,
  XX_RECEIPT_NOTICES,
  XX_RECEIPT_RULES,
  XX_SECOND_RECEIPT_LEAD_KEY,
  xxPackWith,
} from './variants'

function receiptLead(): ClockRule {
  const rule = XX_RECEIPT_RULES.find((r) => r.key === XX_RECEIPT_LEAD_KEY)
  if (rule?.kind !== 'clock') {
    throw new AppError(ErrorIds.DB_INVARIANT, 'no receipt lead', { key: XX_RECEIPT_LEAD_KEY })
  }
  return rule
}

function receiptMail(): NoticeRequirementRule {
  const rule = XX_RECEIPT_RULES.find((r) => r.key === XX_RECEIPT_MAIL_KEY)
  if (rule?.kind !== 'notice_requirement') {
    throw new AppError(ErrorIds.DB_INVARIANT, 'no receipt mail', { key: XX_RECEIPT_MAIL_KEY })
  }
  return rule
}

const RULES: PackRule[] = [
  ...XX_PACK.manifest.rules,
  { ...receiptLead(), length: { unit: 'business_days', value: 4 } },
  { ...receiptLead(), key: XX_SECOND_RECEIPT_LEAD_KEY, label: 'Notice on receipt, second version' },
  receiptMail(),
  { ...receiptMail(), version: 2, leadRuleKey: XX_SECOND_RECEIPT_LEAD_KEY },
]

export const XX_TWO_VERSION_RECEIPT: StatePack = xxPackWith({
  manifest: {
    rules: RULES,
    classifications: XX_RECEIPT_NOTICES.manifest.classifications.map((c) =>
      c.key === XX_PB_SUBDIVISION_KEY
        ? {
            ...c,
            mandatoryRuleKeys: [XX_RECEIPT_LEAD_KEY, XX_SECOND_RECEIPT_LEAD_KEY],
            noticeRequirementKeys: [XX_RECEIPT_MAIL_KEY],
          }
        : c,
    ),
  },
  pack: { ruleAreas: [{ title: 'All rules', rules: RULES }] },
})
