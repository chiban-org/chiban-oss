import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Tx } from '@/db/client'
import { caseTransitions, violationFindings, violationNotices } from '@/db/schema'
import { openAppeal } from '@/features/appeals/openAppeal'
import { routesForParent, type ServedParent } from '@/features/appeals/routeClassification'
import type { CaseKind } from '@/features/lifecycle/caseRef'
import { moveCase } from '@/features/lifecycle/kinds/moveCase'
import type { MovePurpose } from '@/features/lifecycle/purposes'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { loadPack } from '@/features/packs/loadPack'
import { activePack } from '@/features/packs/registry'
import type { AppealRoute } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'
import { lastMoveOn, laterOf, nowCovering, type OrderRun } from './orderLifecycle'

type TargetKind = 'order' | 'notice'

function parentKind(target: TargetKind): CaseKind {
  return target === 'order' ? 'enforcement_order' : 'enforcement_case'
}

type Target = { kind: TargetKind; id: string; caseId: string }

async function noticeFindingKinds(tx: Tx, noticeId: string): Promise<string[]> {
  const [notice] = await tx
    .select({ findingIds: violationNotices.findingIds })
    .from(violationNotices)
    .where(eq(violationNotices.id, noticeId))
  const ids = notice?.findingIds ?? []
  if (ids.length === 0) return []
  const rows = await tx
    .select({ kind: violationFindings.provisionKind })
    .from(violationFindings)
    .where(inArray(violationFindings.id, ids))
  return rows.map((r) => r.kind)
}

async function servedParent(tx: Tx, target: Target): Promise<ServedParent> {
  const id = target.kind === 'order' ? target.id : target.caseId
  const row = await loadCaseRow(tx, { kind: parentKind(target.kind), id })
  return {
    classification: null,
    lifecycleKey: row?.lifecycleKey ?? null,
    findingKinds: target.kind === 'notice' ? await noticeFindingKinds(tx, target.id) : null,
  }
}

async function routeFor(tx: Tx, target: Target): Promise<AppealRoute | null> {
  const links = loadPack().linkKinds ?? []
  const candidates = activePack().appealRoutes.filter((r) => {
    const link = links.find((k) => k.key === r.linkKind)
    return 'transitions' in r.from && link?.to === parentKind(target.kind)
  })
  return routesForParent(candidates, await servedParent(tx, target))[0] ?? null
}

async function parentMove(
  tx: Tx,
  route: AppealRoute,
  target: Target,
): Promise<{ id: string; effectiveOn: string } | null> {
  const keys = 'transitions' in route.from ? route.from.transitions : []
  const caseId = target.kind === 'order' ? target.id : target.caseId
  const [notice] =
    target.kind === 'notice'
      ? await tx
          .select({ documentId: violationNotices.documentId })
          .from(violationNotices)
          .where(eq(violationNotices.id, target.id))
      : []
  if (target.kind === 'notice' && (notice?.documentId ?? null) === null) return null
  const [move] = await tx
    .select({ id: caseTransitions.id, effectiveOn: caseTransitions.effectiveOn })
    .from(caseTransitions)
    .where(
      and(
        eq(caseTransitions.caseKind, parentKind(target.kind)),
        eq(caseTransitions.caseId, caseId),
        inArray(caseTransitions.transitionKey, keys),
        isNull(caseTransitions.supersededAt),
        ...(notice === undefined
          ? []
          : [sql`${caseTransitions.payload}->>'document_id' = ${notice.documentId}`]),
      ),
    )
    .orderBy(desc(caseTransitions.seq))
    .limit(1)
  return move ?? null
}

export async function openAppealCase(
  tx: Tx,
  filing: {
    target: { kind: TargetKind; id: string; caseId: string }
    filedOn: CivilDate
    appellantName: string
  },
  run: OrderRun,
): Promise<Result<string | null, 'target_not_found' | 'filed_late'>> {
  const route = await routeFor(tx, filing.target)
  if (route === null) return ok(null)
  const move = await parentMove(tx, route, filing.target)
  if (move === null) return err('target_not_found')
  const filedOn = laterOf(filing.filedOn, move.effectiveOn as CivilDate)
  const opened = await openAppeal(
    tx,
    run.actor,
    {
      routeKey: route.key,
      parent: { moveId: move.id },
      filedOn,
      appellantName: filing.appellantName,
    },
    run.signal,
    nowCovering(run.now, filedOn),
  )
  if (!opened.ok && opened.error === 'filed_late') return err('filed_late')
  if (!opened.ok) {
    throw new AppError(
      ErrorIds.DB_INVARIANT,
      `The enforcement appeal could not be opened: ${String(opened.error)}`,
      {
        error: opened.error,
      },
    )
  }
  return ok(opened.value.appealId)
}

const RESOLUTION = new Map<string, { purpose: MovePurpose; outcome?: string }>([
  ['upheld', { purpose: 'uphold', outcome: 'upheld' }],
  ['modified', { purpose: 'uphold', outcome: 'modified' }],
  ['annulled', { purpose: 'overturn', outcome: 'annulled' }],
  ['withdrawn', { purpose: 'withdraw' }],
])

export async function resolveAppealCase(
  tx: Tx,
  appeal: { appealId: string; orderId: string | null; outcome: string; resolvedOn: CivilDate },
  run: OrderRun,
): Promise<Result<void, 'forbidden'>> {
  const resolution = RESOLUTION.get(appeal.outcome)
  if (resolution === undefined) return ok(undefined)
  const orderOn =
    appeal.orderId === null || resolution.purpose !== 'overturn'
      ? null
      : await lastMoveOn(tx, { kind: 'enforcement_order', id: appeal.orderId })
  const appealOn = await lastMoveOn(tx, { kind: 'appeal', id: appeal.appealId })
  const on = laterOf(laterOf(appeal.resolvedOn, appealOn), orderOn)
  const moved = await moveCase(
    tx,
    run.actor,
    {
      case: { kind: 'appeal', id: appeal.appealId },
      purpose: resolution.purpose,
      effectiveOn: on,
      ...(resolution.outcome === undefined ? {} : { outcome: resolution.outcome }),
    },
    run.signal,
    nowCovering(run.now, on),
  )
  if (!moved.ok && moved.error === 'forbidden') return err('forbidden')
  if (!moved.ok) {
    throw new AppError(
      ErrorIds.DB_INVARIANT,
      `The enforcement appeal could not be resolved: ${String(moved.error)}`,
      {
        error: moved.error,
      },
    )
  }
  return ok(undefined)
}
