import { KY_ADMINISTRATIVE_OFFICIAL_ROLE } from '@packs/ky/agencyRecipients'
import { makeRecipient } from '@/features/abutters/recipientBasis'
import { capitalised } from '@/features/abutters/recipientRoleLabels'
import type { Provenance, Recipient } from '@/features/abutters/resolution'
import { getRegionalContacts } from '@/features/boards/regionalContacts'
import { activePack } from '@/features/packs/registry'
import { loadTownProfile } from '@/features/pdf/documentFrame'
import type { KyResolverContext } from './resolverRoles'

const MISSING_ADDRESS_DETAIL = 'Add the town office mailing address under Settings, Town profile.'

function provenance(ref: string): Provenance {
  return { source: 'staff_entry', ref, asOf: null, ageDays: null, state: 'entered' }
}

function official(name: string, address: string, ref: string): Recipient {
  return makeRecipient(name, address, {
    roles: [KY_ADMINISTRATIVE_OFFICIAL_ROLE],
    parcelIds: [],
    provenance: [provenance(ref)],
    channelHint: 'first_class_mail',
  })
}

async function townOfficeAddress(ctx: KyResolverContext): Promise<string | null> {
  const profile = await loadTownProfile(ctx.tx, ctx.signal)
  const lines = (profile?.addressLines ?? []).map((line) => line.trim()).filter((l) => l !== '')
  return lines.length === 0 ? null : lines.join(', ')
}

export async function administrativeOfficial(ctx: KyResolverContext): Promise<Recipient[]> {
  if (!ctx.input.roles.includes(KY_ADMINISTRATIVE_OFFICIAL_ROLE)) return []
  const contacts = await getRegionalContacts(ctx.tx, ctx.signal)
  const entered = contacts.agencies[KY_ADMINISTRATIVE_OFFICIAL_ROLE]
  if (entered != null && entered.mailingAddress.trim() !== '') {
    return [official(entered.name, entered.mailingAddress, 'regional_contacts')]
  }
  const address = await townOfficeAddress(ctx)
  if (address === null) {
    ctx.incomplete.push({
      code: 'regional_contacts_missing',
      detail: MISSING_ADDRESS_DETAIL,
      role: KY_ADMINISTRATIVE_OFFICIAL_ROLE,
    })
    return []
  }
  const [title] = activePack().labels.administrativeOfficials
  return [official(capitalised(title), address, 'town_profile')]
}
