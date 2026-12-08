import { and, eq, inArray } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { clocks } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadPack } from '@/features/packs/loadPack'
import { err, ok, type Result } from '@/types/result'

const ELAPSED = ['overdue', 'lapsed'] as const

function barringClockKeys(): string[] {
  return loadPack()
    .rules.filter((r) => r.kind === 'clock' && r.consequence.kind === 'fees_barred')
    .map((r) => r.key)
}

export async function assessmentBar(
  tx: Tx,
  ref: CaseRef,
  _stage: string,
  signal: AbortSignal,
): Promise<Result<void, 'fees_barred'>> {
  signal.throwIfAborted()
  const keys = barringClockKeys()
  if (keys.length === 0) return ok(undefined)
  const [elapsed] = await tx
    .select({ id: clocks.id })
    .from(clocks)
    .where(
      and(
        eq(clocks.caseKind, ref.kind),
        eq(clocks.caseId, ref.id),
        inArray(clocks.ruleKey, keys),
        inArray(clocks.status, [...ELAPSED]),
      ),
    )
    .limit(1)
  return elapsed === undefined ? ok(undefined) : err('fees_barred')
}
