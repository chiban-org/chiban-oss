import * as t from '@/db/schema'
import type { Spec } from '@/features/export/entities'

export const CASE_TABLES = {
  application: 'applications',
  appeal: 'appeals',
  project_case: 'project_cases',
  town_case: 'town_cases',
}

const CASE_OWNER = [{ kindColumn: 'case_kind', idColumn: 'case_id', map: CASE_TABLES }]

const LINK_END_TABLES = { ...CASE_TABLES, appeal: ['appeals', 'appeal_nodes'] }

const LINK_ENDS = [
  { kindColumn: 'from_kind', idColumn: 'from_id', map: LINK_END_TABLES },
  { kindColumn: 'to_kind', idColumn: 'to_id', map: LINK_END_TABLES },
]

export const LIFECYCLE_SPECS: Spec[] = [
  { table: t.clocks, poly: CASE_OWNER },
  { table: t.caseTransitions, poly: CASE_OWNER },
  { table: t.caseEvents, poly: CASE_OWNER },
  { table: t.caseLinks, poly: LINK_ENDS },
  { table: t.caseHolds, poly: CASE_OWNER },
  { table: t.clockPauses },
  { table: t.projectCases },
  { table: t.townCases },
  { table: t.vestingRecords, poly: CASE_OWNER },
  { table: t.slotBindings, poly: CASE_OWNER },
  { table: t.parcelAreas },
]
