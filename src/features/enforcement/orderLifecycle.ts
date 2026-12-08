import { eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Tx } from '@/db/client'
import { enforcementOrders } from '@/db/schema'
import type { AnyActor } from '@/features/audit/actorRef'
import { type CaseRef, PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import {
  type CaseMoveError,
  type CaseMoveOutcome,
  type CaseMoveRequest,
  moveCase,
} from '@/features/lifecycle/kinds/moveCase'
import { pinnedLifecycle, stateOf } from '@/features/lifecycle/pinnedLifecycle'
import type { MovePurpose } from '@/features/lifecycle/purposes'
import { openCase as openRunnerCase } from '@/features/lifecycle/runner/openCase'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { loadPack, type Pack } from '@/features/packs/loadPack'
import type { CeaseAndDesistRule, Lifecycle, LinkKind } from '@/features/packs/schema'
import { shapeOf } from '@/features/packs/schema/linkKindFields'
import { type CivilDate, compareCivil } from '@/types/civilDate'
import type { Result } from '@/types/result'

function latestByKey(lifecycles: readonly Lifecycle[]): Lifecycle[] {
  const latest = new Map<string, Lifecycle>()
  for (const l of lifecycles) {
    const seen = latest.get(l.key)
    if (seen === undefined || l.version > seen.version) latest.set(l.key, l)
  }
  return [...latest.values()]
}

function citesRule(lifecycle: Lifecycle, rule: CeaseAndDesistRule): boolean {
  const judgment = lifecycle.transitions.find((t) => t.purpose === 'enter_judgment')
  const cited = judgment?.citation
  return cited?.label === rule.citation.label && cited.url === rule.citation.url
}

export function orderLifecycleFor(rule: CeaseAndDesistRule, pack: Pack = loadPack()): Lifecycle {
  const declared = latestByKey(
    (pack.lifecycles ?? []).filter((l) => l.caseKind === 'enforcement_order'),
  )
  const chosen = declared.length === 1 ? declared[0] : declared.find((l) => citesRule(l, rule))
  if (chosen === undefined) {
    throw new AppError(ErrorIds.PACK_INVALID, 'No order lifecycle cites this order rule', {
      rule: rule.key,
    })
  }
  return chosen
}

export function orderLinkKind(pack: Pack = loadPack()): LinkKind {
  const kind = (pack.linkKinds ?? []).find(
    (k) => shapeOf(k) === 'child' && k.from === 'enforcement_order' && k.to === 'enforcement_case',
  )
  if (kind === undefined) {
    throw new AppError(ErrorIds.PACK_INVALID, 'The pack declares no link from an order to its case')
  }
  return kind
}

export function orderRef(id: string): CaseRef {
  return { kind: 'enforcement_order', id }
}

function noonOf(day: CivilDate): Date {
  return new Date(`${day}T16:00:00Z`)
}

export function laterOf(a: CivilDate, b: CivilDate | null): CivilDate {
  return b !== null && compareCivil(b, a) === 1 ? b : a
}

export async function lastMoveOn(tx: Tx, ref: CaseRef): Promise<CivilDate | null> {
  const dates = (await caseTransitionsFor(tx, ref))
    .filter((t) => t.supersededBy === null)
    .map((t) => t.effectiveOn as CivilDate)
  return dates.reduce<CivilDate | null>(
    (best, on) => (best === null ? on : laterOf(on, best)),
    null,
  )
}

const PARENT_MOVING: readonly MovePurpose[] = ['issue_order', 'court_filing', 'enter_judgment']

async function parentFloor(
  tx: Tx,
  orderId: string,
  purpose: MovePurpose,
): Promise<CivilDate | null> {
  if (!PARENT_MOVING.includes(purpose)) return null
  const [order] = await tx
    .select({ caseId: enforcementOrders.caseId })
    .from(enforcementOrders)
    .where(eq(enforcementOrders.id, orderId))
  return order === undefined
    ? null
    : await lastMoveOn(tx, { kind: 'enforcement_case', id: order.caseId })
}

export function nowCovering(now: Date, day: CivilDate): Date {
  const noon = noonOf(day)
  return noon > now ? noon : now
}

export interface OrderRun {
  actor: AnyActor
  signal: AbortSignal
  now: Date
}

export async function openOrder(
  tx: Tx,
  order: { id: string; rowVersion: number },
  onDate: CivilDate,
  run: OrderRun,
): Promise<void> {
  const opened = await openRunnerCase(
    tx,
    run.actor,
    { case: orderRef(order.id), onDate, expectedRowVersion: order.rowVersion },
    run.signal,
    nowCovering(run.now, onDate),
  )
  if (!opened.ok) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'The order could not be opened', {
      error: opened.error,
    })
  }
}

export interface OrderMove {
  purpose: MovePurpose
  on: CivilDate
  outcome?: string
  payload?: Record<string, unknown>
  kindInput?: unknown
}

export async function moveOrder(
  tx: Tx,
  orderId: string,
  move: OrderMove,
  run: OrderRun,
): Promise<Result<CaseMoveOutcome, CaseMoveError>> {
  const ref = orderRef(orderId)
  const on = laterOf(
    laterOf(move.on, await lastMoveOn(tx, ref)),
    await parentFloor(tx, orderId, move.purpose),
  )
  const request: CaseMoveRequest = {
    case: ref,
    purpose: move.purpose,
    effectiveOn: on,
    ...(move.outcome === undefined ? {} : { outcome: move.outcome }),
    ...(move.payload === undefined ? {} : { payload: move.payload }),
    ...(move.kindInput === undefined ? {} : { kindInput: move.kindInput }),
  }
  return await moveCase(tx, run.actor, request, run.signal, nowCovering(run.now, on))
}

export async function mustMoveOrder(
  tx: Tx,
  orderId: string,
  move: OrderMove,
  run: OrderRun,
): Promise<CaseMoveOutcome> {
  const moved = await moveOrder(tx, orderId, move, run)
  if (!moved.ok) {
    throw new AppError(
      ErrorIds.DB_INVARIANT,
      `The order move was refused: ${String(moved.error)}`,
      {
        purpose: move.purpose,
        error: moved.error,
      },
    )
  }
  return moved.value
}

export async function orderOffers(tx: Tx, orderId: string, purpose: MovePurpose): Promise<boolean> {
  const row = await loadCaseRow(tx, orderRef(orderId))
  if (row?.lifecycleKey == null || row.lifecycleVersion === null) return false
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
  return lifecycle.transitions.some(
    (t) => t.purpose === purpose && [t.from].flat().includes(row.state),
  )
}

const DRAFT_LABEL = 'Draft'

export function orderStateLabel(row: {
  state: string
  lifecycleKey: string | null
  lifecycleVersion: number | null
}): string {
  if (row.state === PRE_FILING_STATE) return DRAFT_LABEL
  if (row.lifecycleKey === null || row.lifecycleVersion === null) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'This order has no lifecycle')
  }
  return stateOf(pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion), row.state)
    .label
}

export function orderHeading(
  row: { number: string } & Parameters<typeof orderStateLabel>[0],
): string {
  return `${row.number}, ${orderStateLabel(row)}`
}
