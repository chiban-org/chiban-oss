import { and, eq, isNull } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { feeOverrides } from '@/db/schema'
import { issuedRecipientCount } from '@/features/abutters/queries'
import type { ApplicationContext } from '@/features/applications/context'
import { linkedLinesOf } from '@/features/fees/assess'
import type { FeeComputation, FeeContext, FeeLineResult } from '@/features/fees/computeFees'
import { FEE_STAGES } from '@/features/fees/feeSchema'
import { feeScheduleChoice } from '@/features/fees/scheduleChoice'
import { vestedFeesWithShares } from '@/features/fees/vestedShares'
import type { FieldValue } from '@/features/forms/validateSubmission'
import { townToday } from '@/features/town/today'

function amountOf(line: FeeLineResult): string {
  return 'value' in line.amount ? String(line.amount.value) : 'pending'
}

export function sameFees(before: FeeComputation, after: FeeComputation): boolean {
  if (before.lines.length !== after.lines.length) return false
  return before.lines.every((line, index) => {
    const other = after.lines.at(index)
    return other !== undefined && other.code === line.code && amountOf(other) === amountOf(line)
  })
}

export async function feesWouldChange(
  db: DbOrTx,
  app: ApplicationContext,
  values: Record<string, FieldValue>,
  signal: AbortSignal,
): Promise<boolean> {
  const today = await townToday(db, new Date(), signal)
  const choice = await feeScheduleChoice(db, app.id, app.pins.feeSchedule, today, signal)
  if (choice === null) return false
  const price = (ctx: FeeContext) =>
    vestedFeesWithShares(choice.versions, ctx, choice.quantity).computation
  const overrides = await db
    .select({
      feeCode: feeOverrides.feeCode,
      kind: feeOverrides.kind,
      amountCents: feeOverrides.amountCents,
    })
    .from(feeOverrides)
    .where(and(eq(feeOverrides.applicationId, app.id), isNull(feeOverrides.supersededBy)))
  const abutters = await issuedRecipientCount(db, app.id, signal)
  const linkedLines = await linkedLinesOf(db, app.id)
  return FEE_STAGES.some((stage) => {
    const shared = { facts: app.facts, counts: { abutters }, stage, overrides, linkedLines }
    const before = price({ ...shared, values: app.values })
    const after = price({ ...shared, values })
    return !sameFees(before, after)
  })
}
