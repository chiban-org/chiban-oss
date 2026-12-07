import type { Db } from '@/db/client'
import { loadApplicationContext } from '@/features/applications/context'
import { substepLabel } from '@/features/applications/statusText'
import type { Actor } from '@/features/auth/actor'
import { boardOfApplication } from '@/features/boards/boardOf'
import { legislativeBoardOf } from '@/features/boards/legislativeBoard'
import { boardForKind } from '@/features/boards/townBoards'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { applicationStatusOf, caseStatusOf } from '@/features/lifecycle/caseStatus'
import { activeHolds } from '@/features/lifecycle/holds/caseHolds'
import { linkKindOf, linksOf } from '@/features/lifecycle/links/caseLinks'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { type CaseRow, hasCaseTable, loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import { townToday } from '@/features/town/today'
import { formatCivilDate } from '@/lib/formatDate'
import type { CivilDate } from '@/types/civilDate'
import { loadPanelHistory, type PanelHistoryLine } from './panelHistory'
import { loadPanelMoves, type PanelMove, type PanelMoveWorld } from './panelMoves'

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

interface KindView {
  label: string
  localName: string | null
  substep: { key: string; label: string } | null
  world: Omit<PanelMoveWorld, 'today'>
}

async function kindViewOf(db: Db, row: CaseRow, signal: AbortSignal): Promise<KindView | null> {
  if (row.ref.kind !== 'application') {
    return {
      label: caseStatusOf(row).label,
      localName: null,
      substep: null,
      world: { app: null, legislativeBoardName: null, boardKind: null },
    }
  }
  const app = await loadApplicationContext(db, row.ref.id, signal)
  if (app === null) return null
  const legislativeKind = legislativeBoardOf(app)
  const legislative =
    legislativeKind === null ? null : await boardForKind(db, legislativeKind, signal)
  const declared = app.typeBody.workflow.substeps
  return {
    label: applicationStatusOf({ ...row, recordedEntry: app.recordedEntry }).label,
    localName: app.typeBody.workflow.localNames?.[row.state] ?? null,
    substep:
      app.substep === null
        ? null
        : { key: app.substep, label: substepLabel(app.substep, declared) },
    world: {
      app,
      legislativeBoardName: legislative?.name ?? null,
      boardKind: boardOfApplication(app),
    },
  }
}

export async function loadCasePanel(
  db: Db,
  ref: CaseRef,
  viewer: Actor,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<CasePanelView | null> {
  if (!hasCaseTable(ref.kind)) return null
  const row = await loadCaseRow(db, ref)
  if (row === null || row.lifecycleKey === null || row.lifecycleVersion === null) return null
  const kind = await kindViewOf(db, row, signal)
  if (kind === null) return null
  const today = await townToday(db, now, signal)
  return {
    ref,
    rowVersion: row.rowVersion,
    state: {
      key: row.state,
      label: kind.label,
      localName: kind.localName,
      category: row.stateCategory,
    },
    substep: kind.substep,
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
    moves: await loadPanelMoves(db, ref, viewer, signal, now, { ...kind.world, today }),
    history: await loadPanelHistory(db, ref),
    today,
  }
}
