export const APPLICATION_PURPOSES = [
  'complete',
  'accept',
  'open_hearing',
  'decide',
  'refuse',
  'issue',
  'close',
  'revoke',
  'withdraw',
  'expire',
  'request_certification',
  'notify_incomplete',
  'uphold',
  'overturn',
] as const

export type ApplicationPurpose = (typeof APPLICATION_PURPOSES)[number]

export const MOVE_PURPOSES = [
  ...APPLICATION_PURPOSES,
  'investigate',
  'find_violation',
  'return_to_investigation',
  'clear',
  'record_order',
  'court_by_order',
  'enter_court',
  'resolve',
  'close_shell',
  'reopen',
  'send_notice',
  'send_cure_notice',
  'file_civil_action',
  'issue_order',
  'discard',
  'record_service',
  'serve',
  'answer',
  'court_filing',
  'enter_judgment',
  'annul',
  'comply',
  'respond',
  'schedule_hearing',
  'enter_order',
  'book',
  'cancel',
  'cancel_for_permit',
  'record_result',
  'release',
  'deny',
] as const

export type MovePurpose = (typeof MOVE_PURPOSES)[number]

export function isApplicationPurpose(purpose: MovePurpose): purpose is ApplicationPurpose {
  return (APPLICATION_PURPOSES as readonly MovePurpose[]).includes(purpose)
}

export const ENGINE_ONLY_PURPOSES: readonly MovePurpose[] = [
  'expire',
  'return_to_investigation',
  'record_order',
  'court_by_order',
  'close_shell',
  'reopen',
  'serve',
  'annul',
  'comply',
  'cancel_for_permit',
]

export const PERSONLESS_PURPOSES: readonly MovePurpose[] = [
  'expire',
  'record_order',
  'court_by_order',
  'reopen',
  'annul',
  'cancel_for_permit',
]

export const SYSTEM_RECORDED_PURPOSES: readonly MovePurpose[] = [...ENGINE_ONLY_PURPOSES, 'revoke']
