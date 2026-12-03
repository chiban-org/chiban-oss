import type { ClockRule, NoticeRequirementRule } from '@/features/packs/schema'

const NOTICE_ACT = {
  label: 'Vellmora Permit Act 41',
  url: 'https://laws.example/vellmora/permit-act',
}

export const XX_MA_MAIL_LEAD_KEY = 'xx.ma.mail_lead'
export const XX_MA_POSTING_LEAD_KEY = 'xx.ma.posting_lead'
export const XX_MA_PUBLICATION_LEAD_KEY = 'xx.ma.publication_lead'

function lead(key: string, label: string, days: number, continuous = false): ClockRule {
  return {
    kind: 'clock',
    key,
    version: 1,
    label,
    citation: NOTICE_ACT,
    clockType: 'notice_lead',
    whose: 'board',
    startEvent: 'acceptance_meeting_set',
    length: { unit: 'days', value: days },
    direction: 'before',
    consequence: { kind: 'notice_defective', text: 'Notice later than this is defective.' },
    extension: { allowed: false, note: 'The act sets the minimum notice period.' },
    waivable: false,
    ...(continuous ? { continuous: true as const } : {}),
    overridePolicy: { policy: 'fixed' },
  }
}

type NoticeShape = Pick<NoticeRequirementRule, 'channel' | 'recipients' | 'leadRuleKey'> &
  Partial<NoticeRequirementRule>

function notice(key: string, label: string, shape: NoticeShape): NoticeRequirementRule {
  return {
    kind: 'notice_requirement',
    key,
    version: 1,
    label,
    citation: NOTICE_ACT,
    stage: 'before_hearing',
    overridePolicy: { policy: 'fixed' },
    ...shape,
  }
}

const MAIL: NoticeShape = {
  channel: 'first_class_mail',
  recipients: { roles: ['abutter_owner'] },
  leadRuleKey: XX_MA_MAIL_LEAD_KEY,
  proofMethodLabels: {
    certificate_of_mailing: 'Certificate of mailing signed by the commission secretary',
  },
}

const SIGN: NoticeShape = {
  channel: 'on_property_sign',
  recipients: { public: true },
  leadRuleKey: XX_MA_POSTING_LEAD_KEY,
}

export const XX_MA_NOTICE_LEADS: ClockRule[] = [
  lead(XX_MA_MAIL_LEAD_KEY, 'Map amendment mailed notice lead', 14),
  lead(XX_MA_POSTING_LEAD_KEY, 'Map amendment sign lead', 14, true),
  lead(XX_MA_PUBLICATION_LEAD_KEY, 'Map amendment publication lead', 7),
]

export const XX_MA_NOTICES: NoticeRequirementRule[] = [
  notice('xx.ma.notice.mail', 'Mailed notice of the commission hearing', {
    ...MAIL,
    proofMethods: ['certificate_of_mailing'],
  }),
  notice('xx.ma.notice.posting', 'Sign notice of the commission hearing', SIGN),
  notice('xx.ma.notice.publication', 'Published notice of the commission hearing', {
    channel: 'newspaper',
    recipients: { public: true },
    leadRuleKey: XX_MA_PUBLICATION_LEAD_KEY,
    earliestBefore: { unit: 'days', value: 21 },
    requiresPropertyLocation: true,
  }),
  notice('xx.ma.notice.council_mail', 'Mailed notice of the council hearing', {
    ...MAIL,
    stage: 'before_legislative_hearing',
  }),
  notice('xx.ma.notice.council_posting', 'Sign notice of the council hearing', {
    ...SIGN,
    stage: 'before_legislative_hearing',
  }),
]
