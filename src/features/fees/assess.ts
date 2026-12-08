import { and, asc, eq, isNull, sql } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { DbOrTx, Tx } from '@/db/client'
import {
  type AssessedPayerShares,
  applications,
  caseLinks,
  feeAssessments,
  feeOverrides,
} from '@/db/schema'
import { issuedRecipientCount } from '@/features/abutters/queries'
import { type AnyActor, actorLabel, toAuditActor } from '@/features/audit/actorRef'
import { writeAudit } from '@/features/audit/writeAudit'
import type { SettingChoice } from '@/features/config/resolveSetting'
import type { FeeComputation, FeeContext } from '@/features/fees/computeFees'
import type { FeeStage } from '@/features/fees/feeSchema'
import { restrictionFeeCaps } from '@/features/fees/restrictionFeeLines'
import { feeScheduleChoice } from '@/features/fees/scheduleChoice'
import { vestedFeesWithShares } from '@/features/fees/vestedShares'
import type { FieldValue, ProjectFacts } from '@/features/forms/validateSubmission'
import type { HonestValue } from '@/features/honest/honest'
import { assessedLines } from '@/features/ledger/lineTotals'
import { assessmentBar } from '@/features/money/assessBar'
import { activePack } from '@/features/packs/registry'
import { townToday } from '@/features/town/today'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

async function scheduleVersions(
  tx: Tx,
  app: { id: string; configPins: unknown },
  on: CivilDate,
  signal: AbortSignal,
): Promise<SettingChoice> {
  const pins = app.configPins as { feeSchedule: string }
  const choice = await feeScheduleChoice(tx, app.id, pins.feeSchedule, on, signal)
  if (choice === null) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'Pinned fee schedule is missing', {
      applicationId: app.id,
    })
  }
  return choice
}

type ApplicationRow = typeof applications.$inferSelect

async function linkedLinesOf(
  db: DbOrTx,
  applicationId: string,
): Promise<Record<string, Record<string, number>>> {
  const links = await db
    .select({ linkKind: caseLinks.linkKind, toId: caseLinks.toId })
    .from(caseLinks)
    .where(
      and(
        eq(caseLinks.fromKind, 'application'),
        eq(caseLinks.fromId, applicationId),
        eq(caseLinks.toKind, 'application'),
        isNull(caseLinks.endedOn),
      ),
    )
    .orderBy(asc(caseLinks.createdAt), asc(caseLinks.id))
  const byKind = new Map<string, Record<string, number>>()
  for (const link of links) {
    const cents = new Map<string, number>()
    for (const line of await assessedLines(db, link.toId)) {
      cents.set(line.feeCode, (cents.get(line.feeCode) ?? 0) + line.assessedCents)
    }
    byKind.set(link.linkKind, Object.fromEntries(cents))
  }
  return Object.fromEntries(byKind)
}

export async function assessmentContext(
  db: DbOrTx,
  app: ApplicationRow,
  stage: FeeStage,
  signal: AbortSignal,
): Promise<FeeContext> {
  const overrides = await db
    .select()
    .from(feeOverrides)
    .where(and(eq(feeOverrides.applicationId, app.id), isNull(feeOverrides.supersededBy)))
  const linkedLines = await linkedLinesOf(db, app.id)
  return {
    values: app.values as Record<string, FieldValue>,
    facts: app.facts as ProjectFacts,
    counts: { abutters: await issuedRecipientCount(db, app.id, signal) },
    stage,
    overrides: overrides.map((o) => ({
      feeCode: o.feeCode,
      kind: o.kind,
      amountCents: o.amountCents,
    })),
    caps: restrictionFeeCaps(activePack().restrictionFee),
    ...(Object.keys(linkedLines).length === 0 ? {} : { linkedLines }),
  }
}

function payerSharesOf(computation: FeeComputation): AssessedPayerShares | null {
  const shared = computation.lines.flatMap((l) =>
    l.payerShares === undefined ? [] : [[l.code, l.payerShares] as const],
  )
  return shared.length === 0 ? null : Object.fromEntries(shared)
}

export async function assessFees(
  tx: Tx,
  applicationId: string,
  stage: FeeStage,
  actor: AnyActor,
  signal: AbortSignal,
  counts?: { abutters: HonestValue<number> },
  on?: CivilDate,
): Promise<Result<{ assessmentId: string; totalCents: number }, 'incomplete' | 'fees_barred'>> {
  signal.throwIfAborted()
  const bar = await assessmentBar(tx, { kind: 'application', id: applicationId }, stage, signal)
  if (!bar.ok) return err(bar.error)
  const [app] = await tx.select().from(applications).where(eq(applications.id, applicationId))
  if (app === undefined) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'Application not found for fee assessment', {
      applicationId,
    })
  }
  const versions = await scheduleVersions(
    tx,
    app,
    on ?? (await townToday(tx, new Date(), signal)),
    signal,
  )
  const ctx = await assessmentContext(tx, app, stage, signal)
  const fees = vestedFeesWithShares(
    versions.versions,
    counts === undefined ? ctx : { ...ctx, counts },
    versions.quantity,
  )
  const computation = fees.computation
  if (!computation.complete || computation.totalCents === null) return err('incomplete')
  const [seq] = await tx
    .select({ next: sql<number>`coalesce(max(${feeAssessments.sequence}), 0) + 1` })
    .from(feeAssessments)
    .where(and(eq(feeAssessments.applicationId, applicationId), eq(feeAssessments.stage, stage)))
  const [row] = await tx
    .insert(feeAssessments)
    .values({
      applicationId,
      stage,
      sequence: seq?.next ?? 1,
      scheduleVersionId: fees.scheduleVersionId,
      computation,
      payerShares: payerSharesOf(computation),
      totalCents: computation.totalCents,
      assessedBy: actorLabel(actor),
    })
    .returning({ id: feeAssessments.id })
  const assessmentId = row?.id ?? ''
  await writeAudit(
    tx,
    {
      actor: toAuditActor(actor),
      action: 'fees.assess',
      entityType: 'application',
      entityId: applicationId,
      after: { assessmentId, stage, totalCents: computation.totalCents },
    },
    signal,
  )
  return ok({ assessmentId, totalCents: computation.totalCents })
}
