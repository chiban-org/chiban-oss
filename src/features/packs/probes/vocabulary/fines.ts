import { pausingHoldKinds } from '@/features/money/fineAccrual'
import type { HoldKind } from '@/features/packs/schema'
import { type FieldProbe, probe } from '../probe'

const STAY: HoldKind = {
  key: 'xx.probe_fine_stay',
  label: 'Probe fine stay',
  pausesFineAccrual: true,
}

export function probes(): Record<string, FieldProbe> {
  return {
    'hold_kind.pausesFineAccrual': probe<HoldKind>({
      base: () => STAY,
      mutate: ({ pausesFineAccrual: _dropped, ...kind }) => kind,
      observe: (kind) => pausingHoldKinds({ holdKinds: [kind] }),
    }),
  }
}

export const KIND_SCHEMAS = {}
export const FIELDS_WITHOUT_CONSUMER: readonly string[] = []
export const FIELDS_WITHOUT_A_SYNCHRONOUS_READER: readonly string[] = []
