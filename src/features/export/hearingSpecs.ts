import * as t from '@/db/schema'
import type { Spec } from '@/features/export/entities'

export const HEARING_SPECS: Spec[] = [
  { table: t.legislativeHearings },
  { table: t.noticeLocations },
]
