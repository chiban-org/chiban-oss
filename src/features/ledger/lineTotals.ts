import { and, eq, sql } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { feeAssessments, ledgerAllocations } from '@/db/schema'
import type { FeeComputation } from '@/features/fees/computeFees'
import type { FeeStageKey } from '@/features/ledger/types'

export interface AssessedLine {
  stage: FeeStageKey
  feeCode: string
  label: string
  feeAssessmentId: string
  assessedCents: number
}

export function lineKey(stage: string, feeCode: string): string {
  return `${stage}|${feeCode}`
}

const CUMULATIVE_STAGES: readonly string[] = ['at_renewal']

export function isCumulativeStage(stage: string): boolean {
  return CUMULATIVE_STAGES.includes(stage)
}

function linesOf(row: typeof feeAssessments.$inferSelect): AssessedLine[] {
  const computation = row.computation as FeeComputation
  return computation.lines.flatMap((line) =>
    'value' in line.amount
      ? [
          {
            stage: row.stage,
            feeCode: line.code,
            label: line.label,
            feeAssessmentId: row.id,
            assessedCents: line.amount.value,
          },
        ]
      : [],
  )
}

function addUp(lines: AssessedLine[]): AssessedLine[] {
  const byKey = new Map<string, AssessedLine>()
  for (const line of lines) {
    const key = lineKey(line.stage, line.feeCode)
    const held = byKey.get(key)
    byKey.set(
      key,
      held === undefined
        ? line
        : { ...line, assessedCents: held.assessedCents + line.assessedCents },
    )
  }
  return [...byKey.values()]
}

export function assessedLinesFromRows(
  rows: (typeof feeAssessments.$inferSelect)[],
): AssessedLine[] {
  const latest = new Map<string, (typeof rows)[number]>()
  const cumulative: AssessedLine[] = []
  for (const row of rows) {
    const held = latest.get(row.stage)
    if (isCumulativeStage(row.stage)) cumulative.push(...linesOf(row))
    else if (held === undefined || row.sequence > held.sequence) latest.set(row.stage, row)
  }
  return [...[...latest.values()].flatMap(linesOf), ...addUp(cumulative)]
}

export interface LinePart {
  feeAssessmentId: string
  assessedCents: number
}

export function linePartsFromRows(
  rows: (typeof feeAssessments.$inferSelect)[],
): Map<string, LinePart[]> {
  const parts = new Map<string, LinePart[]>()
  for (const row of rows) {
    if (!CUMULATIVE_STAGES.includes(row.stage)) continue
    for (const line of linesOf(row)) {
      const key = lineKey(line.stage, line.feeCode)
      const part = { feeAssessmentId: line.feeAssessmentId, assessedCents: line.assessedCents }
      parts.set(key, [...(parts.get(key) ?? []), part])
    }
  }
  return parts
}

async function assessmentRows(db: DbOrTx, applicationId: string) {
  return await db
    .select()
    .from(feeAssessments)
    .where(eq(feeAssessments.applicationId, applicationId))
    .orderBy(feeAssessments.assessedAt, feeAssessments.sequence)
}

export async function assessedLines(db: DbOrTx, applicationId: string): Promise<AssessedLine[]> {
  return assessedLinesFromRows(await assessmentRows(db, applicationId))
}

export async function assessedLinesWithParts(
  db: DbOrTx,
  applicationId: string,
): Promise<{ lines: AssessedLine[]; parts: Map<string, LinePart[]> }> {
  const rows = await assessmentRows(db, applicationId)
  return { lines: assessedLinesFromRows(rows), parts: linePartsFromRows(rows) }
}

export async function paidByLine(db: DbOrTx, applicationId: string): Promise<Map<string, number>> {
  const rows = await db
    .select({
      stage: ledgerAllocations.stage,
      feeCode: ledgerAllocations.feeCode,
      paid: sql<number>`sum(${ledgerAllocations.amountCents})::int`,
    })
    .from(ledgerAllocations)
    .where(
      and(
        eq(ledgerAllocations.applicationId, applicationId),
        eq(ledgerAllocations.targetKind, 'fee_assessment_line'),
      ),
    )
    .groupBy(ledgerAllocations.stage, ledgerAllocations.feeCode)
  return new Map(rows.map((r) => [lineKey(r.stage ?? '', r.feeCode ?? ''), r.paid]))
}
