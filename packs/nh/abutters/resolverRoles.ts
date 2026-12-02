import { eq } from 'drizzle-orm'
import { regionalImpactParties } from '@/db/schema'
import { applicantParcelIds } from '@/features/abutters/applicantParcels'
import { applicantRecipient } from '@/features/abutters/applicantRecipient'
import { makeRecipient } from '@/features/abutters/recipientBasis'
import type { Provenance } from '@/features/abutters/resolution'
import { getRegionalContacts } from '@/features/boards/regionalContacts'
import { answerFor } from '@/features/determinations/answers'
import { professionalsFor } from '@/features/rosters/professionals'
import { isDue } from '@/features/rosters/recheck'
import { activeRestrictions } from '@/features/rosters/restrictions'
import { rosterStatus } from '@/features/rosters/reviews'
import type { CivilDate } from '@/types/civilDate'
import { type Context, rosterProvenance } from './resolverContext'

function wants(ctx: Context, role: Parameters<Context['input']['roles']['includes']>[0]): boolean {
  return ctx.input.roles.includes(role)
}

export async function resolveApplicant(ctx: Context, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted()
  if (!wants(ctx, 'applicant')) return
  ctx.recipients.unshift(await applicantRecipient(ctx.tx, ctx.input.applicationId, ctx.incomplete))
}

function holdingState(
  ctx: Context,
  landRecordsCheckedOn: CivilDate | null,
  holderCheckedOn: string | null,
): Provenance['state'] {
  if (landRecordsCheckedOn === null) return 'entered'
  const due =
    isDue(landRecordsCheckedOn, ctx.today, ctx.recheckDays) ||
    isDue(holderCheckedOn as CivilDate | null, ctx.today, ctx.recheckDays)
  return due ? 'stale' : 'fresh'
}

export async function resolveRestrictions(ctx: Context, signal: AbortSignal): Promise<void> {
  if (!wants(ctx, 'restriction_holder')) return
  const parcelIds = await applicantParcelIds(ctx.tx, ctx.input.applicationId, signal)
  const holdings = await activeRestrictions(ctx.tx, parcelIds, ctx.today, signal)
  const review = await rosterStatus(ctx.tx, 'restrictions', ctx.today, signal)
  if (review.state === 'never_reviewed') {
    ctx.incomplete.push({
      code: 'roster_never_reviewed',
      detail: 'The easement and restriction holders have never been reviewed for this town.',
    })
  }
  for (const holding of holdings) {
    ctx.recipients.push(
      makeRecipient(holding.holderName, holding.holderMailingAddress, {
        roles: ['restriction_holder'],
        parcelIds: [holding.parcelId],
        provenance: [
          rosterProvenance(
            'restriction_roster',
            holding.id,
            review.reviewedOn,
            ctx.today,
            holdingState(ctx, review.reviewedOn, holding.checkedOn),
          ),
        ],
      }),
    )
  }
}

export async function resolveProfessionals(ctx: Context, signal: AbortSignal): Promise<void> {
  if (!wants(ctx, 'sealed_professional')) return
  for (const pro of await professionalsFor(ctx.tx, ctx.input.applicationId, signal)) {
    if (!pro.sealOnPlat) continue
    ctx.recipients.push(
      makeRecipient(pro.name, pro.businessAddress, {
        roles: ['sealed_professional'],
        parcelIds: [],
        provenance: [
          rosterProvenance('application_professionals', pro.id, null, ctx.today, 'entered'),
        ],
      }),
    )
  }
}

type Contacts = Awaited<ReturnType<typeof getRegionalContacts>>

const REGIONAL_IMPACT = 'nh.regional_impact'

function contactProvenance(ctx: Context, ref: string) {
  return rosterProvenance('regional_contacts', ref, null, ctx.today, 'entered')
}

function asksFor(ctx: Context, role: string, determinationKey: string): boolean {
  return ctx.input.conditionalRoles.some((c) => c.role === role && c.when === determinationKey)
}

function pushCommission(ctx: Context, contacts: Contacts): void {
  if (contacts.commission === null) {
    ctx.incomplete.push({
      code: 'regional_contacts_missing',
      detail: 'The regional planning commission has no mailing address on file.',
    })
    return
  }
  ctx.recipients.push(
    makeRecipient(contacts.commission.name, contacts.commission.mailingAddress, {
      roles: ['regional_planning_commission'],
      parcelIds: [],
      provenance: [contactProvenance(ctx, 'commission')],
      channelHint: 'certified_mail',
    }),
  )
}

async function pushMunicipalities(ctx: Context, contacts: Contacts): Promise<void> {
  const parties = await ctx.tx
    .select()
    .from(regionalImpactParties)
    .where(eq(regionalImpactParties.applicationId, ctx.input.applicationId))
  for (const party of parties) {
    const contact = contacts.municipalities.find((m) => m.key === party.municipalityKey)
    if (contact === undefined) {
      ctx.incomplete.push({
        code: 'regional_contacts_missing',
        detail: `The affected municipality ${party.municipalityKey} has no mailing address on file.`,
      })
      continue
    }
    ctx.recipients.push(
      makeRecipient(contact.name, contact.mailingAddress, {
        roles: ['affected_municipality'],
        parcelIds: [],
        provenance: [contactProvenance(ctx, contact.key)],
        channelHint: 'certified_mail',
      }),
    )
  }
}

async function resolveRegional(
  ctx: Context,
  contacts: Contacts,
  wanted: { commission: boolean; municipalities: boolean },
): Promise<void> {
  const determination = await answerFor(ctx.tx, ctx.input.applicationId, REGIONAL_IMPACT)
  if (determination === null) {
    ctx.incomplete.push({
      code: 'determination_missing',
      detail: 'The regional impact determination has not been recorded.',
    })
    return
  }
  if (determination.answer !== 'yes') return
  if (wanted.commission) pushCommission(ctx, contacts)
  if (wanted.municipalities) await pushMunicipalities(ctx, contacts)
}

async function resolveDes(ctx: Context, contacts: Contacts): Promise<void> {
  const des = await answerFor(ctx.tx, ctx.input.applicationId, 'nh.des_proximity')
  if (des === null) {
    ctx.incomplete.push({
      code: 'determination_missing',
      detail: 'The NH DES 500-foot determination has not been recorded.',
    })
    return
  }
  if (des.answer !== 'within_500ft') return
  const contact = contacts.agencies['nh_des']
  if (contact == null) {
    ctx.incomplete.push({
      code: 'des_contact_missing',
      detail: 'The NH Department of Environmental Services has no mailing address on file.',
    })
    return
  }
  ctx.recipients.push(
    makeRecipient(contact.name, contact.mailingAddress, {
      roles: ['nh_des'],
      parcelIds: [],
      provenance: [contactProvenance(ctx, 'nh_des')],
      channelHint: 'first_class_mail',
    }),
  )
}

export async function resolveConditional(ctx: Context, signal: AbortSignal): Promise<void> {
  const contacts = await getRegionalContacts(ctx.tx, signal)
  const wanted = {
    commission: asksFor(ctx, 'regional_planning_commission', REGIONAL_IMPACT),
    municipalities: asksFor(ctx, 'affected_municipality', REGIONAL_IMPACT),
  }
  if (wanted.commission || wanted.municipalities) await resolveRegional(ctx, contacts, wanted)
  if (asksFor(ctx, 'nh_des', 'nh.des_proximity')) await resolveDes(ctx, contacts)
}
