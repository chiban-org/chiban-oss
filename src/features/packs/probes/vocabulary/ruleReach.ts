import { reachingHoldKinds } from '@/features/lifecycle/vocabulary/ruleReach/reachRules'
import type { HoldKind } from '@/features/packs/schema'
import { type FieldProbe, probe } from '../probe'

const REACHING: HoldKind = {
  key: 'xx.probe_petition',
  label: 'Probe petition',
  reachesLaterCasesAtParcel: { kinds: ['application'] },
}

export function probes(): Record<string, FieldProbe> {
  return {
    'hold_kind.reachesLaterCasesAtParcel.kinds': probe<HoldKind>({
      base: () => REACHING,
      mutate: (hold) => ({ ...hold, reachesLaterCasesAtParcel: { kinds: ['enforcement_case'] } }),
      observe: (hold) => reachingHoldKinds([hold], 'application').map((k) => k.key),
    }),
  }
}

export const KIND_SCHEMAS = {}
export const FIELDS_WITHOUT_CONSUMER: readonly string[] = []
export const FIELDS_WITHOUT_A_SYNCHRONOUS_READER: readonly string[] = []
