import { and, eq, isNull } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { DbOrTx, Tx } from '@/db/client'
import { caseLinks } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { lockCaseRow } from '@/features/lifecycle/store/caseRow'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { shapeOf } from '@/features/packs/schema/linkKindFields'
import type { CivilDate } from '@/types/civilDate'
import { linkCases, linkKindOf } from './caseLinks'

export interface PrerequisiteLink {
  linkKind: string
  dependent: CaseRef
  prerequisite: CaseRef
}

function between(input: PrerequisiteLink) {
  return and(
    eq(caseLinks.linkKind, input.linkKind),
    eq(caseLinks.fromKind, input.dependent.kind),
    eq(caseLinks.fromId, input.dependent.id),
    eq(caseLinks.toKind, input.prerequisite.kind),
    eq(caseLinks.toId, input.prerequisite.id),
  )
}

function requirePrerequisiteKind(key: string): void {
  const kind = linkKindOf(key)
  if (kind === null || shapeOf(kind) !== 'prerequisite') {
    throw new AppError(
      ErrorIds.PACK_INVALID,
      'The pack declares no prerequisite link of this kind',
      {
        linkKind: key,
      },
    )
  }
}

export async function lockCasesInIdOrder(tx: Tx, refs: readonly CaseRef[]): Promise<void> {
  await lockClosuresShared(tx)
  const ordered = [...refs].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  for (const ref of ordered) {
    if ((await lockCaseRow(tx, ref)) === null) {
      throw new AppError(ErrorIds.DB_INVARIANT, 'A linked case does not exist', { case: ref })
    }
  }
}

export async function linkPrerequisite(
  tx: Tx,
  input: PrerequisiteLink & { on: CivilDate },
  signal: AbortSignal,
): Promise<{ linkId: string }> {
  signal.throwIfAborted()
  requirePrerequisiteKind(input.linkKind)
  await lockCasesInIdOrder(tx, [input.dependent, input.prerequisite])
  const [existing] = await tx.select({ id: caseLinks.id }).from(caseLinks).where(between(input))
  if (existing !== undefined) return { linkId: existing.id }
  return await linkCases(tx, {
    linkKind: input.linkKind,
    from: input.dependent,
    to: input.prerequisite,
    targetTransitionId: null,
    createdOn: input.on,
  })
}

export async function endPrerequisite(
  tx: Tx,
  input: PrerequisiteLink,
  endedOn: CivilDate,
): Promise<boolean> {
  const ended = await tx
    .update(caseLinks)
    .set({ endedOn })
    .where(between(input))
    .returning({ id: caseLinks.id })
  return ended.length > 0
}

export async function removePrerequisite(
  tx: Tx,
  input: PrerequisiteLink,
): Promise<{ endedOn: CivilDate | null } | null> {
  const [removed] = await tx
    .delete(caseLinks)
    .where(between(input))
    .returning({ endedOn: caseLinks.endedOn })
  return removed === undefined ? null : { endedOn: removed.endedOn as CivilDate | null }
}

export async function hasOpenDependent(
  db: DbOrTx,
  prerequisite: CaseRef,
  linkKind: string,
): Promise<boolean> {
  const [open] = await db
    .select({ id: caseLinks.id })
    .from(caseLinks)
    .where(
      and(
        eq(caseLinks.linkKind, linkKind),
        eq(caseLinks.toKind, prerequisite.kind),
        eq(caseLinks.toId, prerequisite.id),
        isNull(caseLinks.endedOn),
      ),
    )
    .limit(1)
  return open !== undefined
}
