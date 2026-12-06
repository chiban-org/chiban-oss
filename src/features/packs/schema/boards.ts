import { z } from 'zod'
import { RecipientRoleSchema } from '@/features/abutters/roles'
import { LAND_USE_RESTRICTIONS } from './followUps'
import { LocalOptionConditionSchema } from './localOptions'

export const BoardKindSchema = z.string().min(1)
export type BoardKind = string

export const AbuttersSpecSchema = z.object({
  strategyKey: z.string().min(1),
  resolverKey: z.string().min(1),
  roles: z.array(RecipientRoleSchema).min(1),
  conditionalRoles: z.array(
    z.object({
      role: RecipientRoleSchema,
      when: z.string().min(1),
    }),
  ),
})

export const ProceedingClassificationSchema = z.object({
  key: z.string().regex(/^[a-z][a-z0-9]*\.[a-z0-9_]+$/),
  label: z.string().min(1),
  mandatoryRuleKeys: z.array(z.string().min(1)),
  boardKind: BoardKindSchema.nullable(),
  legislativeBoardKind: BoardKindSchema.optional(),
  acceptance: z.enum(['board_vote', 'staff']).optional(),
  hearingNoticeWithoutAbutters: z.boolean().optional(),
  counterHonoursLicenseExemption: z.boolean().optional(),
  abutters: AbuttersSpecSchema.nullable(),
  noticeRequirementKeys: z.array(z.string().min(1)),
  requiredSubsteps: z.array(z.object({ state: z.string().min(1), key: z.string().min(1) })),
  directIssueAllowed: z.boolean(),
  hearing: z.enum(['required', 'optional']).default('required'),
  recordingRequired: z.boolean().default(false),
  hearingHeldOnNoticedDate: z.boolean().optional(),
  certifyConditionalRecipients: z.boolean().optional(),
  significanceApplies: z.boolean().optional(),
  landUseRestriction: z.enum(LAND_USE_RESTRICTIONS).optional(),
  determinationKeys: z.array(z.string().min(1)).optional(),
  restrictionExemptDetermination: z.string().min(1).optional(),
  resubmissionBar: z
    .object({
      appliesWhen: LocalOptionConditionSchema,
      months: z.number().int().positive(),
      citation: z.object({ label: z.string().min(1), url: z.string().url() }),
    })
    .optional(),
  appealRights: z.string(),
  lifecycleKey: z
    .string()
    .regex(/^[a-z][a-z0-9]*\.[a-z0-9_]+$/)
    .optional(),
  lifecycleBy: z
    .object({
      townFact: z.string().min(1),
      lifecycles: z.record(z.string().min(1), z.string().min(1)),
      default: z.string().min(1),
    })
    .optional(),
})
export type ProceedingClassification = z.infer<typeof ProceedingClassificationSchema>

export const AbutterParamsSchema = z.object({
  key: z.string().min(1),
  version: z.number().int().positive(),
  citation: z.object({ label: z.string().min(1), url: z.string().url() }),
  captureRadiusFt: z.number().positive().nullable(),
  adjacencyToleranceFt: z.number().positive(),
  simplifyToleranceFt: z.number().positive(),
  cornerTurnDeg: z.number().positive(),
  areaFrontageToleranceFt: z.number().positive(),
  parallelToleranceDeg: z.number().positive(),
  onFeatureToleranceFt: z.number().positive(),
  maxCrossingFt: z.number().positive(),
  alongDepthFt: z.number().positive(),
  tolerancesLabel: z.string().min(1),
  townBuffer: z
    .object({
      defaultFt: z.number().positive().nullable(),
      maxFt: z.number().positive(),
      maxSetBy: z.enum(['state_law', 'chiban']).optional(),
    })
    .optional(),
})
export type AbutterParams = z.infer<typeof AbutterParamsSchema>
