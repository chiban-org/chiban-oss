import * as t from '@/db/schema'
import type { Spec } from '@/features/export/entities'
import { CASE_KINDS, type CaseKind } from '@/features/lifecycle/caseRef'

export const CASE_TABLES = {
  application: 'applications',
  appeal: 'appeals',
  project_case: 'project_cases',
  town_case: 'town_cases',
}

const EVERY_CASE_TABLE: Record<CaseKind, string> = {
  ...CASE_TABLES,
  enforcement_case: 'enforcement_cases',
  enforcement_order: 'enforcement_orders',
  citation: 'citations',
  inspection: 'inspections',
  records_request: 'rtk_requests',
}

const CASE_OWNER = [{ kindColumn: 'case_kind', idColumn: 'case_id', map: CASE_TABLES }]

const HOLD_ENDS = [
  ...CASE_OWNER,
  {
    kindColumn: 'source_kind',
    idColumn: 'source_id',
    map: {
      ...Object.fromEntries(CASE_KINDS.map((kind) => [kind, EVERY_CASE_TABLE[kind]])),
      development_hold: 'development_holds',
    },
  },
]

const LINK_ENDS = [
  { kindColumn: 'from_kind', idColumn: 'from_id', map: CASE_TABLES },
  { kindColumn: 'to_kind', idColumn: 'to_id', map: CASE_TABLES },
]

export const LIFECYCLE_SPECS: Spec[] = [
  { table: t.clocks, poly: CASE_OWNER },
  { table: t.caseTransitions, poly: CASE_OWNER },
  { table: t.caseEvents, poly: CASE_OWNER },
  { table: t.caseLinks, poly: LINK_ENDS },
  { table: t.caseHolds, poly: HOLD_ENDS },
  { table: t.clockPauses },
  { table: t.projectCases },
  { table: t.townCases },
  { table: t.vestingRecords, poly: CASE_OWNER },
  { table: t.slotBindings, poly: CASE_OWNER },
  { table: t.parcelAreas },
]
