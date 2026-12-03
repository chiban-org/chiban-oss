import type { NoticeChannel } from '@/features/notices/channels'

export const PROOF_METHODS = [
  'certified_mail',
  'certificate_of_mailing',
  'other_carrier_with_evidence',
  'first_class_mail',
  'newspaper_publication',
  'posting',
  'website_posting',
  'sign_posting',
] as const
export type ProofMethod = (typeof PROOF_METHODS)[number]

export const ALLOWED_METHODS: Record<NoticeChannel, ProofMethod[]> = {
  verified_mail: ['certified_mail', 'certificate_of_mailing', 'other_carrier_with_evidence'],
  certified_mail: ['certified_mail'],
  first_class_mail: ['first_class_mail', 'certificate_of_mailing', 'certified_mail'],
  newspaper: ['newspaper_publication'],
  public_posting: ['posting'],
  bulletin_board: ['posting'],
  website: ['website_posting'],
  on_property_sign: ['sign_posting'],
}

export const PROOF_METHOD_LABELS: Record<ProofMethod, string> = {
  certified_mail: 'Certified mail receipt',
  certificate_of_mailing: 'Certificate of mailing',
  other_carrier_with_evidence: 'Other carrier with evidence of mailing',
  first_class_mail: 'First class mail',
  newspaper_publication: 'Newspaper publication',
  posting: 'Posting',
  website_posting: 'Website posting',
  sign_posting: 'Sign posting',
}

export function proofMethodsFor(channels: readonly string[]): ProofMethod[] {
  const withoutSign = PROOF_METHODS.filter((m) => m !== 'sign_posting')
  return channels.includes('on_property_sign') ? [...withoutSign, 'sign_posting'] : withoutSign
}

export function methodAllowed(channel: NoticeChannel, method: ProofMethod): boolean {
  return ALLOWED_METHODS[channel].includes(method)
}

export function referenceRequired(method: ProofMethod): boolean {
  return method === 'certified_mail' || method === 'other_carrier_with_evidence'
}

export function proofMethodLabel(method: string): string {
  return (PROOF_METHOD_LABELS as Record<string, string>)[method] ?? method
}

export function proofMethodLabelWith(
  labels: Partial<Record<ProofMethod, string>> | undefined,
  method: string,
): string {
  return (
    new Map<string, string>(Object.entries(labels ?? {})).get(method) ?? proofMethodLabel(method)
  )
}
