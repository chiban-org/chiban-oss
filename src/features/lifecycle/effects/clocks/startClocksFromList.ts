import type { Tx } from '@/db/client'
import { createClock } from '@/features/clocks/createClock'
import { milestoneLines } from '@/features/lifecycle/clocks/milestoneLines'
import { payloadField } from '@/features/lifecycle/clocks/payloadLength'
import type { EffectContext, EffectDef, EffectError } from '@/features/lifecycle/effects/types'
import { pauseStartedClock } from '@/features/lifecycle/holds/caseHolds'
import { caseClockRules } from '@/features/lifecycle/runner/caseClockRules'
import { reportClockStart } from '@/features/lifecycle/runner/clockChange'
import { alreadyStarted } from '@/features/lifecycle/runner/clockStartGuards'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { EFFECT_PARAMS } from '@/features/lifecycle/vocabulary/clockStarts/keys'
import { loadPack } from '@/features/packs/loadPack'
import type { ClockRule } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

const NO_FACTS = { classification: null, dwellingUnits: null, afterTheFact: false }

interface ListParams {
  rule: string
  field: string
}

async function startOne(
  tx: Tx,
  ctx: EffectContext,
  rule: ClockRule,
  milestone: { key: string; dueOn: CivilDate },
): Promise<void> {
  const pack = loadPack()
  const open = (await clocksForCase(tx, ctx.case)).filter(
    (c) => c.status === 'running' || c.status === 'overdue',
  )
  const scope = { ref: ctx.case, pack, open }
  if (await alreadyStarted(tx, scope, rule, ctx.effectiveOn, milestone.key)) return
  const id = await createClock(
    tx,
    {
      owner: ctx.case,
      rule,
      facts: NO_FACTS,
      event: rule.startEvent,
      onDate: ctx.effectiveOn,
      pack,
      startedByEventSeq: ctx.lastEventSeq,
      statedDue: milestone.dueOn,
      instanceKey: milestone.key,
    },
    ctx.signal,
  )
  const created = (await clocksForCase(tx, ctx.case)).find((c) => c.id === id)
  await reportClockStart(tx, created, ctx.effectiveOn, ctx.signal)
  await pauseStartedClock(tx, ctx.case, { id, ruleKey: rule.key, startDate: ctx.effectiveOn })
}

async function apply(
  tx: Tx,
  ctx: EffectContext,
  params: ListParams,
): Promise<Result<void, EffectError>> {
  const rule = (await caseClockRules(tx, ctx.case, loadPack(), ctx.signal)).find(
    (r) => r.key === params.rule,
  )
  if (rule === undefined) return err('clock_not_bound')
  const text = payloadField(ctx.payload, params.field)
  const parsed = milestoneLines(typeof text === 'string' ? text : '')
  if (!parsed.ok) return err('milestones_invalid')
  for (const milestone of parsed.value) await startOne(tx, ctx, rule, milestone)
  return ok(undefined)
}

export const START_CLOCKS_FROM_LIST: EffectDef = {
  paramsSchema: EFFECT_PARAMS.start_clocks_from_list,
  apply: (tx, ctx, params) =>
    apply(tx, ctx, { rule: String(params.rule), field: String(params.field) }),
}
