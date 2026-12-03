import { AppError, ErrorIds } from '@/constants/errorIds'
import { checkAdjustment } from '@/features/clocks/adjustClock'
import { keysSatisfiedByRecommendation } from '@/features/clocks/ruleEngine'
import { proofLabelOf } from '@/features/notices/proofLabels'
import { ruleAllowsProofMethod } from '@/features/notices/proofs'
import { requiresPropertyLocation } from '@/features/notices/propertyLocation'
import { clockRule, type FieldProbe, packRule, probe } from '@/features/packs/probes/probe'
import type { ClockRule, NoticeRequirementRule } from '@/features/packs/schema'

export function recommendationProbes(): Record<string, FieldProbe> {
  return {
    'clock.satisfiedByRecommendation': probe<ClockRule>({
      base: () => clockRule('nh.pb.decision'),
      mutate: (r) => ({ ...r, satisfiedByRecommendation: true }),
      observe: (r) => keysSatisfiedByRecommendation([r]),
    }),
    'clock.waiverConsent': probe<ClockRule>({
      base: () => ({ ...clockRule('nh.pb.decision'), waivable: true }),
      mutate: (r) => ({ ...r, waiverConsent: 'applicant_written' }),
      observe: (r) => checkAdjustment(r, { kind: 'waiver', applicantConsent: true }),
    }),
    'notice_requirement.proofMethods': probe<NoticeRequirementRule>({
      base: () => noticeRule('nh.pb.notice_req.mail'),
      mutate: (r) => ({ ...r, proofMethods: ['certified_mail'] }),
      observe: (r) => [
        ruleAllowsProofMethod(r, 'certified_mail'),
        ruleAllowsProofMethod(r, 'first_class_mail'),
      ],
    }),
    'notice_requirement.proofMethodLabels': probe<NoticeRequirementRule>({
      base: () => noticeRule('nh.pb.notice_req.mail'),
      mutate: (r) => ({
        ...r,
        proofMethodLabels: { certificate_of_mailing: 'Signed certificate' },
      }),
      observe: (r) => proofLabelOf(r, 'certificate_of_mailing'),
    }),
    'notice_requirement.requiresPropertyLocation': probe<NoticeRequirementRule>({
      base: () => noticeRule('nh.pb.notice_req.mail'),
      mutate: (r) => ({ ...r, requiresPropertyLocation: true }),
      observe: (r) => requiresPropertyLocation([r]),
    }),
  }
}

function noticeRule(key: string): NoticeRequirementRule {
  const rule = packRule(key)
  if (rule.kind !== 'notice_requirement') {
    throw new AppError(ErrorIds.PACK_UNKNOWN_RULE, `${key} is not a notice rule`)
  }
  return rule
}
