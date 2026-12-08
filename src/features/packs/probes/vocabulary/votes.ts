import {
  type SeatClass,
  SeatClassSchema,
  seatClassLabel,
} from '@/features/packs/schema/vocabulary/votes'
import { type FieldProbe, probe } from '../probe'

const CLASS_ONE: SeatClass = { key: 'xx.class_one', label: 'Class I' }

function seatClassProbe(mutate: (seat: SeatClass) => SeatClass): FieldProbe {
  return probe<SeatClass>({
    base: () => CLASS_ONE,
    mutate,
    observe: (seat) => seatClassLabel([seat], CLASS_ONE.key),
  })
}

export function probes(): Record<string, FieldProbe> {
  return {
    'seat_class.key': seatClassProbe((c) => ({ ...c, key: 'xx.class_two' })),
    'seat_class.label': seatClassProbe((c) => ({ ...c, label: 'Class II' })),
  }
}

export const KIND_SCHEMAS = { seat_class: SeatClassSchema }
export const FIELDS_WITHOUT_CONSUMER: readonly string[] = []
export const FIELDS_WITHOUT_A_SYNCHRONOUS_READER: readonly string[] = []
