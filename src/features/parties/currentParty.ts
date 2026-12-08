import { and, asc, eq, isNull } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { applications, citations, orderServiceRecipients, projectParties } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { liveMovesOf, transitionOf } from '@/features/lifecycle/readers/outcomeMoves'
import type { CaseTransitionRow } from '@/features/lifecycle/store/transitions'
import type { LifecycleTransition } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'

export const PARTY_ROLES = ['respondent', 'owner', 'applicant'] as const
export type PartyRole = (typeof PARTY_ROLES)[number]

export interface PartyOnRecord {
  name: string
  address: string | null
}

export interface PartyAsked {
  role: PartyRole
  on: CivilDate
}

export function substitutesFor(transition: LifecycleTransition | undefined, role: PartyRole) {
  return (transition?.effects ?? []).some((e) => e.type === 'substitute_party' && e.role === role)
}

function later(a: CaseTransitionRow, b: CaseTransitionRow): boolean {
  if (a.effectiveOn !== b.effectiveOn) return a.effectiveOn > b.effectiveOn
  return a.seq > b.seq
}

function filled(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null
}

async function substitutedParty(
  db: DbOrTx,
  ref: CaseRef,
  asked: PartyAsked,
): Promise<PartyOnRecord | null> {
  const live = await liveMovesOf(db, ref)
  if (live === null) return null
  const latest = live.rows
    .filter((r) => r.effectiveOn <= asked.on && substitutesFor(transitionOf(live, r), asked.role))
    .reduce<CaseTransitionRow | null>(
      (best, r) => (best === null || later(r, best) ? r : best),
      null,
    )
  const payload = (latest?.payload ?? {}) as Record<string, unknown>
  const name = filled(payload.new_party_name)
  return name === null ? null : { name, address: filled(payload.new_party_address) }
}

async function applicationParty(db: DbOrTx, id: string, role: 'owner' | 'applicant') {
  const [row] = await db
    .select({ name: projectParties.name })
    .from(projectParties)
    .innerJoin(applications, eq(applications.projectId, projectParties.projectId))
    .where(
      and(eq(applications.id, id), eq(projectParties.role, role), isNull(projectParties.removedAt)),
    )
    .orderBy(asc(projectParties.addedAt), asc(projectParties.id))
  return row === undefined ? null : { name: row.name, address: null }
}

async function storedParty(
  db: DbOrTx,
  ref: CaseRef,
  role: PartyRole,
): Promise<PartyOnRecord | null> {
  if (ref.kind === 'citation' && role === 'respondent') {
    const [row] = await db
      .select({ name: citations.violatorName, address: citations.violatorAddress })
      .from(citations)
      .where(eq(citations.id, ref.id))
    return row ?? null
  }
  if (ref.kind === 'enforcement_order' && role === 'owner') {
    const [row] = await db
      .select({ name: orderServiceRecipients.name, address: orderServiceRecipients.address })
      .from(orderServiceRecipients)
      .where(
        and(
          eq(orderServiceRecipients.orderId, ref.id),
          eq(orderServiceRecipients.role, 'record_owner'),
        ),
      )
      .orderBy(asc(orderServiceRecipients.id))
    return row ?? null
  }
  if (ref.kind === 'application' && role !== 'respondent') {
    return await applicationParty(db, ref.id, role)
  }
  return null
}

export async function substitutedPartyOf(
  db: DbOrTx,
  ref: CaseRef,
  asked: PartyAsked,
  signal: AbortSignal,
): Promise<PartyOnRecord | null> {
  signal.throwIfAborted()
  return await substitutedParty(db, ref, asked)
}

export async function currentPartyOf(
  db: DbOrTx,
  ref: CaseRef,
  asked: PartyAsked,
  signal: AbortSignal,
): Promise<PartyOnRecord | null> {
  signal.throwIfAborted()
  const stored = await storedParty(db, ref, asked.role)
  const substituted = await substitutedParty(db, ref, asked)
  if (substituted === null) return stored
  return { name: substituted.name, address: substituted.address ?? stored?.address ?? null }
}

export async function currentParty(
  db: DbOrTx,
  ref: CaseRef,
  asked: PartyAsked,
  signal: AbortSignal,
): Promise<string | null> {
  return (await currentPartyOf(db, ref, asked, signal))?.name ?? null
}

export async function citationRespondentOn(
  db: DbOrTx,
  citationId: string,
  on: CivilDate,
  signal: AbortSignal,
): Promise<{ respondentName?: string; respondentAddress?: string }> {
  const ref: CaseRef = { kind: 'citation', id: citationId }
  const party = await currentPartyOf(db, ref, { role: 'respondent', on }, signal)
  if (party === null) return {}
  return {
    respondentName: party.name,
    ...(party.address === null ? {} : { respondentAddress: party.address }),
  }
}
