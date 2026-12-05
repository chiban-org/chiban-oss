import { z } from 'zod'

export const LEGACY_ENGINE_EVENTS = [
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
  'recommendation_made',
  'commission_tie_vote',
  'legislative_review_requested',
  'final_action_taken',
  'review_hearing_scheduled',
] as const

export type LegacyEngineEvent = (typeof LEGACY_ENGINE_EVENTS)[number]
export const LegacyEngineEventSchema = z.enum(LEGACY_ENGINE_EVENTS)

export const EventKeySchema = z
  .string()
  .regex(/^[a-z][a-z0-9_.]*$/)
  .refine((key) => !key.includes('..') && !key.endsWith('.'))
export const StartEventSchema = EventKeySchema
export type StartEvent = string

export function isLegacyEngineEvent(key: string): key is LegacyEngineEvent {
  return (LEGACY_ENGINE_EVENTS as readonly string[]).includes(key)
}
