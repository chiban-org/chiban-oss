import * as t from '@/db/schema'
import type { Spec } from '@/features/export/entities'
import { CASE_TABLES } from '@/features/export/lifecycleSpecs'

export const EXPORT_SPECS: Spec[] = [
  { table: t.registeredParties },
  {
    table: t.caseSubjectParties,
    poly: [{ kindColumn: 'case_kind', idColumn: 'case_id', map: CASE_TABLES }],
  },
]
