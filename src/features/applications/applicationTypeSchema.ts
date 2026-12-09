import { z } from 'zod'
import { documentItemIssues } from '@/features/applications/documentItemIssues'
import { DocumentItemSchema } from '@/features/applications/documentItemSchema'
import { loadPack } from '@/features/packs/loadPack'
import { activePack } from '@/features/packs/registry'
import { packRoles } from '@/features/packs/roles'

const STEP_NAME_REQUIRED = 'Name every step.'
const CLASSIFICATION_REQUIRED = 'Choose a classification the state pack declares.'

export function isApplicationClassification(key: string): boolean {
  return (
    activePack().classificationKeys.includes(key) &&
    !packRoles().classifications.enforcement.includes(key)
  )
}

export const ApplicationTypeBodyFields = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  prefix: z.string().regex(/^[A-Z]{1,4}$/, 'Use one to four capital letters, such as BP.'),
  classification: z.string({ error: CLASSIFICATION_REQUIRED }),
  formKey: z.string().min(1),
  feeScheduleKey: z.string().min(1),
  conditionLibraryKey: z.string().min(1),
  checklistKeys: z.array(z.string().min(1)),
  templateKeys: z.array(z.string().min(1)),
  payTiming: z.enum(['at_intake', 'at_approval']),
  attestationText: z.string().min(1),
  bindings: z.array(z.string().min(1)),
  workflow: z.object({
    reviewRequired: z.boolean().optional(),
    switches: z.record(z.string().min(1), z.boolean()).optional(),
    optionalStates: z.record(z.string().min(1), z.boolean()).optional(),
    localNames: z.record(z.string().min(1), z.string().min(1)).optional(),
    substeps: z.array(
      z.object({
        state: z.string().min(1),
        key: z.string().min(1, STEP_NAME_REQUIRED),
        label: z.string().min(1, STEP_NAME_REQUIRED),
        onEntry: z.literal(true).optional(),
      }),
    ),
    closesOn: z.enum([
      'final_inspection_passed',
      'certificate_of_occupancy',
      'staff_closes',
      'issuance',
      'expiration',
    ]),
  }),
  documents: z.array(DocumentItemSchema).optional(),
  reportFields: z.array(z.string().regex(/^[a-z][a-z0-9_]*$/)).optional(),
})

const ApplicationTypeBodyShape = ApplicationTypeBodyFields.extend({
  classification: z
    .string({ error: CLASSIFICATION_REQUIRED })
    .refine(isApplicationClassification, CLASSIFICATION_REQUIRED),
})

export function boardKindOf(classification: string | undefined): string | null {
  return loadPack().classifications.find((c) => c.key === classification)?.boardKind ?? null
}

export const ApplicationTypeBodySchema = ApplicationTypeBodyShape.superRefine((body, ctx) => {
  for (const issue of documentItemIssues(body.documents ?? [], boardKindOf(body.classification))) {
    ctx.addIssue({
      code: 'custom',
      message: issue.message,
      path: ['documents', issue.index, issue.field],
    })
  }
})
export type ApplicationTypeBody = z.infer<typeof ApplicationTypeBodySchema>
