import type { FactCondition } from '@/features/packs/schema/factConditions'
import type { FactContext } from './types'

export function holdHolds(
  ctx: FactContext,
  when: Extract<FactCondition, { fact: 'hold' }>,
): boolean {
  return ctx.holds.some((h) => h.kind === when.kind) === when.active
}
