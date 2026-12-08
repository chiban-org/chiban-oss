import { restartsOn } from '@/features/lifecycle/clocks/restartRule'
import type { ClockRule } from '@/features/packs/schema'
import { clockRule, type FieldProbe, probe } from '../probe'

const PROBED_CLOCK = 'nh.bp.decision'
const QUALIFYING = 'inspection_passed'

export function probes(): Record<string, FieldProbe> {
  return {
    'clock.restartOn': probe<ClockRule>({
      base: () => clockRule(PROBED_CLOCK),
      prepare: (r) => ({ ...r, restartOn: [QUALIFYING] }),
      mutate: (r) => ({ ...r, restartOn: ['inspection_recorded'] }),
      observe: (r) => restartsOn(r, QUALIFYING),
    }),
  }
}

export const KIND_SCHEMAS = {}
export const FIELDS_WITHOUT_CONSUMER: readonly string[] = []
export const FIELDS_WITHOUT_A_SYNCHRONOUS_READER: readonly string[] = []
