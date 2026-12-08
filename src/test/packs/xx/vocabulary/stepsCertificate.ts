import type { LifecycleTransition, StatePack } from '@/features/packs/schema'
import { xxReviewWith } from './stepsKit'

export const XX_CERTIFICATE_ACT = {
  label: 'Vellmora Permit Act 55',
  url: 'https://laws.example/vellmora/55',
}
export const XX_DEEMED_CERTIFICATE = 'xx.deemed_grant_certificate'

const CERTIFY: LifecycleTransition = {
  key: 'certify',
  label: "Issue the clerk's certificate",
  from: 'before_land_board',
  action: { type: 'staff_action' },
  actors: ['town_clerk'],
  effects: [{ type: 'issue_certificate', certificate: XX_DEEMED_CERTIFICATE }],
  citation: XX_CERTIFICATE_ACT,
}

export const XX_CERTIFICATES: StatePack = xxReviewWith({
  transitions: [CERTIFY],
  manifest: {
    certificateKinds: [
      {
        key: XX_DEEMED_CERTIFICATE,
        label: 'Certificate of a grant by silence',
        numberPrefix: 'XC',
        citation: XX_CERTIFICATE_ACT,
      },
    ],
  },
})
