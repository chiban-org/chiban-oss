import { KY_ABUTTER_PARAMS_KEY } from '@packs/ky/code'
import { KY_SOURCE } from '@packs/ky/source'
import { AppError, ErrorIds } from '@/constants/errorIds'
import {
  mergeCandidates,
  selectAdjacency,
  staffCandidates,
} from '@/features/abutters/baseSelection'
import { registerAbutterStrategy } from '@/features/abutters/registry'
import type { AbutterStrategy } from '@/features/abutters/types'
import type { AbutterParams } from '@/features/packs/schema'

export function createKyStrategy(params: AbutterParams): AbutterStrategy {
  return {
    key: params.key,
    version: params.version,
    async select(tx, input, signal) {
      const base = await selectAdjacency(tx, input, params.adjacencyToleranceFt, signal)
      if (base.incomplete.some((i) => i.code === 'parcel_layer_unavailable')) return base
      const applicant = new Set(input.applicantParcelIds)
      const staff = staffCandidates(input).filter((c) => !applicant.has(c.parcelId))
      const adjacent = base.candidates
        .filter((c) => c.reasons.some((r) => r.kind === 'adjacent'))
        .map((c) => c.parcelId)
      return {
        ...base,
        candidates: mergeCandidates(staff, adjacent, []),
        diagnostics: { adjacent: adjacent.length },
      }
    },
  }
}

function kyAbutterParams(key: string): AbutterParams {
  const params = KY_SOURCE.manifest.abutterParams.find((p) => p.key === key)
  if (params === undefined) {
    throw new AppError(ErrorIds.PACK_INVALID, 'The jurisdiction pack failed its schema', {
      issues: [`manifest.abutterParams: no abutter params ${key}`],
    })
  }
  return params
}

registerAbutterStrategy(createKyStrategy(kyAbutterParams(KY_ABUTTER_PARAMS_KEY)))
