import { eq, sql } from 'drizzle-orm'
import type { Db, Tx } from '@/db/client'
import { applications } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { caseTableOf, lockCaseRow } from '@/features/lifecycle/store/caseRow'
import { blockedOrSettled } from '@/test/lockWait'

export interface LockOrderOutcome<T> {
  finishedWhileLocked: boolean
  rowFreeToHolder: boolean
  result: T
}

export async function runWhileApplicationLocked<T>(
  db: Db,
  applicationId: string,
  operation: () => Promise<T>,
  lockRowSkippingLocked: (tx: Tx) => Promise<unknown[]>,
): Promise<LockOrderOutcome<T>> {
  let release: () => void = () => undefined
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  let locked: () => void = () => undefined
  const holding = new Promise<void>((resolve) => {
    locked = resolve
  })
  const holder = db.transaction(async (tx) => {
    await tx
      .select({ id: applications.id })
      .from(applications)
      .where(eq(applications.id, applicationId))
      .for('update')
    locked()
    await gate
    return await lockRowSkippingLocked(tx)
  })
  await holding
  const running = operation()
  const finishedWhileLocked = (await blockedOrSettled(db, running)) === 'settled'
  release()
  const rows = await holder
  return { finishedWhileLocked, rowFreeToHolder: rows.length === 1, result: await running }
}

export async function skipLockedRows(tx: Tx, ref: CaseRef): Promise<unknown[]> {
  return (
    await tx.execute(
      sql`select id from ${caseTableOf(ref.kind)} where id = ${ref.id} for update skip locked`,
    )
  ).rows
}

export async function runWhileCaseLocked<T>(
  db: Db,
  ref: CaseRef,
  operation: () => Promise<T>,
  lockRowSkippingLocked: (tx: Tx) => Promise<unknown[]>,
): Promise<LockOrderOutcome<T>> {
  let release: () => void = () => undefined
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  let locked: () => void = () => undefined
  const holding = new Promise<void>((resolve) => {
    locked = resolve
  })
  const holder = db.transaction(async (tx) => {
    await lockCaseRow(tx, ref)
    locked()
    await gate
    return await lockRowSkippingLocked(tx)
  })
  await holding
  const running = operation()
  const finishedWhileLocked = (await blockedOrSettled(db, running)) === 'settled'
  release()
  const rows = await holder
  return { finishedWhileLocked, rowFreeToHolder: rows.length === 1, result: await running }
}
