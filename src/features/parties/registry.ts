import { eq } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { registeredParties } from '@/db/schema'
import { toAuditActor } from '@/features/audit/actorRef'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { refreshDisclosure } from '@/features/disclosure/refresh'
import type { PartyStatus } from '@/features/lifecycle/vocabulary/otherCases/partyFact'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { loadPack } from '@/features/packs/loadPack'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'
import { casesOfParty } from './subjectParties'

export type { PartyStatus }

export interface NewParty {
  partyKind: string
  name: string
  credential?: string
  credentialExpiresOn?: CivilDate
  registeredOn: CivilDate
}

const ENTITY = 'registered_party'

export async function registerParty(
  tx: Tx,
  input: NewParty,
  actor: Actor,
  signal: AbortSignal,
): Promise<Result<{ partyId: string }, 'unknown_party_kind'>> {
  signal.throwIfAborted()
  const kinds = loadPack().partyKinds ?? []
  if (!kinds.some((k) => k.key === input.partyKind)) return err('unknown_party_kind')
  const [row] = await tx
    .insert(registeredParties)
    .values({
      partyKind: input.partyKind,
      name: input.name,
      credential: input.credential ?? null,
      credentialExpiresOn: input.credentialExpiresOn ?? null,
      registeredOn: input.registeredOn,
      recordedBy: actor.userId,
    })
    .returning({ id: registeredParties.id })
  const partyId = row?.id ?? ''
  await writeAudit(
    tx,
    {
      actor: toAuditActor(actor),
      action: 'party.registered',
      entityType: ENTITY,
      entityId: partyId,
      after: { partyKind: input.partyKind, name: input.name },
    },
    signal,
  )
  return ok({ partyId })
}

export async function setPartyStatus(
  tx: Tx,
  input: { partyId: string; status: PartyStatus },
  actor: Actor,
  signal: AbortSignal,
): Promise<Result<void, 'not_found'>> {
  signal.throwIfAborted()
  await lockClosuresShared(tx)
  const [before] = await tx
    .select({ status: registeredParties.status })
    .from(registeredParties)
    .where(eq(registeredParties.id, input.partyId))
    .for('update')
  if (before === undefined) return err('not_found')
  await tx
    .update(registeredParties)
    .set({ status: input.status })
    .where(eq(registeredParties.id, input.partyId))
  await writeAudit(
    tx,
    {
      actor: toAuditActor(actor),
      action: 'party.status_set',
      entityType: ENTITY,
      entityId: input.partyId,
      before: { status: before.status },
      after: { status: input.status },
    },
    signal,
  )
  const now = new Date()
  for (const ref of await casesOfParty(tx, input.partyId)) {
    await refreshDisclosure(tx, ref, now, signal)
  }
  return ok(undefined)
}
