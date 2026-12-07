import type { Tx } from '@/db/client'
import type { CaseRow } from '@/features/lifecycle/store/caseRow'
import type { CivilDate } from '@/types/civilDate'

export function settingVersionsFor(
  _tx: Tx,
  row: CaseRow,
  _on: CivilDate,
  _signal: AbortSignal,
): Promise<Record<string, unknown>> {
  return Promise.resolve(row.settingVersions)
}
