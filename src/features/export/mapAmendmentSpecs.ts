import * as t from '@/db/schema'
import type { Spec } from '@/features/export/entities'

export const MAP_AMENDMENT_SPECS: Spec[] = [
  { table: t.mapAmendmentRecommendations },
  { table: t.legislativeTransmittals },
  { table: t.legislativeHearings },
  { table: t.legislativeActions },
  { table: t.legislativeReviewRequests },
  { table: t.noticeLocations },
]
