import { and, eq, isNull } from 'drizzle-orm'
import type { Db, DbOrTx, Tx } from '@/db/client'
import { applications, caseLinks, projects, relianceLinks } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import { varianceValidity } from '@/features/decisions/recording'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { packRoles } from '@/features/packs/roles'
import { townToday } from '@/features/town/today'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'
import {
  endPrerequisite,
  hasOpenDependent,
  linkPrerequisite,
  lockCasesInIdOrder,
  type PrerequisiteLink,
  removePrerequisite,
} from './prerequisite'

export interface RelianceInput {
  varianceApplicationId: string
  planningApplicationId: string
}

const application = (id: string): CaseRef => ({ kind: 'application', id })

function relianceKind(): string | null {
  return packRoles().links.reliance
}

function pairOf(linkKind: string, input: RelianceInput): PrerequisiteLink {
  return {
    linkKind,
    dependent: application(input.planningApplicationId),
    prerequisite: application(input.varianceApplicationId),
  }
}

function legacyPair(input: RelianceInput) {
  return and(
    eq(relianceLinks.varianceApplicationId, input.varianceApplicationId),
    eq(relianceLinks.planningApplicationId, input.planningApplicationId),
  )
}

export async function reliedVariances(
  db: DbOrTx,
  planningApplicationId: string,
): Promise<{ id: string; number: string }[]> {
  const kind = relianceKind()
  if (kind === null) {
    return await db
      .select({ id: applications.id, number: applications.number })
      .from(relianceLinks)
      .innerJoin(applications, eq(applications.id, relianceLinks.varianceApplicationId))
      .where(eq(relianceLinks.planningApplicationId, planningApplicationId))
      .orderBy(applications.number)
  }
  return await db
    .select({ id: applications.id, number: applications.number })
    .from(caseLinks)
    .innerJoin(applications, eq(applications.id, caseLinks.toId))
    .where(
      and(
        eq(caseLinks.linkKind, kind),
        eq(caseLinks.fromKind, 'application'),
        eq(caseLinks.fromId, planningApplicationId),
        eq(caseLinks.toKind, 'application'),
      ),
    )
    .orderBy(applications.number)
}

export async function hasOpenReliance(db: DbOrTx, varianceApplicationId: string): Promise<boolean> {
  const kind = relianceKind()
  if (kind !== null) return await hasOpenDependent(db, application(varianceApplicationId), kind)
  const [open] = await db
    .select({ id: relianceLinks.planningApplicationId })
    .from(relianceLinks)
    .where(
      and(
        eq(relianceLinks.varianceApplicationId, varianceApplicationId),
        isNull(relianceLinks.resolvedOn),
      ),
    )
    .limit(1)
  return open !== undefined
}

export async function linkRelianceTx(
  tx: Tx,
  actor: Actor,
  input: RelianceInput,
  signal: AbortSignal,
): Promise<void> {
  const kind = relianceKind()
  const pair = pairOf(kind ?? '', input)
  await lockCasesInIdOrder(tx, [pair.dependent, pair.prerequisite])
  if (kind === null) {
    await tx.insert(relianceLinks).values(input).onConflictDoNothing()
  } else {
    await linkPrerequisite(tx, { ...pair, on: await townToday(tx, new Date(), signal) }, signal)
  }
  await writeAudit(
    tx,
    {
      actor: { kind: 'user', userId: actor.userId },
      action: 'board.reliance.link',
      entityType: 'application',
      entityId: input.varianceApplicationId,
      after: { planningApplicationId: input.planningApplicationId },
    },
    signal,
  )
}

export async function resolveRelianceLink(
  tx: Tx,
  input: RelianceInput,
  resolvedOn: CivilDate,
): Promise<boolean> {
  const kind = relianceKind()
  if (kind !== null) return await endPrerequisite(tx, pairOf(kind, input), resolvedOn)
  const updated = await tx
    .update(relianceLinks)
    .set({ resolvedOn })
    .where(legacyPair(input))
    .returning({ id: relianceLinks.varianceApplicationId })
  return updated.length > 0
}

async function removeReliance(
  tx: Tx,
  input: RelianceInput,
): Promise<{ resolvedOn: string | null } | null> {
  const kind = relianceKind()
  if (kind !== null) {
    const removed = await removePrerequisite(tx, pairOf(kind, input))
    return removed === null ? null : { resolvedOn: removed.endedOn }
  }
  const [row] = await tx
    .delete(relianceLinks)
    .where(legacyPair(input))
    .returning({ resolvedOn: relianceLinks.resolvedOn })
  return row ?? null
}

async function parcelOf(db: Db, applicationId: string): Promise<string | null> {
  const [row] = await db
    .select({ parcelId: projects.parcelId })
    .from(applications)
    .innerJoin(projects, eq(projects.id, applications.projectId))
    .where(eq(applications.id, applicationId))
  return row?.parcelId ?? null
}

export async function linkVarianceReliance(
  db: Db,
  actor: Actor,
  input: RelianceInput,
  signal: AbortSignal,
): Promise<Result<void, 'forbidden' | 'not_found'>> {
  signal.throwIfAborted()
  if (!(await hasCapability(db, actor.userId, 'board.record', signal))) return err('forbidden')
  if (packRoles().gates.varianceRecorded === null) return err('not_found')
  if (input.varianceApplicationId === input.planningApplicationId) return err('not_found')
  const parcel = await parcelOf(db, input.planningApplicationId)
  if (parcel === null || parcel !== (await parcelOf(db, input.varianceApplicationId))) {
    return err('not_found')
  }
  if ((await varianceValidity(db, input.varianceApplicationId, signal)) === 'not_required') {
    return err('not_found')
  }
  return await transactionResult<void, 'forbidden' | 'not_found'>(db, async (tx) => {
    await linkRelianceTx(tx, actor, input, signal)
    return ok(undefined)
  })
}

export async function unlinkVarianceReliance(
  db: Db,
  actor: Actor,
  input: RelianceInput,
  signal: AbortSignal,
): Promise<Result<void, 'forbidden' | 'not_found'>> {
  signal.throwIfAborted()
  if (!(await hasCapability(db, actor.userId, 'board.record', signal))) return err('forbidden')
  if (packRoles().gates.varianceRecorded === null) return err('not_found')
  return await transactionResult<void, 'forbidden' | 'not_found'>(db, async (tx) => {
    const row = await removeReliance(tx, input)
    if (row === null) return err('not_found')
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'board.reliance.unlink',
        entityType: 'application',
        entityId: input.planningApplicationId,
        before: { varianceApplicationId: input.varianceApplicationId, resolvedOn: row.resolvedOn },
      },
      signal,
    )
    return ok(undefined)
  })
}
