import type { RuleTransition } from '@/features/packs/ruleTransitions'
import type { ClockRule, StatePack } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'
import { XX_LIFECYCLE } from '../lifecycle'
import { XX_SR_RECORD_GRANT_KEY } from '../lifecycleRules'
import { xxLifecycleWith } from '../lifecycleVariants'

export const XX_RECORDING_WINDOW_CITATION = {
  label: 'Vellmora Permit Act 46',
  url: 'https://laws.example/vellmora/46',
}

function recordGrantV1(): ClockRule {
  const rule = XX_LIFECYCLE.manifest.rules.find((r) => r.key === XX_SR_RECORD_GRANT_KEY)
  if (rule?.kind !== 'clock') throw new TypeError('xx has no record grant clock')
  return rule
}

export const XX_RECORD_GRANT_LONGER: ClockRule = {
  ...recordGrantV1(),
  version: 2,
  citation: XX_RECORDING_WINDOW_CITATION,
  length: { unit: 'days', value: 120 },
}

export const XX_RECORDING_EXTENDED: StatePack = xxLifecycleWith((lifecycle) => lifecycle, {
  rules: [...XX_LIFECYCLE.manifest.rules, XX_RECORD_GRANT_LONGER],
})

export const XX_RECORDING_EXTENSION: RuleTransition = {
  id: 'xx.recording_extension_2026',
  ruleKey: XX_SR_RECORD_GRANT_KEY,
  fromVersion: 1,
  toVersion: 2,
  policy: 'switch',
  reason: 'Vellmora Permit Act 46 gives decisions granted in 2026 longer to record.',
  onlyClocks: { startedOnOrBefore: '2026-12-31' as CivilDate, statuses: ['running'] },
}
