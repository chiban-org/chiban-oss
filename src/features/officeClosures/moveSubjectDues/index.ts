import type { Tx } from '@/db/client'
import type { AnyActor } from '@/features/audit/actorRef'
import type { TownCalendar } from '@/features/clocks/townCalendar'
import type { CivilDate } from '@/types/civilDate'

export function moveOpenSubjectDues(
  _tx: Tx,
  _actor: AnyActor,
  _calendar: TownCalendar,
  signal: AbortSignal,
  _closedOn?: CivilDate,
): Promise<number> {
  signal.throwIfAborted()
  return Promise.resolve(0)
}
