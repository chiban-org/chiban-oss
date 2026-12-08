import type { DbOrTx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { outcomeLabel } from '@/features/lifecycle/steps/fields'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { recordedTransition } from '@/features/lifecycle/versions/recordedMoves'
import { decisionClassLabel } from '@/features/lifecycle/vocabulary/caseFacts/decisionClasses'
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
  const pack = loadPack()
  const rows = await caseTransitionsFor(db, ref)
  return rows.map((r) => {
    const transition = recordedTransition(pack, r)
    const label = transition?.label ?? r.transitionKey
    const on = formatCivilDate(r.effectiveOn)
    const named =
      r.outcome === null
        ? null
        : (transition?.outcomeLabels?.[r.outcome] ?? outcomeLabel(r.outcome))
    const superseded = r.supersededBy !== null || r.supersededAt !== null
    const said = named === null ? `${label}, ${on}.` : `${label}: ${named}, ${on}.`
    const decisionClass = transition?.decisionClass
    const line =
      decisionClass === undefined ? said : `${said} ${decisionClassLabel(decisionClass)}.`
    return {
      id: r.id,
      text: superseded ? `${line} Superseded.` : line,
      effectiveOn: r.effectiveOn as CivilDate,
      superseded,
    }
  })
}
