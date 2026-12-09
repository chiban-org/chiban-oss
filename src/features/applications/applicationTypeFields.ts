import { z } from 'zod'
import { documentItemIssuesIn } from '@/features/applications/documentItemChecks'
import { DocumentItemSchema } from '@/features/applications/documentItemSchema'
import type { StatePack } from '@/features/packs/schema/statePack'

const STEP_NAME_REQUIRED = 'Name every step.'
const CLASSIFICATION_REQUIRED = 'Choose a classification the state pack declares.'

type ApplicationTypePack = Pick<StatePack, 'classificationKeys' | 'manifest'>

export function isApplicationClassificationIn(pack: ApplicationTypePack, key: string): boolean {
  return (
    pack.classificationKeys.includes(key) &&
    !pack.manifest.roles.classifications.enforcement.includes(key)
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

export function applicationTypeBodySchemaFor(pack: () => ApplicationTypePack) {
  return ApplicationTypeBodyFields.extend({
    classification: z
      .string({ error: CLASSIFICATION_REQUIRED })
      .refine((key) => isApplicationClassificationIn(pack(), key), CLASSIFICATION_REQUIRED),
  }).superRefine((body, ctx) => {
    const { manifest } = pack()
    const boardKind =
      manifest.classifications.find((c) => c.key === body.classification)?.boardKind ?? null
    for (const issue of documentItemIssuesIn(
      manifest.boardTypes,
      body.documents ?? [],
      boardKind,
    )) {
      ctx.addIssue({
        code: 'custom',
        message: issue.message,
        path: ['documents', issue.index, issue.field],
      })
    }
  })
}

export function applicationTypeIssues(
  pack: ApplicationTypePack,
  body: unknown,
): z.ZodError['issues'][number][] {
  const parsed = applicationTypeBodySchemaFor(() => pack).safeParse(body)
  return parsed.success ? [] : parsed.error.issues
}
