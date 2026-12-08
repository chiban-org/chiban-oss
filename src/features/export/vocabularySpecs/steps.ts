import { caseCertificates, performanceGuarantees } from '@/db/schema'
import type { Spec } from '@/features/export/entities'
import { CASE_TABLES } from '@/features/export/lifecycleSpecs'

const CASE_OWNER = [{ kindColumn: 'case_kind', idColumn: 'case_id', map: CASE_TABLES }]

export const EXPORT_SPECS: Spec[] = [
  { table: performanceGuarantees, poly: CASE_OWNER },
  { table: caseCertificates, poly: CASE_OWNER },
]
