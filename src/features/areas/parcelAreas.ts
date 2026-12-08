import { and, desc, eq, gte, isNull, lte, or } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db, DbOrTx, Tx } from '@/db/client'
import { parcelAreas, parcels } from '@/db/schema'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { requireCapability } from '@/features/authz/capabilities'
import { loadPack } from '@/features/packs/loadPack'
import type { AreaKind } from '@/features/packs/schema/areas'
import { addDays, type CivilDate, compareCivil } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export function declaredAreas(): readonly AreaKind[] {
  return loadPack().areaKinds ?? []
}

export function areaKindOf(key: string): AreaKind | undefined {
  return declaredAreas().find((a) => a.key === key)
}

export async function parcelAreaOn(db: DbOrTx, parcelId: string, on: CivilDate): Promise<string> {
  const [row] = await db
    .select({ areaKind: parcelAreas.areaKind })
    .from(parcelAreas)
    .where(
      and(
        eq(parcelAreas.parcelId, parcelId),
        lte(parcelAreas.validFrom, on),
        or(isNull(parcelAreas.validTo), gte(parcelAreas.validTo, on)),
      ),
    )
    .orderBy(desc(parcelAreas.validFrom))
    .limit(1)
  if (row !== undefined) return row.areaKind
  const fallback = loadPack().defaultArea
  if (fallback === undefined) {
    throw new AppError(ErrorIds.PACK_INVALID, 'The pack names no default area', { parcelId })
  }
  return fallback
}

export async function parcelAreasOn(
  db: DbOrTx,
  parcelId: string,
  on: CivilDate,
): Promise<string[]> {
  const [row] = await db
    .select({ areaKind: parcelAreas.areaKind, splitAreas: parcelAreas.splitAreas })
    .from(parcelAreas)
    .where(
      and(
        eq(parcelAreas.parcelId, parcelId),
        lte(parcelAreas.validFrom, on),
        or(isNull(parcelAreas.validTo), gte(parcelAreas.validTo, on)),
      ),
    )
    .orderBy(desc(parcelAreas.validFrom))
    .limit(1)
  if (row === undefined) return [await parcelAreaOn(db, parcelId, on)]
  return [row.areaKind, ...(row.splitAreas ?? []).filter((a) => a !== row.areaKind)]
}

export interface AreaWrite {
  parcelId: string
  areaKind: string
  splitAreas?: readonly string[]
  validFrom: CivilDate
  setByTransitionId: string | null
  recordedBy: string | null
}

export async function writeParcelArea(
  tx: Tx,
  input: AreaWrite,
): Promise<Result<void, 'before_current'>> {
  await tx
    .select({ id: parcels.id })
    .from(parcels)
    .where(eq(parcels.id, input.parcelId))
    .for('no key update')
  const [open] = await tx
    .select({ id: parcelAreas.id, validFrom: parcelAreas.validFrom })
    .from(parcelAreas)
    .where(and(eq(parcelAreas.parcelId, input.parcelId), isNull(parcelAreas.validTo)))
    .for('update')
  if (open !== undefined) {
    if (compareCivil(open.validFrom as CivilDate, input.validFrom) >= 0)
      return err('before_current')
    await tx
      .update(parcelAreas)
      .set({ validTo: addDays(input.validFrom, -1) })
      .where(eq(parcelAreas.id, open.id))
  }
  const { splitAreas, ...row } = input
  const split = (splitAreas ?? []).filter((a) => a !== input.areaKind)
  await tx.insert(parcelAreas).values({ ...row, splitAreas: split.length === 0 ? null : split })
  return ok(undefined)
}

export async function assignParcelArea(
  db: Db,
  actor: Actor,
  input: { parcelId: string; areaKind: string; validFrom: CivilDate; splitAreas?: string[] },
  signal: AbortSignal,
): Promise<Result<void, 'forbidden' | 'unknown_area' | 'before_current'>> {
  signal.throwIfAborted()
  const allowed = await requireCapability(db, actor.userId, 'config.edit', signal)
  if (!allowed.ok) return allowed
  const named = [input.areaKind, ...(input.splitAreas ?? [])]
  if (named.some((key) => areaKindOf(key) === undefined)) return err('unknown_area')
  return await db.transaction(async (tx) => {
    const written = await writeParcelArea(tx, {
      ...input,
      setByTransitionId: null,
      recordedBy: actor.userId,
    })
    if (!written.ok) return written
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'parcel.area_assigned',
        entityType: 'parcel',
        entityId: input.parcelId,
        after: {
          areaKind: input.areaKind,
          validFrom: input.validFrom,
          ...(input.splitAreas === undefined || input.splitAreas.length === 0
            ? {}
            : { splitAreas: input.splitAreas }),
        },
      },
      signal,
    )
    return ok(undefined)
  })
}
