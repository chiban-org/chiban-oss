import { and, asc, eq, inArray } from 'drizzle-orm'
import { z } from 'zod'
import type { Tx } from '@/db/client'
import { clocks } from '@/db/schema'
import { isPastDue } from '@/features/clocks/clockDue'
import { townToday } from '@/features/town/today'
import { civilDateField, dateField, NO_REFS, noteField, noteSchema } from './fields'
import { STEP_PARAMS, type StepAction } from './params'
import type { StepCtx, StepTypeDef } from './types'

async function namedClocks(tx: Tx, ctx: StepCtx) {
  const keys = ((ctx.transition.action as StepAction).clocks as string[] | undefined) ?? []
  if (keys.length === 0) return []
  const rows = await tx
    .select()
    .from(clocks)
    .where(
      and(
        eq(clocks.caseKind, ctx.case.kind),
        eq(clocks.caseId, ctx.case.id),
        inArray(clocks.ruleKey, keys),
      ),
    )
    .orderBy(asc(clocks.createdAt), asc(clocks.id))
    .for('update')
  return rows.filter((c) => c.status !== 'superseded')
}

async function lapsingClock(tx: Tx, ctx: StepCtx) {
  const rows = await namedClocks(tx, ctx)
  const open = rows.filter((c) => c.status === 'running' || c.status === 'overdue')
  return { open, waived: rows.some((c) => c.status === 'stopped') }
}

export const RECORD_LAPSE: StepTypeDef = {
  paramsSchema: STEP_PARAMS.record_lapse,
  payloadSchema: () => z.strictObject({ lapsed_on: civilDateField, note: noteSchema.optional() }),
  outcomes: () => null,
  capability: 'board.record',
  fields: () => [dateField('lapsed_on', 'Date the deadline passed'), noteField()],
  dateKey: 'lapsed_on',
  refs: () => NO_REFS,
  async problem(tx, ctx, payload) {
    const { open, waived } = await lapsingClock(tx, ctx)
    const [clock] = open
    if (open.length !== 1 || clock === undefined)
      return waived ? 'clock_waived' : 'clock_not_lapsed'
    const today = await townToday(tx, ctx.now, ctx.signal)
    if (!isPastDue(clock.currentDue, today)) return 'clock_not_lapsed'
    return payload.lapsed_on === clock.currentDue ? null : 'effective_date_not_due'
  },
  async afterWrite(tx, ctx) {
    const { open } = await lapsingClock(tx, ctx)
    for (const clock of open) {
      await tx.update(clocks).set({ status: 'lapsed' }).where(eq(clocks.id, clock.id))
    }
  },
}
