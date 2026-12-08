import type {
  ClockRule,
  LifecycleState,
  LifecycleTransition,
  PackEvent,
  PackManifest,
  StatePack,
} from '@/features/packs/schema'
import { XX_LIFECYCLE, XX_REVIEW_PROCESS_KEY, XX_SR_CLASSIFICATION_KEY } from '../lifecycle'
import { xxLifecycleWith } from '../lifecycleVariants'

export interface ReviewAdditions {
  states?: readonly LifecycleState[]
  transitions: readonly LifecycleTransition[]
  rules?: readonly ClockRule[]
  events?: readonly PackEvent[]
  manifest?: Partial<PackManifest>
}

const base = XX_LIFECYCLE.manifest

export function xxReviewWith(added: ReviewAdditions): StatePack {
  const rules = added.rules ?? []
  return xxLifecycleWith(
    (lifecycle) =>
      lifecycle.key === XX_REVIEW_PROCESS_KEY
        ? {
            ...lifecycle,
            states: [...lifecycle.states, ...(added.states ?? [])],
            transitions: [...lifecycle.transitions, ...added.transitions],
          }
        : lifecycle,
    {
      rules: [...base.rules, ...rules],
      classifications: base.classifications.map((c) =>
        c.key === XX_SR_CLASSIFICATION_KEY
          ? { ...c, mandatoryRuleKeys: [...c.mandatoryRuleKeys, ...rules.map((r) => r.key)] }
          : c,
      ),
      events: [...(base.events ?? []), ...(added.events ?? [])],
      ...added.manifest,
    },
  )
}

export function stepsClock(
  key: string,
  fields: Pick<ClockRule, 'label' | 'citation' | 'startEvent' | 'length' | 'consequence'> &
    Partial<ClockRule>,
): ClockRule {
  return {
    kind: 'clock',
    key,
    version: 1,
    clockType: 'action_due',
    whose: 'official',
    direction: 'after',
    extension: { allowed: false, note: 'The act provides no extension.' },
    waivable: false,
    overridePolicy: { policy: 'fixed' },
    ...fields,
  }
}
