import type { NoticeRequirementRule, PackRule, StatePack } from '@/features/packs/schema'
import { XX_PACK } from './index'
import { xxPackWith } from './variants'

export const XX_OPTION_NOTICE_KEY = 'xx.opt.notice'
export const XX_OPTION_NOTICE_DETERMINATION = 'xx.wetland_buffer'

export const XX_OPTION_NOTICE_RULE: NoticeRequirementRule = {
  kind: 'notice_requirement',
  key: XX_OPTION_NOTICE_KEY,
  version: 1,
  label: 'Variance mailed notice to the applicant under the permit option',
  citation: { label: 'Vellmora Permit Act 32', url: 'https://laws.example/vellmora/permit-act' },
  channel: 'verified_mail',
  recipients: { roles: ['applicant'] },
  leadRuleKey: 'xx.zba.notice_lead',
  onlyWhen: XX_OPTION_NOTICE_DETERMINATION,
  stage: 'before_hearing',
  appliesWhen: { option: 'xx.permits_issued', is: true },
  overridePolicy: { policy: 'fixed' },
}

const RULES: PackRule[] = [...XX_PACK.manifest.rules, XX_OPTION_NOTICE_RULE]

export const XX_OPTION_NOTICE: StatePack = xxPackWith({
  manifest: {
    rules: RULES,
    classifications: XX_PACK.manifest.classifications.map((c) =>
      c.key === 'xx.board_variance'
        ? { ...c, noticeRequirementKeys: [...c.noticeRequirementKeys, XX_OPTION_NOTICE_KEY] }
        : c,
    ),
  },
  pack: { ruleAreas: [{ title: 'All rules', rules: RULES }] },
})
