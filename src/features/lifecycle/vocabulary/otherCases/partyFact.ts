import { z } from 'zod'
import { CitationSchema } from '@/features/packs/schema/primitives'
import type { CivilDate } from '@/types/civilDate'

export const PARTY_STATUSES = ['active', 'suspended', 'revoked'] as const
export type PartyStatus = (typeof PARTY_STATUSES)[number]

export interface RegisteredPartyFact {
  fact: 'registeredParty'
  role: string
  status: PartyStatus[]
  credentialValid?: true
}

export const RegisteredPartyFactSchema = z.strictObject({
  fact: z.literal('registeredParty'),
  role: z.string().min(1),
  status: z.array(z.enum(PARTY_STATUSES)).min(1),
  credentialValid: z.literal(true).optional(),
})

export const PartyKindSchema = z.strictObject({
  key: z.string().min(1),
  label: z.string().min(1),
  credentialLabel: z.string().min(1).optional(),
  citation: CitationSchema.optional(),
})
export type PartyKind = z.infer<typeof PartyKindSchema>

export interface SubjectParty {
  id: string
  status: PartyStatus
  credential: boolean
  expiresOn: CivilDate | null
}

function credentialHolds(party: SubjectParty, reference: CivilDate | null): boolean {
  if (!party.credential) return false
  if (party.expiresOn === null) return true
  return reference !== null && party.expiresOn >= reference
}

export function partyHolds(
  parties: readonly SubjectParty[],
  fact: RegisteredPartyFact,
  reference: CivilDate | null,
): boolean {
  return parties.some(
    (p) =>
      fact.status.includes(p.status) &&
      (fact.credentialValid !== true || credentialHolds(p, reference)),
  )
}

export function registeredPartyText(fact: RegisteredPartyFact): string {
  const credential =
    fact.credentialValid === true ? ' and holds a credential valid on the date of the move' : ''
  return `the case's ${fact.role} is a registered party that is ${fact.status.join(' or ')}${credential}`
}
