import type { RuleTransition } from '@/features/packs/ruleTransitions'
import type { PackHoliday } from '@/features/packs/schema/statePack'

export type PackCode = {
  holidays: Readonly<Record<string, (year: number) => PackHoliday[]>>
  remediations: Readonly<Record<string, NonNullable<RuleTransition['remediation']>>>
  abutterParams?: readonly string[]
}
