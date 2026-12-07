import { and, asc, desc, eq, inArray, isNull, or } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { DbOrTx, Tx } from '@/db/client'
import { caseLinks } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadPack } from '@/features/packs/loadPack'
import { shapeOf } from '@/features/packs/schema/linkKindFields'
import type { CivilDate } from '@/types/civilDate'

export type CaseLinkRow = typeof caseLinks.$inferSelect

export function linkKindOf(key: string) {
  return (loadPack().linkKinds ?? []).find((k) => k.key === key) ?? null
}

export async function linkCases(
  tx: Tx,
  input: {
    linkKind: string
    from: CaseRef
    to: CaseRef
    targetTransitionId: string | null
    createdOn: CivilDate
  },
): Promise<{ linkId: string }> {
  const kind = linkKindOf(input.linkKind)
  if (kind === null || kind.from !== input.from.kind || kind.to !== input.to.kind) {
    throw new AppError(
      ErrorIds.PACK_INVALID,
      'The pack does not declare this link between these cases',
      {
        linkKind: input.linkKind,
      },
    )
  }
  const [made] = await tx
    .insert(caseLinks)
    .values({
      linkKind: input.linkKind,
      fromKind: input.from.kind,
      fromId: input.from.id,
      toKind: input.to.kind,
      toId: input.to.id,
      targetTransitionId: input.targetTransitionId,
      createdOn: input.createdOn,
    })
    .returning({ id: caseLinks.id })
  return { linkId: made?.id ?? '' }
}

export async function endLink(tx: Tx, linkId: string, endedOn: CivilDate): Promise<void> {
  await tx
    .update(caseLinks)
    .set({ endedOn })
    .where(and(eq(caseLinks.id, linkId), isNull(caseLinks.endedOn)))
}

export async function linksOf(db: DbOrTx, ref: CaseRef): Promise<CaseLinkRow[]> {
  return await db
    .select()
    .from(caseLinks)
    .where(
      or(
        and(eq(caseLinks.toKind, ref.kind), eq(caseLinks.toId, ref.id)),
        and(eq(caseLinks.fromKind, ref.kind), eq(caseLinks.fromId, ref.id)),
      ),
    )
    .orderBy(asc(caseLinks.createdAt), asc(caseLinks.id))
}

function parentLinkKinds(): string[] {
  return (loadPack().linkKinds ?? []).filter((k) => shapeOf(k) === 'child').map((k) => k.key)
}

export async function parentLinkOf(db: DbOrTx, child: CaseRef): Promise<CaseLinkRow | null> {
  const kinds = parentLinkKinds()
  if (kinds.length === 0) return null
  const [row] = await db
    .select()
    .from(caseLinks)
    .where(
      and(
        eq(caseLinks.fromKind, child.kind),
        eq(caseLinks.fromId, child.id),
        inArray(caseLinks.linkKind, kinds),
        isNull(caseLinks.endedOn),
      ),
    )
    .orderBy(desc(caseLinks.createdAt), desc(caseLinks.id))
  return row ?? null
}

export async function openLinkBetween(
  db: DbOrTx,
  linkId: string,
  child: CaseRef,
  parent: CaseRef,
): Promise<CaseLinkRow | null> {
  const ends = (from: CaseRef, to: CaseRef) =>
    and(
      eq(caseLinks.fromKind, from.kind),
      eq(caseLinks.fromId, from.id),
      eq(caseLinks.toKind, to.kind),
      eq(caseLinks.toId, to.id),
    )
  const [row] = await db
    .select()
    .from(caseLinks)
    .where(
      and(
        eq(caseLinks.id, linkId),
        isNull(caseLinks.endedOn),
        or(ends(child, parent), ends(parent, child)),
      ),
    )
  return row ?? null
}
