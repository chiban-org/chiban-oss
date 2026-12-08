import { and, eq, inArray } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { clocks } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadPack } from '@/features/packs/loadPack'
import { err, ok, type Result } from '@/types/result'

const ELAPSED = ['overdue', 'lapsed'] as const

function versioned(rule: { key: string; version: number }): string {
  return `${rule.key}@${String(rule.version)}`
}

function barringRules(): { key: string; version: number }[] {
  return loadPack().rules.filter((r) => r.kind === 'clock' && r.consequence.kind === 'fees_barred')
}

export async function assessmentBar(
  tx: Tx,
  ref: CaseRef,
  _stage: string,
  signal: AbortSignal,
): Promise<Result<void, 'fees_barred'>> {
  signal.throwIfAborted()
  const rules = barringRules()
  if (rules.length === 0) return ok(undefined)
  const barring = new Set(rules.map(versioned))
  const elapsed = await tx
    .select({ ruleKey: clocks.ruleKey, ruleVersion: clocks.ruleVersion })
    .from(clocks)
    .where(
      and(
        eq(clocks.caseKind, ref.kind),
        eq(clocks.caseId, ref.id),
        inArray(clocks.ruleKey, [...new Set(rules.map((r) => r.key))]),
        inArray(clocks.status, [...ELAPSED]),
      ),
    )
  const barred = elapsed.some((c) =>
    barring.has(versioned({ key: c.ruleKey, version: c.ruleVersion })),
  )
  return barred ? err('fees_barred') : ok(undefined)
}
