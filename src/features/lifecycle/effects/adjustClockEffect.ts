import { checkAdjustment, recordAdjustment } from '@/features/clocks/adjustClock'
import { adjustmentAllowed } from '@/features/clocks/adjustmentKinds'
import { requireDue } from '@/features/clocks/clockDue'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import type { ClockRule } from '@/features/packs/schema'
import { addDays } from '@/types/civilDate'
import { err, ok } from '@/types/result'
import { EFFECT_PARAMS } from './params'
import type { EffectDef } from './types'

function refused(rule: ClockRule, kind: 'extension' | 'tolling'): boolean {
  if (kind === 'extension') return checkAdjustment(rule, { kind }) !== null
  return !adjustmentAllowed(rule, kind)
}

export const ADJUST_CLOCK: EffectDef = {
  paramsSchema: EFFECT_PARAMS.adjust_clock,
  async apply(tx, ctx, params) {
    const clock = await ctx.openClock(params.clock as string)
    if (clock === null) return params.ifOpen === true ? ok(undefined) : err('clock_not_open')
    if (clock.currentDue === null) return err('adjustment_refused')
    const rule = ruleByKey(loadPack(), clock.ruleKey, clock.ruleVersion)
    const kind = params.kind as 'extension' | 'tolling'
    if (rule.kind !== 'clock' || refused(rule, kind)) return err('adjustment_refused')
    const days = params.days as number
    await recordAdjustment(
      tx,
      ctx.recordedBy,
      clock,
      {
        kind,
        days,
        newDue: addDays(requireDue(clock), days),
        reason: params.reason as string,
      },
      ctx.signal,
    )
    return ok(undefined)
  },
}
