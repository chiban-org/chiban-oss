import type { Tx } from '@/db/client'
import { hasWindowLength, resolvedLength } from '@/features/clocks/resolvedLength'
import { computeRuleDue } from '@/features/clocks/ruleEngine'
import { loadTownCalendar } from '@/features/officeClosures/loadTownCalendar'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import type { AppealRoute } from '@/features/packs/schema'
import { type CivilDate, compareCivil } from '@/types/civilDate'
import type { LockedParent } from './openParent'

export interface MoveFiling {
  filedOn: CivilDate
  noticeReceivedOn?: CivilDate | undefined
}

function windowStart(parent: LockedParent, route: AppealRoute, filing: MoveFiling): CivilDate {
  const received = filing.noticeReceivedOn
  if (route.windowStartsFrom !== 'appellant_notice_receipt' || received === undefined) {
    return parent.occurredOn
  }
  return compareCivil(received, parent.occurredOn) > 0 ? received : parent.occurredOn
}

export async function filedAfterMoveWindow(
  tx: Tx,
  opening: { parent: LockedParent; route: AppealRoute; filing: MoveFiling },
  signal: AbortSignal,
): Promise<boolean> {
  const { parent, route, filing } = opening
  if (!('transitions' in route.from) || route.windowRuleKey === null) return false
  const rule = ruleByKey(loadPack(), route.windowRuleKey)
  if (rule.kind !== 'clock' || !hasWindowLength(rule)) return false
  const applicationId = parent.case.kind === 'application' ? parent.case.id : undefined
  const length = await resolvedLength(tx, rule, signal, applicationId)
  const calendar = await loadTownCalendar(tx, signal)
  const due = computeRuleDue(rule, length, windowStart(parent, route, filing), calendar).due
  return compareCivil(filing.filedOn, due) > 0
}
