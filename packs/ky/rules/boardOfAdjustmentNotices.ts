import type { ClockRule, NoticeRequirementRule, PackRule } from '@/features/packs/schema'
import { KY_RESIDENTIAL_DISTRICT } from '../determinations'
import { KY_STATUTE_IDS, krs } from '../urls'

const KRS_100_237 = krs(KY_STATUTE_IDS.krs100237)
const KRS_100_263 = krs(KY_STATUTE_IDS.krs100263)

export const KY_CU_MAIL_LEAD_KEY = 'ky.cu.mail_lead'
export const KY_CU_MAIL_KEY = 'ky.cu.notice.mail'
export const KY_AA_LETTER_LEAD_KEY = 'ky.aa.letter_lead'
export const KY_AA_LETTERS_KEY = 'ky.aa.notice.letters'

function lead(
  shape: Pick<ClockRule, 'key' | 'label' | 'citation' | 'consequence'> & { days: number },
): ClockRule {
  const { days, ...rest } = shape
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
    overridePolicy: { policy: 'fixed' },
    ...rest,
  }
}

function mailed(
  shape: Pick<NoticeRequirementRule, 'key' | 'label' | 'citation' | 'recipients' | 'leadRuleKey'> &
    Partial<NoticeRequirementRule>,
): NoticeRequirementRule {
  return {
    kind: 'notice_requirement',
    version: 1,
    channel: 'first_class_mail',
    stage: 'before_hearing',
    overridePolicy: { policy: 'fixed' },
    ...shape,
  }
}

export const KY_BOA_NOTICE_RULES: PackRule[] = [
  lead({
    key: KY_CU_MAIL_LEAD_KEY,
    label: 'Mailed notice of a conditional use permit hearing',
    citation: { label: 'KRS 100.237(6)', url: KRS_100_237 },
    days: 14,
    consequence: {
      kind: 'none_stated',
      text: 'KRS 100.237(6) requires written notice by first-class mail at least 14 days before the hearing when the land is within or abutting a residential zoning district.',
    },
  }),
  mailed({
    key: KY_CU_MAIL_KEY,
    label: 'Mailed notice of a conditional use permit hearing',
    citation: { label: 'KRS 100.237(6), (7)', url: KRS_100_237 },
    recipients: {
      roles: [
        'applicant',
        'administrative_official',
        'abutter_owner',
        'condo_association_officer',
        'municipal_reviewing_authority',
      ],
    },
    leadRuleKey: KY_CU_MAIL_LEAD_KEY,
    onlyWhen: KY_RESIDENTIAL_DISTRICT,
    proofMethods: ['certificate_of_mailing'],
    proofMethodLabels: {
      certificate_of_mailing:
        "Certificate of mailing signed by the board's secretary or another board officer (KRS 100.237(6))",
    },
  }),
  lead({
    key: KY_AA_LETTER_LEAD_KEY,
    label: 'Written notice of an administrative appeal hearing',
    citation: { label: 'KRS 100.263', url: KRS_100_263 },
    days: 7,
    consequence: {
      kind: 'none_stated',
      text: 'KRS 100.263 requires written notice to the appellant and the administrative official at least one week before the hearing.',
    },
  }),
  mailed({
    key: KY_AA_LETTERS_KEY,
    label: 'Written notice of an administrative appeal hearing',
    citation: { label: 'KRS 100.263', url: KRS_100_263 },
    recipients: { roles: ['applicant', 'administrative_official'] },
    leadRuleKey: KY_AA_LETTER_LEAD_KEY,
  }),
]
