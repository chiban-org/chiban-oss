import { and, eq, isNull } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { feeAssessments, feeOverrides } from '@/db/schema'
import type { ApplicationContext } from '@/features/applications/context'
import { linkedLinesOf } from '@/features/fees/assess'
import type { FeeComputation, FeeContext } from '@/features/fees/computeFees'
import { restrictionFeeCaps } from '@/features/fees/restrictionFeeLines'
import { feeScheduleChoice } from '@/features/fees/scheduleChoice'
import { vestedFeesWithShares } from '@/features/fees/vestedShares'
import { activePack } from '@/features/packs/registry'
import { townToday } from '@/features/town/today'

export async function previewFees(
  db: DbOrTx,
  app: ApplicationContext,
  signal: AbortSignal,
): Promise<FeeComputation | null> {
  signal.throwIfAborted()
  const stage = app.typeBody.payTiming
  const assessed = await db
    .select({ id: feeAssessments.id })
    .from(feeAssessments)
    .where(and(eq(feeAssessments.applicationId, app.id), eq(feeAssessments.stage, stage)))
    .limit(1)
  if (assessed.length > 0) return null
  const today = await townToday(db, new Date(), signal)
  const choice = await feeScheduleChoice(db, app.id, app.pins.feeSchedule, today, signal)
  if (choice === null) return null
  const overrides = await db
    .select()
    .from(feeOverrides)
    .where(and(eq(feeOverrides.applicationId, app.id), isNull(feeOverrides.supersededBy)))
  const ctx: FeeContext = {
    values: app.values,
    facts: app.facts,
    counts: { abutters: { state: 'unknown' } },
    stage,
    overrides: overrides.map((o) => ({
      feeCode: o.feeCode,
      kind: o.kind,
      amountCents: o.amountCents,
    })),
    caps: restrictionFeeCaps(activePack().restrictionFee),
    linkedLines: await linkedLinesOf(db, app.id),
  }
  return vestedFeesWithShares(choice.versions, ctx, choice.quantity).computation
}
