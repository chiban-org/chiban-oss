import type { FeeCap } from '@/features/fees/computeFees'
import type { FeeExpr, FeeStage } from '@/features/fees/feeSchema'
import type { RestrictionFee } from '@/features/packs/schema'
import { formatCents } from '@/lib/money'

export interface RestrictionFeeLineIssue {
  index: number
  field: 'expr' | 'due'
  message: string
}

interface ScheduleLine {
  code: string
  due: FeeStage
  expr: FeeExpr
}

function completionIssues(
  line: ScheduleLine,
  index: number,
  fee: RestrictionFee,
): RestrictionFeeLineIssue[] {
  if (line.code !== fee.completionFeeCode) return []
  if (line.expr.op !== 'flat') {
    return [
      { index, field: 'expr', message: "The clerk's completion charge must be a flat amount." },
    ]
  }
  if (line.expr.cents <= fee.completionMaxCents) return []
  const most = formatCents(fee.completionMaxCents)
  return [
    {
      index,
      field: 'expr',
      message: `The clerk's completion charge may be at most ${most} (${fee.citation.label}).`,
    },
  ]
}

function dueIssues(
  line: ScheduleLine,
  index: number,
  fee: RestrictionFee,
): RestrictionFeeLineIssue[] {
  const clerkLine = line.code === fee.filingFeeCode || line.code === fee.completionFeeCode
  if (!clerkLine || line.due === 'at_intake') return []
  return [
    {
      index,
      field: 'due',
      message: `Collect this fee when the application is filed (${fee.citation.label}).`,
    },
  ]
}

export function restrictionFeeLineIssues(
  lines: readonly ScheduleLine[],
  fee: RestrictionFee | null,
): RestrictionFeeLineIssue[] {
  if (fee === null) return []
  return lines.flatMap((line, index) => [
    ...completionIssues(line, index, fee),
    ...dueIssues(line, index, fee),
  ])
}

export function restrictionFeeCaps(fee: RestrictionFee | null): FeeCap[] {
  if (fee === null) return []
  return [
    {
      feeCode: fee.completionFeeCode,
      maxCents: fee.completionMaxCents,
      citationLabel: fee.citation.label,
    },
  ]
}

export function overCompletionCap(
  fee: RestrictionFee | null,
  feeCode: string,
  amountCents: number,
): boolean {
  return fee !== null && feeCode === fee.completionFeeCode && amountCents > fee.completionMaxCents
}
