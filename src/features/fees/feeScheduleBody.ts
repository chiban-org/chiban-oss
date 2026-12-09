import { z } from 'zod'
import { lineOrder, lineOrderIssue } from '@/features/fees/lineOrder'
import { restrictionFeeLineIssues } from '@/features/fees/restrictionFeeLines'
import { type Condition, ConditionSchema } from '@/features/forms/condition'
import type { StatePack } from '@/features/packs/schema/statePack'

export type FeeSource =
  | { kind: 'field'; field: string }
  | { kind: 'count_of'; what: 'abutters_on_issued_list' | 'dwelling_units' }

export interface FeeTier {
  upTo: number | null
  centsPerUnit?: number
  flatCents?: number
}

export type FeeExpr =
  | { op: 'flat'; cents: number }
  | { op: 'per_unit'; source: FeeSource; centsPerUnit: number }
  | { op: 'minimum'; cents: number; of: FeeExpr }
  | { op: 'tiered'; source: FeeSource; mode: 'graduated' | 'bracket'; tiers: FeeTier[] }
  | { op: 'sum'; of: FeeExpr[] }
  | { op: 'conditional_multiplier'; when: Condition; factor: number; of: FeeExpr }
  | { op: 'line'; code: string }
  | { op: 'percent_of'; codes: string[]; basisPoints: number }
  | { op: 'cap_by_linked'; link: string; line: string; basisPoints: number; of: FeeExpr }

export const FeeSourceSchema: z.ZodType<FeeSource> = z.union([
  z.object({ kind: z.literal('field'), field: z.string().min(1) }),
  z.object({
    kind: z.literal('count_of'),
    what: z.enum(['abutters_on_issued_list', 'dwelling_units']),
  }),
])

export const MAX_FEE_CENTS = 100_000_000
export const MAX_FEE_MULTIPLIER = 100

const cents = z.number().int().nonnegative().max(MAX_FEE_CENTS)
const centsPerUnit = z.number().nonnegative().max(MAX_FEE_CENTS)
const basisPoints = z
  .number()
  .int()
  .nonnegative()
  .max(MAX_FEE_MULTIPLIER * 10_000)
const lineCode = z.string().trim().min(1)

export const FeeExprSchema: z.ZodType<FeeExpr> = z.lazy(() =>
  z.union([
    z.object({ op: z.literal('flat'), cents }),
    z.object({
      op: z.literal('per_unit'),
      source: FeeSourceSchema,
      centsPerUnit,
    }),
    z.object({ op: z.literal('minimum'), cents, of: FeeExprSchema }),
    z.object({
      op: z.literal('tiered'),
      source: FeeSourceSchema,
      mode: z.enum(['graduated', 'bracket']),
      tiers: z
        .array(
          z.object({
            upTo: z.number().positive().nullable(),
            centsPerUnit: centsPerUnit.optional(),
            flatCents: cents.optional(),
          }),
        )
        .min(1),
    }),
    z.object({ op: z.literal('sum'), of: z.array(FeeExprSchema).min(1) }),
    z.object({
      op: z.literal('conditional_multiplier'),
      when: ConditionSchema,
      factor: z.number().positive().max(MAX_FEE_MULTIPLIER),
      of: FeeExprSchema,
    }),
    z.object({ op: z.literal('line'), code: lineCode }),
    z.object({ op: z.literal('percent_of'), codes: z.array(lineCode).min(1), basisPoints }),
    z.object({
      op: z.literal('cap_by_linked'),
      link: z.string().min(1),
      line: lineCode,
      basisPoints,
      of: FeeExprSchema,
    }),
  ]),
)

export const FEE_PAYERS = ['town', 'owner', 'agent', 'contractor', 'applicant'] as const
export const SHARES_WHOLE = 10_000

const FeeShareSchema = z.object({
  payer: z.enum(FEE_PAYERS),
  basisPoints: z.number().int().positive().max(SHARES_WHOLE),
})
export type FeeShare = z.infer<typeof FeeShareSchema>

export const FEE_STAGES = ['at_intake', 'at_approval', 'at_renewal', 'at_notice'] as const
export type FeeStage = (typeof FEE_STAGES)[number]

export const FeeScheduleBodyShape = z.object({
  key: z.string().min(1),
  label: z.string().optional(),
  lines: z
    .array(
      z.object({
        code: z.string().trim().min(1),
        label: z.string().trim().min(1),
        expr: FeeExprSchema,
        due: z.enum(FEE_STAGES),
        townSets: z.literal(true).optional(),
        shares: z.array(FeeShareSchema).min(1).optional(),
      }),
    )
    .min(1),
})

type FeeSchedulePack = Pick<StatePack, 'restrictionFee'>

export function feeScheduleBodySchemaFor(pack: () => FeeSchedulePack) {
  return FeeScheduleBodyShape.superRefine((body, ctx) => {
    const codes = new Set<string>()
    body.lines.forEach((line, i) => {
      if (codes.has(line.code)) {
        ctx.addIssue({ code: 'custom', path: ['lines', i, 'code'], message: 'duplicate fee code' })
      }
      codes.add(line.code)
      const shared = line.shares?.reduce((sum, share) => sum + share.basisPoints, 0)
      if (shared !== undefined && shared !== SHARES_WHOLE) {
        ctx.addIssue({
          code: 'custom',
          path: ['lines', i, 'shares'],
          message: `Fee line ${line.code} shares add up to ${shared} basis points, not ${SHARES_WHOLE}.`,
        })
      }
    })
    const order = lineOrder(body.lines)
    if (!order.ok) {
      const issue = lineOrderIssue(order.error)
      const index = Math.max(
        0,
        body.lines.findIndex((l) => l.code === issue.line),
      )
      ctx.addIssue({ code: 'custom', path: ['lines', index, 'expr'], message: issue.message })
    }
    for (const issue of restrictionFeeLineIssues(body.lines, pack().restrictionFee)) {
      ctx.addIssue({
        code: 'custom',
        path: ['lines', issue.index, issue.field],
        message: issue.message,
      })
    }
  })
}

export function feeScheduleIssues(
  pack: FeeSchedulePack,
  body: unknown,
): z.ZodError['issues'][number][] {
  const parsed = feeScheduleBodySchemaFor(() => pack).safeParse(body)
  return parsed.success ? [] : parsed.error.issues
}

export type FeeScheduleBody = z.infer<typeof FeeScheduleBodyShape>

export function exprFieldRefs(expr: FeeExpr): string[] {
  switch (expr.op) {
    case 'flat':
    case 'line':
    case 'percent_of':
      return []
    case 'per_unit':
    case 'tiered':
      return expr.source.kind === 'field' ? [expr.source.field] : []
    case 'minimum':
    case 'conditional_multiplier':
    case 'cap_by_linked':
      return exprFieldRefs(expr.of)
    case 'sum':
      return expr.of.flatMap(exprFieldRefs)
  }
}
