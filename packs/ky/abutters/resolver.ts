import type { Tx } from '@/db/client'
import { mergeRecipients } from '@/features/abutters/dedupe'
import type { ResolverContext } from '@/features/abutters/municipalOffices'
import { resolveApplicant, resolveOwners } from '@/features/abutters/parcelOwners'
import {
  type Recipient,
  type RecipientResolver,
  type ResolverInput,
  type ResolverOutput,
  registerRecipientResolver,
} from '@/features/abutters/resolution'
import { resolveTownParties } from '@/features/abutters/townParties'
import type { IncompleteReason } from '@/features/abutters/types'

export const KY_RESOLVER_KEY = 'ky.recipients.v1'
export const KY_RESOLVER_VERSION = 1

async function resolve(tx: Tx, input: ResolverInput, signal: AbortSignal): Promise<ResolverOutput> {
  signal.throwIfAborted()
  const incomplete: IncompleteReason[] = []
  const ctx: ResolverContext = { tx, input, signal, incomplete }
  const recipients: Recipient[] = [
    ...(input.roles.includes('applicant')
      ? await resolveApplicant(tx, input, incomplete, signal)
      : []),
    ...(input.roles.includes('abutter_owner')
      ? await resolveOwners(tx, input, incomplete, signal)
      : []),
    ...(await resolveTownParties(ctx, input.roles)),
  ]
  return { recipients: mergeRecipients(recipients), incomplete }
}

export const kyRecipientResolver: RecipientResolver = {
  key: KY_RESOLVER_KEY,
  version: KY_RESOLVER_VERSION,
  resolve,
}

registerRecipientResolver(kyRecipientResolver)
