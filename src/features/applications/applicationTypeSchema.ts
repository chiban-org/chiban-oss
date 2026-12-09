import type { z } from 'zod'
import {
  applicationTypeBodySchemaFor,
  isApplicationClassificationIn,
} from '@/features/applications/applicationTypeFields'
import { loadPack } from '@/features/packs/loadPack'
import { activePack } from '@/features/packs/registry'

export { ApplicationTypeBodyFields } from '@/features/applications/applicationTypeFields'

export function isApplicationClassification(key: string): boolean {
  return isApplicationClassificationIn(activePack(), key)
}

export function boardKindOf(classification: string | undefined): string | null {
  return loadPack().classifications.find((c) => c.key === classification)?.boardKind ?? null
}

export const ApplicationTypeBodySchema = applicationTypeBodySchemaFor(activePack)
export type ApplicationTypeBody = z.infer<typeof ApplicationTypeBodySchema>
