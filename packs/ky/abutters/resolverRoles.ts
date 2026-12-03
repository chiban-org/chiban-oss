import { KY_ADJOINS_OTHER_JURISDICTION } from '@packs/ky/determinations'
import { and, asc, eq, gt, inArray, isNull, or } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { applicationMunicipalities, associationRosters } from '@/db/schema'
import { makeRecipient } from '@/features/abutters/recipientBasis'
import type { Provenance, Recipient, ResolverInput } from '@/features/abutters/resolution'
import type { IncompleteReason } from '@/features/abutters/types'
import { getRegionalContacts } from '@/features/boards/regionalContacts'
import { answerFor } from '@/features/determinations/answers'
import { answerSatisfies, determinationByKey } from '@/features/determinations/declared'
import { isDue, lastChecked, recheckDays } from '@/features/rosters/recheck'
import { type CivilDate, daysBetween } from '@/types/civilDate'

export interface KyResolverContext {
  tx: Tx
  input: ResolverInput
  signal: AbortSignal
  today: CivilDate
  incomplete: IncompleteReason[]
}

type Association = typeof associationRosters.$inferSelect

const REPRESENTATIVE_OFFICES: ReadonlySet<string> = new Set([
  'president',
  'chair',
  'chairperson',
  'chairman',
  'chairwoman',
])
const OFFICE_QUALIFIERS = ['board ', 'association ']

function normalizedOffice(title: string): string {
  const plain = title
    .toLowerCase()
    .replace(/[^a-z]+/g, ' ')
    .trim()
  const qualifier = OFFICE_QUALIFIERS.find((q) => plain.startsWith(q))
  return qualifier === undefined ? plain : plain.slice(qualifier.length)
}

function isAssociationRepresentative(title: string): boolean {
  return REPRESENTATIVE_OFFICES.has(normalizedOffice(title))
}

export async function liveAssociations(
  ctx: KyResolverContext,
  parcelIds: string[],
): Promise<Association[]> {
  if (parcelIds.length === 0) return []
  return await ctx.tx
    .select()
    .from(associationRosters)
    .where(
      and(
        inArray(associationRosters.parcelId, parcelIds),
        or(isNull(associationRosters.endedOn), gt(associationRosters.endedOn, ctx.today)),
      ),
    )
    .orderBy(asc(associationRosters.associationName))
}

function rosterProvenance(association: Association, today: CivilDate, days: number): Provenance {
  const checked = lastChecked(association.asOf, association.checkedOn)
  return {
    source: 'association_roster',
    ref: association.id,
    asOf: association.asOf,
    ageDays: daysBetween(association.asOf as CivilDate, today),
    state: isDue(checked, today, days) ? 'stale' : 'fresh',
  }
}

export async function associationRepresentatives(
  ctx: KyResolverContext,
  associations: Association[],
): Promise<Recipient[]> {
  if (associations.length === 0) return []
  const days = await recheckDays(ctx.tx, ctx.signal)
  return associations.flatMap((association) => {
    const officer = association.officers.find((o) => isAssociationRepresentative(o.title))
    if (officer === undefined) {
      ctx.incomplete.push({
        code: 'condo_representative_missing',
        detail: `${association.associationName} has no president or chair on its officer roster.`,
        parcelId: association.parcelId,
        role: 'condo_association_officer',
      })
      return []
    }
    return [
      makeRecipient(officer.name, officer.mailingAddress, {
        roles: ['condo_association_officer'],
        parcelIds: [association.parcelId],
        provenance: [rosterProvenance(association, ctx.today, days)],
      }),
    ]
  })
}

function asksForNeighbours(input: ResolverInput): boolean {
  return input.conditionalRoles.some(
    (c) => c.role === 'municipal_reviewing_authority' && c.when === KY_ADJOINS_OTHER_JURISDICTION,
  )
}

async function adjoinsAnother(ctx: KyResolverContext): Promise<boolean> {
  const recorded = await answerFor(ctx.tx, ctx.input.applicationId, KY_ADJOINS_OTHER_JURISDICTION)
  if (recorded === null) return false
  const declared = determinationByKey(KY_ADJOINS_OTHER_JURISDICTION)
  return answerSatisfies(declared, recorded.answer) === true
}

function contactProvenance(key: string): Provenance {
  return { source: 'regional_contacts', ref: key, asOf: null, ageDays: null, state: 'entered' }
}

export async function neighbouringAuthorities(ctx: KyResolverContext): Promise<Recipient[]> {
  if (!asksForNeighbours(ctx.input) || !(await adjoinsAnother(ctx))) return []
  const abutting = await ctx.tx
    .select({ key: applicationMunicipalities.municipalityKey })
    .from(applicationMunicipalities)
    .where(
      and(
        eq(applicationMunicipalities.applicationId, ctx.input.applicationId),
        eq(applicationMunicipalities.relation, 'abutting'),
      ),
    )
    .orderBy(asc(applicationMunicipalities.municipalityKey))
  if (abutting.length === 0) {
    ctx.incomplete.push({
      code: 'neighboring_authority_missing',
      detail:
        'The property adjoins another planning unit, city or county, but no abutting jurisdiction is recorded. Record it under Neighboring municipalities so its planning commission, mayor or county judge/executive is mailed.',
      role: 'municipal_reviewing_authority',
    })
    return []
  }
  const contacts = await getRegionalContacts(ctx.tx, ctx.signal)
  return abutting.flatMap(({ key }) => {
    const authority = contacts.municipalities.find((m) => m.key === key)?.reviewingAuthority
    if (authority === undefined) {
      ctx.incomplete.push({
        code: 'regional_contacts_missing',
        detail: `The reviewing authority of ${key} has no mailing address on file.`,
        role: 'municipal_reviewing_authority',
      })
      return []
    }
    return [
      makeRecipient(authority.name, authority.mailingAddress, {
        roles: ['municipal_reviewing_authority'],
        parcelIds: [],
        provenance: [contactProvenance(key)],
        channelHint: 'first_class_mail',
      }),
    ]
  })
}
