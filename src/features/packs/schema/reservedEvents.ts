export const ROUTE_OPENED_EVENT = 'route_opened' as const
export const RESERVED_EVENTS = [
  'received',
  'completed',
  'issued',
  'decided',
  ROUTE_OPENED_EVENT,
] as const
export type ReservedEvent = (typeof RESERVED_EVENTS)[number]
