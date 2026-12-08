import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import type { Actor } from '@/features/auth/actor'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadCasePanel } from '@/features/lifecycle/panel/casePanelView'
import type { ActionResult } from '@/server/actionRunner'
import { postMoveForm } from '@/test/panelForm'

const signal = new AbortController().signal

export async function submitPanelValues(
  db: Db,
  actor: Actor,
  move: {
    ref: CaseRef
    transitionKey: string
    entries: Readonly<Record<string, string | string[]>>
    now: Date
  },
): Promise<ActionResult> {
  const { ref, transitionKey, entries, now } = move
  const panel = await loadCasePanel(db, ref, actor, signal, now)
  const offered = panel?.moves.find((m) => m.transitionKey === transitionKey)
  if (panel === null || offered === undefined) {
    throw new AppError(ErrorIds.DB_INVARIANT, `the panel offers no move ${transitionKey}`)
  }
  const keys = offered.fields.map((f) => f.key)
  const stray = Object.keys(entries).filter((k) => !keys.includes(k))
  if (stray.length > 0) {
    throw new AppError(ErrorIds.DB_INVARIANT, `the form has no field ${stray.join(', ')}`)
  }
  const values = { ...Object.fromEntries(keys.map((k) => [k, ''])), ...entries }
  return await postMoveForm(db, actor, {
    ref,
    transitionKey,
    rowVersion: panel.rowVersion,
    values,
    now,
  })
}
