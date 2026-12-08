import { AppError, ErrorIds } from '@/constants/errorIds'
import { caseCertificates } from '@/db/schema'
import {
  certificateIssued,
  certificateKindIn,
  nextCertificateNumber,
} from '@/features/lifecycle/vocabulary/steps/certificates'
import { EFFECT_PARAMS } from '@/features/lifecycle/vocabulary/steps/keys'
import { loadPack } from '@/features/packs/loadPack'
import { err, ok } from '@/types/result'
import type { EffectDef } from '../types'

export const ISSUE_CERTIFICATE: EffectDef = {
  paramsSchema: EFFECT_PARAMS.issue_certificate,
  async apply(tx, ctx, params) {
    const key = params.certificate as string
    const kind = certificateKindIn(loadPack().certificateKinds, key)
    if (kind === undefined) {
      throw new AppError(ErrorIds.PACK_INVALID, 'The pack does not declare this certificate', {
        certificate: key,
      })
    }
    if (await certificateIssued(tx, ctx.case, key)) return err('certificate_exists')
    await tx.insert(caseCertificates).values({
      caseKind: ctx.case.kind,
      caseId: ctx.case.id,
      certificateKind: key,
      number: await nextCertificateNumber(tx, kind, ctx.effectiveOn),
      issuedOn: ctx.effectiveOn,
      issuedByTransitionId: ctx.transitionId,
    })
    return ok(undefined)
  },
}
