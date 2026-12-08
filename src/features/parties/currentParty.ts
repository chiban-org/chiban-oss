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

export function substitutesFor(transition: LifecycleTransition | undefined, role: PartyRole) {
  return (transition?.effects ?? []).some((e) => e.type === 'substitute_party' && e.role === role)
}

function later(a: CaseTransitionRow, b: CaseTransitionRow): boolean {
  if (a.effectiveOn !== b.effectiveOn) return a.effectiveOn > b.effectiveOn
  return a.seq > b.seq
}

async function substitutedName(
  db: DbOrTx,
  ref: CaseRef,
  role: PartyRole,
  on: CivilDate,
): Promise<string | null> {
  const live = await liveMovesOf(db, ref)
  if (live === null) return null
  const latest = live.rows
    .filter((r) => r.effectiveOn <= on && substitutesFor(transitionOf(live, r), role))
    .reduce<CaseTransitionRow | null>(
      (best, r) => (best === null || later(r, best) ? r : best),
      null,
    )
  const name = (latest?.payload as Record<string, unknown> | undefined)?.new_party_name
  return typeof name === 'string' && name.trim() !== '' ? name.trim() : null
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
  return row?.name ?? null
}

async function storedParty(db: DbOrTx, ref: CaseRef, role: PartyRole): Promise<string | null> {
  if (ref.kind === 'citation' && role === 'respondent') {
    const [row] = await db
      .select({ name: citations.violatorName })
      .from(citations)
      .where(eq(citations.id, ref.id))
    return row?.name ?? null
  }
  if (ref.kind === 'enforcement_order' && role === 'owner') {
    const [row] = await db
      .select({ name: orderServiceRecipients.name })
      .from(orderServiceRecipients)
      .where(
        and(
          eq(orderServiceRecipients.orderId, ref.id),
          eq(orderServiceRecipients.role, 'record_owner'),
        ),
      )
      .orderBy(asc(orderServiceRecipients.id))
    return row?.name ?? null
  }
  if (ref.kind === 'application' && role !== 'respondent') {
    return await applicationParty(db, ref.id, role)
  }
  return null
}

export interface PartyAsked {
  role: PartyRole
  on: CivilDate
}

export async function currentParty(
  db: DbOrTx,
  ref: CaseRef,
  asked: PartyAsked,
  signal: AbortSignal,
): Promise<string | null> {
  signal.throwIfAborted()
  return (
    (await substitutedName(db, ref, asked.role, asked.on)) ??
    (await storedParty(db, ref, asked.role))
  )
}
