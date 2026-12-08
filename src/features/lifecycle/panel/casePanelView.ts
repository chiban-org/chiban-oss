import type { Db } from '@/db/client'
import { loadApplicationContext } from '@/features/applications/context'
import { substepLabel } from '@/features/applications/statusText'
import type { Actor } from '@/features/auth/actor'
import { boardOfApplication } from '@/features/boards/boardOf'
import { legislativeBoardOf } from '@/features/boards/legislativeBoard'
import { boardForKind } from '@/features/boards/townBoards'
import { dueOf } from '@/features/clocks/clockDue'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { applicationStatusOf, caseStatusOf } from '@/features/lifecycle/caseStatus'
import { loadFactContext } from '@/features/lifecycle/facts/evaluate'
import { activeHolds } from '@/features/lifecycle/holds/caseHolds'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import { authorityLabel, resolveAuthority } from '@/features/lifecycle/steps/vocabulary/authority'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { type CaseRow, hasCaseTable, loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import { townToday } from '@/features/town/today'
import type { CivilDate } from '@/types/civilDate'
import { loadPanelHistory, type PanelHistoryLine } from './panelHistory'
import { type PanelLink, panelLinks } from './panelLinks'
import { loadPanelMoves, type PanelMove, type PanelMoveWorld } from './panelMoves'

export interface PanelClock {
  label: string
  due: CivilDate | null
  target: CivilDate | null
  status: string
}

export interface CasePanelView {
  ref: CaseRef
  rowVersion: number
  state: { key: string; label: string; localName: string | null; category: StateCategory }
  substep: { key: string; label: string } | null
  holds: { kind: string; label: string; placedOn: CivilDate }[]
  clocks: PanelClock[]
  links: PanelLink[]
  moves: PanelMove[]
  history: PanelHistoryLine[]
  today: CivilDate
  authority?: { key: string; label: string }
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
    label: applicationStatusOf(app, app.hold).label,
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

async function resolvedAuthority(
  db: Db,
  row: CaseRow,
  signal: AbortSignal,
  now: Date,
): Promise<{ authority?: { key: string; label: string } }> {
  if (row.lifecycleKey === null || row.lifecycleVersion === null) return {}
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
  const state = lifecycle.states.find((s) => s.key === row.state)
  if (state?.authorityBy === undefined) return {}
  const key = resolveAuthority(state, await loadFactContext(db, row.ref, signal, {}, now))
  return key === null ? {} : { authority: { key, label: authorityLabel(key) } }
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
        due: dueOf(c),
        target: c.targetDue === null ? null : (c.targetDue as CivilDate),
        status: c.status,
      })),
    links: await panelLinks(db, ref, viewer),
    moves: await loadPanelMoves(db, ref, viewer, signal, now, { ...kind.world, today }),
    history: await loadPanelHistory(db, ref),
    today,
    ...(await resolvedAuthority(db, row, signal, now)),
  }
}
