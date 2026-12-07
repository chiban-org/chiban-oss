export const MOVE_PURPOSES = [
  'complete',
  'accept',
  'open_hearing',
  'decide',
  'refuse',
  'issue',
  'close',
  'revoke',
  'suspend',
  'resume',
  'withdraw',
  'expire',
  'request_certification',
  'notify_incomplete',
  'uphold',
  'overturn',
] as const

export type MovePurpose = (typeof MOVE_PURPOSES)[number]

export const ENGINE_ONLY_PURPOSES: readonly MovePurpose[] = ['suspend', 'resume', 'expire']

export const PERSONLESS_PURPOSES: readonly MovePurpose[] = ['expire']

export const SYSTEM_RECORDED_PURPOSES: readonly MovePurpose[] = [...ENGINE_ONLY_PURPOSES, 'revoke']
