import type { ClockRule, NoticeRequirementRule } from '@/features/packs/schema'

const NOTICE_ACT = {
  label: 'Vellmora Permit Act 41',
  url: 'https://laws.example/vellmora/permit-act',
}

export const XX_MA_MAIL_LEAD_KEY = 'xx.ma.mail_lead'
export const XX_MA_POSTING_LEAD_KEY = 'xx.ma.posting_lead'

function lead(key: string, label: string): ClockRule {
  return {
    kind: 'clock',
    key,
    version: 1,
    label,
    citation: NOTICE_ACT,
    clockType: 'notice_lead',
    whose: 'board',
    startEvent: 'acceptance_meeting_set',
    length: { unit: 'days', value: 14 },
    direction: 'before',
    consequence: { kind: 'notice_defective', text: 'Notice later than this is defective.' },
    extension: { allowed: false, note: 'The act sets the minimum notice period.' },
    waivable: false,
    overridePolicy: { policy: 'fixed' },
  }
}

function notice(
  key: string,
  label: string,
  shape: Pick<NoticeRequirementRule, 'channel' | 'recipients' | 'leadRuleKey' | 'stage'>,
): NoticeRequirementRule {
  return {
    kind: 'notice_requirement',
    key,
    version: 1,
    label,
    citation: NOTICE_ACT,
    ...shape,
    overridePolicy: { policy: 'fixed' },
  }
}

type NoticeShape = Pick<NoticeRequirementRule, 'channel' | 'recipients' | 'leadRuleKey'>

const MAIL: NoticeShape = {
  channel: 'first_class_mail',
  recipients: { roles: ['abutter_owner'] },
  leadRuleKey: XX_MA_MAIL_LEAD_KEY,
}

const POSTING: NoticeShape = {
  channel: 'public_posting',
  recipients: { public: true },
  leadRuleKey: XX_MA_POSTING_LEAD_KEY,
}

export const XX_MA_NOTICE_LEADS: ClockRule[] = [
  lead(XX_MA_MAIL_LEAD_KEY, 'Map amendment mailed notice lead'),
  lead(XX_MA_POSTING_LEAD_KEY, 'Map amendment posting lead'),
]

export const XX_MA_NOTICES: NoticeRequirementRule[] = [
  notice('xx.ma.notice.mail', 'Mailed notice of the commission hearing', {
    ...MAIL,
    stage: 'before_hearing',
  }),
  notice('xx.ma.notice.posting', 'Posted notice of the commission hearing', {
    ...POSTING,
    stage: 'before_hearing',
  }),
  notice('xx.ma.notice.council_mail', 'Mailed notice of the council hearing', {
    ...MAIL,
    stage: 'before_legislative_hearing',
  }),
  notice('xx.ma.notice.council_posting', 'Posted notice of the council hearing', {
    ...POSTING,
    stage: 'before_legislative_hearing',
  }),
]
