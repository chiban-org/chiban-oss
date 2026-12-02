import { KY_ABUTTER_PARAMS } from '@packs/ky/abutters/params'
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

registerAbutterStrategy(createKyStrategy(KY_ABUTTER_PARAMS))
