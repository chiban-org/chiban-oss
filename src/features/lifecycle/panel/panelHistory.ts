import type { DbOrTx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import { outcomeLabel } from '@/features/lifecycle/steps/fields'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { loadPack } from '@/features/packs/loadPack'
import { formatCivilDate } from '@/lib/formatDate'
import type { CivilDate } from '@/types/civilDate'

export interface PanelHistoryLine {
  id: string
  text: string
  effectiveOn: CivilDate
  superseded: boolean
}

export async function loadPanelHistory(db: DbOrTx, ref: CaseRef): Promise<PanelHistoryLine[]> {
  const row = await loadCaseRow(db, ref)
  if (row === null || row.lifecycleKey === null || row.lifecycleVersion === null) return []
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
  const rows = await caseTransitionsFor(db, ref)
  return rows.map((r) => {
    const transition = lifecycle.transitions.find((t) => t.key === r.transitionKey)
    const label = transition?.label ?? r.transitionKey
    const on = formatCivilDate(r.effectiveOn)
    const named =
      r.outcome === null
        ? null
        : (transition?.outcomeLabels?.[r.outcome] ?? outcomeLabel(r.outcome))
    const superseded = r.supersededBy !== null || r.supersededAt !== null
    const line = named === null ? `${label}, ${on}.` : `${label}: ${named}, ${on}.`
    return {
      id: r.id,
      text: superseded ? `${line} Superseded.` : line,
      effectiveOn: r.effectiveOn as CivilDate,
      superseded,
    }
  })
}
