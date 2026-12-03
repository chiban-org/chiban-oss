import type { Tx } from '@/db/client'
import { mergeRecipients } from '@/features/abutters/dedupe'
import { resolveApplicant, resolveOwners } from '@/features/abutters/parcelOwners'
import { loadRecipientBasis } from '@/features/abutters/recipientBasis'
import {
  type Recipient,
  type RecipientResolver,
  type ResolverInput,
  type ResolverOutput,
  registerRecipientResolver,
} from '@/features/abutters/resolution'
import { resolveTownParties } from '@/features/abutters/townParties'
import type { IncompleteReason } from '@/features/abutters/types'
import { administrativeOfficial } from './administrativeOfficial'
import {
  associationRepresentatives,
  type KyResolverContext,
  liveAssociations,
  neighbouringAuthorities,
} from './resolverRoles'

export const KY_RESOLVER_KEY = 'ky.recipients.v1'
export const KY_RESOLVER_VERSION = 1

async function parcelRecipients(ctx: KyResolverContext): Promise<Recipient[]> {
  const { input } = ctx
  const condos = input.roles.includes('condo_association_officer')
    ? await liveAssociations(
        ctx,
        input.candidates.map((c) => c.parcelId),
      )
    : []
  const condoParcels = new Set(condos.map((a) => a.parcelId))
  const owned = {
    ...input,
    candidates: input.candidates.filter((c) => !condoParcels.has(c.parcelId)),
  }
  return [
    ...(input.roles.includes('abutter_owner')
      ? await resolveOwners(ctx.tx, owned, ctx.incomplete, ctx.signal)
      : []),
    ...(await associationRepresentatives(ctx, condos)),
  ]
}

async function resolve(tx: Tx, input: ResolverInput, signal: AbortSignal): Promise<ResolverOutput> {
  signal.throwIfAborted()
  const incomplete: IncompleteReason[] = []
  const { today } = await loadRecipientBasis(tx, input.now, signal)
  const ctx: KyResolverContext = { tx, input, signal, today, incomplete }
  const recipients: Recipient[] = [
    ...(input.roles.includes('applicant')
      ? await resolveApplicant(tx, input, incomplete, signal)
      : []),
    ...(await parcelRecipients(ctx)),
    ...(await neighbouringAuthorities(ctx)),
    ...(await administrativeOfficial(ctx)),
    ...(await resolveTownParties({ tx, input, signal, incomplete }, input.roles)),
  ]
  return { recipients: mergeRecipients(recipients), incomplete }
}

export const kyRecipientResolver: RecipientResolver = {
  key: KY_RESOLVER_KEY,
  version: KY_RESOLVER_VERSION,
  resolve,
}

registerRecipientResolver(kyRecipientResolver)
