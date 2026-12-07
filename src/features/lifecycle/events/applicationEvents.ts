export const APPLICATION_EVENTS = [
  'application_received',
  'application_completed',
  'application_accepted',
  'permit_issued',
  'inspection_passed',
  'inspection_recorded',
  'decision_notice_sent',
  'incomplete_notice_sent',
  'recorded_at_registry',
] as const

export type ApplicationEvent = (typeof APPLICATION_EVENTS)[number]

export const APPLICATION_EVENT_ALIASES = {
  received: 'application_received',
  issued: 'permit_issued',
} as const

export const APPLICATION_EVENT_LABELS: Readonly<Record<string, string>> = {
  inspection_passed: 'Inspection passed',
  inspection_recorded: 'Inspection result recorded',
  decision_notice_sent: 'Decision notice sent',
  incomplete_notice_sent: 'Notice of incompleteness sent',
}

export function withApplicationAliases(reserved: readonly string[]): string[] {
  return reserved.flatMap((key) => {
    const alias = Object.hasOwn(APPLICATION_EVENT_ALIASES, key)
      ? APPLICATION_EVENT_ALIASES[key as keyof typeof APPLICATION_EVENT_ALIASES]
      : undefined
    return alias === undefined ? [key] : [key, alias]
  })
}
