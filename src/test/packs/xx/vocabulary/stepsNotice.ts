import type { LifecycleTransition, StatePack } from '@/features/packs/schema'
import { xxReviewWith } from './stepsKit'

export const XX_NOTICE_ACT_3 = {
  label: 'Vellmora Notice Act 3',
  url: 'https://laws.example/vellmora/notice-3',
}
export const XX_HEARING_SCHEDULED = 'xx.hearing_scheduled'

const SCHEDULE: LifecycleTransition = {
  key: 'schedule_hearing',
  label: 'Schedule the hearing',
  from: 'before_land_board',
  action: { type: 'staff_action' },
  actors: ['official'],
  emits: [XX_HEARING_SCHEDULED],
  citation: XX_NOTICE_ACT_3,
}

const PUBLISH: LifecycleTransition = {
  key: 'publish_notice',
  label: 'Record the newspaper notice',
  from: 'before_land_board',
  action: {
    type: 'notice',
    publications: {
      count: 2,
      minDaysApart: 7,
      lastAtLeastDaysBefore: { event: XX_HEARING_SCHEDULED, days: 7 },
    },
  },
  actors: ['official'],
  citation: XX_NOTICE_ACT_3,
}

const POST: LifecycleTransition = {
  key: 'post_site_notice',
  label: 'Post the notice on the site',
  from: 'before_land_board',
  action: { type: 'notice', postIssuance: { after: 'xx.review_opened', withinDays: 20 } },
  actors: ['official'],
  citation: XX_NOTICE_ACT_3,
}

export const XX_NOTICES: StatePack = xxReviewWith({
  transitions: [SCHEDULE, PUBLISH, POST],
  events: [{ key: XX_HEARING_SCHEDULED, label: 'Hearing scheduled' }],
})
