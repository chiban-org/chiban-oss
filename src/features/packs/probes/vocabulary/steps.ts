import {
  certificateKindIn,
  certificateNumber,
} from '@/features/lifecycle/vocabulary/steps/certificates'
import {
  type CertificateKind,
  CertificateKindSchema,
} from '@/features/packs/schema/vocabulary/stepsCertificates'
import { type FieldProbe, probe } from '../probe'

const KIND: CertificateKind = {
  key: 'xx.probe_certificate',
  label: 'Probe certificate',
  numberPrefix: 'XP',
  citation: { label: 'Vellmora Permit Act 55', url: 'https://laws.example/vellmora/55' },
}

function kindProbe(
  mutate: (kind: CertificateKind) => CertificateKind,
  observe: (kind: CertificateKind) => unknown,
): FieldProbe {
  return probe<CertificateKind>({ base: () => KIND, mutate, observe })
}

export function probes(): Record<string, FieldProbe> {
  return {
    'certificate_kind.key': kindProbe(
      (k) => ({ ...k, key: 'xx.renamed_certificate' }),
      (k) => certificateKindIn([k], KIND.key) !== undefined,
    ),
    'certificate_kind.numberPrefix': kindProbe(
      (k) => ({ ...k, numberPrefix: 'XQ' }),
      (k) => certificateNumber(k, '2027', 1),
    ),
  }
}

export const KIND_SCHEMAS = { certificate_kind: CertificateKindSchema }
export const FIELDS_WITHOUT_CONSUMER: readonly string[] = [
  'certificate_kind.label',
  'certificate_kind.citation.label',
  'certificate_kind.citation.url',
]
export const FIELDS_WITHOUT_A_SYNCHRONOUS_READER: readonly string[] = []
