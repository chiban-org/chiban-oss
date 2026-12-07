import type { Db } from '@/db/client'
import { loadApplicationContext } from '@/features/applications/context'
import { substepLabel } from '@/features/applications/statusText'
import type { Actor } from '@/features/auth/actor'
import { boardOfApplication } from '@/features/boards/boardOf'
import { legislativeBoardOf } from '@/features/boards/legislativeBoard'
import { boardForKind } from '@/features/boards/townBoards'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { applicationStatusOf } from '@/features/lifecycle/caseStatus'
import { activeHolds } from '@/features/lifecycle/holds/caseHolds'
import { linkKindOf, linksOf } from '@/features/lifecycle/links/caseLinks'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import { townToday } from '@/features/town/today'
import { formatCivilDate } from '@/lib/formatDate'
import type { CivilDate } from '@/types/civilDate'
import { loadPanelHistory, type PanelHistoryLine } from './panelHistory'
import { loadPanelMoves, type PanelMove } from './panelMoves'

export interface CasePanelView {
  ref: CaseRef
  rowVersion: number
  state: { key: string; label: string; localName: string | null; category: StateCategory }
  substep: { key: string; label: string } | null
  holds: { kind: string; label: string; placedOn: CivilDate }[]
  clocks: { label: string; due: CivilDate; status: string }[]
  links: { kind: string; label: string; open: boolean; text: string }[]
  moves: PanelMove[]
  history: PanelHistoryLine[]
  today: CivilDate
}

const OPEN_CLOCKS = ['running', 'overdue']

function holdLabel(kind: string): string {
  return (loadPack().holdKinds ?? []).find((k) => k.key === kind)?.label ?? kind
}

export async function loadCasePanel(
  db: Db,
  ref: CaseRef,
  viewer: Actor,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<CasePanelView | null> {
  const row = await loadCaseRow(db, ref)
  if (row === null || row.lifecycleKey === null || row.lifecycleVersion === null) return null
  const app = await loadApplicationContext(db, ref.id, signal)
  if (app === null) return null
  const status = applicationStatusOf({ ...row, recordedEntry: app.recordedEntry })
  const today = await townToday(db, now, signal)
  const legislativeKind = legislativeBoardOf(app)
  const legislative =
    legislativeKind === null ? null : await boardForKind(db, legislativeKind, signal)
  const declared = app.typeBody.workflow.substeps
  return {
    ref,
    rowVersion: row.rowVersion,
    state: {
      key: row.state,
      label: status.label,
      localName: app.typeBody.workflow.localNames?.[row.state] ?? null,
      category: row.stateCategory,
    },
    substep:
      app.substep === null
        ? null
        : { key: app.substep, label: substepLabel(app.substep, declared) },
    holds: (await activeHolds(db, ref)).map((h) => ({
      kind: h.holdKind,
      label: holdLabel(h.holdKind),
      placedOn: h.placedOn as CivilDate,
    })),
    clocks: (await clocksForCase(db, ref))
      .filter((c) => OPEN_CLOCKS.includes(c.status))
      .map((c) => ({
        label: ruleByKey(loadPack(), c.ruleKey, c.ruleVersion).label,
        due: c.currentDue as CivilDate,
        status: c.status,
      })),
    links: (await linksOf(db, ref)).map((l) => {
      const label = linkKindOf(l.linkKind)?.label ?? l.linkKind
      const ended = l.endedOn === null ? '' : `, ended ${formatCivilDate(l.endedOn)}`
      return {
        kind: l.linkKind,
        label,
        open: l.endedOn === null,
        text: `${label}, ${formatCivilDate(l.createdOn)}${ended}.`,
      }
    }),
    moves: await loadPanelMoves(db, ref, viewer, signal, now, {
      app,
      today,
      legislativeBoardName: legislative?.name ?? null,
      boardKind: boardOfApplication(app),
    }),
    history: await loadPanelHistory(db, ref),
    today,
  }
}
