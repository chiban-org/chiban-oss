import * as t from '@/db/schema'
import type { Spec } from '@/features/export/entities'

export const FOLLOW_UP_SPECS: Spec[] = [
  { table: t.followUpFilings },
  { table: t.followUpReleases },
  { table: t.permitReviews },
  { table: t.permitReviewHearings },
]
