import { z } from 'zod'

export const StartEventSchema = z.enum([
  'application_received',
  'application_completed',
  'permit_issued',
  'regional_impact_notice_mailed',
  'acceptance_meeting_set',
  'application_accepted',
  'hearing_held',
  'final_approval',
  'final_written_approval',
  'board_vote',
  'decision_filed',
  'rehearing_vote',
  'project_final_approval',
  'administrative_decision',
  'order_served',
  'cure_notice_sent',
  'judgment_entered',
  'citation_issued',
  'citation_hearing_scheduled',
  'final_order_entered',
  'rtk_request_received',
  'rtk_time_statement',
])
export type StartEvent = z.infer<typeof StartEventSchema>
