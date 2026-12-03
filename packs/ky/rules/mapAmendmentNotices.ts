import type { ClockRule, NoticeRequirementRule } from '@/features/packs/schema'
import { KY_STATUTE_IDS, krs } from '../urls'

const KRS_100_212 = krs(KY_STATUTE_IDS.krs100212)
const KRS_424_130 = krs(KY_STATUTE_IDS.krs424130)

export const KY_MA_MAIL_LEAD_KEY = 'ky.ma.mail_lead'
export const KY_MA_SIGN_LEAD_KEY = 'ky.ma.sign_lead'
export const KY_MA_PUBLICATION_LEAD_KEY = 'ky.ma.publication_lead'

function lead(
  shape: Pick<ClockRule, 'key' | 'label' | 'citation' | 'consequence'> & {
    days: number
    continuous?: true
  },
): ClockRule {
  const { days, continuous, ...rest } = shape
  return {
    kind: 'clock',
    version: 1,
    clockType: 'notice_lead',
    whose: 'board',
    startEvent: 'acceptance_meeting_set',
    length: { unit: 'days', value: days },
    direction: 'before',
    extension: { allowed: false, note: 'The statute sets the minimum notice period.' },
    waivable: false,
    ...(continuous === true ? { continuous } : {}),
    overridePolicy: { policy: 'fixed' },
    ...rest,
  }
}

type NoticeShape = Pick<
  NoticeRequirementRule,
  'channel' | 'recipients' | 'leadRuleKey' | 'citation'
> &
  Partial<NoticeRequirementRule>

function notice(key: string, label: string, shape: NoticeShape): NoticeRequirementRule {
  return {
    kind: 'notice_requirement',
    key,
    version: 1,
    label,
    stage: 'before_hearing',
    overridePolicy: { policy: 'fixed' },
    ...shape,
  }
}

const MAIL: NoticeShape = {
  channel: 'first_class_mail',
  citation: { label: 'KRS 100.212(2), (3)', url: KRS_100_212 },
  recipients: {
    roles: ['abutter_owner', 'condo_association_officer', 'municipal_reviewing_authority'],
  },
  leadRuleKey: KY_MA_MAIL_LEAD_KEY,
  proofMethods: ['certificate_of_mailing'],
  proofMethodLabels: {
    certificate_of_mailing:
      'Certificate of mailing signed by the commission secretary or another commission officer (KRS 100.212(2))',
  },
}

const SIGN: NoticeShape = {
  channel: 'on_property_sign',
  citation: { label: 'KRS 100.212(1)', url: KRS_100_212 },
  recipients: { public: true },
  leadRuleKey: KY_MA_SIGN_LEAD_KEY,
}

export const KY_MA_NOTICE_LEADS: ClockRule[] = [
  lead({
    key: KY_MA_MAIL_LEAD_KEY,
    label: 'Mailed notice of a map amendment hearing',
    citation: { label: 'KRS 100.212(2)', url: KRS_100_212 },
    days: 14,
    consequence: {
      kind: 'none_stated',
      text: 'KRS 100.212(2) requires mailed notice at least 14 days before the hearing.',
    },
  }),
  lead({
    key: KY_MA_SIGN_LEAD_KEY,
    label: 'Sign notice of a map amendment hearing',
    citation: { label: 'KRS 100.212(1)', url: KRS_100_212 },
    days: 14,
    continuous: true,
    consequence: {
      kind: 'none_stated',
      text: 'KRS 100.212(1) requires the sign to stand on the property for 14 days before the hearing.',
    },
  }),
  lead({
    key: KY_MA_PUBLICATION_LEAD_KEY,
    label: 'Publication of notice of a map amendment hearing',
    citation: { label: 'KRS 424.130(1)(d)', url: KRS_424_130 },
    days: 7,
    consequence: {
      kind: 'none_stated',
      text: 'KRS 100.211(4) requires public notice under KRS Chapter 424. A publication later than this date does not meet KRS 424.130(1)(d).',
    },
  }),
]

export const KY_MA_NOTICES: NoticeRequirementRule[] = [
  notice('ky.ma.notice.publication', 'Newspaper notice of the commission hearing', {
    channel: 'newspaper',
    citation: { label: 'KRS 424.130(1)(d), 100.211(4)', url: KRS_424_130 },
    recipients: { public: true },
    leadRuleKey: KY_MA_PUBLICATION_LEAD_KEY,
    earliestBefore: { unit: 'days', value: 21 },
    requiresPropertyLocation: true,
  }),
  notice('ky.ma.notice.sign', 'Sign notice of the commission hearing', SIGN),
  notice('ky.ma.notice.mail', 'Mailed notice of the commission hearing', MAIL),
  notice('ky.ma.notice.council_sign', 'Sign notice of the legislative body hearing', {
    ...SIGN,
    stage: 'before_legislative_hearing',
  }),
  notice('ky.ma.notice.council_mail', 'Mailed notice of the legislative body hearing', {
    ...MAIL,
    stage: 'before_legislative_hearing',
  }),
]
