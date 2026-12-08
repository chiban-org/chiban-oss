import { and, eq, gte, isNull, lte, notInArray, or, sql } from 'drizzle-orm'
import type { Db, DbOrTx } from '@/db/client'
import { requesterLimits, rtkRequests } from '@/db/schema'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { requireCapability } from '@/features/authz/capabilities'
import { TERMINAL_CATEGORIES } from '@/features/packs/schema/stateCategories'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export const REQUESTER_LIMIT_COPY =
  'A court order limits how many records requests this requester may have open, and that many are open now. Log this request once one of them is closed or the order has ended.'

export interface RequesterLimitInput {
  requesterContact: string
  maxOpen: number
  orderedOn: CivilDate
  expiresOn: CivilDate | null
  court: string
  docket: string
  documentId?: string
}

export function requesterKey(contact: string | null | undefined): string | null {
  const key = (contact ?? '').trim().toLocaleLowerCase('en-US')
  return key === '' ? null : key
}

export async function recordRequesterLimit(
  db: Db,
  actor: Actor,
  input: RequesterLimitInput,
  signal: AbortSignal,
): Promise<Result<{ limitId: string }, 'forbidden' | 'invalid'>> {
  signal.throwIfAborted()
  const allowed = await requireCapability(db, actor.userId, 'rtk.manage', signal)
  if (!allowed.ok) return err('forbidden')
  const key = requesterKey(input.requesterContact)
  const court = input.court.trim()
  const docket = input.docket.trim()
  const backwards = input.expiresOn !== null && input.expiresOn < input.orderedOn
  if (key === null || input.maxOpen < 1 || court === '' || docket === '' || backwards) {
    return err('invalid')
  }
  return await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(requesterLimits)
      .values({
        requesterKey: key,
        maxOpen: input.maxOpen,
        orderedOn: input.orderedOn,
        expiresOn: input.expiresOn,
        court,
        docket,
        documentId: input.documentId ?? null,
        recordedBy: actor.userId,
      })
      .returning({ id: requesterLimits.id })
    const limitId = row?.id ?? ''
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'rtk.requester_limit_recorded',
        entityType: 'requester_limit',
        entityId: limitId,
        after: { maxOpen: input.maxOpen, orderedOn: input.orderedOn, docket },
      },
      signal,
    )
    return ok({ limitId })
  })
}

async function tightestLimit(db: DbOrTx, key: string, on: CivilDate): Promise<number | null> {
  const rows = await db
    .select({ maxOpen: requesterLimits.maxOpen })
    .from(requesterLimits)
    .where(
      and(
        eq(requesterLimits.requesterKey, key),
        lte(requesterLimits.orderedOn, on),
        or(isNull(requesterLimits.expiresOn), gte(requesterLimits.expiresOn, on)),
      ),
    )
  return rows.length === 0 ? null : Math.min(...rows.map((r) => r.maxOpen))
}

async function openRequestsOf(db: DbOrTx, key: string): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(rtkRequests)
    .where(
      and(
        sql`lower(trim(${rtkRequests.requesterContact})) = ${key}`,
        notInArray(rtkRequests.stateCategory, [...TERMINAL_CATEGORIES]),
      ),
    )
  return row?.count ?? 0
}

export async function requesterLimitReached(
  db: DbOrTx,
  contact: string | null | undefined,
  on: CivilDate,
): Promise<boolean> {
  const key = requesterKey(contact)
  if (key === null) return false
  const limit = await tightestLimit(db, key, on)
  return limit !== null && (await openRequestsOf(db, key)) >= limit
}
