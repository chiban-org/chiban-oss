import { z } from 'zod'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { FactCondition, OnlyWhen } from '../factConditions'

interface ConditionSchemas {
  condition: z.ZodType<FactCondition>
  onlyWhen: z.ZodType<OnlyWhen>
}

let provided: ConditionSchemas | null = null

export function provideConditionSchemas(schemas: ConditionSchemas): void {
  provided = schemas
}

function schemas(): ConditionSchemas {
  if (provided === null) {
    throw new AppError(
      ErrorIds.PACK_INVALID,
      'A vocabulary condition was read before the pack schema loaded',
    )
  }
  return provided
}

export const LazyFactConditionSchema: z.ZodType<FactCondition> = z.lazy(() => schemas().condition)
export const LazyOnlyWhenSchema: z.ZodType<OnlyWhen> = z.lazy(() => schemas().onlyWhen)
