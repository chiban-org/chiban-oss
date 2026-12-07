import { activePack } from '@/features/packs/registry'
import type { StartEvent } from '@/features/packs/schema'
import { rehearingWords } from '@/features/packs/vocabulary'

const START_EVENTS: Record<StartEvent, string> = {
  application_received: 'the application is received',
  application_completed: 'the application is complete',
  permit_issued: 'the permit is issued',
  regional_impact_notice_mailed: 'the regional impact notice is mailed',
  acceptance_meeting_set: 'the meeting',
  application_accepted: 'the board accepts the application as complete',
  hearing_held: 'the hearing is held',
  final_approval: 'final approval',
  final_written_approval: 'the final written approval is issued',
  board_vote: 'the board votes',
  decision_filed: 'the decision is filed',
  get rehearing_vote() {
    return `the board votes on the ${rehearingWords().noun}`
  },
  project_final_approval: 'the project has its final municipal approval',
  administrative_decision: 'the administrative decision',
  order_served: 'the order is served',
  cure_notice_sent: 'the cure notice is sent',
  judgment_entered: 'the court enters judgment',
  citation_issued: 'the citation is issued',
  citation_hearing_scheduled: 'the citation hearing',
  final_order_entered: 'the final order is entered',
  rtk_request_received: 'the request is received',
  rtk_time_statement: 'the town states the time it needs',
  recommendation_made: 'the commission makes its recommendation',
  commission_tie_vote: 'the commission ties',
  legislative_review_requested: 'review by the legislative body is asked for',
  final_action_taken: 'the final action on the application',
  review_hearing_scheduled: 'the review hearing',
}

const PACK_EVENT_PHRASES = new Map<string, string>([
  ['review_requested', 'review by the legislative body is asked for'],
])

export function startEventText(event: string): string {
  const phrases = new Map<string, string>(Object.entries(START_EVENTS))
  const local = event.slice(event.indexOf('.') + 1)
  const labelled = activePack()
    .manifest.events?.find((e) => e.key === event)
    ?.label.toLowerCase()
  return (
    phrases.get(event) ?? phrases.get(local) ?? PACK_EVENT_PHRASES.get(local) ?? labelled ?? event
  )
}
