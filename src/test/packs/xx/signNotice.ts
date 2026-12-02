import { AppError, ErrorIds } from '@/constants/errorIds'
import type { PackRule, StatePack } from '@/features/packs/schema'
import { XX_PACK } from './index'
import { xxPackWith } from './variants'

export const XX_SIGN_KEY = 'xx.zba.notice.sign'
export const XX_SIGN_PUBLIC_KEY = 'xx.zba.notice.public'
const SIGN_LEAD_KEY = 'xx.zba.sign_lead'
const VARIANCE_KEY = 'xx.board_variance'
const BASE_LEAD_KEY = 'xx.zba.notice_lead'
const BASE_MAIL_KEY = 'xx.zba.notice.mail'

function baseRule(key: string) {
  const rule = XX_PACK.manifest.rules.find((r) => r.key === key)
  if (rule === undefined) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'the xx rule is missing', { key })
  }
  return rule
}

export function xxSignNoticePack(): StatePack {
  const lead = baseRule(BASE_LEAD_KEY)
  const mail = baseRule(BASE_MAIL_KEY)
  if (lead.kind !== 'clock' || mail.kind !== 'notice_requirement') {
    throw new AppError(ErrorIds.DB_INVARIANT, 'the xx notice rules have the wrong shape')
  }
  const signLead: PackRule = {
    ...lead,
    key: SIGN_LEAD_KEY,
    label: 'Sign posting lead',
    length: { unit: 'days', value: 14 },
    continuous: true,
    overridePolicy: { policy: 'fixed' },
  }
  const sign: PackRule = {
    ...mail,
    key: XX_SIGN_KEY,
    label: 'Sign on the property',
    channel: 'on_property_sign',
    recipients: { public: true },
    leadRuleKey: SIGN_LEAD_KEY,
  }
  const publicPosting: PackRule = {
    ...mail,
    key: XX_SIGN_PUBLIC_KEY,
    label: 'Public posting',
    channel: { townChoice: ['public_posting'] },
    recipients: { public: true },
  }
  const rules = [...XX_PACK.manifest.rules, signLead, sign, publicPosting]
  return xxPackWith({
    manifest: {
      rules,
      classifications: XX_PACK.manifest.classifications.map((c) =>
        c.key === VARIANCE_KEY
          ? {
              ...c,
              noticeRequirementKeys: [...c.noticeRequirementKeys, XX_SIGN_KEY, XX_SIGN_PUBLIC_KEY],
            }
          : c,
      ),
    },
    pack: { ruleAreas: [{ title: 'All rules', rules }] },
  })
}
