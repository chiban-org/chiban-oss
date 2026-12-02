import { nhRecipientResolver } from '@packs/nh/abutters/resolver'
import type { Tx } from '@/db/client'
import { agencyFor } from '@/features/abutters/agencies'
import { mergeRecipients } from '@/features/abutters/dedupe'
import { makeRecipient } from '@/features/abutters/recipientBasis'
import {
  type Recipient,
  type RecipientResolver,
  type ResolverInput,
  type ResolverOutput,
  registerRecipientResolver,
} from '@/features/abutters/resolution'
import type { IncompleteReason } from '@/features/abutters/types'
import { getRegionalContacts } from '@/features/boards/regionalContacts'
import { answerFor } from '@/features/determinations/answers'
import { answerSatisfies, determinationByKey } from '@/features/determinations/declared'

export const XX_RESOLVER_KEY = 'xx.recipients.v1'

async function agencyRecipients(
  tx: Tx,
  input: ResolverInput,
  signal: AbortSignal,
): Promise<ResolverOutput> {
  const recipients: Recipient[] = []
  const incomplete: IncompleteReason[] = []
  const contacts = new Map(Object.entries((await getRegionalContacts(tx, signal)).agencies))
  for (const { role, when } of input.conditionalRoles) {
    const agency = agencyFor(role)
    if (agency === null) continue
    const declared = determinationByKey(when)
    const recorded = await answerFor(tx, input.applicationId, when)
    if (recorded === null) {
      incomplete.push({ code: 'determination_missing', detail: declared.missingText, role })
      continue
    }
    if (answerSatisfies(declared, recorded.answer) !== true) continue
    const contact = contacts.get(role)
    if (contact == null) {
      incomplete.push({
        code: 'des_contact_missing',
        detail: `The ${agency.label} has no mailing address on file.`,
        role,
      })
      continue
    }
    recipients.push(
      makeRecipient(contact.name, contact.mailingAddress, {
        roles: [role],
        parcelIds: [],
        provenance: [
          { source: 'regional_contacts', ref: role, asOf: null, ageDays: null, state: 'entered' },
        ],
        channelHint: 'first_class_mail',
      }),
    )
  }
  return { recipients, incomplete }
}

async function resolve(tx: Tx, input: ResolverInput, signal: AbortSignal): Promise<ResolverOutput> {
  const base = await nhRecipientResolver.resolve(tx, input, signal)
  const agencies = await agencyRecipients(tx, input, signal)
  return {
    recipients: mergeRecipients([...base.recipients, ...agencies.recipients]),
    incomplete: [...base.incomplete, ...agencies.incomplete],
  }
}

registerRecipientResolver({ key: XX_RESOLVER_KEY, version: 1, resolve } satisfies RecipientResolver)
