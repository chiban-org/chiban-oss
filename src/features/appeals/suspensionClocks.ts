import { and, desc, eq, gt, inArray, isNotNull, isNull, lte } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { appeals, caseHolds, clocks, holdPermitActions } from '@/db/schema'
import { appealSuspends } from '@/features/appeals/suspension'
import type { ApplicationContext } from '@/features/applications/context'
import type { Actor } from '@/features/auth/actor'
import { recordAdjustment } from '@/features/clocks/adjustClock'
import { adjustmentAllowed } from '@/features/clocks/adjustmentKinds'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { effectiveBindings } from '@/features/config/bindings'
import { developmentHoldKind, holdsEnabled } from '@/features/enforcement/holdReads'
import { suspendingHoldKinds } from '@/features/lifecycle/holds/suspendingHolds'
import { suspensionLabel } from '@/features/lifecycle/suspensionLabel'
import { loadPack, type Pack, ruleByKey } from '@/features/packs/loadPack'
import { addDays, type CivilDate, daysBetween } from '@/types/civilDate'

export async function exerciseByClocks(
  tx: Tx,
  applicationId: string,
  status: 'running' | 'stopped',
) {
  const rows = await tx
    .select()
    .from(clocks)
    .where(and(clocksOfApplication(applicationId), eq(clocks.status, status)))
    .orderBy(desc(clocks.createdAt))
  const pack = loadPack()
  return rows.filter((c) => {
    const rule = ruleByKey(pack, c.ruleKey, c.ruleVersion)
    return rule.kind === 'clock' && rule.clockType === 'exercise_by'
  })
}

export async function stopExerciseClocks(tx: Tx, applicationId: string): Promise<void> {
  const pack = loadPack()
  for (const clock of await exerciseByClocks(tx, applicationId, 'running')) {
    const rule = ruleByKey(pack, clock.ruleKey, clock.ruleVersion)
    if (rule.kind === 'clock' && !adjustmentAllowed(rule, 'tolling')) continue
    await tx.update(clocks).set({ status: 'stopped' }).where(eq(clocks.id, clock.id))
  }
}

export function appealStops(app: Pick<ApplicationContext, 'typeBody'>, pack: Pack = loadPack()) {
  return appealSuspends(pack, new Set(effectiveBindings(app.typeBody, pack)))
}

interface Span {
  start: string
  end: string
}

async function endedSuspensions(tx: Tx, app: ApplicationContext): Promise<Span[]> {
  const [appealRows, holdRows] = await Promise.all([
    appealStops(app)
      ? tx
          .select({ start: appeals.filedOn, end: appeals.resolvedOn })
          .from(appeals)
          .where(
            and(
              eq(appeals.applicationId, app.id),
              isNull(appeals.lifecycleKey),
              isNotNull(appeals.resolvedOn),
            ),
          )
      : [],
    tx
      .select({ start: holdPermitActions.actedOn, end: holdPermitActions.reinstatedOn })
      .from(holdPermitActions)
      .where(
        and(
          eq(holdPermitActions.applicationId, app.id),
          eq(holdPermitActions.action, 'suspended'),
          isNotNull(holdPermitActions.reinstatedOn),
        ),
      ),
  ])
  return [...appealRows, ...holdRows].map((r) => ({ start: r.start, end: r.end ?? r.start }))
}

async function caseHoldSpans(
  tx: Tx,
  applicationId: string,
  kinds: readonly string[],
): Promise<{ start: string; end: string | null }[]> {
  if (kinds.length === 0) return []
  return await tx
    .select({ start: caseHolds.placedOn, end: caseHolds.releasedOn })
    .from(caseHolds)
    .where(
      and(
        eq(caseHolds.caseKind, 'application'),
        eq(caseHolds.caseId, applicationId),
        inArray(caseHolds.holdKind, [...kinds]),
      ),
    )
}

export async function lastReturnToIssued(
  tx: Tx,
  app: Pick<ApplicationContext, 'id' | 'issuedOn'>,
): Promise<string | null> {
  const [appealRows, holdRows, caseSpans] = await Promise.all([
    tx
      .select({ on: appeals.resolvedOn })
      .from(appeals)
      .where(
        and(
          eq(appeals.applicationId, app.id),
          isNull(appeals.lifecycleKey),
          isNotNull(appeals.resolvedOn),
        ),
      ),
    tx
      .select({ start: holdPermitActions.actedOn, end: holdPermitActions.reinstatedOn })
      .from(holdPermitActions)
      .where(
        and(eq(holdPermitActions.applicationId, app.id), eq(holdPermitActions.action, 'suspended')),
      ),
    caseHoldSpans(tx, app.id, suspendingHoldKinds(loadPack())),
  ])
  const spans = [...holdRows, ...caseSpans]
  const heldAcross = (on: string) =>
    spans.some((h) => h.start < on && (h.end === null || h.end > on))
  const dates = [app.issuedOn, ...appealRows.map((r) => r.on), ...spans.map((r) => r.end)]
  return (
    dates
      .filter((x): x is string => x !== null && !heldAcross(x))
      .sort()
      .at(-1) ?? null
  )
}

export async function pastHoldCovered(
  tx: Tx,
  applicationId: string,
  on: CivilDate,
): Promise<boolean> {
  const kind = developmentHoldKind()
  const ended = kind === null ? [] : await caseHoldSpans(tx, applicationId, [kind])
  if (ended.some((h) => h.end !== null && h.start <= on && h.end > on)) return true
  const [row] = await tx
    .select({ actedOn: holdPermitActions.actedOn })
    .from(holdPermitActions)
    .where(
      and(
        eq(holdPermitActions.applicationId, applicationId),
        eq(holdPermitActions.action, 'suspended'),
        lte(holdPermitActions.actedOn, on),
        gt(holdPermitActions.reinstatedOn, on),
      ),
    )
    .limit(1)
  return row !== undefined
}

export async function stoppedSince(
  tx: Tx,
  app: ApplicationContext,
  endingStart: CivilDate,
): Promise<CivilDate> {
  if (!holdsEnabled()) return endingStart
  const spans = await endedSuspensions(tx, app)
  let start: string = endingStart
  let moved = true
  while (moved) {
    moved = false
    for (const span of spans) {
      if (span.start < start && span.end > start) {
        start = span.start
        moved = true
      }
    }
  }
  return start as CivilDate
}

export async function tollStoppedClocks(
  tx: Tx,
  actor: Actor,
  span: { applicationId: string; from: CivilDate; to: CivilDate },
  signal: AbortSignal,
): Promise<void> {
  const label = suspensionLabel()
  const days = daysBetween(span.from, span.to)
  const pack = loadPack()
  for (const clock of await exerciseByClocks(tx, span.applicationId, 'stopped')) {
    const rule = ruleByKey(pack, clock.ruleKey, clock.ruleVersion)
    if (rule.kind === 'clock' && !adjustmentAllowed(rule, 'tolling')) continue
    await tx.update(clocks).set({ status: 'running' }).where(eq(clocks.id, clock.id))
    await recordAdjustment(
      tx,
      actor,
      { ...clock, status: 'running' },
      {
        kind: 'tolling',
        days,
        newDue: addDays(clock.currentDue as CivilDate, days),
        reason: label,
      },
      signal,
    )
  }
}
