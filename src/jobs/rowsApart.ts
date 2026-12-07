import type { DbOrTx, Tx } from '@/db/client'

function isAbort(e: unknown): boolean {
  return e instanceof Error && e.name === 'AbortError'
}

async function apart(
  tx: DbOrTx,
  label: string,
  work: (sp: Tx) => Promise<void>,
  failures: string[],
): Promise<void> {
  try {
    await tx.transaction(work)
  } catch (e) {
    if (isAbort(e)) throw e
    failures.push(`${label}: ${e instanceof Error ? e.message : String(e)}`)
  }
}

export async function eachClockApart<T extends { id: string }>(
  db: DbOrTx,
  rows: readonly T[],
  work: (sp: Tx, row: T) => Promise<void>,
  failures: string[] | undefined,
): Promise<void> {
  for (const row of rows) {
    if (failures === undefined) await db.transaction((sp) => work(sp, row))
    else await apart(db, `clock ${row.id}`, (sp) => work(sp, row), failures)
  }
}

export async function stepApart(
  tx: Tx,
  label: string,
  work: (sp: Tx) => Promise<void>,
  failures: string[],
): Promise<void> {
  await apart(tx, label, work, failures)
}

export function byOwner<T extends { caseKind: string; caseId: string; id: string }>(
  a: T,
  b: T,
): number {
  if (a.caseId !== b.caseId) return a.caseId < b.caseId ? -1 : 1
  if (a.caseKind !== b.caseKind) return a.caseKind < b.caseKind ? -1 : 1
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}
