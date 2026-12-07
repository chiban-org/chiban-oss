import type { Tx } from '@/db/client'

function isAbort(e: unknown): boolean {
  return e instanceof Error && e.name === 'AbortError'
}

export async function eachClockApart<T extends { id: string }>(
  tx: Tx,
  rows: readonly T[],
  work: (sp: Tx, row: T) => Promise<void>,
  failures: string[],
): Promise<void> {
  for (const row of rows) {
    try {
      await tx.transaction((sp) => work(sp, row))
    } catch (e) {
      if (isAbort(e)) throw e
      failures.push(`clock ${row.id}: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
}

export function byOwner<T extends { caseKind: string; caseId: string; id: string }>(
  a: T,
  b: T,
): number {
  if (a.caseId !== b.caseId) return a.caseId < b.caseId ? -1 : 1
  if (a.caseKind !== b.caseKind) return a.caseKind < b.caseKind ? -1 : 1
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}
