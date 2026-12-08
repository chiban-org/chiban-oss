import type { FieldProbe } from '../probe'

export function probes(): Record<string, FieldProbe> {
  return {}
}

export const KIND_SCHEMAS = {}
export const FIELDS_WITHOUT_CONSUMER: readonly string[] = []
export const FIELDS_WITHOUT_A_SYNCHRONOUS_READER: readonly string[] = []
