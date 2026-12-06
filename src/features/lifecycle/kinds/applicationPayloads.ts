import { z } from 'zod'
import { STEP_TYPES } from '@/features/lifecycle/steps/registry'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'
import type { CivilDate } from '@/types/civilDate'

function declaredKeys(transition: LifecycleTransition): Set<string> {
  const def = STEP_TYPES[transition.action.type]
  return new Set(Object.keys((def.payloadSchema(transition.action) as z.ZodObject).shape))
}

function declaredEntries(
  transition: LifecycleTransition,
  payload: Record<string, unknown> | undefined,
): Record<string, unknown> {
  const declared = declaredKeys(transition)
  return Object.fromEntries(
    Object.entries(payload ?? {}).filter(
      ([key, value]) => declared.has(key) && value !== undefined,
    ),
  )
}

export function applicationPayload(
  transition: LifecycleTransition,
  input: { effectiveOn: CivilDate; outcome?: string; payload?: Record<string, unknown> },
): Record<string, unknown> {
  const def = STEP_TYPES[transition.action.type]
  const takesOutcome = def.outcomes(transition.action) !== null
  return {
    [def.dateKey]: input.effectiveOn,
    ...(takesOutcome && input.outcome !== undefined ? { outcome: input.outcome } : {}),
    ...declaredEntries(transition, input.payload),
  }
}

const ApplicationMoveInputSchema = z.object({
  holdId: z.string().min(1).optional(),
  cutover: z.literal(true).optional(),
  closureReason: z.string().min(1).optional(),
})

export type ApplicationMoveInput = z.infer<typeof ApplicationMoveInputSchema>

export function applicationMoveInput(raw: unknown): ApplicationMoveInput {
  const parsed = ApplicationMoveInputSchema.safeParse(raw ?? {})
  return parsed.success ? parsed.data : {}
}
