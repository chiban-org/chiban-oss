import { decidesParent } from '@/features/lifecycle/effects/links/decideParent'
import type { LinkKind } from '@/features/packs/schema'
import { type FieldProbe, probe } from '../probe'

const WRIT: LinkKind = {
  key: 'xx.probe_writ_of',
  label: 'Probe writ',
  from: 'application',
  to: 'application',
  decidesParent: true,
}

export function probes(): Record<string, FieldProbe> {
  return {
    'link_kind.decidesParent': probe<LinkKind>({
      base: () => WRIT,
      mutate: ({ decidesParent: _dropped, ...kind }) => kind,
      observe: (kind) => decidesParent(kind),
    }),
  }
}

export const KIND_SCHEMAS = {}
export const FIELDS_WITHOUT_CONSUMER: readonly string[] = []
export const FIELDS_WITHOUT_A_SYNCHRONOUS_READER: readonly string[] = []
