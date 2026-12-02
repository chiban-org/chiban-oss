import type { PackRule, StatePack } from '@/features/packs/schema'
import {
  XX_PB_SUBDIVISION_KEY,
  XX_RECEIPT_LEAD_KEY,
  XX_RECEIPT_NOTICES,
  xxPackWith,
} from './variants'

export const XX_RECEIPT_POSTING_KEY = 'xx.pb.notice.receipt_posting'

const POSTING: PackRule = {
  kind: 'notice_requirement',
  key: XX_RECEIPT_POSTING_KEY,
  version: 1,
  label: 'Posted notice on receipt',
  citation: { label: 'Vellmora Permit Act 6', url: 'https://laws.example/vellmora/permit-act' },
  channel: { townChoice: ['public_posting'] },
  recipients: { public: true },
  leadRuleKey: XX_RECEIPT_LEAD_KEY,
  stage: 'on_receipt',
  overridePolicy: { policy: 'fixed' },
}

const RULES: PackRule[] = [...XX_RECEIPT_NOTICES.manifest.rules, POSTING]

export const XX_RECEIPT_POSTING: StatePack = xxPackWith({
  manifest: {
    rules: RULES,
    classifications: XX_RECEIPT_NOTICES.manifest.classifications.map((c) =>
      c.key === XX_PB_SUBDIVISION_KEY
        ? { ...c, noticeRequirementKeys: [...c.noticeRequirementKeys, XX_RECEIPT_POSTING_KEY] }
        : c,
    ),
  },
  pack: { ruleAreas: [{ title: 'All rules', rules: RULES }] },
})
