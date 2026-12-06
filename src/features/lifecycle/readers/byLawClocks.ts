import type { Pack } from '@/features/packs/loadPack'
import type { Lifecycle } from '@/features/packs/schema/lifecycle'

export const DECISION_NOTICE_EVENT = 'decision_notice_sent'

function fromStates(from: string | string[]): string[] {
  return [from].flat()
}

export function requestClockKeys(lifecycle: Lifecycle): string[] {
  return lifecycle.transitions.flatMap((t) =>
    t.action.type === 'review_request' && typeof t.action.clock === 'string'
      ? [t.action.clock]
      : [],
  )
}

export function requestMoveFrom(lifecycle: Lifecycle, state: string) {
  return lifecycle.transitions.find(
    (t) =>
      t.purpose === 'request_certification' &&
      t.action.type === 'review_request' &&
      fromStates(t.from).includes(state),
  )
}

export function noticeClockKeys(pack: Pick<Pack, 'rules'>): string[] {
  return pack.rules.flatMap((r) =>
    r.kind === 'clock' &&
    Array.isArray(r.satisfiedBy) &&
    (r.satisfiedBy as unknown[]).includes(DECISION_NOTICE_EVENT)
      ? [r.key]
      : [],
  )
}

export function offersRequestMove(
  lifecycle: Lifecycle,
  state: string,
  openClockKeys: readonly string[],
): boolean {
  const move = requestMoveFrom(lifecycle, state)
  const clock = move?.action.clock
  return typeof clock === 'string' && openClockKeys.includes(clock)
}
