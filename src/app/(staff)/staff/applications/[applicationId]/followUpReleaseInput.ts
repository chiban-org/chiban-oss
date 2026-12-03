import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export interface ReleaseFields {
  releaseFiledOn: CivilDate | null
  releaseReference: string | null
}

type Release = { release?: { filedOn: CivilDate; reference: string } }

export function releaseInput(
  fields: ReleaseFields,
): Result<Release, 'releaseFiledOn' | 'releaseReference'> {
  const { releaseFiledOn, releaseReference } = fields
  if (releaseFiledOn === null && releaseReference === null) return ok({})
  if (releaseFiledOn === null) return err('releaseFiledOn')
  if (releaseReference === null) return err('releaseReference')
  return ok({ release: { filedOn: releaseFiledOn, reference: releaseReference } })
}
