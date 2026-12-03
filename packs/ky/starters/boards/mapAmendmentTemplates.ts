import type { TextTemplateBody } from '@/features/templates/templateSchema'

export const KY_SIGN_TEXT =
  'ZONING CHANGE\n\n{{application.description}}\n\nCurrent zone: {{application.currentZone}}\n\nProposed zone: {{application.proposedZone}}\n\nProperty: {{notice.propertyLocation}}\n\nApplicant {{party.applicant.name}}\n\nDate: ____\n\nTime: ____\n\nPlace: ____\n\nPlanning Commission telephone: {{town.phone}}\n\nFor staff: Print with ZONING CHANGE and the proposed change in letters 3 inches high and the date, time and place in letters at least 1 inch high, on durable material (KRS 100.212(1)).'

const HEARING_HEAD =
  '{{town.name}}\n\nNotice of {{hearing.kindPhrase}}\n\nDate of this notice: {{notice.issuedOn}}\n\nThe {{board.name}} will hold a {{hearing.kindPhrase}} on {{meeting.date}} at {{meeting.time}}, {{meeting.location}}, on {{application.typeLabel}} {{application.number}}'

export const KY_MAILED_NOTICE_TEXT = `${HEARING_HEAD}, a proposed change to the zoning map for parcel {{parcel.displayId}}, located at {{notice.propertyLocation}}. Applicant {{party.applicant.name}}.\n\nNearest intersecting streets: ____ and ____\n\nThis notice is published in the newspaper and mailed by first-class mail to the owner of every parcel adjoining the property (KRS 100.211(4), 100.212(2)).`

export const KY_CONDITIONAL_USE_NOTICE_TEXT = `${HEARING_HEAD}, an application for a conditional use permit for parcel {{parcel.displayId}}, located at {{notice.propertyLocation}}. Applicant {{party.applicant.name}}.\n\nThis notice is published in the newspaper (KRS 424.130(1)(d)). When the land is within or abutting a residential zoning district, it is also mailed by first-class mail to the applicant, the administrative official and the owners of adjoining property (KRS 100.237(6)).`

export const KY_ADMIN_APPEAL_NOTICE_TEXT = `${HEARING_HEAD}, an administrative appeal concerning parcel {{parcel.displayId}}, located at {{notice.propertyLocation}}. Appellant {{party.applicant.name}}.\n\nThis notice is published in the newspaper and sent to the appellant and the administrative official (KRS 100.263).`

export const KY_VARIANCE_NOTICE_TEXT = `${HEARING_HEAD}, an application for a variance for parcel {{parcel.displayId}}, located at {{notice.propertyLocation}}. Applicant {{party.applicant.name}}.\n\nThis notice is published in the newspaper (KRS 424.130(1)(d)).`

export const KY_RECOMMENDATION_TEXT =
  '{{town.name}} Planning Commission\n\nRecommendation on {{application.typeLabel}} {{application.number}}, {{application.description}}, parcel {{parcel.displayId}}, {{parcel.siteAddress}}. Applicant {{party.applicant.name}}.\n\nRecommendation\n\n____\n\nFindings of fact\n\n____\n\nSummary of the evidence and testimony of proponents and opponents (KRS 100.211(2)(f))\n\n____\n\nFinding under KRS 100.213(1)\n\n[ ] The proposed map amendment is in agreement with the adopted comprehensive plan.\n\n[ ] The existing zoning classification given to the property is inappropriate and the proposed zoning classification is appropriate.\n\n[ ] There have been major changes of an economic, physical or social nature within the area involved that were not anticipated in the adopted comprehensive plan and that have substantially altered the basic character of the area.\n\nRecommended conditions\n\n____\n\nVote\n\nIn favor: ____   Opposed: ____   Abstaining: ____'

export const KY_TRANSMITTAL_TEXT =
  "{{town.name}}\n\nTo the legislative body:\n\nThe Planning Commission transmits its recommendation on {{application.typeLabel}} {{application.number}}, {{application.description}}, parcel {{parcel.displayId}}, {{parcel.siteAddress}}, applicant {{party.applicant.name}}. The recommendation and the record of the proceeding are transmitted with this letter.\n\nThe legislative body must take final action within 90 days of the Planning Commission's vote (KRS 100.211(8))."

export const KY_MAP_AMENDMENT_TEMPLATES: TextTemplateBody[] = [
  { key: 'ma-sign', label: 'Map amendment sign', kind: 'letter', body: KY_SIGN_TEXT },
  {
    key: 'ma-hearing-notice',
    label: 'Map amendment hearing notice',
    kind: 'hearing_notice',
    body: KY_MAILED_NOTICE_TEXT,
  },
  {
    key: 'ma-recommendation',
    label: 'Map amendment recommendation',
    kind: 'letter',
    body: KY_RECOMMENDATION_TEXT,
  },
  {
    key: 'ma-transmittal',
    label: 'Map amendment transmittal to the legislative body',
    kind: 'letter',
    body: KY_TRANSMITTAL_TEXT,
  },
]
